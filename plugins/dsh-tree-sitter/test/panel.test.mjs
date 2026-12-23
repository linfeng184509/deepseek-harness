import test from 'node:test'
import assert from 'node:assert/strict'
import { makeAnalyzer, writeFile } from './helpers.mjs'
import { validatePlanFile } from '../src/plan.js'
import { registerPanelRoute } from '../src/panel.js'

function panelContext(root) {
  let handler
  const ctx = {
    inject: (_services, callback) => {
      callback({
        effect: fn => fn(),
        webServer: {
          register: config => {
            handler = config.handler
            return () => {}
          },
        },
      })
    },
    get: name => {
      if (name === 'workingDirectory') return { get: () => root, defaultDirectory: root }
      if (name === 'workspaceRegistry') return { list: () => [{ path: root }] }
      return undefined
    },
  }
  return { ctx, getHandler: () => handler }
}

function request(handler, url) {
  return new Promise(resolve => {
    const res = {
      writableEnded: false,
      status: 0,
      headers: {},
      writeHead(status, headers) {
        this.status = status
        this.headers = headers
      },
      end(body) {
        this.writableEnded = true
        resolve({ status: this.status, body: String(body) })
      },
    }
    handler({ url }, res)
  })
}

test('panel state route returns project profile and active plan', async () => {
  const fixture = await makeAnalyzer({
    'src/app.ts': 'export function login() { return 1 }\n',
    'src/App.vue': '<template><Comp /></template>\n<script setup lang="ts">const x = 1</script>\n',
  })
  try {
    await writeFile(fixture.root, '.tree-sitter/plan.json', JSON.stringify({
      requirement: 'Keep login working',
      acceptance: [{ id: 'AC-1', text: 'login exists', checks: [{ type: 'symbol', file: 'src/app.ts', name: 'login' }] }],
      files: [{ path: 'src/app.ts', change: 'modify' }],
      tasks: [{ id: 'T1', title: 'keep login', files: ['src/app.ts'], acs: ['AC-1'], dependsOn: [] }],
    }, null, 2))
    await validatePlanFile(fixture.analyzer)
    const { ctx, getHandler } = panelContext(fixture.root)
    registerPanelRoute(ctx, fixture.service)
    const handler = getHandler()
    assert.equal(typeof handler, 'function')
    const response = await request(handler, `/tree-sitter/state?cwd=${encodeURIComponent(fixture.root)}`)
    assert.equal(response.status, 200)
    const data = JSON.parse(response.body)
    assert.equal(data.root, fixture.root)
    assert.ok(data.profile.files.total >= 2)
    assert.equal(data.plan.requirement, 'Keep login working')
    assert.equal(data.plan.acceptance[0].id, 'AC-1')
    assert.equal(data.plan.acceptance[0].status, 'pass')
    const invalid = await request(handler, '/tree-sitter/state?cwd=' + encodeURIComponent('D:/not-a-registered-workspace'))
    assert.equal(invalid.status, 500)
  } finally {
    await fixture.cleanup()
  }
})
