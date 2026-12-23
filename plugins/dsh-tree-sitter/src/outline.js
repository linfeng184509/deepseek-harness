import { allDocs, docForIndex, docRange } from './document.js'
import { positionToIndex } from './position.js'
import { clip, decodeXmlEntities, inlineText, walkNamed } from './util.js'

const JS_SYMBOL_TYPES = {
  function_declaration: 'function',
  generator_function_declaration: 'function',
  class_declaration: 'class',
  method_definition: 'method',
  interface_declaration: 'interface',
  type_alias_declaration: 'type',
  enum_declaration: 'enum',
}

const JAVA_SYMBOL_TYPES = {
  class_declaration: 'class',
  interface_declaration: 'interface',
  enum_declaration: 'enum',
  record_declaration: 'record',
  annotation_type_declaration: 'annotation',
  method_declaration: 'method',
  constructor_declaration: 'constructor',
}

const PYTHON_SYMBOL_TYPES = {
  function_definition: 'function',
  class_definition: 'class',
}

/** Kinds that represent declarations rather than markup or sections. */
export const SYMBOL_KINDS = new Set([
  'function', 'class', 'method', 'interface', 'type', 'enum', 'variable',
  'constructor', 'record', 'annotation',
])

/** Extract a structural outline from a parsed document. */
export function extractOutline(doc) {
  const items = []
  for (const d of allDocs(doc)) {
    const baseIndex = d.baseIndex
    if (d.languageId === 'typescript' || d.languageId === 'tsx' || d.languageId === 'javascript') {
      collectJsSymbols(doc, d, baseIndex, items)
    } else if (d.languageId === 'java') {
      collectMappedSymbols(doc, d, baseIndex, items, JAVA_SYMBOL_TYPES)
    } else if (d.languageId === 'python') {
      collectMappedSymbols(doc, d, baseIndex, items, PYTHON_SYMBOL_TYPES)
    } else if (d.languageId === 'vue' || d.languageId === 'html') {
      collectMarkup(doc, d, items)
    } else if (d.languageId === 'xml') {
      collectXml(doc, d, items)
    } else if (d.languageId === 'markdown') {
      collectMarkdown(doc, d, items)
    } else if (d.languageId === 'json') {
      collectJson(doc, d, items)
    }
  }
  assignDepths(items)
  items.sort((a, b) => a.range.startIndex - b.range.startIndex || b.range.endIndex - a.range.endIndex)
  return { file: doc.filePath, language: doc.languageId, items }
}

function pushItem(items, doc, d, node, kind, name, baseIndex, extra = {}) {
  if (name === undefined || name === null || String(name).trim() === '') return
  items.push({
    kind,
    name: String(name).trim(),
    range: docRange(doc, node, baseIndex),
    languageId: d.languageId,
    injected: d !== doc.host,
    ...extra,
  })
}

function collectJsSymbols(doc, d, baseIndex, items) {
  walkNamed(d.tree.rootNode, node => {
    if (node.type in JS_SYMBOL_TYPES) {
      const name = node.childForFieldName('name')
      pushItem(items, doc, d, node, JS_SYMBOL_TYPES[node.type], name?.text, baseIndex)
      return
    }
    if (node.type === 'variable_declarator') {
      const name = node.childForFieldName('name')
      if (name === null || name === undefined) return
      const value = node.childForFieldName('value')
      if (value !== null && value !== undefined && (value.type === 'arrow_function' || value.type === 'function_expression')) {
        pushItem(items, doc, d, node, 'function', name.text, baseIndex)
      } else if (isTopLevelVariable(node)) {
        pushItem(items, doc, d, node, 'variable', name.text, baseIndex)
      }
    }
  })
}

function isTopLevelVariable(node) {
  let current = node.parent
  for (let depth = 0; depth < 3 && current !== null && current !== undefined; depth++) {
    if (current.type === 'program' || current.type === 'export_statement' || current.type === 'ambient_declaration') return true
    current = current.parent
  }
  return false
}

function collectMappedSymbols(doc, d, baseIndex, items, mapping) {
  walkNamed(d.tree.rootNode, node => {
    const kind = mapping[node.type]
    if (kind === undefined) return
    const name = node.childForFieldName('name')
    pushItem(items, doc, d, node, kind, name?.text, baseIndex)
  })
}

function collectMarkup(doc, d, items) {
  const root = d.tree.rootNode
  if (d.languageId === 'vue') {
    for (const child of root.namedChildren) {
      if (child.type !== 'template_element' && child.type !== 'script_element' && child.type !== 'style_element') continue
      const section = child.type.replace('_element', '')
      pushItem(items, doc, d, child, 'section', section, d.baseIndex)
      if (child.type === 'template_element') collectElements(doc, d, child, 0, 2, items)
    }
  } else {
    for (const child of root.namedChildren) {
      if (child.type !== 'element') continue
      collectElements(doc, d, child, 0, 2, items)
    }
  }
}

function collectElements(doc, d, node, depth, maxDepth, items) {
  if (node.type === 'element') {
    const tag = tagName(node)
    if (tag !== undefined) pushItem(items, doc, d, node, 'element', tag, d.baseIndex)
  }
  if (depth >= maxDepth) return
  for (const child of node.namedChildren) {
    if (child.type === 'element' || child.type === 'template_element') collectElements(doc, d, child, depth + 1, maxDepth, items)
  }
}

function tagName(element) {
  const head = element.namedChildren.find(child => child.type === 'start_tag' || child.type === 'self_closing_tag')
  const name = head?.namedChildren.find(child => child.type === 'tag_name')
  return name?.text
}

function collectXml(doc, d, items) {
  let count = 0
  walkNamed(d.tree.rootNode, node => {
    if (node.type !== 'element' || count >= 200) return
    const tag = xmlTagName(node)
    if (tag === undefined) return
    const id = xmlAttribute(node, 'id')
    pushItem(items, doc, d, node, 'element', tag, d.baseIndex, id === undefined ? {} : { detail: id })
    count++
  })
}

function xmlTagName(element) {
  const head = element.namedChildren.find(child => child.type === 'STag' || child.type === 'EmptyElemTag')
  const name = head?.namedChildren.find(child => child.type === 'Name')
  return name?.text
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

function collectMarkdown(doc, d, items) {
  let count = 0
  walkNamed(d.tree.rootNode, node => {
    if (count >= 200) return
    if (node.type === 'atx_heading' || node.type === 'setext_heading') {
      const text = node.type === 'atx_heading'
        ? node.text.replace(/^#+\s*/, '').split('\n')[0].trim()
        : node.text.split('\n')[0].trim()
      pushItem(items, doc, d, node, 'heading', text, d.baseIndex)
      count++
      return
    }
    if (node.type === 'fenced_code_block') {
      const info = node.namedChildren.find(child => child.type === 'info_string')
      pushItem(items, doc, d, node, 'code', info?.text.trim() || 'code fence', d.baseIndex)
      count++
    }
  })
}

function collectJson(doc, d, items) {
  const root = d.tree.rootNode
  const object = root.namedChildren.find(child => child.type === 'object')
  if (object === undefined) return
  let count = 0
  for (const pair of object.namedChildren) {
    if (pair.type !== 'pair' || count >= 100) continue
    const key = pair.childForFieldName('key')?.text.replace(/^"|"$/g, '')
    pushItem(items, doc, d, pair, 'field', key, d.baseIndex)
    count++
  }
}

function assignDepths(items) {
  const stack = []
  for (const item of items) {
    while (stack.length > 0 && stack[stack.length - 1] <= item.range.startIndex) stack.pop()
    item.depth = stack.length
    stack.push(item.range.endIndex)
  }
}

/** Format an outline as compact text. */
export function formatOutline(outline, maxItems = 300) {
  const lines = [`${outline.file} (${outline.language})`]
  const items = outline.items.slice(0, maxItems)
  for (const item of items) {
    const indent = '  '.repeat(Math.min(item.depth ?? 0, 8))
    const language = item.injected ? ` [${item.languageId}]` : ''
    const detail = item.detail === undefined ? '' : ` id=${item.detail}`
    lines.push(`${indent}- [${item.kind}] ${item.name} (${item.range.startLine}:${item.range.startColumn})${language}${detail}`)
  }
  if (outline.items.length > items.length) lines.push(`… ${outline.items.length - items.length} more items`)
  return lines.join('\n')
}

/** Find symbols in a document. */
export function findSymbols(doc, name, kind) {
  const outline = extractOutline(doc)
  return outline.items.filter(item => {
    if (item.name !== name) return false
    if (kind !== undefined) return item.kind === kind
    return SYMBOL_KINDS.has(item.kind)
  })
}

/** Find the deepest syntax node at a 1-based line/column. */
export function nodeAt(doc, line, column) {
  const absoluteIndex = positionToIndex(doc.text, doc.lineStarts, line, column)
  const target = docForIndex(doc, absoluteIndex)
  const localIndex = Math.max(0, Math.min(absoluteIndex - target.baseIndex, target.text.length))
  const node = target.tree.rootNode.namedDescendantForIndex(localIndex) ?? target.tree.rootNode.descendantForIndex(localIndex)
  return { node, target, absoluteIndex }
}

/** Describe a node, its ancestors, and named children. */
export function describeNode(doc, line, column) {
  const { node, target, absoluteIndex } = nodeAt(doc, line, column)
  if (node === null || node === undefined) return { error: 'No syntax node at this position.' }
  const ancestors = []
  let current = node
  while (current !== null && current !== undefined && ancestors.length < 12) {
    ancestors.push({
      type: current.type,
      range: docRange(doc, current, target.baseIndex),
      text: clip(current.text, 120),
    })
    current = current.parent
  }
  const children = node.namedChildren.slice(0, 12).map(child => ({
    type: child.type,
    range: docRange(doc, child, target.baseIndex),
  }))
  return {
    file: doc.filePath,
    line,
    column,
    absoluteIndex,
    language: target.languageId,
    injected: target !== doc.host,
    type: node.type,
    range: docRange(doc, node, target.baseIndex),
    text: clip(node.text, 300),
    ancestors,
    children,
  }
}

/** Format a node description. */
export function formatNode(description) {
  if (description.error !== undefined) return description.error
  const lines = [
    `${description.file}:${description.line}:${description.column} [${description.language}${description.injected ? ' injected' : ''}]`,
    `node: ${description.type} @ ${description.range.startLine}:${description.range.startColumn}-${description.range.endLine}:${description.range.endColumn}`,
    `text: ${inlineText(description.text, 160)}`,
    'ancestors:',
  ]
  for (const ancestor of description.ancestors) {
    lines.push(`  - ${ancestor.type} @ ${ancestor.range.startLine}:${ancestor.range.startColumn} ${inlineText(ancestor.text, 80)}`)
  }
  if (description.children.length > 0) {
    lines.push('children: ' + description.children.map(child => child.type).join(', '))
  }
  return lines.join('\n')
}

/** Structural context around a position: enclosing symbols and nearby lines. */
export function contextAt(doc, line, column, maxChars = 4000) {
  const { node, target, absoluteIndex } = nodeAt(doc, line, column)
  if (node === null || node === undefined) return { error: 'No syntax node at this position.' }
  const outline = extractOutline(doc)
  const containing = outline.items
    .filter(item => SYMBOL_KINDS.has(item.kind) && item.range.startIndex <= absoluteIndex && item.range.endIndex >= absoluteIndex)
    .sort((a, b) => (a.range.endIndex - a.range.startIndex) - (b.range.endIndex - b.range.startIndex))
  const chosen = containing[0]
  let start = chosen?.range.startIndex ?? absoluteIndex
  let end = chosen?.range.endIndex ?? absoluteIndex
  if (chosen === undefined) {
    start = Math.max(0, absoluteIndex - 400)
    end = Math.min(doc.text.length, absoluteIndex + 400)
  }
  const snippet = clip(doc.text.slice(start, end), maxChars)
  const startPos = chosen?.range.startLine ?? line
  const label = chosen === undefined ? 'position' : `${chosen.kind} ${chosen.name}`
  return {
    file: doc.filePath,
    line,
    column,
    language: target.languageId,
    injected: target !== doc.host,
    nodeType: node.type,
    label,
    startLine: startPos,
    snippet,
    truncated: snippet.length >= maxChars && doc.text.slice(start, end).length > maxChars,
  }
}

/** Format structural context. */
export function formatContext(context) {
  if (context.error !== undefined) return context.error
  const lines = [
    `${context.file}:${context.line}:${context.column} [${context.language}${context.injected ? ' injected' : ''}]`,
    `context: ${context.label} (node ${context.nodeType}, from line ${context.startLine})`,
    '---',
    context.snippet,
    context.truncated ? '--- (truncated)' : '---',
  ]
  return lines.join('\n')
}
