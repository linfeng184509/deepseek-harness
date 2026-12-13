/**
 * Domain and layer classification over the indexed file and call graph.
 *
 * A deterministic port of the reference heuristic: classify each file into a
 * layer (system / business / unclassified) and a domain using the original
 * keyword tables, promote unclassified files by unique neighbour domains, then
 * expose per-domain files, symbols, entry points, dependencies, submodules,
 * and a layer map. No language model participates.
 */

const SOURCE_ROOTS = ['src', 'lib', 'app']
const MIN_DERIVED_DOMAIN_FILES = 5
const MAX_ENTRY_POINTS = 5
const MAX_INDEX_SYMBOLS = 60
const SYSTEM_DOMAIN = 'common'
const BUSINESS_ROOTS = ['business', 'domains', 'domain']
const SYSTEM_DIR_NAMES = new Set([
  'system',
  'infra',
  'infrastructure',
  'common',
  'shared',
  'lib',
  'libs',
  'util',
  'utils',
  'middleware',
  'db',
  'database',
  'config',
  'configs',
  'framework',
  'core',
  'platform',
  'foundation',
  'base',
])
const SUBMODULE_NAMES = [
  'api',
  'controller',
  'router',
  'service',
  'use-case',
  'usecase',
  'repository',
  'repo',
  'model',
  'entity',
  'dao',
  'event',
  'dto',
]

/**
 * Normalize one path segment the way the original classifier does.
 * @param {string} value Raw segment.
 * @returns {string} Normalized segment.
 */
function normalizeSegment(value) {
  return value.normalize('NFKC').toLowerCase()
}

/**
 * Whether a segment matches a keyword directly or as a `_-.` token.
 * @param {string} segment Raw segment.
 * @param {readonly string[] | Set<string>} keywords Keyword table.
 * @returns {boolean} Match.
 */
function matchesKeyword(segment, keywords) {
  const has = keyword => (keywords instanceof Set ? keywords.has(keyword) : keywords.includes(keyword))
  const normalized = normalizeSegment(segment)
  if (has(normalized)) return true
  for (const token of normalized.split(/[_.\-]+/)) {
    if (token !== '' && has(token)) return true
  }
  return false
}

/**
 * Infer the submodule tag for one path, scanning segments deepest first.
 * @param {string[]} segments Path segments.
 * @returns {string} Submodule name or `core`.
 */
function inferSubmodule(segments) {
  for (let index = segments.length - 1; index >= 0; index--) {
    const segment = normalizeSegment(segments[index])
    for (const keyword of SUBMODULE_NAMES) {
      if (segment === keyword || segment.includes(keyword)) return keyword
    }
  }
  return 'core'
}

/**
 * Classify one workspace-relative source path.
 * @param {string} file Workspace-relative POSIX path.
 * @param {Map<string, number>} dirFileCounts Files per `source/<candidate>` directory.
 * @param {object} [overrides] Optional `{system: string[], domains: Record<string, string[]>}`.
 * @returns {{layer: 'system'|'business'|'unclassified', domain: string, submodule: string, authoritative: boolean}} Classification.
 */
export function classifyFile(file, dirFileCounts = new Map(), overrides = undefined) {
  const segments = file.split('/')
  const normalized = segments.map(normalizeSegment)
  if (overrides !== undefined) {
    const inDir = (dir, target) => target === dir || target.startsWith(`${dir.replace(/\/$/, '')}/`)
    const matchedDomain = Object.entries(overrides.domains ?? {}).find(([, dirs]) =>
      dirs.some(dir => inDir(dir, file)))
    if (matchedDomain !== undefined) {
      return { layer: 'business', domain: matchedDomain[0], submodule: inferSubmodule(segments), authoritative: true }
    }
    if ((overrides.system ?? []).some(dir => inDir(dir, file))) {
      return { layer: 'system', domain: SYSTEM_DOMAIN, submodule: inferSubmodule(segments), authoritative: true }
    }
  }
  for (const [index, segment] of normalized.entries()) {
    if (matchesKeyword(segment, BUSINESS_ROOTS) && segments[index + 1] !== undefined) {
      return { layer: 'business', domain: segments[index + 1], submodule: inferSubmodule(segments), authoritative: true }
    }
  }
  const sourceIndex = normalized.findIndex(segment => SOURCE_ROOTS.includes(segment))
  if (sourceIndex >= 0 && segments[sourceIndex + 1] !== undefined) {
    const sourceDir = `${segments.slice(0, sourceIndex + 2).join('/')}`
    if ((dirFileCounts.get(sourceDir) ?? 0) >= MIN_DERIVED_DOMAIN_FILES) {
      return { layer: 'business', domain: segments[sourceIndex + 1], submodule: inferSubmodule(segments), authoritative: false }
    }
  }
  for (const segment of normalized) {
    if (SYSTEM_DIR_NAMES.has(segment)) {
      return { layer: 'system', domain: SYSTEM_DOMAIN, submodule: inferSubmodule(segments), authoritative: false }
    }
  }
  return { layer: 'unclassified', domain: 'unclassified', submodule: inferSubmodule(segments), authoritative: false }
}

/**
 * Promote unclassified files whose only neighbour domain is unique.
 * @param {string[]} files Indexed files.
 * @param {Map<string, object>} classification Classification by file.
 * @param {Map<string, Set<string>>} outEdges Outgoing file edges.
 * @param {Map<string, Set<string>>} inEdges Incoming file edges.
 * @returns {void}
 */
function refineUnclassified(files, classification, outEdges, inEdges) {
  const uniqueNeighborDomain = neighbours => {
    if (neighbours === undefined || neighbours.size === 0) return undefined
    const domains = new Set()
    for (const neighbour of neighbours) {
      const cls = classification.get(neighbour)
      if (cls === undefined || cls.layer === 'unclassified') continue
      domains.add(`${cls.layer}:${cls.domain}`)
    }
    return domains.size === 1 ? [...domains][0] : undefined
  }
  for (const file of files) {
    const cls = classification.get(file)
    if (cls === undefined || cls.layer !== 'unclassified') continue
    const promoted = uniqueNeighborDomain(outEdges.get(file)) ?? uniqueNeighborDomain(inEdges.get(file))
    if (promoted === undefined) continue
    const [layer, domain] = promoted.split(':')
    classification.set(file, { layer, domain, submodule: cls.submodule, authoritative: false })
  }
}

/**
 * Build the domain index from files, symbol counts, and cross-file edges.
 * @param {string[]} files Indexed files.
 * @param {Map<string, number>} symbolCounts Symbols per file.
 * @param {{source: string, target: string}[]} edges Cross-file call edges.
 * @param {object} [overrides] Optional domain overrides.
 * @param {Map<string, {name: string, kind: string, line: number}[]>} [fileSymbols] Symbols per file.
 * @returns {object} Domain index.
 */
export function buildDomainIndex(files, symbolCounts, edges, overrides = undefined, fileSymbols = new Map()) {
  const dirFileCounts = new Map()
  for (const file of files) {
    const segments = file.split('/')
    const normalized = segments.map(normalizeSegment)
    const sourceIndex = normalized.findIndex(segment => SOURCE_ROOTS.includes(segment))
    if (sourceIndex >= 0 && segments[sourceIndex + 1] !== undefined) {
      const sourceDir = segments.slice(0, sourceIndex + 2).join('/')
      dirFileCounts.set(sourceDir, (dirFileCounts.get(sourceDir) ?? 0) + 1)
    }
  }
  const byFile = new Map()
  for (const file of files) byFile.set(file, classifyFile(file, dirFileCounts, overrides))
  const outEdges = new Map()
  const inEdges = new Map()
  for (const edge of edges) {
    if (!outEdges.has(edge.source)) outEdges.set(edge.source, new Set())
    outEdges.get(edge.source).add(edge.target)
    if (!inEdges.has(edge.target)) inEdges.set(edge.target, new Set())
    inEdges.get(edge.target).add(edge.source)
  }
  refineUnclassified(files, byFile, outEdges, inEdges)

  const domains = new Map()
  for (const file of files) {
    const classification = byFile.get(file)
    /* v8 ignore next -- every file is classified above. */
    if (classification === undefined) continue
    const key = `${classification.layer}:${classification.domain}`
    let domain = domains.get(key)
    if (domain === undefined) {
      domain = {
        key,
        layer: classification.layer,
        name: classification.domain,
        files: [],
        symbols: 0,
        symbolList: [],
        submodules: new Map(),
      }
      domains.set(key, domain)
    }
    domain.files.push(file)
    domain.symbols += symbolCounts.get(file) ?? 0
    for (const symbol of fileSymbols.get(file) ?? []) {
      domain.symbolList.push({ name: symbol.name, kind: symbol.kind, file, line: symbol.line })
    }
    domain.submodules.set(classification.submodule, (domain.submodules.get(classification.submodule) ?? 0) + 1)
  }

  const list = []
  for (const domain of domains.values()) {
    const roots = domain.files.filter(file => !inEdges.has(file))
    const pool = roots.length > 0 ? roots : domain.files
    const entryPoints = pool
      .sort((left, right) => {
        const degree = (outEdges.get(right)?.size ?? 0) - (outEdges.get(left)?.size ?? 0)
        return degree !== 0 ? degree : left.localeCompare(right)
      })
      .slice(0, MAX_ENTRY_POINTS)
      .map(file => ({ file }))
    const symbolList = domain.symbolList
      .sort((left, right) => left.file.localeCompare(right.file) || left.line - right.line)
      .slice(0, MAX_INDEX_SYMBOLS)
    list.push({
      key: domain.key,
      layer: domain.layer,
      name: domain.name,
      files: domain.files.sort(),
      filesTotal: domain.files.length,
      symbols: domain.symbols,
      symbolList,
      symbolsListed: symbolList.length,
      entryPoints,
      dependencies: [...new Set(domain.files.flatMap(file =>
        [...(outEdges.get(file) ?? [])]
          .map(target => byFile.get(target))
          .filter(target => target !== undefined)
          .map(target => `${target.layer}:${target.domain}`)
          .filter(key => key !== domain.key)))].sort(),
      submodules: [...domain.submodules.entries()].sort((left, right) => right[1] - left[1]).map(([name, count]) => ({ name, files: count })),
    })
  }
  list.sort((left, right) => right.filesTotal - left.filesTotal || left.name.localeCompare(right.name))
  const coverage = {
    filesTotal: files.length,
    byLayer: {
      system: list.filter(domain => domain.layer === 'system').reduce((total, domain) => total + domain.filesTotal, 0),
      business: list.filter(domain => domain.layer === 'business').reduce((total, domain) => total + domain.filesTotal, 0),
      unclassified: list.filter(domain => domain.layer === 'unclassified').reduce((total, domain) => total + domain.filesTotal, 0),
    },
  }
  return { domains: list, byFile, coverage }
}

/**
 * Build a layer map from a domain index.
 * @param {object} domainIndex Domain index.
 * @param {{domain?: string}} [options] Optional zoom.
 * @returns {object} Layer map.
 */
export function buildLayerMap(domainIndex, options = {}) {
  const layers = domainIndex.domains.map(domain => ({
    key: domain.key,
    name: domain.name,
    layer: domain.layer,
    files: domain.filesTotal,
    symbols: domain.symbols,
    entryPoints: domain.entryPoints.map(entry => entry.file).slice(0, MAX_ENTRY_POINTS),
    dependencies: domain.dependencies,
    submodules: domain.submodules.map(submodule => submodule.name),
    layersAbove: domain.dependencies,
    layersBelow: domainIndex.domains.filter(candidate => candidate.dependencies.includes(domain.key)).map(candidate => candidate.key),
  }))
  const result = {
    builtAt: Date.now(),
    coverage: domainIndex.coverage,
    systemModules: layers.filter(layer => layer.layer === 'system'),
    layers,
  }
  if (options.domain !== undefined) {
    const domain = domainIndex.domains.find(candidate => candidate.name === options.domain || candidate.key === options.domain)
    if (domain !== undefined) {
      const symbols = domain.symbolList.slice(0, 20)
      result.zoom = {
        domain: domain.name,
        symbols,
        symbolsTotal: domain.symbolList.length,
        note: domain.symbolList.length > symbols.length
          ? `Showing ${symbols.length} of ${domain.symbolList.length} symbols; read the listed files for full detail.`
          : undefined,
      }
    }
  }
  return result
}

/**
 * Build one domain's summary.
 * @param {object} domainIndex Domain index.
 * @param {string} name Domain name or `layer:name` key.
 * @returns {object | undefined} Summary.
 */
export function domainSummary(domainIndex, name) {
  const domain = domainIndex.domains.find(candidate => candidate.key === name || candidate.name === name)
  if (domain === undefined) return undefined
  const files = domain.files.slice(0, 100)
  const symbols = domain.symbolList.slice(0, 20)
  const notes = []
  if (domain.files.length > files.length) notes.push(`Showing ${files.length} of ${domain.filesTotal} files.`)
  if (domain.symbolList.length > symbols.length) notes.push(`and ${symbols.length} of ${domain.symbolList.length} symbols.`)
  return {
    domain: domain.name,
    layer: domain.layer,
    files,
    filesTotal: domain.filesTotal,
    symbols,
    symbolsTotal: domain.symbolList.length,
    entryPoints: domain.entryPoints,
    dependencies: domain.dependencies,
    submodules: domain.submodules,
    note: notes.length > 0 ? `${notes.join(' ')} read the listed files for full detail.` : undefined,
  }
}

/**
 * List files by layer and optional domain.
 * @param {object} domainIndex Domain index.
 * @param {'system'|'business'|'unclassified'} layer Layer filter.
 * @param {string} [domain] Domain filter.
 * @returns {object} File listing.
 */
export function listFilesByLayer(domainIndex, layer, domain) {
  const matched = domainIndex.domains.filter(candidate =>
    candidate.layer === layer && (domain === undefined || candidate.name === domain || candidate.key === domain))
  return {
    layer,
    count: matched.reduce((total, candidate) => total + candidate.filesTotal, 0),
    byDomain: matched.map(candidate => ({
      domain: candidate.name,
      files: candidate.files.map(file => ({ path: file, submodule: domainIndex.byFile.get(file)?.submodule ?? 'core' })),
    })),
  }
}
