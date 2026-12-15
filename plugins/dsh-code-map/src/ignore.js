/**
 * Minimal `.gitignore` support for workspace discovery.
 *
 * The code map must not index build output, and repositories express that with
 * `.gitignore`. This implements the subset that matters for discovery:
 * comments, negations, directory-only patterns, anchoring, `*`, `?`, `**`, and
 * character classes. Nested `.gitignore` files apply to their own subtree.
 */

import { readFile } from 'node:fs/promises'
import { join } from 'node:path'

/**
 * Convert one glob fragment to a regular expression source.
 * @param {string} glob Glob fragment.
 * @returns {string} Regular expression source.
 */
function globToRegExp(glob) {
  let out = ''
  for (let index = 0; index < glob.length; index++) {
    const char = glob[index]
    if (char === '\\') {
      const next = glob[index + 1]
      if (next !== undefined) {
        out += /[.*+?^${}()|[\]\\]/.test(next) ? `\\${next}` : next
        index++
      } else {
        out += '\\\\'
      }
      continue
    }
    if (char === '*') {
      if (glob[index + 1] === '*') {
        index++
        if (glob[index + 1] === '/') {
          index++
          out += '(?:.*/)?'
        } else {
          out += '.*'
        }
      } else {
        out += '[^/]*'
      }
      continue
    }
    if (char === '?') {
      out += '[^/]'
      continue
    }
    if (char === '[') {
      const end = glob.indexOf(']', index + 1)
      if (end > index + 1) {
        let content = glob.slice(index + 1, end)
        let negate = false
        if (content.startsWith('!') || content.startsWith('^')) {
          negate = true
          content = content.slice(1)
        }
        content = content.replace(/\\/g, '\\\\').replace(/]/g, '\\]')
        out += `[${negate ? '^' : ''}${content}]`
        index = end
        continue
      }
    }
    out += char.replace(/[.+^${}()|\\]/g, '\\$&')
  }
  return out
}

/**
 * Escape one literal path fragment for a regular expression.
 * @param {string} text Literal text.
 * @returns {string} Escaped text.
 */
function escapeLiteral(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

/**
 * Compile one `.gitignore` line relative to its directory.
 * @param {string} line Raw line.
 * @param {string} base Directory that owns the pattern, as a workspace-relative POSIX path.
 * @returns {object | undefined} Compiled rule.
 */
export function compileLine(line, base) {
  let text = line.replace(/\r$/, '')
  if (text.trim() === '' || text.trimStart().startsWith('#')) return undefined
  let negate = false
  if (text.startsWith('!')) {
    negate = true
    text = text.slice(1)
  }
  let end = text.length
  while (end > 0 && text[end - 1] === ' ' && text[end - 2] !== '\\') end--
  text = text.slice(0, end)
  let directoryOnly = false
  if (text.endsWith('/')) {
    directoryOnly = true
    text = text.slice(0, -1)
  }
  let anchored = false
  if (text.startsWith('/')) {
    anchored = true
    text = text.slice(1)
  } else if (text.includes('/')) {
    anchored = true
  }
  if (text === '') return undefined
  const glob = globToRegExp(text)
  const body = anchored
    ? (base === '' ? glob : `${escapeLiteral(`${base}/`)}${glob}`)
    : `(?:.*/)?${glob}`
  const pattern = new RegExp(`^${body}$`)
  return { negate, directoryOnly, pattern, raw: line }
}

/**
 * A stack of ignore rules with per-directory scopes.
 */
export class IgnoreStack {
  constructor() {
    /** @type {{base: string, rules: object[], depth: number}[]} */
    this.scopes = [{ base: '', rules: [], depth: 0 }]
  }

  /**
   * Add the rules of one directory's `.gitignore`.
   * @param {string} directory Absolute directory path.
   * @param {string} base Workspace-relative POSIX path of that directory.
   * @returns {Promise<void>} Resolves after the file is read.
   */
  async push(directory, base) {
    let rules = []
    try {
      const text = await readFile(join(directory, '.gitignore'), 'utf8')
      for (const line of text.split('\n')) {
        try {
          const rule = compileLine(line, base)
          if (rule !== undefined) rules.push(rule)
        } catch {
          // A malformed pattern must not disable the rest of the ignore file.
        }
      }
    } catch {
      rules = []
    }
    this.scopes.push({ base, rules, depth: this.scopes.length })
  }

  /** Drop the newest directory scope. */
  pop() {
    if (this.scopes.length > 1) this.scopes.pop()
  }

  /**
   * Decide whether a path is ignored.
   * @param {string} relativePath Workspace-relative POSIX path.
   * @param {boolean} isDirectory Whether the path is a directory.
   * @returns {boolean} True when the path is ignored.
   */
  ignored(relativePath, isDirectory) {
    let ignored = false
    for (const scope of this.scopes) {
      for (const rule of scope.rules) {
        if (rule.directoryOnly && !isDirectory) continue
        if (rule.pattern.test(relativePath)) ignored = !rule.negate
      }
    }
    return ignored
  }
}
