import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { makeAnalyzer, mockContext, writeFile } from './helpers.mjs'
import { validatePlanFile } from '../src/plan.js'
import { PlanNotifier } from '../src/monitor.js'

function simplePlan() {
  return {
    requirement: 'Keep login working',
    acceptance: [
      { id: 'AC-1', text: 'login exists', checks: [{ type: 'symbol', file: 'src/app.ts', name: 'login', kind: 'function' }] },
    ],
    files: [{ path: 'src/app.ts', change: 'modify' }],
    tasks: [{ id: 'T1', title: 'keep login', files: ['src/app.ts'], acs: ['AC-1'], dependsOn: [] }],
  }
}

test('plan monitor injects one bounded notice per distinct issue set', async () => {
  const fixture = await makeAnalyzer({ 'src/app.ts': 'export function login() { return 1 }\n' })
  const { ctx } = mockContext(fixture.root)
  const notifier = new PlanNotifier(ctx, fixture.service, { ...fixture.settings, notifyDebounceMs: 10 })
  try {
    await writeFile(fixture.root, '.tree-sitter/plan.json', JSON.stringify(simplePlan(), null, 2))
    const validation = await validatePlanFile(fixture.analyzer)
    assert.equal(validation.ok, true)
    const messages = []
    const agent = {
      id: 'agent-1',
      session: {},
      inject(message) { messages.push(message) },
      followup(message) { messages.push(message) },
    }
    notifier.track(agent)
    await writeFile(fixture.root, 'src/app.ts', 'export function login( {\n')
    const first = await notifier.checkNow(agent)
    assert.equal(first.notified, true)
    assert.match(first.message, /Syntax/)
    assert.equal(messages.length, 1)
    assert.equal(messages[0].role, 'user')
    assert.equal(messages[0].source.kind, 'tree-sitter')
    const second = await notifier.checkNow(agent)
    assert.equal(second.notified, false)
    assert.equal(messages.length, 1)
    await writeFile(fixture.root, 'src/app.ts', 'export function login() { return 2 }\n')
    const resolved = await notifier.checkNow(agent)
    assert.equal(resolved.notified, false)
    await writeFile(fixture.root, 'src/app.ts', 'export function login( {\n')
    const again = await notifier.checkNow(agent)
    assert.equal(again.notified, true)
    assert.equal(messages.length, 2)
  } finally {
    notifier.dispose()
    await fixture.cleanup()
  }
})

test('fs/observed debounces and notifies the tracked agent', async () => {
  const fixture = await makeAnalyzer({ 'src/app.ts': 'export function login() { return 1 }\n' })
  const { ctx } = mockContext(fixture.root)
  const notifier = new PlanNotifier(ctx, fixture.service, { ...fixture.settings, notifyDebounceMs: 10 })
  try {
    await writeFile(fixture.root, '.tree-sitter/plan.json', JSON.stringify(simplePlan(), null, 2))
    await validatePlanFile(fixture.analyzer)
    const messages = []
    const agent = {
      id: 'agent-2',
      session: {},
      inject(message) { messages.push(message) },
    }
    notifier.track(agent)
    await writeFile(fixture.root, 'src/app.ts', 'export function login( {\n')
    notifier.observe({ displayPath: path.join(fixture.root, 'src/app.ts') })
    await new Promise(resolve => setTimeout(resolve, 50))
    assert.equal(messages.length, 1)
    assert.match(messages[0].content[0].text, /Syntax/)
  } finally {
    notifier.dispose()
    await fixture.cleanup()
  }
})
