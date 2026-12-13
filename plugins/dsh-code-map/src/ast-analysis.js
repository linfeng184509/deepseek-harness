/**
 * AST analyses over one declaration: metrics, a structured control-flow
 * report, and the facts role extraction needs.
 *
 * Grammar-specific node roles live in `control-flow-spec.js`; the walker and
 * the metrics stay language-agnostic. This module only resolves a language id
 * to its descriptor and keeps the small declaration helpers.
 */

import {
  controlFlowFor as analyzeControlFlow,
  metricsFor as analyzeMetrics,
  parameterNames as analyzeParameterNames,
} from './control-flow.js'
import { controlFlowSpec } from './control-flow-spec.js'

const CALL_TYPES = new Set([
  'call_expression',
  'call',
  'method_invocation',
  'new_expression',
  'object_creation_expression',
  'function_call_expression',
  'member_call_expression',
  'scoped_call_expression',
  'macro_invocation',
  'command',
])

const SIDE_EFFECT_PATTERN = /(insert|update|delete|save|create|put|write|fetch|axios\.(get|post|put|delete|patch)|request|http\.(get|post)|query|execute)/i
const TERNARY_TYPES = new Set(['ternary_expression', 'conditional_expression'])

/** @param {any} node tree-sitter node or serialized node. @returns {any[]} Named children. */
function namedChildren(node) {
  if (node === undefined || node === null) return []
  const value = node.namedChildren
  if (Array.isArray(value)) return value
  if (typeof value === 'function') return value.call(node)
  return []
}

/**
 * Read the callee name of one call node.
 * @param {any} node Call node.
 * @returns {string | undefined} Callee name.
 */
export function callName(node) {
  const callee = node.childForFieldName('function')
    ?? node.childForFieldName('name')
    ?? node.childForFieldName('constructor')
    ?? node.childForFieldName('macro')
  if (callee !== null) return callee.text.split('(')[0].split('.').pop()?.trim()
  for (const child of namedChildren(node)) {
    if (child.type === 'command_name') return child.text
    if (child.type === 'identifier' || child.type === 'simple_identifier') return child.text
  }
  return undefined
}

/**
 * Find the declaration node matching a symbol position.
 *
 * The tree may contain several nodes that start at the same offset (the file
 * root and a declaration on the first line), so the deepest match wins.
 * @param {any} root Root node.
 * @param {object} symbol Extracted symbol.
 * @returns {any | undefined} Declaration node.
 */
export function findDeclaration(root, symbol) {
  let found
  const visit = node => {
    const start = node.startPosition
    if (start.row > symbol.range.start.line) return
    if (start.row === symbol.range.start.line && start.column === symbol.range.start.col
      && namedChildren(node).length > 0) {
      found = node
    }
    for (const child of namedChildren(node)) visit(child)
  }
  visit(root)
  return found
}

/**
 * Count arguments of one call node.
 * @param {any} node Call node.
 * @returns {number} Argument count.
 */
function argumentCount(node) {
  const args = node.childForFieldName('arguments')
  if (args !== null) return namedChildren(args).length
  if (node.type === 'command') return Math.max(0, namedChildren(node).length - 1)
  return 0
}

/**
 * Collect call sites, decisions, returns, throws, and side effects inside one
 * declaration.
 * @param {any} node Declaration node.
 * @param {string} [languageId] Language id for node-role lookup.
 * @returns {{calls: object[], decisions: number, returns: number, throws: number, sideEffects: number}} Facts.
 */
export function declarationFacts(node, languageId = 'typescript') {
  const spec = controlFlowSpec(languageId)
  const calls = []
  let decisions = 0
  let returns = 0
  let throws = 0
  const visit = current => {
    const text = String(current.text ?? '').trimStart()
    if (spec.if.includes(current.type) || spec.switch.includes(current.type) || TERNARY_TYPES.has(current.type)) decisions++
    if (spec.return.includes(current.type) || /^return\b/.test(text)) returns++
    if (spec.throw.includes(current.type) || /^(throw|raise)\b/.test(text)) throws++
    if (CALL_TYPES.has(current.type)) {
      const name = callName(current)
      if (name !== undefined && name !== '') calls.push({ name, line: current.startPosition.row + 1, args: argumentCount(current) })
    }
    for (const child of namedChildren(current)) visit(child)
  }
  visit(node)
  return {
    calls,
    decisions,
    returns,
    throws,
    sideEffects: calls.filter(call => SIDE_EFFECT_PATTERN.test(call.name)).length,
  }
}

/**
 * Read parameter names from one declaration.
 * @param {any} declaration Declaration node.
 * @param {string} [languageId] Language id for node-role lookup.
 * @returns {string[]} Parameter names.
 */
export function parameterNames(declaration, languageId = 'typescript') {
  return analyzeParameterNames(declaration, controlFlowSpec(languageId))
}

/**
 * Compute per-function metrics.
 * @param {any} declaration Declaration node.
 * @param {object} symbol Code-map symbol.
 * @param {string} [languageId] Language id for node-role lookup.
 * @returns {object} Metrics.
 */
export function metricsFor(declaration, symbol, languageId = 'typescript') {
  return analyzeMetrics(declaration, symbol, controlFlowSpec(languageId))
}

/**
 * Build a structured control-flow report for one declaration.
 * @param {any} declaration Declaration node.
 * @param {object} symbol Code-map symbol.
 * @param {{hasError?: boolean, language?: string}} [options] Analysis options.
 * @returns {object} Control-flow report.
 */
export function controlFlowFor(declaration, symbol, options = {}) {
  return analyzeControlFlow(declaration, symbol, controlFlowSpec(options.language ?? 'typescript'), options)
}
