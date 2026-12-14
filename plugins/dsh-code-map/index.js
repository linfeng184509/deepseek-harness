/**
 * `dsh-code-map` Host plugin.
 *
 * Registers the model-facing `code_map` tool over one lazily created
 * per-workspace SQLite index. This is a function plugin: named exports only,
 * because a default export would make the Loader discard `inject` and `apply`.
 */

import { isAbsolute } from 'node:path'
import { WorkspaceCodeMap, resolveStateRoot } from './src/service.js'
import { disposeTreeSitter } from './src/treesitter.js'
import { createCodeMapTool } from './src/tool.js'
import { GoalGraphStore } from './src/goal-graph.js'
import { createGoalGraphTool } from './src/graph-tool.js'
import { createProjectMapTool } from './src/project-tool.js'
import { createChangeEffectTool } from './src/change-tool.js'
import { createGenerateTestsTool } from './src/testgen-tool.js'

/** Cordis plugin name for Loader diagnostics. */
export const name = 'code-map'

/** Services required by this plugin. */
export const inject = ['tools', 'workingDirectory']

const INTEGER_FIELDS = ['indexBudgetMs', 'queryBudgetMs', 'maxFiles', 'maxFileBytes', 'maxDirectoryDepth']

/** Number of mounted plugin scopes sharing the process-wide tree-sitter cache. */
let activeScopes = 0

/**
 * Validate the loader row config and fill defaults.
 * @param {Record<string, unknown> | undefined} config Raw plugin config.
 * @returns {object} Validated index settings.
 */
export function resolveSettings(config = {}) {
  if (config === null || typeof config !== 'object' || Array.isArray(config)) {
    throw new Error('code-map: config must be an object')
  }
  const settings = {}
  for (const field of INTEGER_FIELDS) {
    const value = config[field]
    if (value === undefined) continue
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
      throw new Error(`code-map: ${field} must be a positive integer`)
    }
    settings[field] = value
  }
  if (config.stateDir !== undefined) {
    if (typeof config.stateDir !== 'string' || config.stateDir === '' || !isAbsolute(config.stateDir)) {
      throw new Error('code-map: stateDir must be an absolute directory path')
    }
    settings.stateDir = config.stateDir
  }
  if (config.excludes !== undefined) {
    if (!Array.isArray(config.excludes) || config.excludes.some(entry => typeof entry !== 'string')) {
      throw new Error('code-map: excludes must be an array of workspace-relative directory paths')
    }
    settings.excludes = [...config.excludes]
  }
  if (config.useGitignore !== undefined) {
    if (typeof config.useGitignore !== 'boolean') throw new Error('code-map: useGitignore must be a boolean')
    settings.useGitignore = config.useGitignore
  }
  if (config.indexTestCalls !== undefined) {
    if (typeof config.indexTestCalls !== 'boolean') throw new Error('code-map: indexTestCalls must be a boolean')
    settings.indexTestCalls = config.indexTestCalls
  }
  if (config.persistTrees !== undefined) {
    if (typeof config.persistTrees !== 'boolean') throw new Error('code-map: persistTrees must be a boolean')
    settings.persistTrees = config.persistTrees
  }
  if (config.watchFs !== undefined) {
    if (typeof config.watchFs !== 'boolean') throw new Error('code-map: watchFs must be a boolean')
    settings.watchFs = config.watchFs
  }
  return settings
}

/**
 * Register the tool for this plugin scope.
 * @param {import('@deepseek-ai/cordis').Context} ctx Plugin context.
 * @param {Record<string, unknown>} [config] Loader row config.
 * @returns {void}
 */
export function apply(ctx, config = {}) {
  const settings = resolveSettings(config)
  activeScopes++
  /** @type {Map<string, import('./src/service.js').WorkspaceCodeMap>} */
  const indexes = new Map()

  const indexFor = workspaceRoot => {
    let index = indexes.get(workspaceRoot)
    if (index === undefined) {
      index = new WorkspaceCodeMap(workspaceRoot, settings)
      indexes.set(workspaceRoot, index)
    }
    return index
  }

  ctx.tools.register(createCodeMapTool({ ctx, indexFor }))
  ctx.tools.register(createProjectMapTool({ ctx, indexFor }))
  ctx.tools.register(createChangeEffectTool({ ctx, indexFor }))
  ctx.tools.register(createGenerateTestsTool({ ctx, indexFor }))
  const graphStore = new GoalGraphStore(resolveStateRoot(settings))
  ctx.tools.register(createGoalGraphTool({ ctx, indexFor, store: graphStore }))

  ctx.on('fs/observed', (target, _observation) => {
    if (settings.watchFs === false) return
    const display = typeof target?.displayPath === 'string' ? target.displayPath.replace(/\\/g, '/') : undefined
    if (display === undefined) return
    for (const [root, index] of indexes) {
      const normalized = root.replace(/\\/g, '/').replace(/\/$/, '')
      if (display !== normalized && !display.startsWith(`${normalized}/`)) continue
      const relative = display === normalized ? '' : display.slice(normalized.length + 1)
      if (relative !== '') index.noteObserved(relative)
    }
  })

  let disposed = false
  ctx.effect(() => async () => {
    if (disposed) return
    disposed = true
    const closing = [...indexes.values()].map(index => index.dispose())
    indexes.clear()
    activeScopes--
    await Promise.allSettled(closing)
    if (activeScopes === 0) disposeTreeSitter()
  }, 'code-map.dispose()')
}
