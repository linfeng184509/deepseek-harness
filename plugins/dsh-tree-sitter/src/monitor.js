import { randomUUID } from 'node:crypto'
import path from 'node:path'
import { DEFAULT_PLAN_PATH, readPlanBaseline } from './plan.js'
import { computeStatus } from './status.js'
import { hashText, isInside } from './util.js'

/** Proactive plan monitor: on workspace changes, inject bounded structural warnings. */
export class PlanNotifier {
  constructor(ctx, service, settings) {
    this.ctx = ctx
    this.service = service
    this.settings = settings
    this.agents = new Map()
    this.disposers = []
    if (typeof ctx?.on === 'function') {
      this.disposers.push(ctx.on('agent/created', ({ agent }) => this.track(agent)))
      this.disposers.push(ctx.on('agent/disposed', ({ agent }) => this.untrack(agent)))
    }
  }

  /** Track one agent for notifications. */
  track(agent) {
    if (agent === null || agent === undefined || typeof agent !== 'object') return
    const id = agent.id
    if (typeof id !== 'string' || id === '' || this.agents.has(id)) return
    this.agents.set(id, { agent, timer: undefined, signature: '', running: false, dirty: false })
  }

  /** Stop tracking a disposed agent. */
  untrack(agent) {
    const id = agent?.id
    const state = this.agents.get(id)
    if (state === undefined) return
    if (state.timer !== undefined) clearTimeout(state.timer)
    this.agents.delete(id)
  }

  /** Observe a file change and debounce a plan check for affected agents. */
  observe(target) {
    if (this.settings.notify === false) return
    const raw = target?.displayPath
    if (typeof raw !== 'string' || raw === '' || raw.includes('://')) return
    const absolute = path.isAbsolute(raw) ? path.resolve(raw) : undefined
    for (const state of this.agents.values()) {
      const cwd = this.cwdFor(state.agent)
      if (cwd === undefined) continue
      if (absolute !== undefined && !isInside(cwd, absolute)) continue
      this.schedule(state)
    }
  }

  /** Run one check immediately (used by tests and by the debounced timer). */
  async checkNow(agent) {
    if (!this.agents.has(agent?.id)) this.track(agent)
    const state = this.agents.get(agent?.id)
    if (state === undefined) return { notified: false, reason: 'untracked' }
    return await this.checkState(state)
  }

  cwdFor(agent) {
    const workingDirectory = this.ctx.get?.('workingDirectory')
    if (workingDirectory === undefined || workingDirectory === null || agent?.session === undefined) return undefined
    try {
      const cwd = workingDirectory.get(agent.session)
      return typeof cwd === 'string' && path.isAbsolute(cwd) ? cwd : undefined
    } catch {
      return undefined
    }
  }

  schedule(state) {
    if (state.timer !== undefined) clearTimeout(state.timer)
    state.timer = setTimeout(() => {
      state.timer = undefined
      void this.run(state)
    }, this.settings.notifyDebounceMs)
    state.timer.unref?.()
  }

  async run(state) {
    if (state.running) {
      state.dirty = true
      return
    }
    state.running = true
    try {
      await this.checkState(state)
    } catch {
      // Monitoring is best-effort and must not surface as a workspace failure.
    } finally {
      state.running = false
      if (state.dirty) {
        state.dirty = false
        this.schedule(state)
      }
    }
  }

  async checkState(state) {
    const cwd = this.cwdFor(state.agent)
    if (cwd === undefined) return { notified: false, reason: 'no working directory' }
    const analyzer = this.service.analyzerFor(cwd)
    if (!(await analyzer.isFile(DEFAULT_PLAN_PATH))) return { notified: false, reason: 'no plan' }
    const baseline = await readPlanBaseline(analyzer, DEFAULT_PLAN_PATH)
    if (baseline === undefined) return { notified: false, reason: 'no baseline' }
    let status
    try {
      status = await computeStatus(analyzer, DEFAULT_PLAN_PATH)
    } catch (error) {
      return { notified: false, reason: error?.message ?? String(error) }
    }
    const issues = []
    if (status.planChanged) issues.push('The plan changed after validation; run tree_sitter_dev plan_validate.')
    for (const diagnostic of status.diagnostics.slice(0, 3)) {
      issues.push(`Syntax ${diagnostic.file}:${diagnostic.range.startLine}:${diagnostic.range.startColumn} ${diagnostic.message}`)
    }
    for (const ac of status.acceptance) {
      if (ac.status !== 'fail' && ac.status !== 'blocked') continue
      const failed = ac.checks.find(check => check.status === 'fail' || check.status === 'blocked')
      issues.push(`AC ${ac.id} is ${ac.status}${failed === undefined ? '' : `: ${failed.message}`}`)
    }
    for (const symbol of status.drift.removedSymbols.slice(0, 3)) {
      issues.push(`Baseline symbol removed: ${symbol.file} ${symbol.kind} ${symbol.name}`)
    }
    for (const file of status.drift.missingModifiedFiles.slice(0, 3)) {
      issues.push(`Planned modify file is missing: ${file}`)
    }
    if (issues.length === 0) {
      state.signature = ''
      return { notified: false, issues: [] }
    }
    const signature = hashText(issues.join('\n'))
    if (signature === state.signature) return { notified: false, issues, signature }
    const text = [
      'Tree-sitter monitor: the active plan needs attention after workspace changes.',
      ...issues.map(issue => `- ${issue}`),
      'Run tree_sitter_dev status for details; run tree_sitter_dev verify with test evidence when the work is complete.',
    ].join('\n')
    const message = createNoticeMessage(text)
    try {
      if (this.settings.wake === true && typeof state.agent.followup === 'function') state.agent.followup(message)
      else if (typeof state.agent.inject === 'function') state.agent.inject(message)
      else return { notified: false, issues, signature }
    } catch {
      return { notified: false, issues, signature }
    }
    state.signature = signature
    return { notified: true, issues, signature, message: text }
  }

  dispose() {
    for (const state of this.agents.values()) {
      if (state.timer !== undefined) clearTimeout(state.timer)
    }
    this.agents.clear()
    for (const dispose of this.disposers) {
      try { dispose?.() } catch { /* already disposed */ }
    }
    this.disposers = []
  }
}

function createNoticeMessage(text) {
  return {
    id: randomUUID(),
    role: 'user',
    content: [{ type: 'text', text }],
    source: { kind: 'tree-sitter' },
  }
}
