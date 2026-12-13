/**
 * Structured control-flow analysis over one declaration AST.
 *
 * The walker is grammar-agnostic: it consumes a node-role descriptor
 * (`control-flow-spec.js`) and only looks at AST structure, fields, and node
 * text. Adding a grammar means adding descriptor data, never changing this
 * module. The result is an outline of blocks, edges, calls, returns, throws,
 * and diagnostics, not a CFG with data flow.
 */

const MAX_BLOCKS = 300
const TERMINATOR_TEXT = /^(return|throw|raise|break|continue|next)\b/
const TERNARY_TYPES = new Set(['ternary_expression', 'conditional_expression'])

/** @param {any} node tree-sitter node or serialized node. @returns {any[]} Named children. */
function namedChildren(node) {
  if (node === undefined || node === null) return []
  const value = node.namedChildren
  if (Array.isArray(value)) return value
  if (typeof value === 'function') return value.call(node)
  return []
}

/** @param {any} left Node. @param {any} right Node. @returns {boolean} Whether both refer to the same AST node. */
function sameNode(left, right) {
  if (left === right) return true
  if (left === undefined || right === undefined || left === null || right === null) return false
  return left.type === right.type && left.startIndex === right.startIndex && left.endIndex === right.endIndex
}

/** @param {string} value Raw text. @param {number} [limit] Max characters. @returns {string} One line. */
function oneLine(value, limit = 60) {
  const compact = String(value ?? '').replace(/\s+/g, ' ').trim()
  return compact.length > limit ? `${compact.slice(0, limit - 1)}…` : compact
}

/** @param {string} value Raw text. @returns {string} Text without one pair of outer parentheses. */
function stripOuterParens(value) {
  const trimmed = String(value ?? '').trim()
  if (trimmed.startsWith('(') && trimmed.endsWith(')')) return trimmed.slice(1, -1).trim()
  return trimmed
}

/** @param {any} node tree-sitter node. @returns {number} One-based line. */
function lineOf(node) {
  return node.startPosition.row + 1
}

/** @param {any} node Call node. @returns {string | undefined} Callee name. */
function callName(node) {
  const named = node.childForFieldName('name')
  if (named !== null && node.type === 'command') return named.text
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

/** @param {any} node Call node. @returns {number} Argument count. */
function argumentCount(node) {
  const args = node.childForFieldName('arguments')
  if (args !== null) return namedChildren(args).length
  if (node.type === 'command') return Math.max(0, namedChildren(node).length - 1)
  return 0
}

/** @param {string[]} list Node types. @param {string} type Candidate. @returns {boolean} Whether listed. */
function includes(list, type) {
  return list.includes(type)
}

/** @param {any} node AST node. @param {object} spec Descriptor. @returns {'if'|'loop'|'switch'|undefined} Branch kind. */
function branchKind(node, spec) {
  if (includes(spec.if, node.type)) return 'if'
  if (includes(spec.loop, node.type)) return 'loop'
  if (includes(spec.switch, node.type)) return 'switch'
  if (includes(spec.try ?? ['try_statement', 'try'], node.type)) return 'try'
  return undefined
}

/** @param {any} node AST node. @param {object} spec Descriptor. @returns {string|undefined} Terminator kind. */
function terminatorKind(node, spec) {
  if (includes(spec.return, node.type)) return 'return'
  if (includes(spec.throw, node.type)) return 'throw'
  if (includes(spec.break, node.type)) return 'break'
  if (includes(spec.continue, node.type)) return 'continue'
  if (spec.terminatorText === true && TERMINATOR_TEXT.test(String(node.text ?? '').trimStart())) {
    const keyword = String(node.text).trimStart().match(TERMINATOR_TEXT)?.[1]
    if (keyword === 'return') return 'return'
    if (keyword === 'throw' || keyword === 'raise') return 'throw'
    if (keyword === 'break') return 'break'
    if (keyword === 'continue' || keyword === 'next') return 'continue'
  }
  return undefined
}

/** @param {any} node AST node. @param {string[]} fields Candidate field names. @returns {any | undefined} First present child. */
function firstField(node, fields) {
  for (const field of fields) {
    const child = node.childForFieldName(field)
    if (child !== null) return child
  }
  return undefined
}

/**
 * Find the declaration body.
 * @param {any} declaration Declaration node.
 * @param {object} spec Descriptor.
 * @returns {any | undefined} Body node.
 */
export function declarationBody(declaration, spec) {
  const byField = firstField(declaration, spec.bodyFields)
  if (byField !== undefined) return byField
  const children = namedChildren(declaration)
  for (let index = children.length - 1; index >= 0; index--) {
    if (includes(spec.bodyTypes, children[index].type)) return children[index]
  }
  return undefined
}

/**
 * Flatten grouping nodes into their contained statements.
 * @param {any} node Grouping or statement node.
 * @param {object} spec Descriptor.
 * @returns {any[]} Statements.
 */
export function flattenStatements(node, spec) {
  const out = []
  if (Array.isArray(node)) {
    for (const item of node) out.push(...flattenStatements(item, spec))
    return out
  }
  const visit = child => {
    if (includes(spec.containers, child.type)) {
      for (const grand of namedChildren(child)) visit(grand)
      return
    }
    out.push(child)
  }
  if (node === undefined || node === null) return out
  if (includes(spec.containers, node.type)) {
    for (const child of namedChildren(node)) visit(child)
    return out
  }
  out.push(node)
  return out
}

/** @param {any} node Branch node. @param {object} spec Descriptor. @param {'if'|'loop'} [kind] Branch kind. @returns {any | undefined} Condition node. */
function conditionOf(node, spec, kind = 'if') {
  const fields = kind === 'loop' ? ['condition'] : spec.conditionFields
  const byField = firstField(node, fields)
  if (byField !== undefined) return unwrapCondition(byField, spec)
  const byType = namedChildren(node).find(child => includes(spec.conditionTypes, child.type))
  if (byType !== undefined) return unwrapCondition(byType, spec)
  if (kind === 'loop' && !/while|until/.test(String(node.type))) return undefined
  return unwrapCondition(namedChildren(node)[0], spec)
}

/** @param {any} node Condition wrapper. @param {object} spec Descriptor. @returns {any} Inner condition. */
function unwrapCondition(node, spec) {
  if (includes(spec.conditionTypes, node.type) && node.type !== 'parenthesized_expression') {
    const value = node.childForFieldName('value')
    if (value !== null) return value
    const inner = namedChildren(node)[0]
    if (inner !== undefined) return unwrapCondition(inner, spec)
  }
  return node
}

/** @param {any} node Switch node. @param {object} spec Descriptor. @returns {any | undefined} Subject node. */
function switchSubject(node, spec) {
  const byField = firstField(node, spec.subjectFields)
  if (byField !== undefined) return unwrapCondition(byField, spec)
  const byType = namedChildren(node).find(child => includes(spec.subjectTypes, child.type))
  if (byType !== undefined) return unwrapCondition(byType, spec)
  return undefined
}

/** @param {any} node Branch node. @param {object} spec Descriptor. @returns {{then: any[], else: any[]}} Branch statements. */
function ifParts(node, spec) {
  const children = namedChildren(node)
  const condition = conditionOf(node, spec, 'if')
  const elseNode = children.find(child => includes(spec.elseTypes, child.type))
  if (spec.ifBetweenElse === true) {
    const start = condition === undefined ? 0 : children.findIndex(child => sameNode(child, condition))
    const end = elseNode === undefined ? children.length : children.findIndex(child => sameNode(child, elseNode))
    return {
      then: flattenStatements(children.slice(start + 1, end), spec),
      else: flattenStatements(elseNode, spec),
    }
  }
  let consequence = firstField(node, spec.consequenceFields)
  if (consequence === undefined && spec.consequenceIndex !== null) consequence = children[spec.consequenceIndex]
  if (consequence === undefined) consequence = children.find(child => !sameNode(child, condition) && !sameNode(child, elseNode))
  let alternative = firstField(node, spec.alternativeFields)
  if (alternative === undefined && spec.alternativeIndex !== null) alternative = children[spec.alternativeIndex]
  const alternatives = []
  if (alternative !== undefined) alternatives.push(alternative)
  for (const child of children) {
    if (!includes(spec.elseTypes, child.type)) continue
    if (sameNode(child, consequence) || alternatives.some(item => sameNode(item, child))) continue
    alternatives.push(child)
  }
  return {
    then: flattenStatements(consequence, spec),
    else: alternatives.flatMap(item => flattenStatements(item, spec)),
  }
}

/** @param {any} node Loop node. @param {object} spec Descriptor. @returns {any | undefined} Loop body. */
function loopBody(node, spec) {
  const byField = firstField(node, spec.bodyFields)
  if (byField !== undefined) return byField
  const children = namedChildren(node)
  for (let index = children.length - 1; index >= 0; index--) {
    if (includes(spec.bodyTypes, children[index].type)) return children[index]
  }
  return undefined
}

/** @param {any} node Loop node. @returns {string} Header text before the body. */
function loopHeader(node) {
  const cut = String(node.text).search(/\{|\bdo\b|\n/)
  return cut >= 0 ? String(node.text).slice(0, cut) : String(node.text)
}

/** @param {any} node Switch node. @param {object} spec Descriptor. @returns {any[]} Arm nodes. */
function switchArms(node, spec) {
  const arms = []
  const subject = switchSubject(node, spec)
  const visit = child => {
    if (includes(spec.armTypes, child.type)) {
      arms.push(child)
      return
    }
    if (includes(spec.switchContainers, child.type)) {
      for (const grand of namedChildren(child)) visit(grand)
    }
  }
  for (const child of namedChildren(node)) {
    if (sameNode(child, subject)) continue
    visit(child)
  }
  if (spec.chainedArms === true) {
    let last = arms[arms.length - 1]
    while (last !== undefined) {
      const next = last.childForFieldName('alternative')
      if (next === null || !includes(spec.armTypes, next.type)) break
      arms.push(next)
      last = next
    }
  }
  return arms
}

/** @param {any} arm Arm node. @param {object} spec Descriptor. @returns {{label: string, isDefault: boolean, statements: any[]}} Arm parts. */
function armParts(arm, spec) {
  const children = namedChildren(arm)
  const defaultType = includes(spec.defaultArmTypes, arm.type) || /^default\b/.test(String(arm.text).trim())
  let labelNode
  if (!defaultType) {
    labelNode = children.find(child => includes(spec.armLabelTypes, child.type))
    if (labelNode === undefined) labelNode = firstField(arm, spec.armLabelFields)
    if (labelNode === undefined && spec.armFirstChildIsLabel === true) labelNode = children[0]
  }
  const labelText = labelNode === undefined ? undefined : String(labelNode.text).trim()
  const isDefault = defaultType
    || (labelText !== undefined && (labelText === 'default' || labelText === '*' || labelText === '_'))
    || (spec.armDefaultWhenMissingLabel === true && labelNode === undefined)
  const statements = children.filter(child => !sameNode(child, labelNode))
  return {
    label: isDefault ? 'default' : oneLine(labelText ?? arm.text, 40),
    isDefault,
    statements: flattenStatements(statements.length === 1 ? statements[0] : statements, spec),
  }
}

/**
 * Read parameter names from a declaration.
 * @param {any} declaration Declaration node.
 * @param {object} spec Descriptor.
 * @returns {string[]} Parameter names.
 */
export function parameterNames(declaration, spec) {
  const params = firstField(declaration, spec.parameterFields ?? ['parameters', 'formal_parameters', 'parameter_list', 'function_value_parameters', 'function_parameter_declaration'])
  if (params === undefined) return []
  return namedChildren(params)
    .map(child => child.childForFieldName('pattern')?.text
      ?? child.childForFieldName('name')?.text
      ?? child.text.replace(/:.*$/, '').trim())
    .filter(name => name !== '')
}

/**
 * Analyze one declaration.
 * @param {any} declaration Declaration node.
 * @param {object} symbol Code-map symbol.
 * @param {object} spec Grammar descriptor.
 * @param {{hasError?: boolean}} [options] Analysis options.
 * @returns {object} Control-flow report.
 */
export function controlFlowFor(declaration, symbol, spec, options = {}) {
  const blocks = []
  const edges = []
  const calls = []
  const returns = []
  const throws = []
  const diagnostics = []
  const seenCalls = new Set()
  let nextBlock = 0
  let truncated = false
  const addBlock = (kind, label, line) => {
    const block = { id: `b${nextBlock++}`, kind, label, line }
    blocks.push(block)
    return block
  }
  const connect = (from, to, label) => {
    if (from === undefined || to === undefined) return
    if (edges.some(edge => edge.from === from.id && edge.to === to.id && edge.label === label)) return
    edges.push({ from: from.id, to: to.id, label })
  }
  const recordCall = (node, condition) => {
    const name = callName(node)
    if (name === undefined || name === '') return
    const key = `${node.startPosition.row}:${node.startPosition.column}:${name}`
    if (seenCalls.has(key)) return
    seenCalls.add(key)
    const call = { name, line: lineOf(node), args: argumentCount(node) }
    if (condition !== undefined) call.condition = condition
    calls.push(call)
  }
  const collectCalls = (node, condition) => {
    if (node === undefined || node === null) return
    if (node.type.endsWith('call_expression') || node.type === 'call' || node.type === 'method_invocation'
      || node.type === 'function_call_expression' || node.type === 'member_call_expression'
      || node.type === 'scoped_call_expression' || node.type === 'macro_invocation' || node.type === 'command'
      || node.type === 'new_expression' || node.type === 'object_creation_expression') {
      recordCall(node, condition)
    }
    for (const child of namedChildren(node)) {
      if (branchKind(child, spec) !== undefined || terminatorKind(child, spec) !== undefined) continue
      collectCalls(child, condition)
    }
  }
  const entry = addBlock('entry', 'entry', symbol.range.start.line + 1)
  const exit = addBlock('exit', 'exit', symbol.range.end.line + 1)
  const body = declarationBody(declaration, spec)
  if (body === undefined) {
    diagnostics.push({ code: 'no_body', line: symbol.range.start.line + 1, message: 'declaration has no body; nothing to analyze' })
    connect(entry, exit, 'always')
    return report(false)
  }
  const rootContext = { condition: undefined, breakTarget: undefined, continueTarget: undefined, parent: undefined }
  const derive = (context, overrides) => ({
    condition: overrides.condition ?? context.condition,
    breakTarget: overrides.breakTarget ?? context.breakTarget,
    continueTarget: overrides.continueTarget ?? context.continueTarget,
    parent: context,
  })
  const resolveTarget = (context, key) => {
    let current = context
    while (current !== undefined) {
      if (current[key] !== undefined) return current[key]
      current = current.parent
    }
    return undefined
  }
  const walk = (statements, from, context, entryLabel) => {
    let current = from
    let label = entryLabel ?? 'always'
    let unreachableReported = false
    for (const statement of statements) {
      if (blocks.length >= MAX_BLOCKS) {
        if (!truncated) {
          truncated = true
          diagnostics.push({ code: 'truncated', line: lineOf(statement), message: `block limit reached (${MAX_BLOCKS})` })
        }
        return current
      }
      const kind = branchKind(statement, spec)
      if (kind !== undefined) {
        current = walkBranch(statement, kind, current, label, context)
        label = 'always'
        continue
      }
      const terminator = terminatorKind(statement, spec)
      if (terminator !== undefined) {
        if (current === undefined) {
          if (!unreachableReported) {
            unreachableReported = true
            diagnostics.push({ code: 'unreachable', line: lineOf(statement), message: 'statement is unreachable after a terminator' })
          }
          continue
        }
        const terminal = addBlock('basic', oneLine(statement.text, 50), lineOf(statement))
        connect(current, terminal, label)
        collectCalls(statement, context.condition)
        if (terminator === 'return') returns.push(lineOf(statement))
        if (terminator === 'throw') throws.push(lineOf(statement))
        const target = terminator === 'break'
          ? resolveTarget(context, 'breakTarget')
          : terminator === 'continue'
            ? resolveTarget(context, 'continueTarget')
            : exit
        if (target === undefined) {
          diagnostics.push({ code: 'orphan_jump', line: lineOf(statement), message: `${terminator} has no enclosing loop or switch` })
          connect(terminal, exit, terminator)
        } else {
          connect(terminal, target, terminator)
        }
        current = undefined
        label = 'always'
        continue
      }
      if (current === undefined) {
        if (!unreachableReported) {
          unreachableReported = true
          diagnostics.push({ code: 'unreachable', line: lineOf(statement), message: 'statement is unreachable after a terminator' })
        }
        continue
      }
      const block = addBlock('basic', oneLine(statement.text), lineOf(statement))
      connect(current, block, label)
      collectCalls(statement, context.condition)
      current = block
      label = 'always'
    }
    return current
  }
  /** @param {any} node Try node. @returns {{body: any, catches: any[], finalizer: any}} Try parts. */
  const tryParts = node => {
    const body = node.childForFieldName('body') ?? namedChildren(node).find(child => includes(spec.bodyTypes, child.type))
    const catches = namedChildren(node).filter(child => includes(spec.catch ?? ['catch_clause', 'except_clause'], child.type))
    const finalizer = namedChildren(node).find(child => includes(spec.finally ?? ['finally_clause', 'finally'], child.type))
    return { body, catches, finalizer }
  }
  const walkTry = (statement, from, edgeLabel, context) => {
    const header = addBlock('basic', 'try', lineOf(statement))
    connect(from, header, edgeLabel)
    const join = addBlock('basic', 'try join', lineOf(statement))
    const { body, catches, finalizer } = tryParts(statement)
    const bodyTail = walk(flattenStatements(body ?? statement, spec), header, context, 'always')
    if (bodyTail !== undefined) connect(bodyTail, join, 'always')
    for (const handler of catches) {
      const handlerBlock = addBlock('basic', oneLine(handler.text, 40), lineOf(handler))
      connect(header, handlerBlock, 'throw')
      const handlerBody = handler.childForFieldName('body')
        ?? namedChildren(handler).find(child => includes(spec.bodyTypes, child.type))
      const handlerTail = walk(flattenStatements(handlerBody ?? handler, spec), handlerBlock, derive(context, {
        condition: `catch (${oneLine(handler.text, 30)})`,
      }), 'always')
      if (handlerTail !== undefined) connect(handlerTail, join, 'always')
    }
    if (finalizer === undefined) return join
    return walk(flattenStatements(finalizer, spec), join, context, 'always') ?? join
  }
  const walkBranch = (statement, kind, from, edgeLabel, context) => {
    if (kind === 'try') return walkTry(statement, from, edgeLabel, context)
    if (kind === 'if') {
      const condition = conditionOf(statement, spec, 'if')
      const conditionText = condition === undefined ? '' : oneLine(stripOuterParens(condition.text))
      const header = addBlock('condition', `if (${conditionText})`, lineOf(statement))
      connect(from, header, edgeLabel)
      if (condition !== undefined) collectCalls(condition, conditionText === '' ? undefined : `if (${conditionText})`)
      const join = addBlock('basic', 'join', lineOf(statement))
      const parts = ifParts(statement, spec)
      const thenTail = walk(parts.then, header, derive(context, {
        condition: conditionText === '' ? context.condition : `if (${conditionText})`,
      }), 'true')
      if (thenTail !== undefined) connect(thenTail, join, 'always')
      let elseTail
      if (parts.else.length > 0) {
        elseTail = walk(parts.else, header, derive(context, {
          condition: conditionText === '' ? context.condition : `!(${conditionText})`,
        }), 'false')
        if (elseTail !== undefined) connect(elseTail, join, 'always')
      } else {
        connect(header, join, 'false')
      }
      // Both branches terminating leaves the join unreachable; do not emit a
      // dead block for the statements after the if.
      if (thenTail === undefined && elseTail === undefined && parts.else.length > 0) return undefined
      return join
    }
    if (kind === 'loop') {
      const condition = conditionOf(statement, spec, 'loop')
      const conditionText = condition === undefined ? '' : oneLine(stripOuterParens(condition.text))
      const header = addBlock('condition', condition === undefined
        ? oneLine(loopHeader(statement).replace(/:\s*$/, '').trim(), 50)
        : `loop (${conditionText})`, lineOf(statement))
      const join = addBlock('basic', 'join', lineOf(statement))
      const loopContext = derive(context, {
        condition: conditionText === '' ? context.condition : `if (${conditionText})`,
        breakTarget: join,
        continueTarget: header,
      })
      connect(from, header, edgeLabel)
      if (condition !== undefined) collectCalls(condition, conditionText === '' ? undefined : `if (${conditionText})`)
      const isDoWhile = String(statement.type).includes('do')
      const bodyStart = addBlock('basic', 'body', lineOf(statement))
      if (isDoWhile) {
        const bodyTail = walk(flattenStatements(loopBody(statement, spec), spec), bodyStart, loopContext, 'always')
        connect(header, bodyStart, 'back')
        if (bodyTail !== undefined) connect(bodyTail, header, 'always')
      } else {
        connect(header, bodyStart, 'true')
        const bodyTail = walk(flattenStatements(loopBody(statement, spec), spec), bodyStart, loopContext, 'always')
        if (bodyTail !== undefined) connect(bodyTail, header, 'back')
      }
      connect(header, join, 'false')
      return join
    }
    const subject = switchSubject(statement, spec)
    const subjectText = subject === undefined ? '' : oneLine(stripOuterParens(subject.text))
    const header = addBlock('condition', `switch (${subjectText})`, lineOf(statement))
    connect(from, header, edgeLabel)
    if (subject !== undefined) collectCalls(subject, subjectText === '' ? undefined : `switch (${subjectText})`)
    const join = addBlock('basic', 'switch join', lineOf(statement))
    const arms = switchArms(statement, spec)
    let hasDefault = false
    let reachable = false
    for (const arm of arms) {
      const parts = armParts(arm, spec)
      if (parts.isDefault) hasDefault = true
      const armBlock = addBlock('basic', parts.label, lineOf(arm))
      connect(header, armBlock, parts.isDefault ? 'default' : 'case')
      const armTail = walk(parts.statements, armBlock, derive(context, {
        condition: subjectText === '' ? context.condition : `switch (${subjectText})`,
        breakTarget: join,
      }), 'always')
      if (armTail !== undefined) {
        reachable = true
        connect(armTail, join, 'always')
      }
    }
    if (!hasDefault) {
      reachable = true
      connect(header, join, 'default')
    }
    return reachable ? join : undefined
  }
  const last = walk(flattenStatements(body, spec), entry, rootContext, 'always')
  if (last !== undefined) connect(last, exit, 'always')
  if (options.hasError === true) {
    diagnostics.push({ code: 'parse_error', line: symbol.range.start.line + 1, message: 'syntax tree contains error nodes; results may be incomplete' })
  }
  return report(true)

  /** @param {boolean} hasBody Whether the declaration has a body. @returns {object} Report. */
  function report(hasBody) {
    const parameters = parameterNames(declaration, spec)
    return {
      symbol: { name: symbol.name, kind: symbol.kind, file: symbol.file, line: symbol.range.start.line + 1, endLine: symbol.range.end.line + 1 },
      parameters,
      blocks,
      edges,
      calls,
      returns,
      throws,
      diagnostics,
      metrics: metricsFor(declaration, symbol, spec),
      hasBody,
    }
  }
}

/**
 * Compute per-function metrics.
 * @param {any} declaration Declaration node.
 * @param {object} symbol Code-map symbol.
 * @param {object} spec Grammar descriptor.
 * @returns {object} Metrics.
 */
export function metricsFor(declaration, symbol, spec) {
  const body = declarationBody(declaration, spec)
  let decisions = 0
  let logical = 0
  const count = node => {
    if (includes(spec.if, node.type) || includes(spec.loop, node.type) || TERNARY_TYPES.has(node.type)) {
      decisions++
    } else if (includes(spec.catch ?? ['catch_clause', 'except_clause'], node.type)) {
      decisions++
    } else if (includes(spec.switch, node.type)) {
      decisions += Math.max(0, switchArms(node, spec).length - 1)
    }
    if (node.type === 'binary_expression' || node.type === 'binary') {
      const operator = node.childForFieldName('operator')?.text ?? node.childForFieldName('op')?.text
      if (operator === '&&' || operator === '||') logical++
    }
    for (const child of namedChildren(node)) count(child)
  }
  if (body !== undefined) count(body)
  const depthOf = node => {
    let deepest = 0
    for (const child of namedChildren(node)) {
      const own = includes(spec.if, child.type) || includes(spec.loop, child.type) || includes(spec.switch, child.type) || TERNARY_TYPES.has(child.type) ? 1 : 0
      deepest = Math.max(deepest, own + depthOf(child))
    }
    return deepest
  }
  const parameters = parameterNames(declaration, spec)
  return {
    name: symbol.name,
    startLine: symbol.range.start.line + 1,
    endLine: symbol.range.end.line + 1,
    lineCount: symbol.range.end.line - symbol.range.start.line + 1,
    parameterCount: parameters.length,
    cyclomaticComplexity: 1 + decisions + logical,
    nestingDepth: body === undefined ? 0 : depthOf(body),
  }
}
