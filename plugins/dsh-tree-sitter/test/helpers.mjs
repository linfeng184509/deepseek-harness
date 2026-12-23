import { promises as fsp } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveSettings, WorkspaceService } from '../src/service.js'

export async function makeWorkspace(files = {}) {
  const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'tree-sitter-ws-'))
  for (const [rel, content] of Object.entries(files)) await writeFile(root, rel, content)
  return root
}

export async function writeFile(root, rel, content) {
  const abs = path.join(root, rel)
  await fsp.mkdir(path.dirname(abs), { recursive: true })
  await fsp.writeFile(abs, content, 'utf8')
}

export async function makeAnalyzer(files = {}) {
  const root = await makeWorkspace(files)
  const state = await fsp.mkdtemp(path.join(os.tmpdir(), 'tree-sitter-state-'))
  const settings = resolveSettings({ stateDir: state })
  const service = new WorkspaceService(settings)
  const analyzer = service.analyzerFor(root)
  return {
    root,
    state,
    settings,
    service,
    analyzer,
    async cleanup() {
      service.dispose()
      await fsp.rm(root, { recursive: true, force: true })
      await fsp.rm(state, { recursive: true, force: true })
    },
  }
}

export function makeExec() {
  return { agent: { session: {} } }
}

export function mockContext(root) {
  const tools = []
  const listeners = []
  const effects = []
  const ctx = {
    tools: {
      register(tool) {
        tools.push(tool)
        return () => {}
      },
    },
    on(event, listener) {
      listeners.push({ event, listener })
      return () => {}
    },
    effect(callback) {
      effects.push(callback)
    },
    get(name) {
      if (name === 'workingDirectory') return { get: () => root }
      return undefined
    },
  }
  return { ctx, tools, listeners, effects }
}
