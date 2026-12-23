import { parseText } from './runtime.js'
import { parseTextWithOldTree } from './runtime.js'
import { FENCE_LANGUAGE_MAP } from './languages.js'
import { buildLineStarts, indexToPosition, rangeFromIndices } from './position.js'
import { findDescendant, walkNamed } from './util.js'

const MAX_INJECTION_DEPTH = 2

/** Parse a document and all injected virtual documents. */
export async function parseDocument(filePath, text, languageId, options = {}) {
  let hostTree
  let incremental = false
  const oldDoc = options.oldDoc
  if (options.incremental !== false && oldDoc !== undefined && oldDoc.languageId === languageId && oldDoc.hostTree !== undefined) {
    try {
      const edit = computeMinimalEdit(oldDoc.text, text)
      if (edit !== undefined) {
        const oldCopy = oldDoc.hostTree.copy()
        try {
          oldCopy.edit(edit)
          const candidate = await parseTextWithOldTree(languageId, text, oldCopy)
          if (validateTreePositions(candidate, text)) {
            hostTree = candidate
            incremental = true
          } else {
            candidate.delete()
          }
        } finally {
          oldCopy.delete()
        }
      }
    } catch {
      hostTree = undefined
    }
  }
  if (hostTree === undefined) hostTree = await parseText(languageId, text)
  const doc = {
    filePath,
    text,
    languageId,
    incremental,
    lineStarts: buildLineStarts(text),
    hostTree,
    host: {
      languageId,
      tree: hostTree,
      text,
      baseIndex: 0,
      injected: false,
      depth: 0,
      section: 'root',
    },
    virtualDocs: [],
  }
  await collectInjections(doc, doc.host, 0)
  return doc
}

/** The single replacement edit between two strings, or undefined when identical. */
export function computeMinimalEdit(oldText, newText) {
  if (oldText === newText) return undefined
  let prefix = 0
  const maxPrefix = Math.min(oldText.length, newText.length)
  while (prefix < maxPrefix && oldText.charCodeAt(prefix) === newText.charCodeAt(prefix)) prefix++
  let suffix = 0
  const maxSuffix = Math.min(oldText.length - prefix, newText.length - prefix)
  while (suffix < maxSuffix && oldText.charCodeAt(oldText.length - 1 - suffix) === newText.charCodeAt(newText.length - 1 - suffix)) suffix++
  const oldEnd = oldText.length - suffix
  const newEnd = newText.length - suffix
  const oldStarts = buildLineStarts(oldText)
  const newStarts = buildLineStarts(newText)
  return {
    startIndex: prefix,
    oldEndIndex: oldEnd,
    newEndIndex: newEnd,
    startPosition: zeroBased(indexToPosition(oldStarts, prefix)),
    oldEndPosition: zeroBased(indexToPosition(oldStarts, oldEnd)),
    newEndPosition: zeroBased(indexToPosition(newStarts, newEnd)),
  }
}

function zeroBased(position) {
  return { row: position.line - 1, column: position.column - 1 }
}

/** Validate that every named node position matches the text indices. */
export function validateTreePositions(tree, text) {
  const lineStarts = buildLineStarts(text)
  const root = tree.rootNode
  if (root.endIndex !== text.length) return false
  const stack = [root]
  let visited = 0
  while (stack.length > 0) {
    const node = stack.pop()
    if (++visited > 200000) return false
    if (node.startIndex < 0 || node.endIndex > text.length || node.startIndex > node.endIndex) return false
    const start = indexToPosition(lineStarts, node.startIndex)
    const end = indexToPosition(lineStarts, node.endIndex)
    if (node.startPosition.row !== start.line - 1 || node.startPosition.column !== start.column - 1) return false
    if (node.endPosition.row !== end.line - 1 || node.endPosition.column !== end.column - 1) return false
    for (const child of node.namedChildren) stack.push(child)
  }
  return true
}

/** Delete all wasm trees owned by a document. */
export function disposeDocument(doc) {
  if (doc === null || doc === undefined) return
  for (const virtual of doc.virtualDocs) {
    try { virtual.tree.delete() } catch { /* already disposed */ }
  }
  doc.virtualDocs.length = 0
  try { doc.hostTree.delete() } catch { /* already disposed */ }
}

/** Host plus injected documents. */
export function allDocs(doc) {
  return [doc.host, ...doc.virtualDocs]
}

/** Range of a node in host coordinates. */
export function docRange(doc, node, baseIndex = 0) {
  return rangeFromIndices(doc, baseIndex + node.startIndex, baseIndex + node.endIndex)
}

/** The deepest document containing an absolute host index. */
export function docForIndex(doc, absoluteIndex) {
  let best = doc.host
  for (const virtual of doc.virtualDocs) {
    if (absoluteIndex < virtual.baseIndex || absoluteIndex > virtual.baseIndex + virtual.text.length) continue
    if (virtual.depth >= (best.depth ?? 0)) best = virtual
  }
  return best
}

async function collectInjections(doc, parent, depth) {
  if (depth >= MAX_INJECTION_DEPTH) return
  const injections = findInjections(parent)
  for (const injection of injections) {
    if (injection.text.trim() === '') continue
    let tree
    try {
      tree = await parseText(injection.languageId, injection.text)
    } catch {
      continue
    }
    const virtual = {
      languageId: injection.languageId,
      tree,
      text: injection.text,
      baseIndex: injection.baseIndex,
      injected: true,
      depth: depth + 1,
      section: injection.section,
      hostRange: injection.hostRange,
      parentLanguageId: parent.languageId,
    }
    doc.virtualDocs.push(virtual)
    await collectInjections(doc, virtual, depth + 1)
  }
}

function findInjections(parent) {
  const injections = []
  const base = parent.baseIndex
  const text = parent.text
  if (parent.languageId === 'vue' || parent.languageId === 'html') {
    walkNamed(parent.tree.rootNode, node => {
      if (node.type !== 'script_element' && node.type !== 'style_element') return
      const raw = node.namedChildren.find(child => child.type === 'raw_text')
      if (raw === undefined) return
      const start = raw.startIndex
      const end = raw.endIndex
      const content = text.slice(start, end)
      if (content.trim() === '') return
      let languageId
      let section
      const startTag = node.namedChildren.find(child => child.type === 'start_tag')
      if (node.type === 'script_element') {
        section = 'script'
        if (parent.languageId === 'vue') {
          languageId = vueScriptLanguage(getAttributeValue(startTag, 'lang'))
        } else {
          const type = (getAttributeValue(startTag, 'type') ?? '').toLowerCase()
          languageId = type.includes('ts') ? 'typescript' : 'javascript'
        }
      } else {
        section = 'style'
        languageId = 'css'
      }
      injections.push({
        languageId,
        text: content,
        baseIndex: base + start,
        hostRange: { start: base + start, end: base + end },
        section,
      })
    })
  } else if (parent.languageId === 'markdown') {
    walkNamed(parent.tree.rootNode, node => {
      if (node.type !== 'fenced_code_block') return
      const info = node.namedChildren.find(child => child.type === 'info_string')
      const content = node.namedChildren.find(child => child.type === 'code_fence_content')
      if (info === undefined || content === undefined) return
      const languageToken = info.text.trim().split(/\s+/)[0].toLowerCase()
      const languageId = FENCE_LANGUAGE_MAP.get(languageToken)
      if (languageId === undefined) return
      const start = content.startIndex
      const end = content.endIndex
      const slice = text.slice(start, end)
      if (slice.trim() === '') return
      injections.push({
        languageId,
        text: slice,
        baseIndex: base + start,
        hostRange: { start: base + start, end: base + end },
        section: 'fence',
      })
    })
  }
  return injections
}

function vueScriptLanguage(lang) {
  const normalized = (lang ?? '').toLowerCase()
  if (normalized === 'ts' || normalized === 'typescript') return 'typescript'
  if (normalized === 'tsx') return 'tsx'
  return 'javascript'
}

function getAttributeValue(element, name) {
  for (const attr of element.namedChildren) {
    if (attr.type !== 'attribute') continue
    const nameNode = attr.namedChildren.find(child => child.type === 'attribute_name')
    if (nameNode === undefined || nameNode.text !== name) continue
    const value = findDescendant(attr, node => node.type === 'attribute_value')
    if (value !== undefined) return value.text
  }
  return undefined
}
