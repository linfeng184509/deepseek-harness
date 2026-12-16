import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { apply } from '../index.js'

const dir = await mkdtemp(path.join(os.tmpdir(), 'formily-studio-host-'))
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

async function callRoute(routePath, url, method = 'GET') {
  const route = routes.find(entry => entry.path === routePath)
  assert.ok(route, `${routePath} registered`)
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
    Promise.resolve(route.handler({ url, method }, response)).catch(reject)
  })
}

async function callSave(body) {
  const route = routes.find(entry => entry.path === '/formily-studio/save')
  assert.ok(route, 'save route registered')
  const listeners = new Map()
  const req = {
    method: 'POST',
    url: `/formily-studio/save?cwd=${encodeURIComponent(dir)}`,
    on(event, listener) {
      if (!listeners.has(event)) listeners.set(event, [])
      listeners.get(event).push(listener)
      return this
    },
    resume() {},
  }
  return new Promise((resolve, reject) => {
    const response = {
      writableEnded: false,
      writeHead(status, headers) {
        this.status = status
        this.headers = headers
        return this
      },
      end(value) {
        this.body = value
        this.writableEnded = true
        resolve({ status: this.status, headers: this.headers, body: this.body })
      },
    }
    Promise.resolve(route.handler(req, response)).catch(reject)
    queueMicrotask(() => {
      for (const listener of listeners.get('data') ?? []) listener(Buffer.from(JSON.stringify(body)))
      for (const listener of listeners.get('end') ?? []) listener()
    })
  })
}

try {
  apply(ctx, {})
  assert.deepEqual(tools.map(tool => tool.name).sort(), ['formily_edit', 'formily_inspect'])
  const edit = tools.find(tool => tool.name === 'formily_edit')
  const inspect = tools.find(tool => tool.name === 'formily_inspect')
  assert.equal(edit.guidance.section, 'formily-forms')
  assert.equal(edit.guidance.order, 'TOOLS_SDK')

  const exec = { agent: { session: {} } }
  const created = await edit.execute({
    form: 'user-registration',
    ops: [
      { op: 'set-form', name: 'User registration', description: 'Sign-up form for a frontend page.' },
      { op: 'upsert-field', name: 'name', title: 'Name', required: true, props: { placeholder: 'Your name' } },
      { op: 'upsert-field', name: 'email', title: 'Email', required: true, format: 'email' },
      { op: 'upsert-field', name: 'role', title: 'Role', type: 'string', component: 'Select', enum: ['admin', 'member'] },
      { op: 'upsert-field', name: 'subscribe', title: 'Subscribe to updates', type: 'boolean' },
      { op: 'upsert-field', name: 'age', title: 'Age', type: 'number' },
      { op: 'upsert-field', name: 'profile.bio', title: 'Bio', component: 'Input.TextArea' },
      { op: 'set-initial-values', values: { role: 'member', subscribe: false } },
    ],
  }, exec)
  assert.equal(created.valid, true)
  assert.equal(created.stats.fields, 6)
  assert.equal(created.stats.errors, 0)
  assert.ok(created.files.json.endsWith('user-registration.json'))
  assert.ok(created.files.schema.endsWith('user-registration.schema.json'))
  assert.ok(created.files.code.endsWith('user-registration.tsx'))

  const model = JSON.parse(await readFile(created.files.json, 'utf8'))
  assert.equal(model.schema.properties.email.format, 'email')
  assert.equal(model.schema.properties.role.enum[0].value, 'admin')
  assert.equal(model.schema.properties.age['x-component'], 'InputNumber')
  assert.equal(model.schema.properties.profile.properties.bio['x-component'], 'Input.TextArea')
  assert.equal(model.initialValues.role, 'member')

  const code = await readFile(created.files.code, 'utf8')
  assert.ok(code.includes("import { createForm } from '@formily/core'"))
  assert.ok(code.includes("from '@formily/antd'"))
  assert.ok(code.includes('export default function UserRegistrationForm()'))
  assert.ok(code.includes('"x-component": "Select"'))
  assert.ok(code.includes('NumberPicker'))
  assert.ok(code.includes('"x-component": "NumberPicker"'))

  const list = await inspect.execute({}, exec)
  assert.ok(list.text.includes('user-registration'))
  const summary = await inspect.execute({ form: 'user-registration' }, exec)
  assert.ok(summary.text.includes('fields 6'))
  assert.ok(summary.text.includes('profile.bio'))
  const schema = await inspect.execute({ form: 'user-registration', detail: 'schema' }, exec)
  assert.equal(JSON.parse(schema.text).properties.name.required, true)
  const raw = await inspect.execute({ form: 'user-registration', detail: 'model' }, exec)
  assert.equal(JSON.parse(raw.text).id, 'user-registration')

  const state = await callRoute('/formily-studio/state', '/formily-studio/state?cwd=' + encodeURIComponent(dir))
  assert.equal(state.status, 200)
  const panelState = JSON.parse(state.body)
  assert.equal(panelState.active.id, 'user-registration')
  assert.equal(panelState.active.stats.fields, 6)
  assert.ok(panelState.active.code.includes('SchemaField'))

  const schemaDownload = await callRoute('/formily-studio/file', `/formily-studio/file?id=user-registration&format=schema&cwd=${encodeURIComponent(dir)}`)
  assert.equal(schemaDownload.status, 200)
  assert.equal(JSON.parse(schemaDownload.body).type, 'object')
  const codeDownload = await callRoute('/formily-studio/file', `/formily-studio/file?id=user-registration&format=tsx&cwd=${encodeURIComponent(dir)}`)
  assert.equal(codeDownload.status, 200)
  assert.ok(codeDownload.body.includes('Formily studio'))

  const saved = await callSave({
    id: 'user-registration',
    formProps: { labelCol: 4, wrapperCol: 20, layout: 'vertical' },
    schema: {
      type: 'object',
      properties: {
        name: { type: 'string', title: 'Name', required: true, 'x-decorator': 'FormItem', 'x-component': 'Input' },
      },
    },
  })
  assert.equal(saved.status, 200)
  const savedBody = JSON.parse(saved.body)
  assert.equal(savedBody.ok, true)
  const savedModel = JSON.parse(await readFile(savedBody.files.json, 'utf8'))
  assert.equal(savedModel.formProps.labelCol, 4)
  assert.equal(savedModel.schema.properties.name.title, 'Name')
  assert.ok(savedBody.files.code.endsWith('user-registration.tsx'))
  const savedCode = await readFile(savedBody.files.code, 'utf8')
  assert.ok(savedCode.includes('"labelCol": 4'))

  const asset = await callRoute('/formily-studio/designer', '/formily-studio/designer/assets/designer.js')
  assert.equal(asset.status, 200)
  assert.equal(asset.headers['Content-Type'], 'text/javascript; charset=utf-8')
  assert.ok(String(asset.body).includes('__FORMILY_DESIGNER__'))

  await edit.execute({
    form: 'user-registration',
    ops: [
      { op: 'set-form-props', props: { labelCol: 3, wrapperCol: 21 } },
    ],
  }, exec)
  const propsModel = JSON.parse(await readFile(created.files.json, 'utf8'))
  assert.equal(propsModel.formProps.labelCol, 3)

  await edit.execute({
    form: 'user-registration',
    ops: [
      { op: 'set-schema', schema: { type: 'object', properties: { broken: { type: 'string' } } } },
    ],
  }, exec)
  const broken = await inspect.execute({ form: 'user-registration' }, exec)
  assert.ok(broken.text.includes('warning'))
  await assert.rejects(() => edit.execute({ form: 'bad id', ops: [{ op: 'set-form', name: 'x' }] }, exec), /ASCII slug/)
  await assert.rejects(() => edit.execute({ form: 'user-registration', ops: [{ op: 'upsert-field', name: 'x', component: 'Nope' }] }, exec), /component must be one of/)

  console.log('host smoke ok: tools, artifacts, routes, and validation')
} finally {
  await rm(dir, { recursive: true, force: true })
}
