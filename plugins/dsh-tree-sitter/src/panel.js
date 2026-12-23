import path from 'node:path'
import { DEFAULT_PLAN_PATH } from './plan.js'
import { buildProjectProfile } from './project.js'
import { computeStatus } from './status.js'

function jsonResponse(res, value) {
  const body = JSON.stringify(value)
  res.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  })
  res.end(body)
}

function summarizeProfile(profile) {
  return {
    files: profile.files,
    symbols: profile.symbols.length,
    imports: profile.imports.length,
    components: profile.components.slice(0, 60),
    endpoints: profile.endpoints.slice(0, 100).map(item => ({
      method: item.method,
      path: item.path,
      file: item.file,
      line: item.range.startLine,
    })),
    bpmn: profile.bpmn.slice(0, 20),
    docs: profile.docs.slice(0, 40).map(item => ({
      file: item.file,
      headings: item.headings.slice(0, 10),
    })),
    syntax: profile.syntax.slice(0, 40),
    truncated: profile.truncated,
  }
}

function summarizePlan(status) {
  return {
    planRel: status.planRel,
    planChanged: status.planChanged,
    requirement: status.plan.requirement,
    context: status.plan.context ?? [],
    clarifications: status.plan.clarifications ?? [],
    roles: status.plan.roles ?? [],
    dataStructures: status.plan.dataStructures ?? [],
    interactions: status.plan.interactions ?? [],
    execution: status.plan.execution ?? [],
    taskCounts: status.taskCounts,
    acCounts: status.acCounts,
    tasks: status.tasks,
    files: status.files.map(file => ({
      path: file.path,
      change: file.change,
      status: file.status,
      removedSymbols: file.removedSymbols,
      addedSymbols: file.addedSymbols,
    })),
    acceptance: status.acceptance.map(ac => ({
      id: ac.id,
      text: ac.text,
      status: ac.status,
      checks: ac.checks.map(check => ({
        checkId: check.checkId,
        status: check.status,
        message: check.message,
        type: check.check.type,
      })),
    })),
    diagnostics: status.diagnostics.slice(0, 50).map(diagnostic => ({
      file: diagnostic.file,
      line: diagnostic.range.startLine,
      column: diagnostic.range.startColumn,
      message: diagnostic.message,
    })),
    drift: status.drift,
    baseline: status.baseline === undefined ? null : { validatedAt: status.baseline.validatedAt },
  }
}

/** Register the read-only state route used by the Web panel. */
export function registerPanelRoute(ctx, service) {
  if (typeof ctx.inject !== 'function') return
  ctx.inject(['webServer'], webCtx => {
    const cache = new Map()
    const cacheTtlMs = 4000
    const resolveCwd = requestedCwd => {
      const workingDirectory = ctx.get('workingDirectory')
      const defaultDirectory = workingDirectory === undefined ? undefined : path.resolve(workingDirectory.defaultDirectory)
      if (requestedCwd === undefined || requestedCwd === '') return defaultDirectory
      const requested = path.resolve(requestedCwd)
      if (defaultDirectory !== undefined && requested === defaultDirectory) return requested
      const registry = ctx.get('workspaceRegistry')
      if (registry !== undefined) {
        try {
          if (registry.list().some(workspace => typeof workspace.path === 'string' && path.resolve(workspace.path) === requested)) return requested
        } catch {
          // Fall through to the rejection below.
        }
      }
      throw new Error('cwd is not a registered workspace')
    }
    const stateFor = async (cwd, force) => {
      const now = Date.now()
      const hit = cache.get(cwd)
      if (!force && hit !== undefined && now - hit.at < cacheTtlMs) return hit.data
      const analyzer = service.analyzerFor(cwd)
      const profile = await buildProjectProfile(analyzer)
      let plan = null
      let planError = null
      if (await analyzer.isFile(DEFAULT_PLAN_PATH)) {
        try {
          plan = summarizePlan(await computeStatus(analyzer, DEFAULT_PLAN_PATH))
        } catch (error) {
          planError = error?.message ?? String(error)
        }
      }
      const data = {
        generatedAt: new Date().toISOString(),
        root: cwd,
        profile: summarizeProfile(profile),
        plan,
        planError,
      }
      cache.set(cwd, { at: now, data })
      return data
    }
    webCtx.effect(() => webCtx.webServer.register({
      kind: 'exact',
      path: '/tree-sitter/state',
      auth: 'anonymous',
      handler: async (req, res) => {
        if (res.writableEnded) return
        try {
          const url = new URL(req.url ?? '/', 'http://localhost')
          const cwd = resolveCwd(url.searchParams.get('cwd') ?? undefined)
          if (cwd === undefined) {
            res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' })
            res.end(JSON.stringify({ error: 'no workspace' }))
            return
          }
          jsonResponse(res, await stateFor(cwd, url.searchParams.get('refresh') === '1'))
        } catch (error) {
          res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
          res.end(JSON.stringify({ error: error?.message ?? String(error) }))
        }
      },
    }), 'tree-sitter: state route')
  })
}
