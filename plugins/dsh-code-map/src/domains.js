/**
 * Domain and layer classification over the indexed file and call graph.
 *
 * This is a deterministic port of the reference heuristic: classify each file
 * into a layer (system / business / unclassified) and a domain, then expose
 * per-domain files, symbols, entry points, dependencies, submodules, and a
 * layer map. No language model participates.
 */

const SYSTEM_SEGMENTS = new Set([
  'shared',
  'common',
  'infra',
  'util',
  'utils',
  'config',
  'middleware',
  'db',
  'database',
  'platform',
  'scripts',
  'test-support',
])

const BUSINESS_ROOTS = new Set(['business', 'domains', 'domain', 'features', 'modules'])
const SOURCE_ROOTS = new Set(['src', 'app', 'lib'])
const MIN_DERIVED_DOMAIN_FILES = 5

/**
 * Classify one workspace-relative source path.
 * @param {string} file Workspace-relative POSIX path.
 * @param {Map<string, number>} domainCounts Count of files per candidate domain.
 * @returns {{layer: 'system'|'business'|'unclassified', domain: string, submodule: string}} Classification.
 */
export function classifyFile(file, domainCounts = new Map(), overrides = undefined) {
  const segments = file.split('/')
  const lower = segments.map(segment => segment.toLowerCase())
  if (overrides !== undefined) {
    const matchedDomain = Object.entries(overrides.domains ?? {}).find(([, dirs]) =>
      dirs.some(dir => file === dir || file.startsWith(`${dir.replace(/\/$/, '')}/`)))
    if (matchedDomain !== undefined) {
      return { layer: 'business', domain: matchedDomain[0], submodule: segments[segments.length - 2] ?? 'core' }
    }
    if ((overrides.system ?? []).some(dir => file === dir || file.startsWith(`${dir.replace(/\/$/, '')}/`))) {
      return { layer: 'system', domain: segments[1] ?? 'system', submodule: segments[2] ?? 'core' }
    }
  }
  if (lower[0] === 'packages' || lower[0] === 'apps') {
    const domain = segments[1] ?? lower[0]
    const submodule = segments[2] ?? 'core'
    const layer = SYSTEM_SEGMENTS.has(domain.toLowerCase()) ? 'system' : 'business'
    return { layer, domain, submodule }
  }
  const businessIndex = lower.findIndex(segment => BUSINESS_ROOTS.has(segment))
  if (businessIndex >= 0 && segments[businessIndex + 1] !== undefined) {
    return { layer: 'business', domain: segments[businessIndex + 1], submodule: segments[businessIndex + 2] ?? 'core' }
  }
  const sourceIndex = lower.findIndex(segment => SOURCE_ROOTS.has(segment))
  if (sourceIndex >= 0 && segments[sourceIndex + 1] !== undefined) {
    const candidate = segments[sourceIndex + 1]
    const count = domainCounts.get(candidate) ?? 0
    if (count >= MIN_DERIVED_DOMAIN_FILES) {
      return { layer: 'business', domain: candidate, submodule: segments[sourceIndex + 2] ?? 'core' }
    }
  }
  const systemIndex = lower.findIndex(segment => SYSTEM_SEGMENTS.has(segment))
  if (systemIndex >= 0) {
    return { layer: 'system', domain: segments[systemIndex], submodule: segments[systemIndex + 1] ?? 'core' }
  }
  return { layer: 'unclassified', domain: 'unclassified', submodule: 'core' }
}

/**
 * Build the domain index from files, symbol counts, and cross-file edges.
 * @param {string[]} files Indexed files.
 * @param {Map<string, number>} symbolCounts Symbols per file.
 * @param {{source: string, target: string}[]} edges Cross-file call edges.
 * @returns {object} Domain index.
 */
export function buildDomainIndex(files, symbolCounts, edges, overrides = undefined) {
  const candidateCounts = new Map()
  for (const file of files) {
    const segments = file.split('/')
    const sourceIndex = segments.findIndex(segment => SOURCE_ROOTS.has(segment.toLowerCase()))
    if (sourceIndex >= 0 && segments[sourceIndex + 1] !== undefined) {
      const candidate = segments[sourceIndex + 1]
      candidateCounts.set(candidate, (candidateCounts.get(candidate) ?? 0) + 1)
    }
  }
  const byFile = new Map()
  const domains = new Map()
  for (const file of files) {
    const classification = classifyFile(file, candidateCounts, overrides)
    byFile.set(file, classification)
    const key = `${classification.layer}:${classification.domain}`
    let domain = domains.get(key)
    if (domain === undefined) {
      domain = {
        key,
        layer: classification.layer,
        name: classification.domain,
        files: [],
        symbols: 0,
        submodules: new Map(),
      }
      domains.set(key, domain)
    }
    domain.files.push(file)
    domain.symbols += symbolCounts.get(file) ?? 0
    const submodule = classification.submodule
    domain.submodules.set(submodule, (domain.submodules.get(submodule) ?? 0) + 1)
  }
  const incoming = new Map()
  const outgoing = new Map()
  for (const edge of edges) {
    const source = byFile.get(edge.source)
    const target = byFile.get(edge.target)
    if (source === undefined || target === undefined) continue
    incoming.set(edge.target, (incoming.get(edge.target) ?? 0) + 1)
    outgoing.set(edge.source, (outgoing.get(edge.source) ?? 0) + 1)
    if (`${source.layer}:${source.domain}` === `${target.layer}:${target.domain}`) continue
    const domain = domains.get(`${source.layer}:${source.domain}`)
    if (domain === undefined) continue
    domain.dependencies ??= new Set()
    domain.dependencies.add(`${target.layer}:${target.domain}`)
  }
  const list = []
  for (const domain of domains.values()) {
    const entryPoints = domain.files
      .filter(file => !incoming.has(file))
      .sort((left, right) => (outgoing.get(right) ?? 0) - (outgoing.get(left) ?? 0))
      .slice(0, 5)
      .map(file => ({ file }))
    list.push({
      key: domain.key,
      layer: domain.layer,
      name: domain.name,
      files: domain.files.sort(),
      filesTotal: domain.files.length,
      symbols: domain.symbols,
      entryPoints,
      dependencies: [...(domain.dependencies ?? [])].sort(),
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
    entryPoints: domain.entryPoints.map(entry => entry.file).slice(0, 5),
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
      result.zoom = {
        domain: domain.name,
        filesTotal: domain.filesTotal,
        files: domain.files.slice(0, 20),
        symbols: domain.symbols,
        note: domain.files.length > 20 ? `Showing 20 of ${domain.filesTotal} files.` : undefined,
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
  return {
    domain: domain.name,
    layer: domain.layer,
    files,
    filesTotal: domain.filesTotal,
    symbols: domain.symbols,
    entryPoints: domain.entryPoints,
    dependencies: domain.dependencies,
    submodules: domain.submodules,
    note: domain.files.length > files.length ? `Showing ${files.length} of ${domain.filesTotal} files.` : undefined,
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
