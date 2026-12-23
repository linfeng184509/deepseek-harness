import { disposeQueryCache } from './src/query.js'
import { disposeRuntime } from './src/runtime.js'
import { resolveSettings, WorkspaceService } from './src/service.js'
import { createTreeSitterDevTool, createTreeSitterEditTool, createTreeSitterTool } from './src/tools.js'

/** Cordis plugin name for Loader diagnostics. */
export const name = 'tree-sitter'

/** Services required by this plugin. */
export const inject = ['tools', 'workingDirectory']

/** Register the tree-sitter workbench tools. */
export function apply(ctx, config = {}) {
  const settings = resolveSettings(config)
  const service = new WorkspaceService(settings)
  const disposers = [
    ctx.tools.register(createTreeSitterTool(ctx, service)),
    ctx.tools.register(createTreeSitterDevTool(ctx, service)),
    ctx.tools.register(createTreeSitterEditTool(ctx, service)),
  ]
  const disposeObserved = ctx.on('fs/observed', target => {
    const displayPath = target?.displayPath
    if (typeof displayPath === 'string') service.noteObserved(displayPath)
  })
  ctx.effect(() => () => {
    try { disposeObserved?.() } catch { /* already disposed */ }
    for (const dispose of disposers) {
      try { dispose?.() } catch { /* already disposed */ }
    }
    service.dispose()
    disposeQueryCache()
    disposeRuntime()
  }, 'tree-sitter: dispose')
}
