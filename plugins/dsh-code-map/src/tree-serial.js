/**
 * Serialized tree-sitter trees.
 *
 * The reference implementation persisted a JSON copy of each syntax tree so
 * later passes could re-derive symbols and inspect nodes without reparsing.
 * This module restores that layer: a compact node encoding, byte-correct text
 * slicing, and a deserialized node facade compatible with the extractor.
 */

import { gzipSync, gunzipSync } from 'node:zlib'

/** Current tree encoding version; bump when the layout changes. */
export const TREE_FORMAT_VERSION = 1

/**
 * Encode one tree-tissitter node and its children.
 * @param {any} node tree-sitter node.
 * @returns {object} Compact node record.
 */
function encodeNode(node) {
  const record = {
    t: node.type,
    n: node.isNamed,
    s: [node.startPosition.row, node.startPosition.column],
    e: [node.endPosition.row, node.endPosition.column],
    i: [node.startIndex, node.endIndex],
  }
  const count = node.childCount
  if (count > 0) {
    const children = []
    const fields = []
    for (let index = 0; index < count; index++) {
      const child = node.child(index)
      /* v8 ignore next -- tree-sitter child indexes are contiguous. */
      if (child === null) continue
      fields.push(node.fieldNameForChild(index))
      children.push(encodeNode(child))
    }
    record.c = children
    record.f = fields
  }
  return record
}

/**
 * Serialize one parsed tree.
 * @param {any} root Root node.
 * @param {string} source Source text used by the tree.
 * @returns {object} JSON-serializable tree document.
 */
export function serializeTree(root, source) {
  return {
    v: TREE_FORMAT_VERSION,
    src: source,
    err: root.hasError,
    root: encodeNode(root),
  }
}

/**
 * Compress one serialized tree for storage.
 * @param {object} document Serialized tree.
 * @returns {Buffer} Gzip payload.
 */
export function encodeTreeBlob(document) {
  return gzipSync(Buffer.from(JSON.stringify(document), 'utf8'))
}

/**
 * Decompress one stored tree.
 * @param {Buffer | Uint8Array} blob Gzip payload.
 * @returns {object} Serialized tree document.
 */
export function decodeTreeBlob(blob) {
  return JSON.parse(gunzipSync(Buffer.from(blob)).toString('utf8'))
}

/**
 * A tree-sitter node facade backed by a serialized tree.
 *
 * Only the members the extractor and AST analyzers use are implemented:
 * positions, byte ranges, text, children, field lookups, parent links, and
 * node identity.
 */
export class SerializedNode {
  /**
   * @param {object} record Encoded node.
   * @param {string} source Source text; node ranges are character offsets.
   * @param {SerializedNode | null} parent Parent node.
   */
  constructor(record, source, parent) {
    this.type = record.t
    this.isNamed = record.n === true
    this.record = record
    this.source = source
    this.parent = parent
    /** @type {SerializedNode[]} */
    this.children = []
    /** @type {(string | null)[]} */
    this.fields = record.f ?? []
    this.startPosition = { row: record.s[0], column: record.s[1] }
    this.endPosition = { row: record.e[0], column: record.e[1] }
    this.startIndex = record.i[0]
    this.endIndex = record.i[1]
    this.id = 0
    this.hasError = record === undefined ? false : false
  }

  /** @returns {number} Child count. */
  get childCount() {
    return this.children.length
  }

  /** @returns {number} Named child count. */
  get namedChildCount() {
    let count = 0
    for (const child of this.children) if (child.isNamed) count++
    return count
  }

  /** @returns {SerializedNode | null} First named child. */
  get firstNamedChild() {
    return this.children.find(child => child.isNamed) ?? null
  }

  /**
   * Read one child.
   * @param {number} index Child index.
   * @returns {SerializedNode | null} Child, if any.
   */
  child(index) {
    return this.children[index] ?? null
  }

  /**
   * Read every named child.
   * @returns {SerializedNode[]} Named children.
   */
  namedChildren() {
    return this.children.filter(child => child.isNamed)
  }

  /**
   * Read one named child.
   * @param {number} index Named child index.
   * @returns {SerializedNode | null} Child, if any.
   */
  namedChild(index) {
    const named = this.children.filter(child => child.isNamed)
    return named[index] ?? null
  }

  /**
   * Read the first child with a field name.
   * @param {string} name Field name.
   * @returns {SerializedNode | null} Child, if any.
   */
  childForFieldName(name) {
    for (let index = 0; index < this.children.length; index++) {
      if (this.fields[index] === name) return this.children[index]
    }
    return null
  }

  /**
   * Read every child with a field name.
   * @param {string} name Field name.
   * @returns {SerializedNode[]} Matching children.
   */
  childrenForFieldName(name) {
    const out = []
    for (let index = 0; index < this.children.length; index++) {
      if (this.fields[index] === name) out.push(this.children[index])
    }
    return out
  }

  /**
   * Read the field name of one child.
   * @param {number} index Child index.
   * @returns {string | null} Field name, if any.
   */
  fieldNameForChild(index) {
    return this.fields[index] ?? null
  }

  /**
   * @returns {string} Node text sliced from the stored source. tree-sitter
   * node ranges are character offsets, so a string slice is exact.
   */
  get text() {
    return this.source.slice(this.startIndex, this.endIndex)
  }
}

/**
 * Rebuild a node tree from a stored document.
 * @param {object} document Serialized tree document.
 * @returns {{root: SerializedNode, source: string, hasError: boolean}} Rebuilt tree.
 */
export function deserializeTree(document) {
  if (document.v !== TREE_FORMAT_VERSION) {
    throw new Error(`code-map: unsupported tree format ${String(document.v)}, expected ${TREE_FORMAT_VERSION}`)
  }
  const source = String(document.src)
  let nextId = 0
  const build = (record, parent) => {
    const node = new SerializedNode(record, source, parent)
    node.id = nextId++
    for (const child of record.c ?? []) {
      node.children.push(build(child, node))
    }
    return node
  }
  const root = build(document.root, null)
  root.hasError = document.err === true
  return { root, source, hasError: root.hasError }
}
