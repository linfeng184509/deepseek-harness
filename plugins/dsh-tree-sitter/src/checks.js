import { allDocs, docRange } from './document.js'
import { collectSyntaxDiagnostics } from './diagnostics.js'
import { findSymbols } from './outline.js'
import { runQuery } from './query.js'
import { hashText, walkNamed } from './util.js'

/** Evaluate one plan check against the current workspace. */
export async function evaluateCheck(check, analyzer, context = {}) {
  const type = check?.type
  if (type === 'test') return evaluateTestCheck(check, context)
  let resolved
  try {
    resolved = analyzer.resolveInput(check.file)
  } catch (error) {
    return { status: 'blocked', message: error.message }
  }
  const rel = resolved.rel
  const exists = await analyzer.isFile(rel)
  if (type === 'file') return evaluateFileCheck(check, analyzer, rel, exists, context)
  if (!exists) return { status: 'not_started', message: `File not found: ${rel}` }
  let doc
  try {
    doc = await analyzer.getDocument(rel)
  } catch (error) {
    return { status: 'blocked', message: error?.message ?? String(error) }
  }
  try {
    switch (type) {
      case 'symbol':
        return evaluateSymbolCheck(check, doc)
      case 'annotation':
        return evaluateAnnotationCheck(check, doc)
      case 'component':
        return evaluateComponentCheck(check, doc)
      case 'query':
        return await evaluateQueryCheck(check, doc, analyzer)
      case 'syntax':
        return evaluateSyntaxCheck(doc)
      default:
        return { status: 'blocked', message: `Unknown check type: ${String(type)}` }
    }
  } catch (error) {
    return { status: 'blocked', message: error?.message ?? String(error) }
  }
}

function evaluateFileCheck(check, analyzer, rel, exists, context) {
  if (check.changed === true) {
    if (!exists) return { status: 'not_started', message: `File not found: ${rel}` }
    const baseline = context.baseline?.files?.[rel]
    if (baseline === undefined || baseline.hash === null) return { status: 'blocked', message: `No baseline hash for ${rel}` }
    return analyzer.readText(rel).then(text => hashText(text) === baseline.hash
      ? { status: 'not_started', message: `File has not changed since baseline: ${rel}` }
      : { status: 'pass', message: `File changed since baseline: ${rel}` })
  }
  const shouldExist = check.exists !== false
  if (shouldExist) {
    return exists
      ? { status: 'pass', message: `File exists: ${rel}` }
      : { status: 'not_started', message: `File not created yet: ${rel}` }
  }
  return exists
    ? { status: 'not_started', message: `File still exists: ${rel}` }
    : { status: 'pass', message: `File absent: ${rel}` }
}

function evaluateSymbolCheck(check, doc) {
  const found = findSymbols(doc, check.name, check.kind)
  const shouldExist = check.exists !== false
  if (shouldExist) {
    return found.length > 0
      ? { status: 'pass', message: `Symbol found: ${check.name}${check.kind ? ` (${check.kind})` : ''}` }
      : { status: 'not_started', message: `Symbol not found: ${check.name}${check.kind ? ` (${check.kind})` : ''}` }
  }
  return found.length === 0
    ? { status: 'pass', message: `Symbol absent: ${check.name}` }
    : { status: 'fail', message: `Symbol still present: ${check.name}` }
}

function collectAnnotations(doc) {
  const annotations = []
  for (const target of allDocs(doc)) {
    walkNamed(target.tree.rootNode, node => {
      if (node.type !== 'annotation' && node.type !== 'marker_annotation') return
      annotations.push({
        name: node.childForFieldName('name')?.text,
        arguments: node.childForFieldName('arguments')?.text ?? '',
        text: node.text,
        range: docRange(doc, node, target.baseIndex),
      })
    })
  }
  return annotations
}

function evaluateAnnotationCheck(check, doc) {
  const found = collectAnnotations(doc).filter(item => item.name === check.name)
  const matching = check.argument === undefined
    ? found
    : found.filter(item => item.arguments.includes(check.argument) || item.text.includes(check.argument))
  return matching.length > 0
    ? { status: 'pass', message: `Annotation found: @${check.name}${check.argument ? `(${check.argument})` : ''}` }
    : { status: 'not_started', message: `Annotation not found: @${check.name}${check.argument ? `(${check.argument})` : ''}` }
}

function evaluateComponentCheck(check, doc) {
  let found = false
  for (const target of allDocs(doc)) {
    walkNamed(target.tree.rootNode, node => {
      if (found) return
      if (!['tag_name', 'identifier', 'type_identifier', 'jsx_identifier', 'property_identifier'].includes(node.type)) return
      if (node.text === check.name) found = true
    })
    if (found) break
  }
  return found
    ? { status: 'pass', message: `Component usage found: ${check.name}` }
    : { status: 'not_started', message: `Component usage not found: ${check.name}` }
}

async function evaluateQueryCheck(check, doc, analyzer) {
  const language = check.language ?? analyzer.languageFor(check.file)
  if (language === undefined) return { status: 'blocked', message: 'No language for query check' }
  const result = await runQuery(doc, {
    querySource: check.query,
    languageId: language,
    maxResults: 500,
    timeoutMs: analyzer.settings.queryTimeoutMs,
  })
  if (result.timedOut) return { status: 'blocked', message: 'Query timed out' }
  const count = result.matches.length
  const min = check.min === undefined ? 1 : check.min
  const max = check.max === undefined ? Infinity : check.max
  return count >= min && count <= max
    ? { status: 'pass', message: `Query matched ${count} time(s)` }
    : { status: 'fail', message: `Query matched ${count} time(s); expected ${min}${max === Infinity ? '+' : `..${max}`}` }
}

function evaluateSyntaxCheck(doc) {
  const diagnostics = collectSyntaxDiagnostics(doc, 20)
  return diagnostics.length === 0
    ? { status: 'pass', message: 'No syntax errors' }
    : { status: 'fail', message: `${diagnostics.length} syntax error(s): ${diagnostics[0].message}` }
}

function evaluateTestCheck(check, context) {
  if (context.mode !== 'verify') return { status: 'needs_evidence', message: 'Runtime test evidence is required.' }
  const evidence = Array.isArray(context.evidence) ? context.evidence : []
  const acId = context.acId
  const checkId = context.checkId
  const matching = evidence.filter(item => {
    if (check.id !== undefined && (item.checkId === check.id || item.id === check.id)) return true
    if (acId !== undefined && (item.acId === acId || item.ac === acId)) return true
    return false
  })
  if (matching.length === 0) return { status: 'needs_evidence', message: 'No test evidence supplied for this acceptance criterion.' }
  const failed = matching.find(item => item.exitCode !== 0)
  if (failed !== undefined) {
    return { status: 'fail', message: `Test command failed: ${failed.command ?? 'unknown command'} (exit ${failed.exitCode})` }
  }
  return { status: 'pass', message: `Test evidence passed: ${matching.map(item => item.command ?? 'command').join(', ')}` }
}
