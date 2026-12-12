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
import { posix } from 'node:path'

/** Placeholder package kept for API compatibility with the original model. */
export const GLOBAL_PACKAGE = '<global>'

const RESOLVE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs', '.py', '.go', '.rs', '.java']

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
 * @returns {string[]} Candidate paths, most specific first.
 */
function importCandidates(fromFile, source) {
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
 * @returns {string[]} Indexed target files.
 */
function resolveImportFiles(fromFile, source, indexed) {
  const out = []
  for (const candidate of importCandidates(fromFile, source)) {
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
      for (const targetFile of resolveImportFiles(file, source, indexed)) {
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
      for (const targetFile of resolveImportFiles(file, source, indexed)) {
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
    const id = `${sourceId}>${targetId}`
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
    if (resolved.ambiguous && candidates.length === 0) {
      ambiguities.push({ file: call.file, name: call.name, line: call.line })
      continue
    }
    candidates = candidates.filter(symbol => symbol.id !== call.source_id)
    if (candidates.length > 0) {
      for (const candidate of candidates) {
        addEdge(call.file, call.source_id, candidate.id, 'calls', call.line, call.condition)
      }
      continue
    }

    if (call.carrier === 'this' || call.carrier === 'super') continue
    const pkg = call.carrier === null
      ? undefined
      : importsByFile.get(call.file)?.get(call.carrier.toLowerCase())?.[0]
    // A bare or local call that resolves to nothing is omitted rather than
    // attributed to `<global>`: attributing it produces misleading external
    // entries for ordinary method calls such as `map.get()`.
    if (pkg === undefined || isLocalSource(pkg)) continue
    const packageName = pkg
    if (input.packageResolver !== undefined && !input.packageResolver.declared(packageName)) continue
    const version = input.packageResolver?.version(packageName)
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
    addEdge(call.file, call.source_id, symbolId, 'calls', call.line, call.condition)
  }

  for (const item of heritage) {
    const resolved = resolveName(item.name, item.file)
    if (resolved.ambiguous) {
      ambiguities.push({ file: item.file, name: item.name, line: item.line })
      continue
    }
    let candidates = resolved.candidates
    if (candidates.length > 1) {
      candidates = candidates.filter(symbol => symbol.kind === 'class' || symbol.kind === 'interface')
    }
    if (candidates.length !== 1) continue
    addEdge(item.file, item.source_id, candidates[0].id, item.kind, item.line, null)
  }

  return { edges: [...edges.values()], externalSymbols: [...externalSymbols.values()], ambiguities }
}
