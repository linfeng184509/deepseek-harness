import { allDocs, docRange } from './document.js'
import { collectSyntaxDiagnostics } from './diagnostics.js'
import { SYMBOL_KINDS, extractOutline } from './outline.js'
import { clip, decodeXmlEntities, hashText, inlineText, walkNamed } from './util.js'
import { loadAnalysisCache, saveAnalysisCache } from './cache.js'

const HTTP_ANNOTATIONS = new Set(['RequestMapping', 'GetMapping', 'PostMapping', 'PutMapping', 'DeleteMapping', 'PatchMapping'])
const HTTP_CALLS = new Set(['get', 'post', 'put', 'delete', 'patch'])
const IDENTIFIER_TYPES = new Set([
  'identifier', 'type_identifier', 'property_identifier', 'shorthand_property_identifier',
  'shorthand_property_identifier_pattern', 'tag_name', 'jsx_identifier',
])

/** Extract import facts from a document. */
export function extractImports(doc) {
  const imports = []
  for (const target of allDocs(doc)) {
    if (target.languageId === 'typescript' || target.languageId === 'tsx' || target.languageId === 'javascript') {
      walkNamed(target.tree.rootNode, node => {
        if (node.type === 'import_statement') {
          const sourceNode = node.childForFieldName('source')
          const source = stripQuotes(sourceNode?.text)
          if (source === undefined) return
          const names = []
          walkNamed(node, child => {
            if (child.type === 'identifier' && child !== sourceNode) names.push(child.text)
          })
          imports.push(makeImport(doc, target, node, source, names))
        } else if (node.type === 'export_statement') {
          const sourceNode = node.childForFieldName('source')
          const source = stripQuotes(sourceNode?.text)
          if (source === undefined) return
          const names = []
          walkNamed(node, child => {
            if (child.type === 'identifier' && child !== sourceNode) names.push(child.text)
          })
          imports.push(makeImport(doc, target, node, source, names))
        } else if (node.type === 'call_expression') {
          const fn = node.childForFieldName('function')
          if (fn?.type !== 'identifier' || fn.text !== 'require') return
          const args = node.childForFieldName('arguments')
          const first = args?.namedChildren[0]
          if (first?.type !== 'string') return
          const source = stripQuotes(first.text)
          if (source !== undefined) imports.push(makeImport(doc, target, node, source, []))
        }
      })
    } else if (target.languageId === 'java') {
      walkNamed(target.tree.rootNode, node => {
        if (node.type !== 'import_declaration') return
        const text = node.text.replace(/^import\s+/, '').replace(/;\s*$/, '').trim()
        const source = text.replace(/^static\s+/, '')
        const names = [source.split('.').pop()]
        imports.push(makeImport(doc, target, node, source, names))
      })
    } else if (target.languageId === 'python') {
      walkNamed(target.tree.rootNode, node => {
        if (node.type !== 'import_statement' && node.type !== 'import_from_statement') return
        imports.push(makeImport(doc, target, node, node.text.trim(), []))
      })
    }
  }
  return imports
}

function makeImport(doc, target, node, source, names) {
  return {
    file: doc.filePath,
    language: target.languageId,
    source,
    names: [...new Set(names)],
    range: docRange(doc, node, target.baseIndex),
  }
}

function stripQuotes(text) {
  if (typeof text !== 'string') return undefined
  const trimmed = text.trim()
  if (trimmed.length < 2) return trimmed
  return trimmed.replace(/^["'`]|["'`]$/g, '')
}

/** Extract HTTP endpoint facts from Java annotations and Express-style calls. */
export function extractEndpoints(doc) {
  const endpoints = []
  for (const target of allDocs(doc)) {
    if (target.languageId === 'java') {
      walkNamed(target.tree.rootNode, node => {
        if (node.type !== 'annotation' && node.type !== 'marker_annotation') return
        const name = node.childForFieldName('name')?.text
        if (!HTTP_ANNOTATIONS.has(name)) return
        const args = node.childForFieldName('arguments')?.text ?? ''
        const path = extractString(args) ?? ''
        endpoints.push({
          file: doc.filePath,
          kind: 'java',
          method: name === 'RequestMapping' ? 'ANY' : (name.replace('Mapping', '').toUpperCase() || 'ANY'),
          path,
          annotation: name,
          range: docRange(doc, node, target.baseIndex),
        })
      })
    } else if (target.languageId === 'typescript' || target.languageId === 'tsx' || target.languageId === 'javascript') {
      walkNamed(target.tree.rootNode, node => {
        if (node.type !== 'call_expression') return
        const fn = node.childForFieldName('function')
        if (fn?.type !== 'member_expression') return
        const property = fn.childForFieldName('property')?.text
        if (!HTTP_CALLS.has(property)) return
        const object = fn.childForFieldName('object')
        if (object?.type !== 'identifier' || !['app', 'router', 'server', 'route', 'fastify'].includes(object.text)) return
        const args = node.childForFieldName('arguments')
        const first = args?.namedChildren[0]
        if (first?.type !== 'string') return
        const path = stripQuotes(first.text)
        if (path === undefined) return
        endpoints.push({
          file: doc.filePath,
          kind: 'js',
          method: property.toUpperCase(),
          path,
          range: docRange(doc, node, target.baseIndex),
        })
      })
    }
  }
  return endpoints
}

function extractString(text) {
  const match = /["']([^"']*)["']/.exec(text)
  return match === null ? undefined : match[1]
}

/** Extract component facts. */
export function extractComponents(doc, outline) {
  const file = doc.filePath
  const lower = file.toLowerCase()
  if (lower.endsWith('.vue')) {
    const uses = outline.items
      .filter(item => item.kind === 'element' && /^[A-Z]/.test(item.name))
      .map(item => item.name)
    return [{
      file,
      kind: 'vue',
      name: file.split('/').pop().replace(/\.vue$/i, ''),
      uses: [...new Set(uses)],
    }]
  }
  if (lower.endsWith('.tsx') || lower.endsWith('.jsx')) {
    const names = outline.items
      .filter(item => SYMBOL_KINDS.has(item.kind) && /^[A-Z]/.test(item.name))
      .map(item => item.name)
    if (names.length === 0) return []
    return [{ file, kind: 'tsx', name: names[0], uses: [...new Set(names)] }]
  }
  return []
}

/** Extract BPMN process facts from XML. */
export function extractBpmn(doc) {
  if (doc.languageId !== 'xml') return []
  const processes = []
  walkNamed(doc.host.tree.rootNode, node => {
    if (node.type !== 'element') return
    const tag = xmlTagName(node)
    if (tag === undefined || !/(^|:)process$/.test(tag)) return
    processes.push({
      id: xmlAttribute(node, 'id') ?? '',
      name: xmlAttribute(node, 'name') ?? '',
      line: docRange(doc, node, 0).startLine,
    })
  })
  if (processes.length === 0) return []
  return [{ file: doc.filePath, processes }]
}

function xmlTagName(element) {
  const head = element.namedChildren.find(child => child.type === 'STag' || child.type === 'EmptyElemTag')
  return head?.namedChildren.find(child => child.type === 'Name')?.text
}

function xmlAttribute(element, attributeName) {
  const head = element.namedChildren.find(child => child.type === 'STag' || child.type === 'EmptyElemTag')
  if (head === undefined) return undefined
  for (const attr of head.namedChildren) {
    if (attr.type !== 'Attribute') continue
    const name = attr.namedChildren.find(child => child.type === 'Name')
    if (name?.text !== attributeName) continue
    const value = attr.namedChildren.find(child => child.type === 'AttValue')
    return value === undefined ? undefined : decodeXmlEntities(value.text.replace(/^["']|["']$/g, ''))
  }
  return undefined
}

/** Extract Markdown headings. */
export function extractDocs(doc) {
  if (doc.languageId !== 'markdown') return []
  const headings = []
  walkNamed(doc.host.tree.rootNode, node => {
    if (headings.length >= 100) return
    if (node.type !== 'atx_heading' && node.type !== 'setext_heading') return
    const text = node.type === 'atx_heading'
      ? node.text.replace(/^#+\s*/, '').split('\n')[0].trim()
      : node.text.split('\n')[0].trim()
    if (text === '') return
    const level = node.type === 'setext_heading' ? 1 : (node.text.match(/^#+/)?.[0].length ?? 1)
    headings.push({ level, text, line: docRange(doc, node, 0).startLine })
  })
  return headings.length === 0 ? [] : [{ file: doc.filePath, headings }]
}

/** Extract per-file AST analysis facts suitable for the persistent cache. */
export function analyzeDocument(doc) {
  const outline = extractOutline(doc)
  return {
    symbols: outline.items
      .filter(item => SYMBOL_KINDS.has(item.kind))
      .map(item => ({
        file: doc.filePath,
        kind: item.kind,
        name: item.name,
        line: item.range.startLine,
        column: item.range.startColumn,
        language: item.languageId,
        injected: item.injected,
      })),
    imports: extractImports(doc),
    endpoints: extractEndpoints(doc),
    components: extractComponents(doc, outline),
    bpmn: extractBpmn(doc),
    docs: extractDocs(doc),
    syntax: collectSyntaxDiagnostics(doc, 20).map(diagnostic => ({
      file: doc.filePath,
      line: diagnostic.range.startLine,
      column: diagnostic.range.startColumn,
      message: diagnostic.message,
      language: diagnostic.language,
    })),
  }
}

/** Build a project profile from the current workspace, using the persistent analysis cache. */
export async function buildProjectProfile(analyzer, options = {}) {
  const listing = await analyzer.listFiles(options.scope)
  const cache = await loadAnalysisCache(analyzer)
  let cacheDirty = false
  let cacheHits = 0
  let cacheMisses = 0
  const profile = {
    root: analyzer.root,
    generatedAt: new Date().toISOString(),
    files: {
      total: listing.files.length,
      parsed: 0,
      skipped: 0,
      unsupported: 0,
      byLanguage: {},
    },
    symbols: [],
    imports: [],
    endpoints: [],
    components: [],
    bpmn: [],
    docs: [],
    syntax: [],
    truncated: listing.truncated,
    skipped: [],
    cache: { hits: 0, misses: 0, entries: 0, updated: false },
  }
  const limits = {
    symbols: 2000,
    imports: 2000,
    endpoints: 500,
    components: 500,
    bpmn: 200,
    docs: 200,
    syntax: 200,
  }
  const seen = new Set()
  for (const file of listing.files) {
    seen.add(file)
    const languageId = analyzer.languageFor(file)
    if (languageId === undefined) {
      profile.files.unsupported++
      continue
    }
    let text
    try {
      text = await analyzer.readText(file)
    } catch (error) {
      profile.files.skipped++
      if (profile.skipped.length < 20) profile.skipped.push({ file, reason: error?.message ?? String(error) })
      continue
    }
    const hash = hashText(text)
    let facts = cache.files[file]?.hash === hash ? cache.files[file].facts : undefined
    if (facts === undefined) {
      try {
        const doc = await analyzer.getDocument(file)
        facts = analyzeDocument(doc)
        cache.files[file] = { hash, facts }
        cacheMisses++
        cacheDirty = true
      } catch (error) {
        profile.files.skipped++
        if (profile.skipped.length < 20) profile.skipped.push({ file, reason: error?.message ?? String(error) })
        continue
      }
    } else {
      cacheHits++
    }
    profile.files.parsed++
    profile.files.byLanguage[languageId] = (profile.files.byLanguage[languageId] ?? 0) + 1
    for (const item of facts.symbols ?? []) {
      if (profile.symbols.length >= limits.symbols) break
      profile.symbols.push(item)
    }
    for (const item of facts.imports ?? []) {
      if (profile.imports.length >= limits.imports) break
      profile.imports.push(item)
    }
    for (const item of facts.endpoints ?? []) {
      if (profile.endpoints.length >= limits.endpoints) break
      profile.endpoints.push(item)
    }
    for (const item of facts.components ?? []) {
      if (profile.components.length >= limits.components) break
      profile.components.push(item)
    }
    for (const item of facts.bpmn ?? []) {
      if (profile.bpmn.length >= limits.bpmn) break
      profile.bpmn.push(item)
    }
    for (const item of facts.docs ?? []) {
      if (profile.docs.length >= limits.docs) break
      profile.docs.push(item)
    }
    for (const diagnostic of facts.syntax ?? []) {
      if (profile.syntax.length >= limits.syntax) break
      profile.syntax.push(diagnostic)
    }
  }
  if (options.scope === undefined && !listing.truncated) {
    for (const file of Object.keys(cache.files)) {
      if (!seen.has(file)) {
        delete cache.files[file]
        cacheDirty = true
      }
    }
  }
  if (cacheDirty) await saveAnalysisCache(analyzer, cache)
  profile.cache = {
    hits: cacheHits,
    misses: cacheMisses,
    entries: Object.keys(cache.files).length,
    updated: cacheDirty,
  }
  return profile
}

/** Format a project profile. */
export function formatProjectProfile(profile, detail) {
  const lines = []
  if (detail === 'components') {
    lines.push(`Vue/TSX components (${profile.components.length}):`)
    for (const item of profile.components.slice(0, 100)) lines.push(`- ${item.file} [${item.kind}]${item.uses?.length ? ` uses ${item.uses.join(', ')}` : ''}`)
    return lines.join('\n')
  }
  if (detail === 'endpoints') {
    lines.push(`HTTP endpoints (${profile.endpoints.length}):`)
    for (const item of profile.endpoints.slice(0, 200)) lines.push(`- ${item.method} ${item.path} — ${item.file}:${item.range.startLine}`)
    return lines.join('\n')
  }
  if (detail === 'bpmn') {
    lines.push(`BPMN processes (${profile.bpmn.length}):`)
    for (const item of profile.bpmn) {
      for (const process of item.processes) lines.push(`- ${process.id} ${process.name} — ${item.file}:${process.line}`)
    }
    return lines.join('\n')
  }
  if (detail === 'docs') {
    lines.push(`Markdown documents (${profile.docs.length}):`)
    for (const item of profile.docs.slice(0, 100)) {
      lines.push(`- ${item.file}: ${item.headings.slice(0, 8).map(heading => heading.text).join(' | ')}`)
    }
    return lines.join('\n')
  }
  if (detail === 'imports') {
    lines.push(`Imports (${profile.imports.length}):`)
    for (const item of profile.imports.slice(0, 300)) lines.push(`- ${item.file}: ${item.source}`)
    return lines.join('\n')
  }
  if (detail === 'symbols') {
    lines.push(`Symbols (${profile.symbols.length}):`)
    for (const item of profile.symbols.slice(0, 300)) lines.push(`- ${item.file}:${item.line} [${item.kind}] ${item.name}`)
    return lines.join('\n')
  }
  lines.push(`Project: ${profile.root}`)
  lines.push(`Files: ${profile.files.total} total, ${profile.files.parsed} parsed, ${profile.files.skipped} skipped, ${profile.files.unsupported} unsupported${profile.truncated ? ' (discovery truncated)' : ''}`)
  if (profile.cache !== undefined) lines.push(`Analysis cache: ${profile.cache.entries} entries; hits=${profile.cache.hits}, misses=${profile.cache.misses}, updated=${profile.cache.updated}`)
  lines.push('Languages: ' + (Object.entries(profile.files.byLanguage).map(([language, count]) => `${language}=${count}`).join(', ') || 'none'))
  lines.push(`Symbols: ${profile.symbols.length}; imports: ${profile.imports.length}; endpoints: ${profile.endpoints.length}; components: ${profile.components.length}; BPMN: ${profile.bpmn.length}; docs: ${profile.docs.length}; syntax errors: ${profile.syntax.length}`)
  if (profile.components.length > 0) {
    lines.push('Components:')
    for (const item of profile.components.slice(0, 20)) lines.push(`- ${item.file} [${item.kind}]`)
  }
  if (profile.endpoints.length > 0) {
    lines.push('Endpoints:')
    for (const item of profile.endpoints.slice(0, 30)) lines.push(`- ${item.method} ${item.path} — ${item.file}:${item.range.startLine}`)
  }
  if (profile.bpmn.length > 0) {
    lines.push('BPMN:')
    for (const item of profile.bpmn.slice(0, 20)) {
      for (const process of item.processes.slice(0, 10)) lines.push(`- ${process.id} ${process.name} — ${item.file}:${process.line}`)
    }
  }
  if (profile.docs.length > 0) {
    lines.push('Docs:')
    for (const item of profile.docs.slice(0, 20)) lines.push(`- ${item.file} (${item.headings.length} headings)`)
  }
  if (profile.syntax.length > 0) {
    lines.push('Syntax errors:')
    for (const item of profile.syntax.slice(0, 20)) lines.push(`- ${item.file}:${item.line}:${item.column} ${item.message}`)
  }
  if (profile.skipped.length > 0) {
    lines.push('Skipped files:')
    for (const item of profile.skipped.slice(0, 10)) lines.push(`- ${item.file}: ${item.reason}`)
  }
  return lines.join('\n')
}

/** Find syntactic impact of target files or symbol names. */
export async function computeImpact(analyzer, options = {}) {
  const targetFiles = new Set((options.files ?? []).map(file => analyzer.resolveInput(file).rel))
  const targetSymbols = new Set((options.symbols ?? []).map(symbol => String(symbol)))
  const listing = await analyzer.listFiles(options.scope)
  const direct = []
  const candidates = []
  const seenDirect = new Set()
  const seenCandidate = new Set()
  let truncated = listing.truncated
  for (const file of listing.files) {
    if (truncated && direct.length + candidates.length > 500) break
    if (targetFiles.has(file)) continue
    let doc
    try {
      doc = await analyzer.getDocument(file)
    } catch {
      continue
    }
    for (const item of extractImports(doc)) {
      const resolved = analyzer.resolveImport(file, item.source)
      if (resolved === undefined || !targetFiles.has(resolved)) continue
      const key = `${file}:${item.source}`
      if (seenDirect.has(key)) continue
      seenDirect.add(key)
      direct.push({ file, reason: 'imports target file', via: item.source, line: item.range.startLine })
    }
    if (targetSymbols.size === 0) continue
    for (const target of allDocs(doc)) {
      walkNamed(target.tree.rootNode, node => {
        if (!IDENTIFIER_TYPES.has(node.type)) return
        if (!targetSymbols.has(node.text)) return
        const range = docRange(doc, node, target.baseIndex)
        const key = `${file}:${node.text}:${range.startLine}`
        if (seenCandidate.has(key)) return
        seenCandidate.add(key)
        candidates.push({ file, name: node.text, line: range.startLine, column: range.startColumn })
      })
    }
  }
  if (direct.length + candidates.length > 500) truncated = true
  return {
    targets: { files: [...targetFiles], symbols: [...targetSymbols] },
    direct: direct.slice(0, 300),
    candidates: candidates.slice(0, 300),
    truncated,
  }
}

/** Format an impact report. */
export function formatImpact(impact) {
  const lines = [
    `Targets: files=${impact.targets.files.join(', ') || 'none'}; symbols=${impact.targets.symbols.join(', ') || 'none'}`,
    `Direct importers (${impact.direct.length}):`,
  ]
  for (const item of impact.direct.slice(0, 80)) lines.push(`- ${item.file}:${item.line} imports ${item.via}`)
  lines.push(`Identifier candidates (${impact.candidates.length}):`)
  for (const item of impact.candidates.slice(0, 120)) lines.push(`- ${item.file}:${item.line}:${item.column} ${item.name}`)
  if (impact.truncated) lines.push('(truncated; narrow the scope or raise maxFiles)')
  return lines.join('\n')
}

/** Keywords from a requirement, including CJK bigrams. */
export function requirementKeywords(requirement) {
  const ascii = requirement.match(/[A-Za-z_][A-Za-z0-9_-]{2,}/g) ?? []
  const cjkSegments = requirement.match(/[\u4e00-\u9fff]+/g) ?? []
  const cjk = []
  for (const segment of cjkSegments) {
    if (segment.length <= 4) cjk.push(segment)
    else {
      for (let index = 0; index < segment.length - 1; index++) cjk.push(segment.slice(index, index + 2))
    }
  }
  const keywords = [...new Set([...ascii, ...cjk].map(keyword => keyword.toLowerCase()))]
  return keywords.filter(keyword => keyword.length >= 2).slice(0, 60)
}

/** Candidate files and symbols for a requirement, plus an empty plan skeleton. */
export async function planDraft(analyzer, options = {}) {
  const requirement = String(options.requirement ?? '').trim()
  if (requirement === '') throw new Error('requirement is required')
  const keywords = requirementKeywords(requirement)
  const profile = await buildProjectProfile(analyzer, { scope: options.scope })
  const scoreText = text => keywords.reduce((score, keyword) => score + (String(text).toLowerCase().includes(keyword) ? 1 : 0), 0)
  const files = []
  const listing = await analyzer.listFiles(options.scope)
  for (const file of listing.files) {
    if (analyzer.languageFor(file) === undefined) continue
    const pathScore = scoreText(file)
    let contentScore = 0
    try {
      const text = (await analyzer.readText(file)).toLowerCase()
      for (const keyword of keywords) {
        if (text.includes(keyword)) contentScore++
      }
    } catch {
      // Skip unreadable or oversized files.
    }
    if (pathScore + contentScore > 0) files.push({ file, score: pathScore + contentScore })
  }
  files.sort((a, b) => b.score - a.score)
  const scoreSymbol = item => scoreText(`${item.name} ${item.file}`)
  const symbols = profile.symbols
    .map(item => ({ ...item, score: scoreSymbol(item) }))
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 30)
  const endpoints = profile.endpoints
    .map(item => ({ ...item, score: scoreText(`${item.method} ${item.path} ${item.file}`) }))
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 30)
  const components = profile.components
    .map(item => ({ ...item, score: scoreText(`${item.name} ${item.file} ${(item.uses ?? []).join(' ')}`) }))
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 30)
  const docs = profile.docs
    .map(item => ({ ...item, score: scoreText(`${item.file} ${item.headings.map(heading => heading.text).join(' ')}`) }))
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 20)
  const carriers = [
    ...profile.symbols
      .filter(item => ['class', 'interface', 'component', 'function', 'type', 'enum', 'record', 'variable'].includes(item.kind))
      .map(item => ({ ...item, score: scoreSymbol(item) })),
    ...profile.components
      .map(item => ({ ...item, kind: 'component', score: scoreText(`${item.name} ${item.file}`) })),
  ]
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 30)
  const methods = profile.symbols
    .filter(item => item.kind === 'method')
    .map(item => ({ ...item, score: scoreSymbol(item) }))
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 30)
  const dataStructures = profile.symbols
    .filter(item => ['interface', 'type', 'record', 'class'].includes(item.kind))
    .map(item => ({ ...item, score: scoreSymbol(item) }))
    .filter(item => item.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 30)
  const contextText = `Project profile: ${profile.files.parsed} files parsed; languages ${Object.entries(profile.files.byLanguage).map(([language, count]) => `${language}=${count}`).join(', ') || 'none'}; ${profile.symbols.length} symbols; ${profile.components.length} components; ${profile.endpoints.length} endpoints; ${profile.bpmn.length} BPMN processes; ${profile.docs.length} documents.`
  return {
    requirement,
    keywords,
    candidates: {
      files: files.slice(0, 30),
      symbols,
      endpoints,
      components,
      docs,
      carriers,
      methods,
      dataStructures,
      bpmn: profile.bpmn,
    },
    skeleton: {
      requirement,
      context: [{ source: 'workspace', text: contextText, files: files.slice(0, 10).map(item => item.file) }],
      clarifications: [],
      roles: [],
      dataStructures: [],
      interactions: [],
      files: [],
      execution: [],
      acceptance: [],
      tasks: [],
    },
    truncated: profile.truncated,
  }
}

/** Format a plan draft. */
export function formatPlanDraft(draft) {
  const lines = [
    `Requirement: ${draft.requirement}`,
    `Keywords: ${draft.keywords.join(', ') || 'none'}`,
    'Candidate files:',
  ]
  for (const item of draft.candidates.files.slice(0, 15)) lines.push(`- ${item.file} (score ${item.score})`)
  lines.push('Candidate symbols:')
  for (const item of draft.candidates.symbols.slice(0, 15)) lines.push(`- ${item.file}:${item.line} [${item.kind}] ${item.name} (score ${item.score})`)
  lines.push('Candidate endpoints:')
  for (const item of draft.candidates.endpoints.slice(0, 15)) lines.push(`- ${item.method} ${item.path} — ${item.file}:${item.range.startLine} (score ${item.score})`)
  lines.push('Candidate components:')
  for (const item of draft.candidates.components.slice(0, 15)) lines.push(`- ${item.file} [${item.kind}] ${item.name} (score ${item.score})`)
  lines.push('Candidate docs:')
  for (const item of draft.candidates.docs.slice(0, 10)) lines.push(`- ${item.file} (score ${item.score})`)
  lines.push('Candidate carriers:')
  for (const item of (draft.candidates.carriers ?? []).slice(0, 15)) lines.push(`- ${item.file}${item.line ? ':' + item.line : ''} [${item.kind}] ${item.name} (score ${item.score})`)
  lines.push('Candidate methods:')
  for (const item of (draft.candidates.methods ?? []).slice(0, 15)) lines.push(`- ${item.file}:${item.line} [${item.kind}] ${item.name} (score ${item.score})`)
  lines.push('Candidate data structures:')
  for (const item of (draft.candidates.dataStructures ?? []).slice(0, 15)) lines.push(`- ${item.file}:${item.line} [${item.kind}] ${item.name} (score ${item.score})`)
  lines.push('Empty plan skeleton:')
  lines.push(JSON.stringify(draft.skeleton, null, 2))
  return lines.join('\n')
}
