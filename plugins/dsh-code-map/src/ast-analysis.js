/**
 * AST analyses over one declaration: metrics, a structured control-flow
 * report, and the facts role extraction needs.
 *
 * The reference system used language profiles, SCM queries, and a full CFG /
 * data-flow stack. This port keeps the parts with clear model value: complexity
 * metrics, a block/edge control-flow outline, call sites with branch
 * conditions, returns and throws, and lightweight diagnostics.
 */

const BRANCH_TYPES = new Map([
  ['if_statement', 'if'],
  ['if_expression', 'if'],
  ['ternary_expression', 'ternary'],
  ['conditional_expression', 'ternary'],
  ['switch_statement', 'switch'],
  ['switch_expression', 'switch'],
  ['switch_case', 'case'],
  ['case_clause', 'case'],
  ['match_arm', 'case'],
  ['match_expression', 'switch'],
  ['for_statement', 'loop'],
  ['for_in_statement', 'loop'],
  ['for_expression', 'loop'],
  ['while_statement', 'loop'],
  ['while_expression', 'loop'],
  ['do_statement', 'loop'],
  ['loop_expression', 'loop'],
  ['catch_clause', 'catch'],
])

const TERMINATORS = new Map([
  ['return_statement', 'return'],
  ['return_expression', 'return'],
  ['throw_statement', 'throw'],
  ['raise_statement', 'throw'],
  ['break_statement', 'break'],
  ['break_expression', 'break'],
  ['continue_statement', 'continue'],
])

const CALL_TYPES = new Set([
  'call_expression',
  'call',
  'method_invocation',
  'new_expression',
  'object_creation_expression',
])

const SIDE_EFFECT_PATTERN = /(insert|update|delete|save|create|put|write|fetch|axios\.(get|post|put|delete|patch)|request|http\.(get|post)|query|execute)/i
const MAX_BLOCKS = 300

/** @param {any} node tree-sitter node. */
function children(node) {
  const out = []
  for (let index = 0; index < node.childCount; index++) {
    const child = node.child(index)
    if (child !== null) out.push(child)
  }
  return out
}

/** @param {any} node tree-sitter node. */
function namedChildren(node) {
  return children(node).filter(child => child.isNamed)
}

/** @param {any} node tree-sitter node. */
function conditionText(node) {
  const condition = node.childForFieldName('condition')
  if (condition !== null) return condition.text
  const right = node.childForFieldName('right')
  if (right !== null) return right.text
  const value = node.childForFieldName('value')
  if (value !== null) return value.text
  const subject = node.childForFieldName('subject')
  if (subject !== null) return subject.text
  return undefined
}

/** @param {string} text */
function oneLine(text, limit = 60) {
  const compact = text.replace(/\s+/g, ' ').trim()
  return compact.length > limit ? `${compact.slice(0, limit - 1)}…` : compact
}

/** @param {any} node tree-sitter node. */
function bodyOf(node) {
  const body = node.childForFieldName('body') ?? node.childForFieldName('consequence')
  return body
}

/** @param {any} body Body node. */
function statementsOf(body) {
  if (body === null) return []
  if (['statement_block', 'block', 'compound_statement', 'declaration_list'].includes(body.type)) return namedChildren(body)
  return [body]
}

/** @param {any} node tree-sitter node. */
function branchStatements(node, side) {
  if (side === 'then') {
    const consequence = node.childForFieldName('consequence')
    if (consequence === null) return []
    if (['statement_block', 'block', 'compound_statement'].includes(consequence.type)) return namedChildren(consequence)
    return [consequence]
  }
  let alternative = node.childForFieldName('alternative')
  if (alternative === null) return []
  if (alternative.type === 'else_clause') alternative = alternative.childForFieldName('body') ?? alternative.namedChild(0)
  if (alternative === null) return []
  if (['statement_block', 'block', 'compound_statement'].includes(alternative.type)) return namedChildren(alternative)
  return [alternative]
}

/**
 * Find the declaration node matching a symbol range.
 * @param {any} root Root node.
 * @param {object} symbol Extracted symbol.
 * @returns {any | undefined} Declaration node.
 */
export function findDeclaration(root, symbol) {
  let found
  const visit = node => {
    if (found !== undefined) return
    const start = node.startPosition
    if (start.row > symbol.range.start.line) return
    if (start.row === symbol.range.start.line && start.column === symbol.range.start.col) {
      found = node
      return
    }
    for (const child of namedChildren(node)) visit(child)
  }
  visit(root)
  return found
}

/**
 * Read the callee name of one call node.
 * @param {any} node Call node.
 * @returns {string | undefined} Callee name.
 */
export function callName(node) {
  const callee = node.childForFieldName('function') ?? node.childForFieldName('name') ?? node.childForFieldName('constructor')
  if (callee !== null) {
    const text = callee.text
    return text.split('(')[0].split('.').pop()?.trim()
  }
  for (const child of namedChildren(node)) {
    if (child.type === 'identifier') return child.text
  }
  return undefined
}

/**
 * Count call arguments.
 * @param {any} node Call node.
 * @returns {number} Argument count.
 */
function argumentCount(node) {
  const args = node.childForFieldName('arguments')
  return args === null ? 0 : namedChildren(args).length
}

/**
 * Collect call sites, branch counts, returns, throws, and side effects inside
 * one declaration.
 * @param {any} node Declaration node.
 * @returns {{calls: object[], decisions: number, returns: number, throws: number, sideEffects: number}} Facts.
 */
export function declarationFacts(node) {
  const calls = []
  let decisions = 0
  let returns = 0
  let throws = 0
  const walk = current => {
    const decisionKind = BRANCH_TYPES.get(current.type)
    if (decisionKind === 'if' || decisionKind === 'switch' || decisionKind === 'ternary') decisions++
    if (current.type === 'return_statement' || current.type === 'return_expression') returns++
    if (current.type === 'throw_statement' || current.type === 'raise_statement') throws++
    if (CALL_TYPES.has(current.type)) {
      const name = callName(current)
      if (name !== undefined && name !== '') calls.push({ name, line: current.startPosition.row + 1, args: argumentCount(current) })
    }
    for (const child of namedChildren(current)) walk(child)
  }
  walk(node)
  return {
    calls,
    decisions,
    returns,
    throws,
    sideEffects: calls.filter(call => SIDE_EFFECT_PATTERN.test(call.name)).length,
  }
}

/**
 * Compute per-function metrics.
 * @param {any} declaration Declaration node.
 * @param {object} symbol Extracted symbol.
 * @returns {object} Metrics.
 */
export function metricsFor(declaration, symbol) {
  const body = bodyOf(declaration)
  let branches = 0
  let logical = 0
  const count = node => {
    if (BRANCH_TYPES.has(node.type)) branches++
    if (node.type === 'binary_expression') {
      const operator = node.childForFieldName('operator')?.text
      if (operator === '&&' || operator === '||') logical++
    }
    for (const child of namedChildren(node)) count(child)
  }
  if (body !== null) count(body)
  const params = declaration.childForFieldName('parameters')
  let parameterCount = 0
  if (params !== null) {
    parameterCount = namedChildren(params).filter(child =>
      ['required_parameter', 'optional_parameter', 'rest_parameter', 'parameter', 'typed_parameter', 'default_parameter', 'parameter_declaration', 'variadic_parameter_declaration'].includes(child.type)).length
  } else if (declaration.childForFieldName('parameter') !== null) {
    parameterCount = 1
  }
  const depth = node => {
    let deepest = 0
    for (const child of namedChildren(node)) {
      const own = BRANCH_TYPES.has(child.type) ? 1 : 0
      deepest = Math.max(deepest, own + depth(child))
    }
    return deepest
  }
  const nestingDepth = body === null ? 0 : depth(body)
  return {
    name: symbol.name,
    startLine: symbol.range.start.line + 1,
    endLine: symbol.range.end.line + 1,
    lineCount: symbol.range.end.line - symbol.range.start.line + 1,
    parameterCount,
    cyclomaticComplexity: 1 + branches + logical,
    nestingDepth,
  }
}

/**
 * Read the parameter names of one declaration.
 * @param {any} declaration Declaration node.
 * @returns {string[]} Parameter names, in declaration order.
 */
export function parameterNames(declaration) {
  const params = declaration.childForFieldName('parameters')
  if (params === null) return []
  return namedChildren(params)
    .filter(child => child.isNamed)
    .map(child => child.childForFieldName('pattern')?.text ?? child.childForFieldName('name')?.text ?? child.text.replace(/:.*$/, ''))
    .filter(name => name !== '')
}

/**
 * Build a structured control-flow report for one declaration.
 * @param {any} declaration Declaration node.
 * @param {object} symbol Extracted symbol.
 * @param {{hasError?: boolean, language?: string}} [options] Analysis options.
 * @returns {object} Control-flow report.
 */
export function controlFlowFor(declaration, symbol, options = {}) {
  const blocks = []
  const edges = []
  const calls = []
  const returns = []
  const throws = []
  const diagnostics = []
  let nextBlock = 0
  const addBlock = (kind, label, line) => {
    const block = { id: `b${nextBlock++}`, kind, label, line }
    blocks.push(block)
    return block
  }
  const connect = (from, to, label) => {
    if (from === undefined || to === undefined) return
    edges.push({ from: from.id, to: to.id, label })
  }
  const entry = addBlock('entry', 'entry', symbol.range.start.line + 1)
  addBlock('exit', (options.language ?? '') === '' ? 'exit' : `exit`, symbol.range.end.line + 1)
  const exit = blocks[1]
  const walkCalls = (node, condition) => {
    if (CALL_TYPES.has(node.type)) {
      const name = callName(node)
      if (name !== undefined && name !== '') calls.push({ name, line: node.startPosition.row + 1, args: argumentCount(node), condition })
    }
    for (const child of namedChildren(node)) walkCalls(child, condition)
  }
  const walk = (statements, from) => {
    let current = from
    for (const statement of statements) {
      if (blocks.length >= MAX_BLOCKS) {
        diagnostics.push({ code: 'truncated', line: statement.startPosition.row + 1, message: `block limit reached (${MAX_BLOCKS})` })
        return current
      }
      const branch = BRANCH_TYPES.get(statement.type)
      if (branch !== undefined) {
        const condition = conditionText(statement)
        if (condition !== undefined && /^(true|false|\d+)$/.test(condition.trim())) {
          diagnostics.push({ code: 'constant_condition', line: statement.startPosition.row + 1, message: `condition is constant (${condition.trim()})` })
        }
        const header = addBlock('condition', branch === 'loop' ? `loop ${oneLine(condition ?? '')}` : `if ${oneLine(condition ?? '')}`, statement.startPosition.row + 1)
        connect(current, header, 'always')
        const join = addBlock('basic', 'join', statement.startPosition.row + 1)
        if (branch === 'loop') {
          const bodyStart = addBlock('basic', 'body', statement.startPosition.row + 1)
          connect(header, bodyStart, 'true')
          let tail = walk(statementsOf(bodyOf(statement)), bodyStart)
          if (tail !== undefined) connect(tail, header, 'back')
          connect(header, join, 'false')
        } else if (branch === 'switch') {
          const arms = namedChildren(statement).filter(child => ['switch_case', 'case_clause', 'match_arm', 'switch_rule'].includes(child.type))
          for (const arm of arms) {
            const armBlock = addBlock('basic', oneLine(arm.text), arm.startPosition.row + 1)
            connect(header, armBlock, 'case')
            walk(namedChildren(arm).filter(child => !['switch_label', 'case', 'default'].includes(child.type)), armBlock)
            connect(armBlock, join, 'always')
          }
          connect(header, join, 'default')
        } else {
          const thenStart = addBlock('basic', 'then', statement.startPosition.row + 1)
          connect(header, thenStart, 'true')
          const thenTail = walk(branchStatements(statement, 'then'), thenStart)
          if (thenTail !== undefined) connect(thenTail, join, 'always')
          const elseStart = addBlock('basic', 'else', statement.startPosition.row + 1)
          const elseStatements = branchStatements(statement, 'else')
          if (elseStatements.length > 0) {
            connect(header, elseStart, 'false')
            const elseTail = walk(elseStatements, elseStart)
            if (elseTail !== undefined) connect(elseTail, join, 'always')
          } else {
            connect(header, join, 'false')
          }
        }
        walkCalls(statement, condition === undefined ? undefined : `if (${condition})`)
        current = join
        continue
      }
      const terminator = TERMINATORS.get(statement.type)
      if (terminator !== undefined) {
        const terminal = addBlock('basic', oneLine(statement.text, 50), statement.startPosition.row + 1)
        connect(current, terminal, 'always')
        connect(terminal, exit, terminator)
        if (terminator === 'return') returns.push(statement.startPosition.row + 1)
        if (terminator === 'throw') throws.push(statement.startPosition.row + 1)
        current = undefined
        continue
      }
      const block = addBlock('basic', oneLine(statement.text), statement.startPosition.row + 1)
      connect(current, block, 'always')
      walkCalls(statement, undefined)
      current = block
    }
    return current
  }
  const body = bodyOf(declaration)
  const last = walk(statementsOf(body), entry)
  if (last !== undefined) connect(last, exit, 'always')
  if (options.hasError === true) {
    diagnostics.push({ code: 'parse_error', line: symbol.range.start.line + 1, message: 'syntax tree contains error nodes; results may be incomplete' })
  }
  return {
    symbol: { name: symbol.name, kind: symbol.kind, file: symbol.file, line: symbol.range.start.line + 1, endLine: symbol.range.end.line + 1 },
    parameters: parameterNames(declaration),
    blocks,
    edges,
    calls,
    returns,
    throws,
    diagnostics,
    metrics: metricsFor(declaration, symbol),
  }
}
