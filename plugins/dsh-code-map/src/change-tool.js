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
import { join, isAbsolute } from 'node:path'
import { promisify } from 'node:util'
import { SOURCE_EXTENSIONS, languageForPath } from './languages.js'
import { parseSource } from './treesitter.js'
import { extractFileFacts } from './extract.js'
import { diffSymbols } from './node-diff.js'
import { renderConsistencyReport } from './tool.js'
import { indexTruncationNote, workspaceRelative } from './service.js'

const run = promisify(execFile)
const SOURCE_PATTERN = new RegExp(`\\.(?:${SOURCE_EXTENSIONS.map(ext => ext.slice(1)).join('|')})$`)

/**
 * Describe a git invocation failure without collapsing different causes.
 * @param {object} error Error thrown by execFile.
 * @returns {string} One-line cause.
 */
function describeGitFailure(error) {
  const stderr = typeof error?.stderr === 'string' ? error.stderr.trim() : ''
  if (error?.code === 'ENOENT') return 'git is not installed or not on PATH'
  if (/not a git repository/i.test(stderr)) return 'this workspace is not a git repository'
  if (error?.killed === true || error?.signal != null) return 'git did not finish before the timeout'
  if (stderr !== '') return `git failed: ${stderr.split('\n')[0]}`
  return `git failed: ${String(error?.message ?? error)}`
}

/**
 * Parse `git status --porcelain=v1 -z --untracked-files=all` output.
 * Rename/copy entries carry the source path in the next NUL-separated field.
 * @param {string} output NUL-separated status output.
 * @returns {{status: string, path: string, from?: string}[]} Changed source files.
 */
function parsePorcelain(output) {
  const fields = output.split('\0')
  const changed = []
  for (let index = 0; index < fields.length; index++) {
    const entry = fields[index]
    if (entry.length < 4) continue
    const rawStatus = entry.slice(0, 2)
    const path = entry.slice(3)
    let from
    if (rawStatus[0] === 'R' || rawStatus[0] === 'C' || rawStatus[1] === 'R' || rawStatus[1] === 'C') {
      from = fields[index + 1]
      index++
    }
    if (!SOURCE_PATTERN.test(path)) continue
    const status = rawStatus.trim()
    changed.push({ status: status === '' ? 'M' : status, path, ...(from === undefined ? {} : { from }) })
  }
  return changed
}

/** Cause priority, matching the reference's assess-edit ordering. */
const CHANGE_TYPE_PRIORITY = {
  deleted_ref: 5,
  symbol_removed: 4,
  symbol_renamed: 3,
  symbol_added: 2,
  import_ref: 1,
  caller: 0,
}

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
      const stats = await index.ensureIndexed({ budgetMs: index.settings.queryBudgetMs })
      const indexNote = indexTruncationNote(stats, index.settings)
      const pathspec = typeof args.path === 'string' && args.path !== '' ? workspaceRelative(workspaceRoot, args.path) : undefined
      if (pathspec !== undefined && (pathspec === '..' || pathspec.startsWith('../') || isAbsolute(pathspec))) {
        throw new Error(`change_effect path must stay inside the workspace; received ${args.path}`)
      }
      let status
      try {
        status = await run('git', [
          'status', '--porcelain=v1', '-z', '--untracked-files=all',
          ...(pathspec === undefined ? [] : ['--', pathspec]),
        ], { cwd: workspaceRoot, timeout: 20_000, maxBuffer: 16 * 1024 * 1024 })
      } catch (error) {
        return `Cannot inspect working-tree changes: ${describeGitFailure(error)}.`
      }
      const changed = parsePorcelain(status.stdout)
      if (changed.length === 0) return 'No source file changes detected.'
      const revision = await run('git', ['rev-parse', 'HEAD'], { cwd: workspaceRoot, timeout: 10_000 })
        .then(result => result.stdout.trim())
        .catch(() => '(unknown)')
      const changedPaths = new Set(changed.map(change => change.path))
      /** @type {Map<string, {file: string, sources: string[], changeType: string}>} */
      const affected = new Map()
      const diffs = []
      const addCause = (file, source, changeType) => {
        if (changedPaths.has(file)) return
        const entry = affected.get(file) ?? { file, sources: [], changeType: 'caller' }
        if (!entry.sources.includes(source)) entry.sources.push(source)
        if ((CHANGE_TYPE_PRIORITY[changeType] ?? 0) > (CHANGE_TYPE_PRIORITY[entry.changeType] ?? 0)) entry.changeType = changeType
        affected.set(file, entry)
      }
      const callersOf = (name, file) => {
        const result = index.callers(name, file, undefined, { limit: 50 })
        return result.status === 'ok' ? result.callers : []
      }
      for (const change of changed) {
        const deleted = change.status === 'D'
        const baselinePath = change.from ?? change.path
        let baselineSource
        let baselineSymbols
        if (!change.status.includes('A')) {
          baselineSource = await run('git', ['show', `HEAD:${baselinePath}`], { cwd: workspaceRoot, timeout: 20_000, maxBuffer: 16 * 1024 * 1024 })
            .then(result => result.stdout)
            .catch(() => undefined)
          if (baselineSource !== undefined) baselineSymbols = await symbolsOf(baselinePath, baselineSource)
        }
        let currentSource
        let currentSymbols
        if (!deleted) {
          currentSource = await readFile(join(workspaceRoot, change.path), 'utf8').catch(() => undefined)
          if (currentSource !== undefined) currentSymbols = await symbolsOf(change.path, currentSource)
        }
        const diff = diffSymbols(baselineSymbols ?? [], currentSymbols ?? [], {
          beforeSource: baselineSource,
          afterSource: currentSource,
        })
        if (diff.entries.some(entry => entry.kind !== 'unchanged')) {
          diffs.push({ file: change.path, summary: diff.summary, entries: diff.entries.filter(entry => entry.kind !== 'unchanged').slice(0, 12) })
        }

        if (deleted) {
          // The deleted file itself is an affected entry (reference parity).
          addCause(change.path, `${change.path} (deleted)`, 'deleted_ref')
          for (const symbol of baselineSymbols ?? []) {
            for (const caller of callersOf(symbol.name, change.path)) addCause(caller.symbol.file, symbol.name, 'symbol_removed')
          }
        } else {
          for (const entry of diff.entries) {
            if (entry.kind === 'removed') {
              for (const caller of callersOf(entry.name, change.path)) addCause(caller.symbol.file, entry.name, 'symbol_removed')
            } else if (entry.kind === 'renamed') {
              for (const caller of callersOf(entry.beforeText ?? entry.name, change.path)) addCause(caller.symbol.file, entry.name, 'symbol_renamed')
            }
          }
          // Files importing a changed file get import_ref.
          const importers = index.filesImporting(change.path)
          for (const importer of importers) addCause(importer, change.path, 'import_ref')
        }

        // Baseline cause: any indexed caller of a changed symbol.
        const names = new Map()
        for (const symbol of [...(baselineSymbols ?? []), ...(currentSymbols ?? [])]) names.set(symbol.name, symbol)
        for (const symbol of names.values()) {
          for (const caller of callersOf(symbol.name, change.path)) addCause(caller.symbol.file, symbol.name, 'caller')
        }
      }
      const ordered = [...affected.values()].sort((left, right) => {
        const priority = (CHANGE_TYPE_PRIORITY[right.changeType] ?? 0) - (CHANGE_TYPE_PRIORITY[left.changeType] ?? 0)
        return priority !== 0 ? priority : right.sources.length - left.sources.length
      })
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
        output.push('', 'Affected files:')
        for (const entry of ordered) {
          output.push(`  ${entry.file} (${entry.sources.length} source(s), ${entry.changeType})`)
          output.push(`    <- ${entry.sources.slice(0, 6).join(', ')}`)
        }
      } else {
        output.push('', 'No indexed caller depends on the changed symbols.')
      }
      const consistency = index.auditConsistency({})
      if (consistency.violations.length > 0 || consistency.errors.length > 0) {
        output.push('', renderConsistencyReport(consistency))
      }
      return output.join('\n') + indexNote
    },
  }
}
