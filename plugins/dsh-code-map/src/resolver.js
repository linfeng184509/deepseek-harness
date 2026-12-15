/**
 * Cross-file edge resolution.
 *
 * Extraction records raw call sites, import bindings, and heritage names for
 * every file. This module turns those facts into concrete edges once the whole
 * workspace picture is available, using the original code map's resolution
 * order: same file, carrier narrowing, import scope, then a unique global
 * candidate. Ambiguous names produce no edge rather than a guessed one.
 */

import { createHash } from 'node:crypto'
import { readFileSync, statSync } from 'node:fs'
import { posix } from 'node:path'

/** Placeholder package kept for API compatibility with the original model. */
export const GLOBAL_PACKAGE = '<global>'

const RESOLVE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.py', '.go', '.rs', '.java']

/**
 * Strip `//` and block comments so tsconfig JSON parses leniently.
 * @param {string} text Raw file text.
 * @returns {string} Comment-free text.
 */
function stripJsonComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:"'\\])\/\/.*$/gm, '$1')
}

/** @type {Map<string, {mtimeMs: number, value: object | undefined}>} */
const tsconfigCache = new Map()

/**
 * Load one tsconfig.json into relative `{dir, baseUrl, paths}`, cached by mtime.
 * @param {string} tsconfigPath Absolute tsconfig path.
 * @param {string} workspaceRoot Absolute workspace root.
 * @returns {{dir: string, baseUrl: string, paths: Record<string, string[]>} | undefined} Parsed config.
 */
function loadTsconfig(tsconfigPath, workspaceRoot) {
  const cached = tsconfigCache.get(tsconfigPath)
  let mtimeMs = 0
  try {
    mtimeMs = statSync(tsconfigPath).mtimeMs
  } catch {
    return undefined
  }
  if (cached !== undefined && cached.mtimeMs === mtimeMs) return cached.value
  let value
  try {
    const parsed = JSON.parse(stripJsonComments(readFileSync(tsconfigPath, 'utf8')))
    const options = parsed.compilerOptions ?? {}
    const dir = posix.dirname(tsconfigPath.replaceAll('\\', '/'))
    const root = workspaceRoot.replaceAll('\\', '/').replace(/\/$/, '')
    const relBase = path => {
      const absolute = path.startsWith('/') || /^[A-Za-z]:/.test(path) ? path : `${dir}/${path}`
      const normalized = posix.normalize(absolute)
      return normalized.startsWith(`${root}/`) ? normalized.slice(root.length + 1) : normalized
    }
    const baseUrl = typeof options.baseUrl === 'string' ? relBase(options.baseUrl) : '.'
    const paths = {}
    for (const [pattern, targets] of Object.entries(options.paths ?? {})) {
      if (!Array.isArray(targets)) continue
      paths[pattern] = targets.map(target => posix.normalize(posix.join(baseUrl, target.replace(/\*$/, ''))))
    }
    value = { dir, baseUrl, paths }
  } catch {
    value = undefined
  }
  tsconfigCache.set(tsconfigPath, { mtimeMs, value })
  return value
}

/**
 * Find the nearest tsconfig.json from one file's directory up to the root.
 * @param {string} fromFile Workspace-relative importing file.
 * @param {string} workspaceRoot Absolute workspace root.
 * @returns {string | undefined} Absolute tsconfig path.
 */
function findTsconfig(fromFile, workspaceRoot) {
  const root = workspaceRoot.replaceAll('\\', '/').replace(/\/$/, '')
  let directory = posix.dirname(fromFile)
  for (;;) {
    const candidate = directory === '.' ? `${root}/tsconfig.json` : `${root}/${directory}/tsconfig.json`
    try {
      statSync(candidate)
      return candidate
    } catch {
      // Continue upward.
    }
    if (directory === '.' || directory === '') return undefined
    const parent = posix.dirname(directory)
    if (parent === directory) return undefined
    directory = parent
  }
}

/**
 * Build the alias list for one importing file from its nearest tsconfig.
 * @param {string} fromFile Workspace-relative importing file.
 * @param {string} workspaceRoot Absolute workspace root.
 * @returns {{prefix: string, targets: string[]}[]} Alias patterns.
 */
function tsconfigAliases(fromFile, workspaceRoot) {
  const tsconfigPath = findTsconfig(fromFile, workspaceRoot)
  if (tsconfigPath === undefined) return []
  const config = loadTsconfig(tsconfigPath, workspaceRoot)
  if (config === undefined) return []
  return Object.entries(config.paths)
    .filter(([pattern]) => pattern.endsWith('*'))
    .map(([pattern, targets]) => ({ prefix: pattern.slice(0, -1), targets }))
}

/**
 * Stable id for an external symbol.
 * @param {string} pkg External package name or `<global>`.
 * @param {string} name Callee name.
 * @returns {string} Symbol id.
 */
function externalId(pkg, name) {
  const hash = createHash('md5').update(`external|${pkg}|${name}`).digest('hex').slice(0, 16)
  return `sym_${hash}`
}

/** @param {string} source Import specifier. */
function isLocalSource(source) {
  return source.startsWith('./') || source.startsWith('../') || source === '.' || source === '..'
}

/**
 * Expand one import source into candidate workspace-relative paths.
 * @param {string} fromFile Importing file.
 * @param {string} source Import specifier.
 * @param {{prefix: string, targets: string[]}[]} [aliases] tsconfig path aliases.
 * @returns {string[]} Candidate paths, most specific first.
 */
function importCandidates(fromFile, source, aliases = []) {
  const alias = aliases.find(entry => source.startsWith(entry.prefix))
  if (alias !== undefined) {
    const remainder = source.slice(alias.prefix.length)
    const candidates = new Set()
    for (const target of alias.targets) {
      const joined = posix.normalize(posix.join(target, remainder))
      candidates.add(joined)
      for (const extension of RESOLVE_EXTENSIONS) candidates.add(`${joined}${extension}`)
      for (const extension of RESOLVE_EXTENSIONS) candidates.add(`${joined}/index${extension}`)
    }
    return [...candidates]
  }
  let base
  if (isLocalSource(source)) {
    base = posix.normalize(posix.join(posix.dirname(fromFile), source))
  } else if (source.startsWith('@/')) {
    base = posix.normalize(source.slice(2))
  } else if (source.startsWith('.')) {
    // Python relative imports (`.mod`, `..pkg.mod`): leading dots separate the
    // package prefix, so map them onto the importing file's directory.
    const dots = source.match(/^\.+/)?.[0].length ?? 1
    const rest = source.slice(dots).replace(/\./g, '/')
    const parent = posix.dirname(fromFile)
    base = posix.normalize(posix.join(parent, '../'.repeat(dots - 1), rest))
  } else {
    return []
  }
  const out = new Set([base])
  for (const extension of RESOLVE_EXTENSIONS) out.add(`${base}${extension}`)
  for (const extension of RESOLVE_EXTENSIONS) out.add(`${base}/index${extension}`)
  return [...out]
}

/**
 * Resolve imports into indexed files.
 * @param {string} fromFile Importing file.
 * @param {string} source Import specifier.
 * @param {Set<string>} indexed Set of indexed workspace-relative paths.
 * @param {{prefix: string, targets: string[]}[]} [aliases] tsconfig path aliases.
 * @returns {string[]} Indexed target files.
 */
function resolveImportFiles(fromFile, source, indexed, aliases = []) {
  const out = []
  for (const candidate of importCandidates(fromFile, source, aliases)) {
    if (indexed.has(candidate)) out.push(candidate)
  }
  return out
}

/**
 * Resolve all raw facts into calls, heritage edges, and external symbols.
 * @param {object} input Resolution input.
 * @param {object[]} input.symbols Internal symbols.
 * @param {object[]} input.rawCalls Raw call rows.
 * @param {object[]} input.imports Import rows.
 * @param {object[]} input.heritage Heritage rows.
 * @param {string[]} input.files Indexed file paths.
 * @returns {{edges: object[], externalSymbols: object[], ambiguities: object[]}} Resolution output.
 */
export function resolveAll(input) {
  const { symbols, imports, files } = input
  const onlyFiles = input.onlyFiles === undefined ? undefined : new Set(input.onlyFiles)
  const rawCalls = onlyFiles === undefined ? input.rawCalls : input.rawCalls.filter(call => onlyFiles.has(call.file))
  const heritage = onlyFiles === undefined ? input.heritage : input.heritage.filter(item => onlyFiles.has(item.file))
  const indexed = new Set(files)
  const workspaceRoot = input.workspaceRoot ?? ''
  /** @type {Map<string, {prefix: string, targets: string[]}[]>} */
  const aliasCache = new Map()
  const aliasesFor = file => {
    let aliases = aliasCache.get(file)
    if (aliases === undefined) {
      aliases = workspaceRoot === '' ? [] : tsconfigAliases(file, workspaceRoot)
      aliasCache.set(file, aliases)
    }
    return aliases
  }
  const byId = new Map(symbols.map(symbol => [symbol.id, symbol]))
  const byFile = new Map()
  const byName = new Map()
  for (const symbol of symbols) {
    if (symbol.file === undefined) continue
    let fileMap = byFile.get(symbol.file)
    if (fileMap === undefined) {
      fileMap = new Map()
      byFile.set(symbol.file, fileMap)
    }
    const key = symbol.name.toLowerCase()
    const list = fileMap.get(key)
    if (list === undefined) fileMap.set(key, [symbol])
    else list.push(symbol)
    const globalList = byName.get(key)
    if (globalList === undefined) byName.set(key, [symbol])
    else globalList.push(symbol)
  }

  const importsByFile = new Map()
  for (const item of imports) {
    let map = importsByFile.get(item.file)
    if (map === undefined) {
      map = new Map()
      importsByFile.set(item.file, map)
    }
    const list = map.get(item.local.toLowerCase())
    if (list === undefined) map.set(item.local.toLowerCase(), [item.source])
    else list.push(item.source)
  }

  const edges = new Map()
  const externalSymbols = new Map()
  const ambiguities = []
  const unresolved = []
  const carrierNameCache = new Map()

  const typeIdsNamed = (name, file) => {
    const key = `${file ?? ''}|${name.toLowerCase()}`
    const cached = carrierNameCache.get(key)
    if (cached !== undefined) return cached
    const target = byName.get(name.toLowerCase()) ?? []
    const ids = new Set(target.filter(symbol => (symbol.kind === 'class' || symbol.kind === 'interface') && (file === undefined || symbol.file === file)).map(symbol => symbol.id))
    carrierNameCache.set(key, ids)
    return ids
  }

  const narrowByCarrier = (candidates, carrier, file, sourceSymbol) => {
    if (candidates.length <= 1 || carrier === null) return candidates
    if (carrier === 'this' || carrier === 'super' || carrier === 'self') {
      const parent = sourceSymbol?.parent
      return parent === undefined ? candidates : candidates.filter(symbol => symbol.parent === parent)
    }
    const carrierIds = typeIdsNamed(carrier, file)
    const importedCarrierIds = new Set()
    for (const source of importsByFile.get(file)?.get(carrier.toLowerCase()) ?? []) {
      for (const targetFile of resolveImportFiles(file, source, indexed, aliasesFor(file))) {
        for (const id of typeIdsNamed(carrier, targetFile)) importedCarrierIds.add(id)
      }
    }
    const ids = new Set([...carrierIds, ...importedCarrierIds])
    if (ids.size === 0) return candidates
    return candidates.filter(symbol => symbol.parent !== undefined && ids.has(symbol.parent))
  }

  const resolveName = (name, file) => {
    const lower = name.toLowerCase()
    const local = byFile.get(file)?.get(lower) ?? []
    const fromImports = []
    const sources = importsByFile.get(file)?.get(lower) ?? []
    for (const source of sources) {
      for (const targetFile of resolveImportFiles(file, source, indexed, aliasesFor(file))) {
        for (const symbol of byFile.get(targetFile)?.get(lower) ?? []) fromImports.push(symbol)
      }
    }
    const merged = [...local]
    const seen = new Set(merged.map(symbol => symbol.id))
    for (const symbol of fromImports) {
      if (seen.has(symbol.id)) continue
      seen.add(symbol.id)
      merged.push(symbol)
    }
    if (merged.length > 0) return { candidates: merged, ambiguous: false }

    const global = (byName.get(lower) ?? []).filter(symbol => symbol.file !== file)
    if (global.length === 1) return { candidates: global, ambiguous: false }
    if (global.length > 1) return { candidates: [], ambiguous: true }
    return { candidates: [], ambiguous: false }
  }

  const addEdge = (file, sourceId, targetId, kind, line, condition) => {
    // Keep one edge per call site so distinct branch conditions and lines
    // survive; repeated extraction of the same site replaces its own row.
    const id = `${sourceId}>${targetId}#${kind}:${line}`
    const existing = edges.get(id)
    if (existing !== undefined) {
      // Later edge kinds win for the same endpoints, matching the original
      // insertion order (calls, then heritage).
      existing.kind = kind
      existing.line = line
      existing.condition = condition ?? null
      return
    }
    edges.set(id, { id, file, sourceId, targetId, kind, line, condition: condition ?? null })
  }

  for (const call of rawCalls) {
    const source = byId.get(call.source_id)
    if (source === undefined) continue
    const resolved = resolveName(call.name, call.file)
    let candidates = narrowByCarrier(resolved.candidates, call.carrier, call.file, source)
    // A bare call inside a class prefers a same-class member when one exists,
    // matching the reference's caller-parent narrowing.
    if (call.carrier === null && source.parent !== undefined && candidates.length > 1) {
      const sameClass = candidates.filter(symbol => symbol.parent === source.parent)
      if (sameClass.length > 0) candidates = sameClass
    }
    if (resolved.ambiguous && candidates.length === 0) {
      ambiguities.push({ file: call.file, name: call.name, line: call.line })
      unresolved.push({ file: call.file, name: call.name, line: call.line, reason: 'ambiguous' })
      continue
    }
    candidates = candidates.filter(symbol => symbol.id !== call.source_id)
    const callKind = call.instantiates === true ? 'instantiates' : 'calls'
    if (candidates.length > 0) {
      for (const candidate of candidates) {
        addEdge(call.file, call.source_id, candidate.id, callKind, call.line, call.condition)
      }
      continue
    }

    if (call.carrier === 'this' || call.carrier === 'super') {
      unresolved.push({ file: call.file, name: call.name, line: call.line, reason: 'receiver' })
      continue
    }
    const imported = call.carrier === null
      ? undefined
      : importsByFile.get(call.file)?.get(call.carrier.toLowerCase())?.[0]
    // A local import that resolved to nothing stays internal; a named package
    // import becomes a package external edge; a bare unresolved call is
    // attributed to `<global>`, matching the reference's external attribution.
    let packageName
    if (imported !== undefined && isLocalSource(imported)) {
      unresolved.push({ file: call.file, name: call.name, line: call.line, reason: 'local-import' })
      continue
    }
    if (imported !== undefined) {
      packageName = imported
      // Without a recognized manifest there is nothing to check declarations
      // against, so keep the edge (reference keeps all when no resolver).
      if (input.packageResolver !== undefined && input.packageResolver.hasManifest && !input.packageResolver.declared(packageName)) {
        unresolved.push({ file: call.file, name: call.name, line: call.line, reason: 'undeclared-package' })
        continue
      }
    } else {
      packageName = GLOBAL_PACKAGE
    }
    const version = packageName === GLOBAL_PACKAGE ? undefined : input.packageResolver?.version(packageName)
    const symbolId = externalId(packageName, call.name)
    if (!externalSymbols.has(symbolId)) {
      externalSymbols.set(symbolId, {
        id: symbolId,
        name: call.name,
        kind: 'function',
        range: {
          start: { line: Math.max(0, call.line - 1), col: 0 },
          end: { line: Math.max(0, call.line - 1), col: 0 },
        },
        detail: version === undefined ? packageName : `${packageName}@${version}`,
        package: packageName,
      })
    }
    addEdge(call.file, call.source_id, symbolId, callKind, call.line, call.condition)
  }

  for (const item of heritage) {
    const resolved = resolveName(item.name, item.file)
    if (resolved.ambiguous) {
      ambiguities.push({ file: item.file, name: item.name, line: item.line })
      unresolved.push({ file: item.file, name: item.name, line: item.line, reason: 'ambiguous' })
      continue
    }
    let candidates = resolved.candidates
    if (candidates.length > 1) {
      candidates = candidates.filter(symbol => symbol.kind === 'class' || symbol.kind === 'interface')
    }
    // Emit an edge to every resolved base, as the reference does; a base name
    // shared by several types links to all of them.
    for (const candidate of candidates) {
      addEdge(item.file, item.source_id, candidate.id, item.kind, item.line, null)
    }
  }

  return { edges: [...edges.values()], externalSymbols: [...externalSymbols.values()], ambiguities, unresolved }
}
