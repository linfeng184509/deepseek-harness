/**
 * Model-facing `change_effect` tool.
 *
 * Reads the working tree with `git status`, maps changed source files to the
 * symbols they declare, diffs each file against `HEAD` at the symbol level, and
 * reports which indexed symbols call into the changed declarations. Pure git
 * and graph traversal; no language-model involvement.
 */

import { execFile } from 'node:child_process'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { languageForPath } from './languages.js'
import { parseSource } from './treesitter.js'
import { extractFileFacts } from './extract.js'
import { diffSymbols } from './node-diff.js'

const run = promisify(execFile)
const SOURCE_PATTERN = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|py|go|rs|java|kt|kts|c|h|cc|cpp|hpp|rb|php|sh|bash|ps1|powershell)$/

export const CHANGE_EFFECT_DESCRIPTION = `Report the code-map impact of the current working-tree changes.

Runs git status, keeps changed source files, diffs each file's symbols against HEAD, then lists the indexed symbols that call into the changed declarations. Use it before committing or when reviewing a change to see which files are affected. It performs git status, AST symbol diff, and graph traversal only; it does not run tests or a language model.`

export const CHANGE_EFFECT_PARAMETERS = {
  type: 'object',
  additionalProperties: false,
  properties: {
    path: {
      type: 'string',
      description: 'Optional workspace-relative subdirectory to limit git status.',
    },
  },
}

/**
 * Extract symbols from one source string.
 * @param {string} file Workspace-relative path.
 * @param {string} source Source text.
 * @returns {Promise<object[] | undefined>} Symbols.
 */
async function symbolsOf(file, source) {
  const language = languageForPath(file)
  if (language === undefined) return undefined
  const tree = await parseSource(language, source)
  try {
    return extractFileFacts(tree.rootNode, { filePath: file, language }).symbols
  } finally {
    tree.delete()
  }
}

/**
 * Create the `change_effect` tool definition.
 * @param {object} deps Tool dependencies.
 * @param {object} deps.ctx Cordis context with `workingDirectory`.
 * @param {(workspaceRoot: string) => import('./service.js').WorkspaceCodeMap} deps.indexFor Workspace index resolver.
 * @returns {object} Registry-ready tool definition.
 */
export function createChangeEffectTool({ ctx, indexFor }) {
  return {
    name: 'change_effect',
    description: CHANGE_EFFECT_DESCRIPTION,
    parameters: CHANGE_EFFECT_PARAMETERS,
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: String(value) }],
    },
    timeoutMs: 120_000,
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const workspaceRoot = exec.agent === undefined
        ? undefined
        : await ctx.workingDirectory.ensure(exec.agent, exec.signal)
      if (workspaceRoot === undefined) throw new Error('change_effect requires a session workspace directory')
      const index = indexFor(workspaceRoot)
      await index.ensureIndexed({ budgetMs: index.settings.queryBudgetMs })
      let status
      try {
        status = await run('git', ['status', '--porcelain'], { cwd: workspaceRoot, timeout: 20_000 })
      } catch {
        return 'Not a git repository or git is not available. Run this command in a git repository.'
      }
      const changed = []
      for (const line of status.stdout.split('\n')) {
        if (line.trim() === '') continue
        const state = line.slice(0, 2).trim()
        const raw = line.slice(3).trim()
        const path = (raw.includes(' -> ') ? raw.split(' -> ')[1] : raw).replace(/\\/g, '/')
        if (SOURCE_PATTERN.test(path)) changed.push({ status: state === '' ? 'M' : state, path })
      }
      if (changed.length === 0) return 'No source file changes detected.'
      const revision = await run('git', ['rev-parse', 'HEAD'], { cwd: workspaceRoot, timeout: 10_000 })
        .then(result => result.stdout.trim())
        .catch(() => '(unknown)')
      const affected = new Map()
      const diffs = []
      for (const change of changed) {
        const deleted = change.status === 'D'
        let baselineSymbols
        if (!change.status.includes('A')) {
          const baseline = await run('git', ['show', `HEAD:${change.path}`], { cwd: workspaceRoot, timeout: 20_000 })
            .then(result => result.stdout)
            .catch(() => undefined)
          if (baseline !== undefined) baselineSymbols = await symbolsOf(change.path, baseline)
        }
        let currentSymbols
        if (!deleted) {
          const source = await readFile(join(workspaceRoot, change.path), 'utf8').catch(() => undefined)
          if (source !== undefined) currentSymbols = await symbolsOf(change.path, source)
        }
        const diff = diffSymbols(baselineSymbols ?? [], currentSymbols ?? [])
        if (diff.entries.some(entry => entry.kind !== 'unchanged')) {
          diffs.push({ file: change.path, summary: diff.summary, entries: diff.entries.filter(entry => entry.kind !== 'unchanged').slice(0, 12) })
        }
        const names = new Map()
        for (const symbol of [...(baselineSymbols ?? []), ...(currentSymbols ?? [])]) names.set(symbol.name, symbol)
        for (const symbol of names.values()) {
          const callers = index.callers(symbol.name, change.path, undefined, { limit: 50 })
          if (callers.status !== 'ok') continue
          for (const item of callers.callers) {
            if (item.symbol.file === undefined || changed.some(entry => entry.path === item.symbol.file)) continue
            const entry = affected.get(item.symbol.file) ?? { file: item.symbol.file, sources: [], changeType: deleted ? 'deleted_ref' : 'caller' }
            if (!entry.sources.includes(symbol.name)) entry.sources.push(symbol.name)
            entry.changeType = deleted ? 'deleted_ref' : entry.changeType
            affected.set(item.symbol.file, entry)
          }
        }
      }
      const ordered = [...affected.values()].sort((left, right) => right.sources.length - left.sources.length)
      const output = [
        `Base revision: ${revision}`,
        `Changed files: ${changed.length}`,
        `Affected files: ${ordered.length}`,
      ]
      if (diffs.length > 0) {
        output.push('', 'Symbol diff:')
        for (const diff of diffs) {
          output.push(`  ${diff.file} +${diff.summary.added} -${diff.summary.removed} ~${diff.summary.modified} moved=${diff.summary.moved} renamed=${diff.summary.renamed}`)
          for (const entry of diff.entries) output.push(`    ${entry.kind} ${entry.name} L${entry.range.start.line + 1}`)
        }
      }
      if (ordered.length > 0) {
        output.push('', 'Affected callers:')
        for (const entry of ordered) {
          output.push(`  ${entry.file} (${entry.sources.length} source(s), ${entry.changeType})`)
          output.push(`    <- ${entry.sources.slice(0, 6).join(', ')}`)
        }
      } else {
        output.push('', 'No indexed caller depends on the changed symbols.')
      }
      return output.join('\n')
    },
  }
}
