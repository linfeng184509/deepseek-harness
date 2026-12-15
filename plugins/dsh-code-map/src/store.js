/**
 * SQLite persistence for the code map.
 *
 * Uses Node's built-in `node:sqlite` so the plugin needs no installed native
 * module. One database lives per workspace under the DSH home directory; the
 * schema is versioned and dropped/rebuildable, because the index is a cache of
 * source files rather than a source of truth.
 */

import { createHash } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

/** Bump when the physical layout or extraction semantics invalidate stored rows. */
export const SCHEMA_VERSION = 5

const SCHEMA = `
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
PRAGMA busy_timeout = 2000;

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS files (
  path TEXT PRIMARY KEY,
  hash TEXT NOT NULL,
  language TEXT NOT NULL,
  mtime_ms INTEGER NOT NULL DEFAULT 0,
  size INTEGER NOT NULL DEFAULT 0,
  parse_ok INTEGER NOT NULL DEFAULT 1,
  error TEXT,
  indexed_at INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS symbols (
  id TEXT PRIMARY KEY,
  file TEXT,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  start_line INTEGER NOT NULL DEFAULT 0,
  start_col INTEGER NOT NULL DEFAULT 0,
  end_line INTEGER NOT NULL DEFAULT 0,
  end_col INTEGER NOT NULL DEFAULT 0,
  detail TEXT,
  parent_id TEXT,
  package TEXT
);

CREATE INDEX IF NOT EXISTS symbols_file_idx ON symbols(file);
CREATE INDEX IF NOT EXISTS symbols_name_idx ON symbols(LOWER(name));
CREATE INDEX IF NOT EXISTS symbols_parent_idx ON symbols(parent_id);
CREATE INDEX IF NOT EXISTS symbols_package_idx ON symbols(package);

CREATE TABLE IF NOT EXISTS raw_calls (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  file TEXT NOT NULL,
  source_id TEXT NOT NULL,
  name TEXT NOT NULL,
  carrier TEXT,
  line INTEGER NOT NULL DEFAULT 0,
  condition TEXT
);

CREATE INDEX IF NOT EXISTS raw_calls_file_idx ON raw_calls(file);
CREATE INDEX IF NOT EXISTS raw_calls_name_idx ON raw_calls(LOWER(name));

CREATE TABLE IF NOT EXISTS imports (
  file TEXT NOT NULL,
  local TEXT NOT NULL,
  source TEXT NOT NULL,
  PRIMARY KEY (file, local, source)
);

CREATE TABLE IF NOT EXISTS trees (
  file TEXT PRIMARY KEY,
  format INTEGER NOT NULL DEFAULT 1,
  data BLOB NOT NULL
);

CREATE TABLE IF NOT EXISTS nouns (
  file TEXT NOT NULL,
  noun TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (file, noun)
);

CREATE INDEX IF NOT EXISTS nouns_noun_idx ON nouns(noun);

CREATE INDEX IF NOT EXISTS imports_file_idx ON imports(file);
CREATE INDEX IF NOT EXISTS imports_local_idx ON imports(LOWER(local));

CREATE TABLE IF NOT EXISTS heritage (
  file TEXT NOT NULL,
  source_id TEXT NOT NULL,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  line INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS heritage_file_idx ON heritage(file);

CREATE TABLE IF NOT EXISTS calls (
  id TEXT PRIMARY KEY,
  file TEXT NOT NULL,
  source_id TEXT NOT NULL REFERENCES symbols(id) ON DELETE CASCADE,
  target_id TEXT NOT NULL REFERENCES symbols(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  line INTEGER NOT NULL DEFAULT 0,
  condition TEXT
);

CREATE INDEX IF NOT EXISTS calls_source_idx ON calls(source_id);
CREATE INDEX IF NOT EXISTS calls_target_idx ON calls(target_id);
`

/**
 * Open (and migrate) one workspace index.
 * @param {string} dbPath Absolute database path.
 * @returns {DatabaseSync} Open database handle.
 */
export function openStore(dbPath) {
  mkdirSync(dirname(dbPath), { recursive: true })
  const db = new DatabaseSync(dbPath)
  db.exec(SCHEMA)
  const version = readMeta(db, 'schema_version')
  if (version !== String(SCHEMA_VERSION)) {
    for (const table of ['files', 'symbols', 'raw_calls', 'imports', 'heritage', 'trees', 'nouns', 'calls']) {
      db.exec(`DROP TABLE IF EXISTS ${table}`)
    }
    db.exec(SCHEMA)
    writeMeta(db, 'schema_version', String(SCHEMA_VERSION))
  }
  return db
}

/**
 * Drop every indexed table, keeping the meta table.
 *
 * Used when the parser fingerprint or schema version changes, so the next run
 * rebuilds from source instead of mixing generations.
 * @param {DatabaseSync} db Open database.
 * @returns {void}
 */
export function resetIndexedTables(db) {
  for (const table of ['calls', 'nouns', 'trees', 'heritage', 'imports', 'raw_calls', 'symbols', 'files']) {
    db.exec(`DROP TABLE IF EXISTS ${table}`)
  }
  // Recreate the schema so the next run rebuilds into live tables.
  db.exec(SCHEMA)
}

/**
 * Read one metadata value.
 * @param {DatabaseSync} db Open database.
 * @param {string} key Metadata key.
 * @returns {string | undefined} Stored value.
 */
export function readMeta(db, key) {
  const row = db.prepare('SELECT value FROM meta WHERE key = ?').get(key)
  return row === undefined ? undefined : String(row.value)
}

/**
 * Write one metadata value.
 * @param {DatabaseSync} db Open database.
 * @param {string} key Metadata key.
 * @param {string} value Stored value.
 * @returns {void}
 */
export function writeMeta(db, key, value) {
  db.prepare('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)').run(key, value)
}

/**
 * Read cross-file call edges as file pairs.
 * @param {DatabaseSync} db Open database.
 * @returns {{source: string, target: string}[]} Distinct file edges.
 */
export function fileCallEdges(db) {
  return db.prepare(`
    SELECT DISTINCT sf.path AS source, tf.path AS target
    FROM calls c
    JOIN symbols ss ON ss.id = c.source_id AND ss.package IS NULL
    JOIN files sf ON sf.path = ss.file
    JOIN symbols ts ON ts.id = c.target_id AND ts.package IS NULL
    JOIN files tf ON tf.path = ts.file
    WHERE sf.path <> tf.path
  `).all().map(row => ({ source: String(row.source), target: String(row.target) }))
}

/**
 * Read symbol counts grouped by file.
 * @param {DatabaseSync} db Open database.
 * @returns {Map<string, number>} Symbol count per file.
 */
export function symbolCountsByFile(db) {
  const rows = db.prepare('SELECT file, COUNT(*) AS n FROM symbols WHERE package IS NULL AND file IS NOT NULL GROUP BY file').all()
  return new Map(rows.map(row => [String(row.file), Number(row.n)]))
}

/**
 * Read one file's noun counts.
 * @param {DatabaseSync} db Open database.
 * @param {string} file Workspace-relative path.
 * @returns {{noun: string, count: number}[]} Nouns by count.
 */
export function nounsForFile(db, file) {
  return db.prepare('SELECT noun, count FROM nouns WHERE file = ? ORDER BY count DESC, noun').all(file)
    .map(row => ({ noun: String(row.noun), count: Number(row.count) }))
}

/**
 * Rank files by how many query nouns they contain.
 * @param {DatabaseSync} db Open database.
 * @param {string[]} nouns Query nouns.
 * @param {number} [limit] Result limit.
 * @returns {{file: string, matched: number, occurrences: number}[]} Ranked files.
 */
export function filesByNouns(db, nouns, limit = 20) {
  const unique = [...new Set(nouns.map(noun => noun.toLowerCase()).filter(noun => noun !== ''))]
  if (unique.length === 0) return []
  const placeholders = unique.map(() => '?').join(', ')
  const rows = db.prepare(`
    SELECT file, COUNT(*) AS matched, SUM(count) AS occurrences
    FROM nouns
    WHERE noun IN (${placeholders})
    GROUP BY file
    ORDER BY matched DESC, occurrences DESC, file
    LIMIT ?
  `).all(...unique, limit)
  return rows.map(row => ({ file: String(row.file), matched: Number(row.matched), occurrences: Number(row.occurrences) }))
}

/**
 * Read the serialized tree of one file.
 * @param {DatabaseSync} db Open database.
 * @param {string} file Workspace-relative path.
 * @returns {{format: number, data: Uint8Array} | undefined} Stored tree.
 */
export function getTreeBlob(db, file) {
  const row = db.prepare('SELECT format, data FROM trees WHERE file = ?').get(file)
  if (row === undefined) return undefined
  return { format: Number(row.format), data: row.data }
}

/**
 * Read the import bindings of one file.
 * @param {DatabaseSync} db Open database.
 * @param {string} file Workspace-relative path.
 * @returns {{local: string, source: string}[]} Import rows.
 */
export function importsFor(db, file) {
  return db.prepare('SELECT local, source FROM imports WHERE file = ?').all(file).map(row => ({
    local: String(row.local),
    source: String(row.source),
  }))
}

/**
 * Read the recorded stat/hash row for every indexed file.
 * @param {DatabaseSync} db Open database.
 * @returns {Map<string, {hash: string, mtimeMs: number, size: number, language: string, parseOk: boolean, error: string | null}>} File rows by workspace-relative path.
 */
export function listFileRows(db) {
  const rows = db.prepare('SELECT path, hash, language, mtime_ms, size, parse_ok, error FROM files').all()
  const out = new Map()
  for (const row of rows) {
    out.set(String(row.path), {
      hash: String(row.hash),
      language: String(row.language),
      mtimeMs: Number(row.mtime_ms),
      size: Number(row.size),
      parseOk: Number(row.parse_ok) === 1,
      error: row.error === null ? null : String(row.error),
    })
  }
  return out
}

/**
 * Store one parsed file and replace all of its facts atomically.
 * @param {DatabaseSync} db Open database.
 * @param {{file: string, hash: string, language: string, mtimeMs: number, size: number}} meta File identity.
 * @param {{symbols: object[], calls: object[], imports: object[], heritage: object[], errors: string[]}} facts Extracted facts.
 * @returns {{structureChanged: boolean}} Whether the file's symbol set changed.
 */
export function replaceFile(db, meta, facts) {
  return writeFiles(db, [{ meta, facts }])
}

/**
 * Store many parsed files in one transaction.
 *
 * One transaction per batch avoids a durability sync per file, which dominates
 * indexing time on Windows and macOS. `structureChanged` reports an added or
 * removed symbol id in any file, which makes edges in other files resolvable
 * differently, so the caller must re-resolve the whole workspace.
 * @param {DatabaseSync} db Open database.
 * @param {{meta: object, facts: object}[]} entries Parsed files.
 * @returns {{structureChanged: boolean}} Whether any file's symbol set changed.
 */
export function writeFiles(db, entries) {
  if (entries.length === 0) return { structureChanged: false }
  db.exec('BEGIN IMMEDIATE')
  try {
    let structureChanged = false
    for (const { meta, facts } of entries) {
      if (writeOne(db, meta, facts)) structureChanged = true
    }
    db.exec('COMMIT')
    return { structureChanged }
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

/**
 * Replace one file's rows without opening a transaction.
 * @param {DatabaseSync} db Open database.
 * @param {object} meta File identity.
 * @param {object} facts Extracted facts.
 * @returns {boolean} Whether the file's symbol set changed.
 */
function writeOne(db, meta, facts) {
  // Symbols are diffed, not deleted and reinserted: `calls` cascades on symbol
  // delete, so replacing a row would silently drop every edge another file has
  // into this one. Only symbols that truly disappeared are deleted; the rest
  // are updated in place, which keeps incoming edges valid across a reindex.
  const existing = new Set(db.prepare('SELECT id FROM symbols WHERE file = ?').all(meta.file).map(row => String(row.id)))
  const next = new Set(facts.symbols.map(symbol => symbol.id))
  let structureChanged = false
  for (const id of existing) {
    if (next.has(id)) continue
    db.prepare('DELETE FROM symbols WHERE id = ?').run(id)
    structureChanged = true
  }
  db.prepare('DELETE FROM raw_calls WHERE file = ?').run(meta.file)
  db.prepare('DELETE FROM imports WHERE file = ?').run(meta.file)
  db.prepare('DELETE FROM heritage WHERE file = ?').run(meta.file)
  db.prepare('DELETE FROM nouns WHERE file = ?').run(meta.file)
  db.prepare(
    'INSERT OR REPLACE INTO files (path, hash, language, mtime_ms, size, parse_ok, error, indexed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  ).run(meta.file, meta.hash, meta.language, meta.mtimeMs, meta.size, facts.errors.length === 0 ? 1 : 0, facts.errors.join('; ') || null, Date.now())

  const upsertSymbol = db.prepare(`
    INSERT INTO symbols (id, file, name, kind, start_line, start_col, end_line, end_col, detail, parent_id, package)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)
    ON CONFLICT(id) DO UPDATE SET
      file = excluded.file,
      name = excluded.name,
      kind = excluded.kind,
      start_line = excluded.start_line,
      start_col = excluded.start_col,
      end_line = excluded.end_line,
      end_col = excluded.end_col,
      detail = excluded.detail,
      parent_id = excluded.parent_id,
      package = excluded.package
  `)
  for (const symbol of facts.symbols) {
    if (!existing.has(symbol.id)) structureChanged = true
    upsertSymbol.run(
      symbol.id,
      meta.file,
      symbol.name,
      symbol.kind,
      symbol.range.start.line,
      symbol.range.start.col,
      symbol.range.end.line,
      symbol.range.end.col,
      symbol.detail ?? null,
      symbol.parent ?? null,
    )
  }
  const insertCall = db.prepare(
    'INSERT INTO raw_calls (file, source_id, name, carrier, line, condition) VALUES (?, ?, ?, ?, ?, ?)',
  )
  for (const call of facts.calls) {
    insertCall.run(meta.file, call.scopeId, call.name, call.carrier, call.line, call.condition)
  }
  const insertImport = db.prepare('INSERT OR IGNORE INTO imports (file, local, source) VALUES (?, ?, ?)')
  for (const item of facts.imports) insertImport.run(meta.file, item.local, item.source)
  const insertHeritage = db.prepare('INSERT INTO heritage (file, source_id, name, kind, line) VALUES (?, ?, ?, ?, ?)')
  for (const item of facts.heritage) insertHeritage.run(meta.file, item.sourceId, item.name, item.kind, item.line)
  const insertNoun = db.prepare('INSERT OR REPLACE INTO nouns (file, noun, count) VALUES (?, ?, ?)')
  for (const item of facts.nouns ?? []) insertNoun.run(meta.file, item.noun, item.count)
  if (meta.treeBlob === null) db.prepare('DELETE FROM trees WHERE file = ?').run(meta.file)
  else if (meta.treeBlob !== undefined) {
    db.prepare('INSERT OR REPLACE INTO trees (file, format, data) VALUES (?, ?, ?)').run(meta.file, meta.treeFormat ?? 1, meta.treeBlob)
  }
  return structureChanged
}

/**
 * Delete every row belonging to one file without opening a transaction.
 *
 * Callers that already hold a transaction must use this so the deletes join
 * the caller's transaction instead of starting a nested one.
 * @param {DatabaseSync} db Open database.
 * @param {string} file Workspace-relative path.
 * @returns {void}
 */
export function removeFileRows(db, file) {
  db.prepare('DELETE FROM files WHERE path = ?').run(file)
  db.prepare('DELETE FROM symbols WHERE file = ?').run(file)
  db.prepare('DELETE FROM raw_calls WHERE file = ?').run(file)
  db.prepare('DELETE FROM imports WHERE file = ?').run(file)
  db.prepare('DELETE FROM heritage WHERE file = ?').run(file)
  db.prepare('DELETE FROM trees WHERE file = ?').run(file)
  db.prepare('DELETE FROM nouns WHERE file = ?').run(file)
}

/**
 * Remove every row belonging to a deleted file.
 * @param {DatabaseSync} db Open database.
 * @param {string} file Workspace-relative path.
 * @returns {void}
 */
export function removeFile(db, file) {
  db.exec('BEGIN IMMEDIATE')
  try {
    removeFileRows(db, file)
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

/**
 * Load every indexed symbol as a code-map symbol object.
 * @param {DatabaseSync} db Open database.
 * @param {{file?: string}} [filter] Optional file filter.
 * @returns {object[]} Symbols.
 */
export function loadSymbols(db, filter = {}) {
  const rows = filter.file === undefined
    ? db.prepare('SELECT * FROM symbols WHERE package IS NULL').all()
    : db.prepare('SELECT * FROM symbols WHERE package IS NULL AND file = ?').all(filter.file)
  return rows.map(toSymbol)
}

/**
 * Convert one stored row to a code-map symbol.
 * @param {Record<string, unknown>} row Stored symbol row.
 * @returns {object} Symbol.
 */
export function toSymbol(row) {
  const symbol = {
    id: String(row.id),
    name: String(row.name),
    kind: String(row.kind),
    file: row.file === null ? undefined : String(row.file),
    range: {
      start: { line: Number(row.start_line), col: Number(row.start_col) },
      end: { line: Number(row.end_line), col: Number(row.end_col) },
    },
  }
  if (row.detail !== null) symbol.detail = String(row.detail)
  if (row.parent_id !== null) symbol.parent = String(row.parent_id)
  if (row.package !== null) symbol.package = String(row.package)
  return symbol
}

/**
 * Read the raw call sites and import/heritage facts needed for resolution.
 * @param {DatabaseSync} db Open database.
 * @param {{files?: readonly string[]}} [options] Optional source-file filter.
 * @returns {{calls: object[], imports: object[], heritage: object[], files: string[]}} Resolution inputs.
 */
export function loadResolutionInputs(db, options = {}) {
  const files = options.files
  if (files !== undefined && files.length === 0) return { calls: [], imports: [], heritage: [], files: [] }
  const filter = files === undefined ? '' : ` WHERE file IN (${files.map(() => '?').join(', ')})`
  const bind = files === undefined ? [] : [...files]
  const calls = db.prepare(`SELECT id, file, source_id, name, carrier, line, condition FROM raw_calls${filter}`).all(...bind)
  const imports = db.prepare(`SELECT file, local, source FROM imports${filter}`).all(...bind)
  const heritage = db.prepare(`SELECT file, source_id, name, kind, line FROM heritage${filter}`).all(...bind)
  const rows = db.prepare('SELECT path FROM files').all()
  return { calls, imports, heritage, files: rows.map(row => String(row.path)) }
}

/**
 * Replace the resolved edge table with one resolution pass.
 * @param {DatabaseSync} db Open database.
 * @param {{edges: object[], externalSymbols: object[]}} resolved Resolution output.
 * @returns {void}
 */
export function replaceCalls(db, resolved) {
  db.exec('BEGIN IMMEDIATE')
  try {
    db.prepare('DELETE FROM calls').run()
    db.prepare('DELETE FROM symbols WHERE package IS NOT NULL').run()
    insertResolved(db, resolved)
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

/**
 * Replace the resolved edges of specific files, keeping other files' edges.
 * @param {DatabaseSync} db Open database.
 * @param {readonly string[]} files Workspace-relative paths.
 * @param {{edges: object[], externalSymbols: object[]}} resolved Resolution output.
 * @returns {void}
 */
export function replaceCallsForFiles(db, files, resolved) {
  if (files.length === 0) return
  db.exec('BEGIN IMMEDIATE')
  try {
    const del = db.prepare('DELETE FROM calls WHERE file = ?')
    for (const file of files) del.run(file)
    insertResolved(db, resolved)
    db.exec('COMMIT')
  } catch (error) {
    db.exec('ROLLBACK')
    throw error
  }
}

/**
 * Insert resolved edges and external symbols.
 * @param {DatabaseSync} db Open database.
 * @param {{edges: object[], externalSymbols: object[]}} resolved Resolution output.
 * @returns {void}
 */
function insertResolved(db, resolved) {
  // External symbols must exist before edges reference them: `calls.target_id`
  // has a foreign key to `symbols(id)`. The upsert keeps the row identity, so
  // an incremental pass does not cascade-delete edges other files already have
  // into the same package symbol.
  const insertExternal = db.prepare(`
    INSERT INTO symbols (id, file, name, kind, start_line, start_col, end_line, end_col, detail, parent_id, package)
    VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name,
      kind = excluded.kind,
      start_line = excluded.start_line,
      start_col = excluded.start_col,
      end_line = excluded.end_line,
      end_col = excluded.end_col,
      detail = excluded.detail,
      parent_id = NULL,
      package = excluded.package
  `)
  for (const symbol of resolved.externalSymbols) {
    insertExternal.run(
      symbol.id,
      symbol.name,
      symbol.kind,
      symbol.range.start.line,
      symbol.range.start.col,
      symbol.range.end.line,
      symbol.range.end.col,
      symbol.detail ?? null,
      symbol.package,
    )
  }
  const insertEdge = db.prepare(
    'INSERT OR REPLACE INTO calls (id, file, source_id, target_id, kind, line, condition) VALUES (?, ?, ?, ?, ?, ?, ?)',
  )
  for (const edge of resolved.edges) {
    insertEdge.run(edge.id, edge.file, edge.sourceId, edge.targetId, edge.kind, edge.line ?? 0, edge.condition ?? null)
  }
}

/**
 * Query symbols declared in one file.
 * @param {DatabaseSync} db Open database.
 * @param {string} file Workspace-relative path.
 * @returns {object[]} Symbols in declaration order.
 */
export function symbolsInFile(db, file) {
  return db.prepare('SELECT * FROM symbols WHERE file = ? AND package IS NULL ORDER BY start_line, start_col').all(file).map(toSymbol)
}

/**
 * Query symbols by exact name, optionally scoped to a file.
 * @param {DatabaseSync} db Open database.
 * @param {string} name Symbol name.
 * @param {{file?: string, limit?: number}} [options] Query options.
 * @returns {object[]} Matching symbols.
 */
export function symbolsByName(db, name, options = {}) {
  const limit = options.limit ?? 50
  const rows = options.file === undefined
    ? db.prepare('SELECT * FROM symbols WHERE package IS NULL AND LOWER(name) = LOWER(?) LIMIT ?').all(name, limit)
    : db.prepare('SELECT * FROM symbols WHERE package IS NULL AND file = ? AND LOWER(name) = LOWER(?) LIMIT ?').all(options.file, name, limit)
  return rows.map(toSymbol)
}

/**
 * Query symbols whose name contains a substring.
 * @param {DatabaseSync} db Open database.
 * @param {string} text Substring to match.
 * @param {{file?: string, limit?: number}} [options] Query options.
 * @returns {object[]} Matching symbols.
 */
export function symbolsByNamePart(db, text, options = {}) {
  const limit = options.limit ?? 50
  const like = `%${text.toLowerCase()}%`
  const rows = options.file === undefined
    ? db.prepare('SELECT * FROM symbols WHERE package IS NULL AND LOWER(name) LIKE ? LIMIT ?').all(like, limit)
    : db.prepare('SELECT * FROM symbols WHERE package IS NULL AND file = ? AND LOWER(name) LIKE ? LIMIT ?').all(options.file, like, limit)
  return rows.map(toSymbol)
}

/**
 * Resolve an optional carrier name to class/interface ids.
 * @param {DatabaseSync} db Open database.
 * @param {string} carrier Carrier name or `top`.
 * @param {string} [file] Restrict to one file.
 * @returns {Array<string | null> | null} Carrier ids, `[null]` for top, or null when unresolvable.
 */
export function carrierIds(db, carrier, file) {
  if (carrier === 'top') return [null]
  const rows = file === undefined
    ? db.prepare("SELECT id FROM symbols WHERE package IS NULL AND LOWER(name) = LOWER(?) AND kind IN ('class','interface')").all(carrier)
    : db.prepare("SELECT id FROM symbols WHERE package IS NULL AND file = ? AND LOWER(name) = LOWER(?) AND kind IN ('class','interface')").all(file, carrier)
  if (rows.length === 0) return null
  return rows.map(row => String(row.id))
}

/**
 * Read outgoing edges with their target symbols.
 * @param {DatabaseSync} db Open database.
 * @param {string} sourceId Source symbol id.
 * @param {{kinds?: readonly string[], includeExternal?: boolean}} [options] Filters.
 * @returns {{edge: object, symbol: object}[]} Adjacent edges.
 */
export function outgoingEdges(db, sourceId, options = {}) {
  const rows = db.prepare('SELECT * FROM calls WHERE source_id = ? ORDER BY line, id').all(sourceId)
  const out = []
  for (const row of rows) {
    const edge = toEdge(row)
    if (options.kinds !== undefined && options.kinds.length > 0 && !options.kinds.includes(edge.kind)) continue
    const target = db.prepare('SELECT * FROM symbols WHERE id = ?').get(edge.targetId)
    if (target === undefined) continue
    const symbol = toSymbol(target)
    if (options.includeExternal === false && symbol.package !== undefined) continue
    out.push({ edge, symbol })
  }
  return out
}

/**
 * Read incoming edges with their source symbols.
 * @param {DatabaseSync} db Open database.
 * @param {string} targetId Target symbol id.
 * @param {{kinds?: readonly string[]}} [options] Filters.
 * @returns {{edge: object, symbol: object}[]} Adjacent edges.
 */
export function incomingEdges(db, targetId, options = {}) {
  const rows = db.prepare('SELECT * FROM calls WHERE target_id = ? ORDER BY line, id').all(targetId)
  const out = []
  for (const row of rows) {
    const edge = toEdge(row)
    if (options.kinds !== undefined && options.kinds.length > 0 && !options.kinds.includes(edge.kind)) continue
    const source = db.prepare('SELECT * FROM symbols WHERE id = ?').get(edge.sourceId)
    if (source === undefined) continue
    out.push({ edge, symbol: toSymbol(source) })
  }
  return out
}

/**
 * Read outgoing edges without joining target symbols, for traversal.
 * @param {DatabaseSync} db Open database.
 * @param {string} sourceId Source symbol id.
 * @returns {object[]} Edges.
 */
export function outgoingEdgeRows(db, sourceId) {
  return db.prepare('SELECT * FROM calls WHERE source_id = ? ORDER BY line, id').all(sourceId).map(toEdge)
}

/** @param {Record<string, unknown>} row Stored edge row. */
export function toEdge(row) {
  const edge = {
    id: String(row.id),
    sourceId: String(row.source_id),
    targetId: String(row.target_id),
    kind: String(row.kind),
    line: Number(row.line),
  }
  if (row.condition !== null) edge.condition = String(row.condition)
  return edge
}

/**
 * Read the stat summary for one file.
 * @param {DatabaseSync} db Open database.
 * @param {string} file Workspace-relative path.
 * @returns {{hash: string, mtimeMs: number, size: number, parseOk: boolean, error: string | null} | undefined} File row.
 */
export function fileStatus(db, file) {
  const row = db.prepare('SELECT hash, mtime_ms, size, parse_ok, error FROM files WHERE path = ?').get(file)
  if (row === undefined) return undefined
  return {
    hash: String(row.hash),
    mtimeMs: Number(row.mtime_ms),
    size: Number(row.size),
    parseOk: Number(row.parse_ok) === 1,
    error: row.error === null ? null : String(row.error),
  }
}

/**
 * Count indexed files, symbols, and edges.
 * @param {DatabaseSync} db Open database.
 * @returns {{files: number, symbols: number, edges: number, external: number}} Counts.
 */
export function counts(db) {
  const files = db.prepare('SELECT COUNT(*) AS n FROM files').get()
  const symbols = db.prepare('SELECT COUNT(*) AS n FROM symbols WHERE package IS NULL').get()
  const edges = db.prepare('SELECT COUNT(*) AS n FROM calls').get()
  const external = db.prepare('SELECT COUNT(*) AS n FROM symbols WHERE package IS NOT NULL').get()
  return {
    files: Number(files.n),
    symbols: Number(symbols.n),
    edges: Number(edges.n),
    external: Number(external.n),
  }
}

/**
 * Build the default database path for a workspace.
 * @param {string} stateRoot Directory that owns index databases.
 * @param {string} workspaceRoot Absolute workspace directory.
 * @returns {string} Absolute database path.
 */
export function defaultDbPath(stateRoot, workspaceRoot) {
  // 128-bit digest of the normalized path; a 32-bit hash would let distinct
  // workspaces collide and share one index.
  const slashed = workspaceRoot.replace(/\\/g, '/').replace(/\/+$/, '')
  // Only Windows paths are case-insensitive; lowercasing POSIX paths would
  // make distinct case-sensitive workspaces share one database.
  const normalized = process.platform === 'win32' ? slashed.toLowerCase() : slashed
  const hash = createHash('md5').update(normalized).digest('hex')
  return join(stateRoot, `workspace-${hash}.db`)
}
