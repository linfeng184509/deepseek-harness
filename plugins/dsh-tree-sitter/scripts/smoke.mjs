import { promises as fsp } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { resolveSettings, WorkspaceService } from '../src/service.js'
import { runDevAction, runTreeSitterAction } from '../src/tools.js'

const root = await fsp.mkdtemp(path.join(os.tmpdir(), 'tree-sitter-smoke-'))
const state = await fsp.mkdtemp(path.join(os.tmpdir(), 'tree-sitter-smoke-state-'))
try {
  await fsp.mkdir(path.join(root, 'src'), { recursive: true })
  await fsp.mkdir(path.join(root, '.tree-sitter'), { recursive: true })
  await fsp.writeFile(path.join(root, 'src/app.ts'), 'export function login() {\n  eval("1")\n}\n')
  await fsp.writeFile(path.join(root, 'src/App.vue'), '<template><div v-for="x in xs">{{ x }}</div></template>\n<script setup lang="ts">const xs = []</script>\n')
  await fsp.writeFile(path.join(root, '.tree-sitter/plan.json'), JSON.stringify({
    requirement: 'Create greet and remove eval',
    acceptance: [
      { id: 'AC-1', text: 'greet exists', checks: [{ type: 'symbol', file: 'src/greet.ts', name: 'greet' }] },
      { id: 'AC-2', text: 'no eval', checks: [{ type: 'query', file: 'src/app.ts', language: 'typescript', query: '(call_expression function: (identifier) @fn (#eq? @fn "eval")) @call', min: 0, max: 0 }] },
      { id: 'AC-3', text: 'tests pass', checks: [{ type: 'test', command: 'node -e "process.exit(0)"' }] },
    ],
    files: [{ path: 'src/greet.ts', change: 'create' }, { path: 'src/app.ts', change: 'modify' }],
    tasks: [
      { id: 'T1', title: 'greet', files: ['src/greet.ts'], acs: ['AC-1'], dependsOn: [] },
      { id: 'T2', title: 'remove eval', files: ['src/app.ts'], acs: ['AC-2'], dependsOn: ['T1'] },
      { id: 'T3', title: 'tests', files: ['src/greet.ts', 'src/app.ts'], acs: ['AC-3'], dependsOn: ['T2'] },
    ],
  }, null, 2))
  const service = new WorkspaceService(resolveSettings({ stateDir: state }))
  const analyzer = service.analyzerFor(root)
  const check = await runTreeSitterAction(analyzer, { action: 'check', file_path: 'src/App.vue' })
  if (!check.text.includes('v-for-key')) throw new Error('smoke: v-for-key diagnostic missing')
  const validation = await runDevAction(analyzer, { action: 'plan_validate', plan_path: '.tree-sitter/plan.json' })
  if (!validation.text.includes('Valid: YES')) throw new Error('smoke: plan validation failed')
  await fsp.writeFile(path.join(root, 'src/greet.ts'), 'export function greet() { return "hello" }\n')
  await fsp.writeFile(path.join(root, 'src/app.ts'), 'export function login() { return "ok" }\n')
  const verification = await runDevAction(analyzer, {
    action: 'verify',
    plan_path: '.tree-sitter/plan.json',
    evidence: [{ acId: 'AC-3', command: 'node -e "process.exit(0)"', exitCode: 0 }],
  })
  if (!verification.text.includes('Verified: YES')) throw new Error('smoke: verification failed\n' + verification.text)
  console.log('smoke ok: ' + verification.text.split('\n')[0])
  service.dispose()
} finally {
  await fsp.rm(root, { recursive: true, force: true })
  await fsp.rm(state, { recursive: true, force: true })
}
