import { allDocs, docRange } from './document.js'
import { runQuery } from './query.js'
import { rangeFromIndices } from './position.js'
import { resolveRuleQuery } from './patterns.js'
import { clip, walkNamed } from './util.js'

/** Syntax diagnostics from ERROR and MISSING nodes in host and injected trees. */
export function collectSyntaxDiagnostics(doc, limit = 100) {
  const diagnostics = []
  const seen = new Set()
  for (const target of allDocs(doc)) {
    if (!target.tree.rootNode.hasError) continue
    walkNamed(target.tree.rootNode, node => {
      if (diagnostics.length >= limit) return
      if (!node.isError && !node.isMissing) return
      if (node.isError && node.parent !== null && node.parent !== undefined && node.parent.isError) return
      const range = docRange(doc, node, target.baseIndex)
      const message = node.isMissing ? `Missing ${node.type}` : `Syntax error near ${node.type}`
      const key = `${range.startIndex}:${range.endIndex}:${message}`
      if (seen.has(key)) return
      seen.add(key)
      diagnostics.push({
        kind: 'syntax',
        severity: 'error',
        language: target.languageId,
        injected: target !== doc.host,
        range,
        message,
        nodeType: node.type,
        missing: node.isMissing,
      })
    })
  }
  diagnostics.sort((a, b) => a.range.startIndex - b.range.startIndex)
  return diagnostics
}

/** Rule diagnostics from built-in and workspace rules. */
export async function collectRuleDiagnostics(doc, rules, patterns, limit = 100) {
  const diagnostics = []
  const seen = new Set()
  for (const rule of rules) {
    if (diagnostics.length >= limit) break
    if (rule.custom === 'vue-v-for-key') {
      if (doc.languageId !== 'vue') continue
      for (const diagnostic of vueVForKeyDiagnostics(doc, rule)) {
        if (diagnostics.length >= limit) break
        const key = `${diagnostic.ruleId}:${diagnostic.range.startIndex}:${diagnostic.range.endIndex}`
        if (seen.has(key)) continue
        seen.add(key)
        diagnostics.push(diagnostic)
      }
      continue
    }
    const querySource = resolveRuleQuery(rule, patterns)
    if (querySource === undefined) continue
    let result
    try {
      result = await runQuery(doc, {
        querySource,
        languageIds: rule.languages,
        maxResults: 100,
        timeoutMs: 1500,
      })
    } catch {
      continue
    }
    for (const match of result.matches) {
      if (diagnostics.length >= limit) break
      const key = `${rule.id}:${match.range.startIndex}:${match.range.endIndex}`
      if (seen.has(key)) continue
      seen.add(key)
      diagnostics.push({
        kind: 'rule',
        ruleId: rule.id,
        severity: rule.severity,
        message: rule.message,
        language: match.languageId,
        injected: match.injected,
        range: match.range,
        text: clip(match.text, 120),
      })
    }
  }
  diagnostics.sort((a, b) => a.range.startIndex - b.range.startIndex)
  return diagnostics
}

function vueVForKeyDiagnostics(doc, rule) {
  const diagnostics = []
  const host = doc.host
  walkNamed(host.tree.rootNode, node => {
    if (node.type !== 'element') return
    const head = node.namedChildren.find(child => child.type === 'start_tag' || child.type === 'self_closing_tag')
    if (head === undefined) return
    let hasFor = false
    let hasKey = false
    for (const attr of head.namedChildren) {
      if (attr.type === 'attribute') {
        const name = attr.namedChildren.find(child => child.type === 'attribute_name')
        if (name?.text === 'key') hasKey = true
      } else if (attr.type === 'directive_attribute') {
        const directiveName = attr.namedChildren.find(child => child.type === 'directive_name')
        const directiveValue = attr.namedChildren.find(child => child.type === 'directive_value')
        if (directiveName?.text === 'v-for') hasFor = true
        if (directiveValue?.text === 'key' || directiveName?.text === 'v-bind:key') hasKey = true
      }
    }
    if (!hasFor || hasKey) return
    diagnostics.push({
      kind: 'rule',
      ruleId: rule.id,
      severity: rule.severity,
      message: rule.message,
      language: 'vue',
      injected: false,
      range: docRange(doc, node, host.baseIndex),
      text: clip(node.text, 120),
    })
  })
  return diagnostics
}

/** Format one diagnostic. */
export function formatDiagnostic(diagnostic, file) {
  const rule = diagnostic.ruleId === undefined ? '' : ` (${diagnostic.ruleId})`
  return `${file}:${diagnostic.range.startLine}:${diagnostic.range.startColumn} [${diagnostic.severity}] ${diagnostic.message}${rule}`
}

/** Format a list of diagnostics. */
export function formatDiagnostics(diagnostics, file) {
  if (diagnostics.length === 0) return 'No diagnostics.'
  return diagnostics.map(diagnostic => formatDiagnostic(diagnostic, file)).join('\n')
}
