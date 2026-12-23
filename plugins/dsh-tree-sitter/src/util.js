import { createHash } from 'node:crypto'
import { promises as fsp } from 'node:fs'
import path from 'node:path'

/** Normalize a workspace path to forward slashes. */
export function toPosix(value) {
  return String(value).replace(/\\/g, '/')
}

/** Normalize a workspace-relative path. */
export function normalizeRel(value) {
  return toPosix(value).replace(/^\.\//, '').replace(/^\/+/, '')
}

/** SHA-256 of a string. */
export function hashText(text) {
  return createHash('sha256').update(text).digest('hex')
}

/** Deterministic JSON with sorted object keys, for plan hashing. */
export function stableStringify(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']'
  const keys = Object.keys(value).sort()
  return '{' + keys.map(key => JSON.stringify(key) + ':' + stableStringify(value[key])).join(',') + '}'
}

/** Clip text to a maximum length. */
export function clip(text, max = 200) {
  if (typeof text !== 'string') return ''
  if (text.length <= max) return text
  return text.slice(0, max) + '…'
}

/** Collapse whitespace for compact inline output. */
export function inlineText(text, max = 200) {
  return clip(String(text).replace(/\s+/g, ' ').trim(), max)
}

/** Whether target is inside root (both absolute). */
export function isInside(root, target) {
  const rel = path.relative(root, target)
  return rel === '' || (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel))
}

/** Resolve an input path and require it to stay inside root. */
export function resolveInside(root, input) {
  const abs = path.resolve(root, input)
  if (!isInside(root, abs)) throw new Error(`Path escapes the workspace: ${input}`)
  return abs
}

/** Workspace-relative POSIX path. */
export function relativePath(root, abs) {
  return toPosix(path.relative(root, abs))
}

/** Read JSON, returning undefined when the file is absent. */
export async function readJson(file) {
  try {
    return JSON.parse(await fsp.readFile(file, 'utf8'))
  } catch (error) {
    if (error && error.code === 'ENOENT') return undefined
    throw error
  }
}

/** Write JSON atomically. */
export async function writeJsonAtomic(file, value) {
  await fsp.mkdir(path.dirname(file), { recursive: true })
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`
  await fsp.writeFile(temp, JSON.stringify(value, null, 2) + '\n', 'utf8')
  await fsp.rename(temp, file)
}

/** ISO timestamp. */
export function nowIso() {
  return new Date().toISOString()
}

/** Whether any path segment is in excludes. */
export function isIgnored(rel, excludes) {
  const parts = rel.split('/')
  return excludes.some(entry => parts.includes(entry))
}

/** Depth-first walk over named nodes. */
export function walkNamed(node, fn) {
  if (node === null || node === undefined) return
  fn(node)
  for (const child of node.namedChildren) walkNamed(child, fn)
}

/** Find the first descendant (including the node itself) satisfying a predicate. */
export function findDescendant(node, predicate) {
  if (node === null || node === undefined) return undefined
  if (predicate(node)) return node
  for (const child of node.namedChildren) {
    const found = findDescendant(child, predicate)
    if (found !== undefined) return found
  }
  return undefined
}

/** Decode the XML entities commonly found in names and attribute values. */
export function decodeXmlEntities(value) {
  return String(value)
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}
