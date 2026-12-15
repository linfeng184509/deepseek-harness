/**
 * AST-to-code-map extraction.
 *
 * The mapper walks one tree-sitter tree and produces the facts the index keeps:
 * symbols with stable ids, raw call sites, import bindings, and heritage edges.
 * Cross-file resolution happens later, once every file is indexed.
 *
 * Ported and generalized from the o143code `code-map/mapper.ts` model. The
 * original resolved targets while extracting; here extraction records raw facts
 * so a global symbol index can resolve them after a scan.
 */

import { createHash } from 'node:crypto'
import { extractNouns } from './nouns.js'

/** Symbol kinds kept in the index. */
export const SYMBOL_KINDS = Object.freeze([
  'module',
  'function',
  'method',
  'field',
  'class',
  'interface',
  'variable',
  'constant',
])

const ID_PREFIX = 'sym'
const MAX_DEPTH = 1000
const MAX_SYMBOLS_PER_FILE = 5_000
const MAX_CALLS_PER_FILE = 20_000
const NAME_NODE_TYPES = new Set(['identifier', 'type_identifier', 'field_identifier', 'property_identifier', 'simple_identifier', 'function_name'])
const MODIFIERS = new Set(['public', 'private', 'protected', 'abstract', 'static', 'readonly', 'override', 'async', 'final'])
const TS_PARAM_TYPES = new Set(['required_parameter', 'optional_parameter'])

/**
 * Compute a position-independent symbol id.
 * @param {string} fileId Workspace-relative file path.
 * @param {string} kind Symbol kind.
 * @param {string} name Symbol name.
 * @param {string} [parentId] Enclosing container id.
 * @param {string} [signature] Declared signature detail.
 * @returns {string} Stable id.
 */
export function computeStableId(fileId, kind, name, parentId = '', signature = '') {
  const hash = createHash('md5').update(`${fileId}|${kind}|${name}|${parentId}|${signature}`).digest('hex').slice(0, 16)
  return `${ID_PREFIX}_${hash}`
}

/**
 * Allocate an id that stays unique within one file while remaining stable.
 * @param {Set<string>} used Ids already allocated for the file.
 * @param {string} fileId Workspace-relative file path.
 * @param {string} kind Symbol kind.
 * @param {string} name Symbol name.
 * @param {string} [parentId] Enclosing container id.
 * @param {string} [signature] Declared signature detail.
 * @returns {string} Unique stable id.
 */
function allocateSymbolId(used, fileId, kind, name, parentId, signature) {
  const base = computeStableId(fileId, kind, name, parentId, signature)
  if (!used.has(base)) {
    used.add(base)
    return base
  }
  let n = 2
  while (used.has(`${base}#${n}`)) n++
  const next = `${base}#${n}`
  used.add(next)
  return next
}

/** @param {any} node tree-sitter node. */
function children(node) {
  const out = []
  for (let i = 0; i < node.childCount; i++) {
    const child = node.child(i)
    if (child !== null) out.push(child)
  }
  return out
}

/** @param {any} node tree-sitter node. */
function namedChildren(node) {
  const out = []
  for (let i = 0; i < node.childCount; i++) {
    const child = node.child(i)
    if (child !== null && child.isNamed) out.push(child)
  }
  return out
}

/** @param {any} node tree-sitter node. */
function findNameDescendant(node) {
  for (const child of children(node)) {
    if (NAME_NODE_TYPES.has(child.type)) return child.text
    const nested = findNameDescendant(child)
    if (nested !== undefined) return nested
  }
  return undefined
}

/** @param {any} node tree-sitter node. */
function getSymbolName(node) {
  const named = node.childForFieldName('name')
  if (named !== null) return named.text
  const identifier = node.childForFieldName('identifier')
  if (identifier !== null) return identifier.text
  const functionName = node.childForFieldName('function_name')
  if (functionName !== null) return functionName.text
  for (const child of children(node)) {
    if (child.type === 'identifier') return child.text
  }
  const descendant = findNameDescendant(node)
  if (descendant !== undefined) return descendant
  return node.text.slice(0, 50)
}

/** @param {any} node tree-sitter node. */
function extractModifiers(node) {
  const out = []
  for (const child of children(node)) {
    if (child.type === 'modifiers' || child.type === 'accessibility_modifier') {
      out.push(child.text.trim())
      continue
    }
    if (!child.isNamed && MODIFIERS.has(child.text.trim())) out.push(child.text.trim())
  }
  return out
}

/** @param {any} node tree-sitter node. */
function extractParamTypes(node) {
  const params = node.childForFieldName('parameters')
  if (params === null) return []
  const out = []
  for (const param of children(params)) {
    if (!TS_PARAM_TYPES.has(param.type)) continue
    const name = param.childForFieldName('pattern')?.text ?? '?'
    const typeNode = param.childForFieldName('type')
    const type = typeNode === null || typeNode === undefined ? 'any' : typeNode.text.replace(/^:\s*/, '')
    out.push(`${name}: ${type}`)
  }
  return out
}

/** @param {any} node tree-sitter node. */
function extractReturnType(node) {
  const typeNode = node.childForFieldName('return_type') ?? node.childForFieldName('type')
  if (typeNode === null || typeNode === undefined) return undefined
  return typeNode.text.replace(/^:\s*/, '')
}

/** @param {any} node tree-sitter node. */
function compactText(text, limit = 120) {
  const normalized = text.replace(/\s+/g, ' ').trim()
  return normalized.length > limit ? `${normalized.slice(0, limit - 1)}…` : normalized
}

/**
 * Build the declared detail string for a callable.
 * @param {any} node tree-sitter node.
 * @param {string} kind Symbol kind.
 * @returns {string | undefined} Detail such as `public (a: string): void`.
 */
function callableDetail(node, kind) {
  if (kind !== 'method' && kind !== 'function') return undefined
  const mods = extractModifiers(node)
  const typed = extractParamTypes(node)
  const paramsNode = node.childForFieldName('parameters')
  const params = typed.length > 0 ? typed.join(', ') : paramsNode === null ? '' : compactText(paramsNode.text)
  let detail = params === '' ? '' : `(${params})`
  if (mods.length > 0) detail = detail === '' ? mods.join(' ') : `${mods.join(' ')} ${detail}`
  const returnType = extractReturnType(node)
  if (returnType !== undefined) detail = detail === '' ? `: ${returnType}` : `${detail}: ${returnType}`
  return detail === '' ? undefined : detail
}

/**
 * Create one symbol record.
 * @param {string} fileId Workspace-relative file path.
 * @param {any} node Declaring tree-sitter node.
 * @param {string} kind Symbol kind.
 * @param {Set<string>} used Allocated ids for this file.
 * @param {string} [parentId] Enclosing container id.
 * @returns {{id: string, name: string, kind: string, file: string, range: object, detail?: string, parent?: string}} Symbol.
 */
function createSymbol(fileId, node, kind, used, parentId) {
  const name = getSymbolName(node)
  const detail = callableDetail(node, kind)
  const id = allocateSymbolId(used, fileId, kind, name, parentId, detail)
  const symbol = {
    id,
    name,
    kind,
    file: fileId,
    range: {
      start: { line: node.startPosition.row, col: node.startPosition.column },
      end: { line: node.endPosition.row, col: node.endPosition.column },
    },
  }
  if (detail !== undefined) symbol.detail = detail
  if (parentId !== undefined) symbol.parent = parentId
  return symbol
}

/**
 * Extract callable members from one container node.
 * @param {string} fileId Workspace-relative file path.
 * @param {any} node Container node.
 * @param {string} parentId Container symbol id.
 * @param {Set<string>} used Allocated ids.
 * @param {readonly string[]} functionTypes Callable node types.
 * @returns {object[]} Method symbols.
 */
function extractMethods(fileId, node, parentId, used, functionTypes) {
  const out = []
  for (const child of children(node)) {
    if (functionTypes.includes(child.type) || child.type === 'function_item' || child.type === 'function_definition') {
      out.push(createSymbol(fileId, child, 'method', used, parentId))
    }
    if (child.type === 'class_body' || child.type === 'declaration_list' || child.type === 'field_declaration_list' || child.type === 'enum_body' || child.type === 'interface_body') {
      out.push(...extractMethods(fileId, child, parentId, used, functionTypes))
    }
  }
  return out
}

/**
 * Extract declared fields from one container body.
 * @param {string} fileId Workspace-relative file path.
 * @param {any} node Container node.
 * @param {string} parentId Container symbol id.
 * @param {Set<string>} used Allocated ids.
 * @param {readonly string[]} fieldTypes Field node types.
 * @param {boolean} statementFields Whether field nodes nest inside a body statement.
 * @returns {object[]} Field symbols.
 */
function extractFields(fileId, node, parentId, used, fieldTypes, statementFields) {
  const out = []
  for (const child of children(node)) {
    if (fieldTypes.includes(child.type)) out.push(createSymbol(fileId, child, 'field', used, parentId))
    if (statementFields && (child.type === 'expression_statement' || child.type === 'block')) {
      out.push(...extractFields(fileId, child, parentId, used, fieldTypes, statementFields))
    }
    if (child.type === 'class_body' || child.type === 'declaration_list' || child.type === 'field_declaration_list' || child.type === 'interface_body' || child.type === 'enum_body') {
      out.push(...extractFields(fileId, child, parentId, used, fieldTypes, statementFields))
    }
  }
  return out
}

const BRANCH_TYPES = new Map([
  ['if_statement', 'if'],
  ['if_expression', 'if'],
  ['ternary_expression', 'if'],
  ['conditional_expression', 'if'],
  ['switch_statement', 'switch'],
  ['switch_expression', 'switch'],
  ['match_expression', 'switch'],
  ['for_statement', 'loop'],
  ['for_in_statement', 'loop'],
  ['for_expression', 'loop'],
  ['while_statement', 'loop'],
  ['while_expression', 'loop'],
  ['do_statement', 'loop'],
  ['loop_expression', 'loop'],
])

/** @param {any} node tree-sitter node. */
function branchKeyword(node) {
  return BRANCH_TYPES.get(node.type)
}

/** @param {any} node tree-sitter node. */
function conditionText(node) {
  const condition = node.childForFieldName('condition')
  if (condition !== null) return condition.text
  const value = node.childForFieldName('value')
  if (value !== null) return value.text
  const right = node.childForFieldName('right')
  if (right !== null) return right.text
  const subject = node.childForFieldName('subject')
  if (subject !== null) return subject.text
  return undefined
}

/** @param {string} text */
function stripOuterParens(text) {
  const trimmed = text.trim()
  if (trimmed.startsWith('(') && trimmed.endsWith(')')) return trimmed.slice(1, -1).trim()
  return trimmed
}

/** @param {any} node tree-sitter node. */
function headBeforeBody(node) {
  let out = ''
  for (let i = 0; i < node.childCount; i++) {
    const child = node.child(i)
    if (child === null) continue
    const field = node.fieldNameForChild(i)
    if (field === 'body' || field === 'consequence') break
    out += child.text
  }
  return out === '' ? undefined : out
}

/** @param {any} node tree-sitter node. */
function branchHead(node) {
  const keyword = branchKeyword(node)
  if (keyword === 'if') {
    const condition = conditionText(node)
    return condition === undefined ? undefined : `if (${stripOuterParens(compactText(condition, 80))})`
  }
  if (keyword === 'switch') {
    const condition = conditionText(node)
    return condition === undefined ? undefined : `switch (${stripOuterParens(compactText(condition, 80))})`
  }
  if (keyword === 'loop') {
    const condition = conditionText(node)
    if (condition !== undefined) return `while (${stripOuterParens(compactText(condition, 80))})`
    const head = headBeforeBody(node)
    return head === undefined ? undefined : compactText(head, 80)
  }
  return undefined
}

/**
 * Compose the branch conditions enclosing a node.
 * @param {any} node tree-sitter node.
 * @returns {string | undefined} `if (x) && else !(y)` style label.
 */
function computeCondition(node) {
  const parts = []
  let current = node.parent
  let previous = node
  while (current !== null) {
    if (branchKeyword(current) !== undefined) {
      const alternative = current.childForFieldName('alternative') ?? current.childForFieldName('else_clause')
      const negated = current.type === 'if_statement' && alternative !== null && previous.id === alternative.id
      if (negated) {
        const condition = conditionText(current)
        if (condition !== undefined) parts.push(`else !(${stripOuterParens(compactText(condition, 60))})`)
      } else {
        const head = branchHead(current)
        if (head !== undefined) parts.push(head)
      }
    }
    previous = current
    current = current.parent
  }
  if (parts.length === 0) return undefined
  return parts.reverse().join(' && ')
}

/** @param {any} node tree-sitter node. */
function objectFirstSegment(node) {
  if (NAME_NODE_TYPES.has(node.type) || node.type === 'identifier') return node.text
  let current = node
  while (current !== null) {
    const object = current.childForFieldName('object') ?? current.childForFieldName('value')
    if (object === null) return undefined
    current = object
  }
  return NAME_NODE_TYPES.has(current.type) || current.type === 'identifier' ? current.text : undefined
}

/**
 * Read the callee of a call node in a language-neutral way.
 * @param {any} node Call node.
 * @returns {{name: string, carrier?: string} | undefined} Callee reference.
 */
function calleeRef(node) {
  if (node.type === 'command') {
    const nameNode = node.childForFieldName('name')
      ?? children(node).find(child => child.type === 'command_name' || child.type === 'word')
    return nameNode === undefined || nameNode === null ? undefined : { name: nameNode.text }
  }
  if (node.type === 'call' || node.type === 'method_call') {
    const method = node.childForFieldName('method')
    if (method !== null) {
      const receiver = node.childForFieldName('receiver')
      if (receiver === null) return { name: method.text }
      return { name: method.text, carrier: objectFirstSegment(receiver) }
    }
  }
  if (node.type === 'method_invocation') {
    const name = node.childForFieldName('name')
    if (name === null) return undefined
    const object = node.childForFieldName('object')
    if (object === null) return { name: name.text }
    const root = objectFirstSegment(object) ?? (NAME_NODE_TYPES.has(object.type) ? object.text : undefined)
    return root === undefined ? { name: name.text } : { name: name.text, carrier: root }
  }
  if (node.type === 'object_creation_expression') {
    const type = node.childForFieldName('type')
    return type === null ? undefined : { name: type.text, carrier: type.text }
  }
  const calleeNode = node.childForFieldName('function') ?? node.childForFieldName('name') ?? node.childForFieldName('constructor')
  if (calleeNode === null) {
    for (const child of children(node)) {
      if (child.type === 'identifier' || child.type === 'member_expression' || child.type === 'attribute' || child.type === 'selector_expression' || child.type === 'field_expression') {
        return calleeRefNode(child)
      }
    }
    return undefined
  }
  return calleeRefNode(calleeNode)
}

/** @param {any} node Callee expression node. */
function calleeRefNode(node) {
  if (node.type === 'identifier' || NAME_NODE_TYPES.has(node.type)) return { name: node.text }
  const propertyTypes = ['member_expression', 'attribute', 'selector_expression', 'field_expression', 'field_access', 'navigation_expression']
  if (propertyTypes.includes(node.type)) {
    const property = node.childForFieldName('property') ?? node.childForFieldName('field') ?? node.childForFieldName('attribute') ?? node.childForFieldName('field_name')
    const object = node.childForFieldName('object') ?? node.childForFieldName('value') ?? node.childForFieldName('operand')
    if (property === null) return undefined
    if (object === null) return { name: property.text }
    if (object.type === 'this' || object.type === 'super' || object.type === 'self') {
      return { name: property.text, carrier: object.type === 'self' ? 'this' : object.type }
    }
    const root = objectFirstSegment(object)
    return root === undefined ? { name: property.text } : { name: property.text, carrier: root }
  }
  for (const child of children(node)) {
    const nested = calleeRefNode(child)
    if (nested !== undefined) return nested
  }
  return undefined
}

/**
 * Find the id of the symbol declared exactly at one node.
 * @param {object[]} symbols Symbols of the file.
 * @param {any} node Declaring node.
 * @returns {string | undefined} Symbol id.
 */
function symbolAtNode(symbols, node) {
  const start = node.startPosition
  const found = symbols.find(symbol =>
    (symbol.kind === 'function' || symbol.kind === 'method' || symbol.kind === 'module')
    && symbol.range.start.line === start.row
    && symbol.range.start.col === start.column)
  return found?.id
}

/**
 * Ensure a file-level module symbol exists so top-level calls have a source.
 * @param {object[]} symbols Symbols of the file.
 * @param {string} fileId Workspace-relative file path.
 * @param {any} root Root node.
 * @returns {string} Module symbol id.
 */
function ensureModuleSymbol(symbols, fileId, root) {
  const existing = symbols.find(symbol => symbol.kind === 'module')
  if (existing !== undefined) return existing.id
  const name = fileId.split(/[\\/]/).pop() ?? fileId
  const symbol = {
    id: computeStableId(fileId, 'module', name),
    name,
    kind: 'module',
    file: fileId,
    range: {
      start: { line: root.startPosition.row, col: root.startPosition.column },
      end: { line: root.endPosition.row, col: root.endPosition.column },
    },
  }
  symbols.push(symbol)
  return symbol.id
}

/** @param {any} node tree-sitter node. */
function isCallNode(node, callTypes) {
  return callTypes.includes(node.type)
}

/** @param {any} node tree-sitter node. */
function stripQuotes(text) {
  return text.replace(/^['"]|['"]$/g, '')
}

/** @param {any} node tree-sitter node. @param {Map<string,string>} imports */
function extractTsImport(node, imports) {
  const source = node.childForFieldName('source')
  if (source === null) return
  const pkg = stripQuotes(source.text)
  if (pkg === '') return
  let clause = node.childForFieldName('import_clause')
  if (clause === null) {
    clause = children(node).find(child => child.type === 'import_clause') ?? null
  }
  if (clause === null) {
    const name = node.childForFieldName('name')
    if (name !== null) imports.set(name.text, pkg)
    return
  }
  const defaultName = clause.childForFieldName('name')
  if (defaultName !== null) imports.set(defaultName.text, pkg)
  for (const child of children(clause)) {
    if (child.type === 'named_imports') {
      for (const spec of children(child)) {
        if (spec.type !== 'import_specifier') continue
        const local = spec.childForFieldName('alias') ?? spec.childForFieldName('name')
        if (local !== null) imports.set(local.text, pkg)
      }
    } else if (child.type === 'namespace_import') {
      let namespace = child.childForFieldName('name')
      if (namespace === null) {
        namespace = children(child).find(candidate => candidate.type === 'identifier' && candidate.isNamed) ?? null
      }
      if (namespace !== null) imports.set(namespace.text, pkg)
    } else if (child.type === 'identifier' && child.isNamed) {
      imports.set(child.text, pkg)
    }
  }
}

/** @param {any} spec Python import spec. @param {Map<string,string>} imports @param {string} module */
function addPythonSpec(spec, imports, module) {
  if (spec.type === 'identifier') {
    imports.set(spec.text, module)
    return
  }
  if (spec.type === 'dotted_name') {
    const parts = spec.text.split('.')
    imports.set(parts[parts.length - 1], module)
    return
  }
  if (spec.type === 'aliased_import') {
    const name = spec.childForFieldName('name')
    const alias = spec.childForFieldName('alias')
    if (name !== null && alias !== null) {
      imports.set(alias.text, name.text)
      return
    }
    if (name !== null) {
      const parts = name.text.split('.')
      imports.set(parts[parts.length - 1], module)
    }
    return
  }
  const identifier = children(spec).find(child => child.type === 'identifier')
  if (identifier !== undefined) imports.set(identifier.text, module)
}

/** @param {any} node tree-sitter node. @param {Map<string,string>} imports */
function extractPythonImport(node, imports) {
  if (node.type === 'import_statement') {
    for (const child of children(node)) {
      if (child.type === 'dotted_name') {
        const parts = child.text.split('.')
        imports.set(parts[parts.length - 1], child.text)
      } else if (child.type === 'aliased_import') {
        const name = child.childForFieldName('name')
        const alias = child.childForFieldName('alias')
        if (name !== null && alias !== null) imports.set(alias.text, name.text)
      }
    }
    return
  }
  if (node.type !== 'import_from_statement') return
  const moduleNode = node.childForFieldName('module_name') ?? node.childForFieldName('module')
  const module = moduleNode?.text ?? ''
  const specs = []
  let sawImport = false
  for (const child of children(node)) {
    if (child.type === 'import') {
      sawImport = true
      continue
    }
    if (!sawImport) continue
    if (child.type === 'import_from_list' || child.type === 'import_list') {
      specs.push(...children(child))
    } else {
      specs.push(child)
    }
  }
  for (const spec of specs) addPythonSpec(spec, imports, module)
}

/** @param {any} node tree-sitter node. @param {Map<string,string>} imports */
function extractGoImport(node, imports) {
  for (const child of children(node)) {
    if (child.type !== 'import_spec') continue
    const pathNode = child.childForFieldName('path')
    if (pathNode === null) continue
    const pkg = stripQuotes(pathNode.text)
    if (pkg === '') continue
    const nameNode = child.childForFieldName('name')
    if (nameNode !== null && nameNode.type !== '_') {
      imports.set(nameNode.text, pkg)
    } else {
      const parts = pkg.split('/')
      imports.set(parts[parts.length - 1], pkg)
    }
  }
}

/** @param {any} node tree-sitter node. @param {Map<string,string>} imports */
function extractRustImport(node, imports) {
  const argument = node.childForFieldName('argument')
  const text = argument?.text ?? ''
  if (text === '') return
  const braceIndex = text.indexOf('{')
  if (braceIndex < 0) {
    const parts = text.split('::')
    const last = parts[parts.length - 1]
    if (last === '' || last === '*' || last === 'self') return
    imports.set(last, parts.length > 1 ? parts.slice(0, -1).join('::') : text)
    return
  }
  const prefix = text.slice(0, braceIndex).replace(/::$/, '')
  const endBrace = text.lastIndexOf('}')
  const inner = text.slice(braceIndex + 1, endBrace < 0 ? text.length : endBrace)
  for (const raw of inner.split(',')) {
    const item = raw.trim()
    if (item === '' || item === '*' || item === 'self') continue
    const aliasMatch = item.match(/\s+as\s+([A-Za-z_][A-Za-z0-9_]*)$/)
    const withoutAlias = aliasMatch === null ? item : item.slice(0, aliasMatch.index).trim()
    const name = withoutAlias.split('::').pop().trim()
    if (name === '' || name === 'self' || name === '*') continue
    const local = aliasMatch === null ? name : aliasMatch[1]
    imports.set(local, prefix === '' ? name : `${prefix}::${name}`)
  }
}

/** @param {any} node tree-sitter node. @param {Map<string,string>} imports */
function extractJavaImport(node, imports) {
  let name = ''
  for (const child of children(node)) {
    if (!child.isNamed) continue
    name += child.text
  }
  const parts = name.split('.')
  const last = parts[parts.length - 1]
  if (last !== undefined && last !== '' && last !== '*') imports.set(last, name)
}

/** @param {any} node tree-sitter node. @param {Map<string,string>} imports */
function extractKotlinImport(node, imports) {
  const match = node.text.match(/^import\s+([A-Za-z_][\w.]*)(?:\s+as\s+([A-Za-z_]\w*))?/)
  if (match === null) return
  const source = match[1]
  const local = match[2] ?? source.split('.').pop()
  if (local !== undefined && local !== '') imports.set(local, source)
}

/** @param {any} node tree-sitter node. @param {Map<string,string>} imports */
function extractPhpImport(node, imports) {
  for (const clause of namedChildren(node)) {
    if (clause.type !== 'namespace_use_clause') continue
    const match = clause.text.match(/^\s*(?:(?:function|const)\s+)?\\?([A-Za-z_][\w\\]*)(?:\s+as\s+([A-Za-z_]\w*))?/)
    if (match === null) continue
    const source = match[1]
    const local = match[2] ?? source.split('\\').pop()
    if (local !== undefined && local !== '') imports.set(local, source)
  }
}

/**
 * Collect import bindings for one file.
 * @param {any} root Root node.
 * @param {string} languageId Language id.
 * @returns {Map<string, string>} Local binding to module source.
 */
export function extractImports(root, languageId) {
  const imports = new Map()
  const walk = node => {
    if (languageId === 'typescript' || languageId === 'tsx' || languageId === 'javascript') {
      if (node.type === 'import_statement') extractTsImport(node, imports)
    } else if (languageId === 'python') {
      if (node.type === 'import_statement' || node.type === 'import_from_statement') extractPythonImport(node, imports)
    } else if (languageId === 'go') {
      if (node.type === 'import_declaration') extractGoImport(node, imports)
    } else if (languageId === 'rust') {
      if (node.type === 'use_declaration') extractRustImport(node, imports)
    } else if (languageId === 'java') {
      if (node.type === 'import_declaration') extractJavaImport(node, imports)
    } else if (languageId === 'kotlin') {
      if (node.type === 'import_header') extractKotlinImport(node, imports)
    } else if (languageId === 'php') {
      if (node.type === 'namespace_use_declaration') extractPhpImport(node, imports)
    }
    for (const child of children(node)) walk(child)
  }
  walk(root)
  return imports
}

/**
 * Extract heritage names declared by one container.
 * @param {any} node Container node.
 * @param {string} languageId Language id.
 * @returns {{name: string, kind: 'extends'|'implements'}[]} Heritage names.
 */
function heritageNames(node, languageId) {
  const out = []
  if (languageId === 'typescript' || languageId === 'tsx' || languageId === 'javascript') {
    const clause = children(node).find(child => child.type === 'class_heritage')
    if (clause === undefined) return out
    const text = clause.text.replace(/\s+/g, ' ')
    const extendsMatch = text.match(/extends\s+([^]*?)(?=implements|$)/)
    if (extendsMatch !== null) {
      for (const name of extendsMatch[1].split(',')) {
        const trimmed = name.replace(/<.*$/, '').trim()
        if (/^[A-Za-z_$][\w$]*$/.test(trimmed)) out.push({ name: trimmed, kind: 'extends' })
      }
    }
    const implementsMatch = text.match(/implements\s+(.+)$/)
    if (implementsMatch !== null) {
      for (const name of implementsMatch[1].split(',')) {
        const trimmed = name.replace(/<.*$/, '').trim()
        if (/^[A-Za-z_$][\w$]*$/.test(trimmed)) out.push({ name: trimmed, kind: 'implements' })
      }
    }
    return out
  }
  if (languageId === 'python') {
    const superclasses = node.childForFieldName('superclasses')
    if (superclasses === null) return out
    for (const child of namedChildren(superclasses)) {
      if (child.type === 'identifier' || child.type === 'attribute') {
        const name = child.text.split('.').pop()
        if (name !== undefined && name !== '') out.push({ name, kind: 'extends' })
      }
    }
    return out
  }
  if (languageId === 'java') {
    const superclass = node.childForFieldName('superclass')
    if (superclass !== null) {
      const name = superclassName(superclass)
      if (name !== undefined) out.push({ name, kind: 'extends' })
    }
    const interfaces = node.childForFieldName('interfaces')
    if (interfaces !== null) {
      for (const child of namedChildren(interfaces)) {
        if (child.type !== 'type_identifier' && child.type !== 'identifier') continue
        out.push({ name: child.text, kind: 'implements' })
      }
    }
    return out
  }
  if (languageId === 'kotlin') {
    const specs = children(node).filter(child => child.type === 'delegation_specifier')
    for (const [index, spec] of specs.entries()) {
      const text = spec.text.split(/\s+by\s+/)[0]
      const raw = text.replace(/<[^>]*>/g, '').split('(')[0].trim()
      const name = raw.split('.').pop()
      if (name !== undefined && /^[A-Za-z_]\w*$/.test(name)) {
        out.push({ name, kind: index === 0 ? 'extends' : 'implements' })
      }
    }
    return out
  }
  if (languageId === 'ruby') {
    const superclass = children(node).find(child => child.type === 'superclass')
    if (superclass !== undefined) {
      const name = superclass.text.replace(/^<\s*/, '').split('::').pop()
      if (name !== undefined && /^[A-Za-z_]\w*$/.test(name)) out.push({ name, kind: 'extends' })
    }
    return out
  }
  if (languageId === 'php') {
    for (const clause of children(node)) {
      if (clause.type === 'base_clause') {
        const match = clause.text.match(/extends\s+(.+)/)
        if (match !== null) {
          for (const part of match[1].split(',')) {
            const name = part.trim().split('\\').pop()
            if (name !== undefined && /^[A-Za-z_]\w*$/.test(name)) out.push({ name, kind: 'extends' })
          }
        }
      } else if (clause.type === 'class_interface_clause') {
        const match = clause.text.match(/implements\s+(.+)/)
        if (match !== null) {
          for (const part of match[1].split(',')) {
            const name = part.trim().split('\\').pop()
            if (name !== undefined && /^[A-Za-z_]\w*$/.test(name)) out.push({ name, kind: 'implements' })
          }
        }
      }
    }
    return out
  }
  if (languageId === 'cpp') {
    const clause = children(node).find(child => child.type === 'base_class_clause')
    if (clause !== undefined) {
      for (const part of clause.text.replace(/^:\s*/, '').split(',')) {
        const cleaned = part
          .replace(/\b(?:public|private|protected|virtual)\b/g, '')
          .replace(/<[^>]*>/g, '')
          .trim()
        const name = cleaned.split('::').pop()
        if (name !== undefined && /^[A-Za-z_]\w*$/.test(name)) out.push({ name, kind: 'extends' })
      }
    }
    return out
  }
  return out
}

/**
 * Read the superclass name of one Java `superclass` clause.
 * @param {any} node `superclass` clause node.
 * @returns {string | undefined} Superclass name.
 */
function superclassName(node) {
  for (const child of namedChildren(node)) {
    if (child.type === 'type_identifier' || child.type === 'identifier') return child.text
  }
  const match = node.text.match(/extends\s+([A-Za-z_$][\w$]*)/)
  return match?.[1]
}

/**
 * Extract every code-map fact from one parsed file.
 * @param {any} root Root node of the syntax tree.
 * @param {{filePath: string, language: import('./languages.js').LanguageSpec}} options Extraction target.
 * @returns {{symbols: object[], calls: object[], imports: object[], heritage: object[], errors: string[]}} File facts.
 */
export function extractFileFacts(root, options) {
  const { filePath, language } = options
  const fileId = filePath
  const symbols = []
  const heritage = []
  const used = new Set()
  const errors = []
  if (root.hasError) errors.push('parse tree contains syntax errors')

  const functionTypes = language.functionTypes
  const containerTypes = language.containerTypes
  const interfaceTypes = language.interfaceTypes
  const fieldTypes = language.fieldTypes
  const includeCalls = options.includeCalls !== false

  const traverse = (node, depth, inFunction) => {
    if (depth >= MAX_DEPTH || symbols.length >= MAX_SYMBOLS_PER_FILE) return
    const functionNode = functionTypes.includes(node.type) || (language.id === 'rust' && node.type === 'function_item')
    if (interfaceTypes.includes(node.type)) {
      const symbol = createSymbol(fileId, node, 'interface', used)
      symbols.push(symbol)
      symbols.push(...extractMethods(fileId, node, symbol.id, used, functionTypes))
      symbols.push(...extractFields(fileId, node, symbol.id, used, fieldTypes, false))
      return
    }
    if (containerTypes.includes(node.type)) {
      const symbol = createSymbol(fileId, node, 'class', used)
      symbols.push(symbol)
      symbols.push(...extractMethods(fileId, node, symbol.id, used, functionTypes))
      symbols.push(...extractFields(fileId, node, symbol.id, used, fieldTypes, language.id === 'python'))
      for (const name of heritageNames(node, language.id)) {
        heritage.push({ sourceId: symbol.id, name: name.name, kind: name.kind, line: node.startPosition.row + 1 })
      }
      return
    }
    if (functionNode) {
      const symbol = createSymbol(fileId, node, 'function', used)
      symbols.push(symbol)
      const parent = node.parent
      if (parent !== null && (containerTypes.includes(parent.type) || interfaceTypes.includes(parent.type))) {
        const parentId = symbolAtNode(symbols, parent)
        if (parentId !== undefined) symbol.parent = parentId
      }
    }
    // Only module-level declarations become variable/constant symbols. Locals
    // dominate large repositories without helping navigation or call
    // resolution, and function-valued declarators already yield a function.
    if (!inFunction && !functionNode && language.variableTypes.includes(node.type)) {
      const nameNode = node.childForFieldName('name') ?? node.childForFieldName('left') ?? node.childForFieldName('pattern')
      const valueNode = node.childForFieldName('value')
      const valueIsFunction = valueNode !== null && (functionTypes.includes(valueNode.type) || valueNode.type === 'arrow_function')
      if (nameNode !== null && !valueIsFunction) {
        const parent = node.parent
        const isConst = parent !== null && parent.type === 'lexical_declaration' && parent.child(0)?.text === 'const'
        symbols.push(createSymbol(fileId, node, isConst ? 'constant' : 'variable', used))
      }
    }
    for (const child of children(node)) traverse(child, depth + 1, inFunction || functionNode)
  }
  traverse(root, 0, false)

  const imports = extractImports(root, language.id)
  const calls = []
  const walkCalls = node => {
    if (!includeCalls || calls.length >= MAX_CALLS_PER_FILE) return
    if (isCallNode(node, language.callTypes)) {
      const callee = calleeRef(node)
      if (callee !== undefined && callee.name !== '') {
        let scopeId
        let current = node.parent
        while (current !== null) {
          const id = symbolAtNode(symbols, current)
          if (id !== undefined) {
            scopeId = id
            break
          }
          if (current.type === 'program' || current.type === 'module' || current.type === 'translation_unit' || current.type === 'source_file') break
          current = current.parent
        }
        scopeId ??= ensureModuleSymbol(symbols, fileId, root)
        const condition = computeCondition(node)
        const call = {
          name: callee.name,
          carrier: callee.carrier ?? null,
          scopeId,
          line: node.startPosition.row + 1,
          condition: condition ?? null,
          // `new X()` / object creation is an instantiation, not a call.
          instantiates: node.type === 'new_expression' || node.type === 'object_creation_expression',
        }
        calls.push(call)
      }
    }
    for (const child of children(node)) walkCalls(child)
  }
  walkCalls(root)

  const heritageFacts = heritage
  const nouns = options.includeNouns === false ? [] : extractNouns(root, filePath)
  return {
    symbols,
    calls,
    imports: [...imports].map(([local, source]) => ({ local, source })),
    heritage: heritageFacts,
    nouns,
    errors,
  }
}
