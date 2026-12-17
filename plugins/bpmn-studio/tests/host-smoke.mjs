import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { apply } from '../index.js'

const dir = await mkdtemp(path.join(os.tmpdir(), 'bpmn-studio-host-'))
const tools = []
const cleanups = []
const routes = []
const webCtx = {
  effect(callback) {
    const dispose = callback()
    cleanups.push(dispose)
    return dispose
  },
  webServer: {
    register(route) {
      routes.push(route)
      return () => {}
    },
  },
}
const ctx = {
  get(name) {
    if (name === 'workingDirectory') {
      return { defaultDirectory: dir, get: () => dir }
    }
    if (name === 'workspaceRegistry') {
      return { list: () => [{ path: dir }] }
    }
    return undefined
  },
  effect(callback) {
    const dispose = callback()
    cleanups.push(dispose)
    return dispose
  },
  tools: {
    register(definition) {
      tools.push(definition)
      return () => {}
    },
  },
  inject(dependencies, callback) {
    if (dependencies.includes('webServer')) callback(webCtx)
    return () => {}
  },
}

async function callState(url) {
  const route = routes.find(entry => entry.path === '/bpmn-studio/state')
  assert.ok(route, 'state route registered')
  return new Promise((resolve, reject) => {
    const response = {
      writableEnded: false,
      writeHead(status, headers) {
        this.status = status
        this.headers = headers
        return this
      },
      end(body) {
        this.body = body
        this.writableEnded = true
        resolve({ status: this.status, headers: this.headers, body: this.body })
      },
    }
    Promise.resolve(route.handler({ url }, response)).catch(reject)
  })
}

async function callFile(url) {
  const route = routes.find(entry => entry.path === '/bpmn-studio/file')
  assert.ok(route, 'file route registered')
  return new Promise((resolve, reject) => {
    const response = {
      writableEnded: false,
      writeHead(status, headers) {
        this.status = status
        this.headers = headers
        return this
      },
      end(body) {
        this.body = body
        this.writableEnded = true
        resolve({ status: this.status, headers: this.headers, body: this.body })
      },
    }
    Promise.resolve(route.handler({ url }, response)).catch(reject)
  })
}

try {
  apply(ctx, {})
  assert.deepEqual(tools.map(tool => tool.name).sort(), ['bpmn_edit', 'bpmn_inspect'])
  const edit = tools.find(tool => tool.name === 'bpmn_edit')
  const inspect = tools.find(tool => tool.name === 'bpmn_inspect')
  assert.equal(edit.guidance.order, 'TOOLS_SDK')
  assert.equal(edit.guidance.section, 'bpmn-requirements')

  const exec = { agent: { session: {} } }
  const value = await edit.execute({
    process: 'host-check',
    ops: [
      { op: 'set-process', name: '主机自检', description: '工具自检', goal: '验证导出' },
      { op: 'upsert-role', id: 'ops', name: '运营', kind: 'internal' },
      { op: 'upsert-department', id: 'dept-ops', name: '运营部' },
      { op: 'upsert-position', id: 'pos-ops', name: '运营专员', department: 'dept-ops', role: 'ops' },
      { op: 'upsert-platform', id: 'pc', name: 'PC 浏览器', kind: 'pc-browser' },
      { op: 'upsert-node', id: 's', name: '开始', kind: 'start', platform: 'pc', position: 'pos-ops' },
      { op: 'upsert-node', id: 't', name: '处理', kind: 'task', platform: 'pc', position: 'pos-ops', description: '人工处理', rules: [{ name: '超时提醒', kind: 'sla', action: '2 小时内处理' }], documents: [{ name: '处理单', category: 'operation', timing: '处理完成时', fields: [{ label: '处理结果', type: 'enum', required: true, options: ['通过', '拒绝'] }] }] },
      { op: 'upsert-node', id: 'e', name: '结束', kind: 'end', platform: 'pc', position: 'pos-ops' },
      { op: 'upsert-flow', from: 's', to: 't' },
      { op: 'upsert-flow', from: 't', to: 'e' },
      { op: 'upsert-entity', id: 'request', name: '处理请求', tableName: 'request', fields: [{ id: 'request-id', name: 'id', label: '请求ID', type: 'string', primaryKey: true, description: '唯一标识' }, { id: 'request-result', name: 'result', label: '处理结果', type: 'string', description: '处理结论' }] },
      { op: 'upsert-entity', id: 'request-item', name: '请求明细', tableName: 'request_item', fields: [{ id: 'item-id', name: 'id', label: '明细ID', type: 'string', primaryKey: true, description: '唯一标识' }, { id: 'item-request-id', name: 'request_id', label: '请求ID', type: 'reference', foreignKey: true, description: '关联请求' }] },
      { op: 'upsert-relation', id: 'request-items', from: 'request', to: 'request-item', type: '1:N', fromField: 'request-id', toField: 'item-request-id', description: '一个请求包含多条明细' },
    ],
  }, exec)
  assert.equal(value.closed, true)
  assert.equal(value.stats.errors, 0)
  assert.ok(value.files.bpmn.endsWith('host-check.bpmn'))
  assert.ok(value.files.docx.endsWith('host-check.docx'))
  assert.ok(value.files.er.endsWith('host-check-er.svg'))
  assert.ok(value.files.dictionary.endsWith('host-check-data-dictionary.csv'))
  assert.ok(path.resolve(value.files.bpmn).startsWith(path.resolve(dir)))
  const rendered = edit.output.render({ process: 'host-check' }, value)[0].text
  assert.match(rendered, /coverage/)
  assert.ok(!rendered.includes('路'), 'tool output must not contain corrupted characters')
  assert.ok(!rendered.includes('undefined'))

  const summary = await inspect.execute({ process: 'host-check' }, exec)
  assert.match(summary.text, /Flows:/)
  assert.match(summary.text, /flow-1 s -> t/)
  assert.ok(!summary.text.includes('undefined'))
  assert.ok(!summary.text.includes('路'))
  assert.match(summary.text, /coverage 9\d%/)
  assert.match(summary.text, /Documents: 1/)
  assert.match(summary.text, /document-fields 1/)
  assert.match(summary.text, /Entities: request=处理请求\(request, 2 fields\)/)
  assert.match(summary.text, /Relations: request-items=request->request-item \[1:N\]/)
  assert.match(summary.text, /Departments: dept-ops=运营部/)
  assert.match(summary.text, /Positions: pos-ops=运营专员\[dept-ops\/ops\]/)
  assert.match(summary.text, /Platforms: pc=PC 浏览器\[pc-browser\]/)

  const model = await inspect.execute({ process: 'host-check', detail: 'model' }, exec)
  const parsed = JSON.parse(model.text)
  assert.equal(parsed.name, '主机自检')
  assert.equal(parsed.nodes.length, 3)

  const node = await inspect.execute({ process: 'host-check', node: 't' }, exec)
  assert.match(node.text, /rule \[sla\]/)
  assert.match(node.text, /platform: PC 浏览器 \(pc-browser\)/)
  assert.match(node.text, /department: 运营部/)
  assert.match(node.text, /position: 运营专员/)
  assert.match(node.text, /role: 运营 \(internal\)/)
  assert.match(node.text, /document doc-\d+ \[operation\] 处理单/)
  assert.match(node.text, /fields: 处理结果\(field-\d+\):enum\*/)

  const listing = await inspect.execute({}, exec)
  assert.match(listing.text, /host-check: 主机自检/)

  await new Promise(resolve => setTimeout(resolve, 5))
  const second = await edit.execute({
    process: 'host-check-2',
    ops: [
      { op: 'set-process', name: '第二个场景' },
      { op: 'upsert-role', id: 'ops2', name: '运营二组', kind: 'internal' },
      { op: 'upsert-department', id: 'dept-ops2', name: '运营二部' },
      { op: 'upsert-position', id: 'pos-ops2', name: '扫码员', department: 'dept-ops2', role: 'ops2' },
      { op: 'upsert-platform', id: 'pda', name: '工业 PDA', kind: 'pda' },
      { op: 'upsert-node', id: 's', name: '开始', kind: 'start', platform: 'pda', position: 'pos-ops2' },
      { op: 'upsert-node', id: 't', name: '扫码', kind: 'task', platform: 'pda', position: 'pos-ops2', description: '扫码作业', documents: [{ name: '扫码作业单', category: 'operation' }] },
      { op: 'upsert-node', id: 'e', name: '结束', kind: 'end', platform: 'pda', position: 'pos-ops2' },
      { op: 'upsert-flow', from: 's', to: 't' },
      { op: 'upsert-flow', from: 't', to: 'e' },
    ],
  }, exec)
  assert.equal(second.closed, true)
  const both = await inspect.execute({}, exec)
  assert.match(both.text, /host-check: 主机自检/)
  assert.match(both.text, /host-check-2: 第二个场景/)
  assert.match((await inspect.execute({ process: 'host-check' }, exec)).text, /Other scenarios: host-check-2/)

  const firstState = await callState('/bpmn-studio/state')
  assert.equal(firstState.status, 200)
  const firstPayload = JSON.parse(firstState.body)
  assert.equal(firstPayload.processes.length, 2)
  assert.equal(firstPayload.active.id, 'host-check-2')
  const selectedState = await callState('/bpmn-studio/state?id=host-check')
  assert.equal(JSON.parse(selectedState.body).active.id, 'host-check')
  assert.equal(JSON.parse(selectedState.body).active.stats.documents, 1)
  assert.equal(JSON.parse(selectedState.body).active.stats.documentFields, 1)
  assert.equal(JSON.parse(selectedState.body).active.stats.entities, 2)
  assert.equal(JSON.parse(selectedState.body).active.stats.relations, 1)
  assert.ok(JSON.parse(selectedState.body).active.er.svg.startsWith('<svg'))
  const cwdState = await callState(`/bpmn-studio/state?cwd=${encodeURIComponent(dir)}`)
  assert.equal(cwdState.status, 200)
  assert.equal(JSON.parse(cwdState.body).active.id, 'host-check')
  const badCwdState = await callState('/bpmn-studio/state?cwd=C%3A%5Cnot-a-registered-workspace')
  assert.equal(badCwdState.status, 500)
  const docxFile = await callFile(`/bpmn-studio/file?id=host-check&format=docx&cwd=${encodeURIComponent(dir)}`)
  assert.equal(docxFile.status, 200)
  assert.ok(Buffer.isBuffer(docxFile.body))
  assert.equal(docxFile.body.subarray(0, 2).toString(), 'PK')
  const erFile = await callFile(`/bpmn-studio/file?id=host-check&format=er&cwd=${encodeURIComponent(dir)}`)
  assert.equal(erFile.status, 200)
  assert.ok(String(erFile.body).startsWith('<svg'))
  const dictionaryFile = await callFile(`/bpmn-studio/file?id=host-check&format=dictionary&cwd=${encodeURIComponent(dir)}`)
  assert.equal(dictionaryFile.status, 200)
  assert.ok(String(dictionaryFile.body).includes('request_item'))

  // Omitted fields survive a targeted update.
  const updated = await edit.execute({
    process: 'host-check',
    ops: [{ op: 'upsert-node', id: 't', name: '处理', sla: '2h' }],
  }, exec)
  assert.equal(updated.closed, true)
  const after = JSON.parse((await inspect.execute({ process: 'host-check', detail: 'model' }, exec)).text)
  assert.equal(after.nodes.find(entry => entry.id === 't').description, '人工处理')
  assert.equal(after.nodes.find(entry => entry.id === 't').sla, '2h')

  await assert.rejects(edit.execute({ process: 'host-check', ops: [{ op: 'nope' }] }, exec), /unsupported operation/)
  await assert.rejects(edit.execute({ process: 'bad id', ops: [{ op: 'set-process', name: 'x' }] }, exec), /ASCII slug/)
  console.log('host smoke ok')
} finally {
  for (const cleanup of cleanups) cleanup()
  await rm(dir, { recursive: true, force: true })
}
