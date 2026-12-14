import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { apply, inject, name, resolveSettings } from '../index.js'

function fakeContext() {
  const registered = []
  let cleanup
  const ctx = {
    tools: {
      register(definition) {
        registered.push(definition)
        return () => {}
      },
    },
    effect(factory) {
      cleanup = factory()
      return () => {}
    },
    on() {
      return () => {}
    },
    workingDirectory: { ensure: async () => undefined },
  }
  return { ctx, registered, cleanup: () => cleanup }
}

test('plugin identity and injections', () => {
  assert.equal(name, 'code-map')
  assert.deepEqual(inject, ['tools', 'workingDirectory'])
})

test('apply registers every tool and a cleanup effect', async () => {
  const fake = fakeContext()
  apply(fake.ctx, {})
  assert.deepEqual(fake.registered.map(tool => tool.name), [
    'code_map',
    'project_map',
    'change_effect',
    'generate_tests',
    'goal_graph',
  ])
  const cleanup = fake.cleanup()
  assert.equal(typeof cleanup, 'function')
  await cleanup()
})

test('settings validation fails loud on bad values', () => {
  assert.deepEqual(resolveSettings({}), {})
  assert.deepEqual(resolveSettings({ indexBudgetMs: 1000, excludes: ['vendor'] }), { indexBudgetMs: 1000, excludes: ['vendor'] })
  assert.deepEqual(resolveSettings({ indexTestCalls: true }), { indexTestCalls: true })
  assert.deepEqual(resolveSettings({ queryBudgetMs: 500 }), { queryBudgetMs: 500 })
  assert.deepEqual(resolveSettings({ stateDir: join(tmpdir(), 'dsh-code-map-state') }), { stateDir: join(tmpdir(), 'dsh-code-map-state') })
  assert.throws(() => resolveSettings({ indexBudgetMs: 0 }), /positive integer/)
  assert.throws(() => resolveSettings({ queryBudgetMs: 1.5 }), /positive integer/)
  assert.throws(() => resolveSettings({ maxFiles: 'many' }), /positive integer/)
  assert.throws(() => resolveSettings({ stateDir: '' }), /stateDir/)
  assert.throws(() => resolveSettings({ stateDir: 'relative/state' }), /absolute/)
  assert.throws(() => resolveSettings({ excludes: ['ok', 3] }), /excludes/)
  assert.throws(() => resolveSettings({ indexTestCalls: 'yes' }), /indexTestCalls/)
  assert.throws(() => resolveSettings([]), /config must be an object/)
})
