import assert from 'node:assert/strict'
import http from 'node:http'
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { transform } from 'esbuild'

import { apply } from '../index.js'
import { fetchApiSummary } from '../src/api.js'
import { projectTemplateFiles } from '../src/project.js'

const dir = await mkdtemp(path.join(os.tmpdir(), 'formily-studio-host-'))
const tools = []
const cleanups = []
const routes = []
const apiServer = http.createServer((req, res) => {
  if (req.url === '/openapi-no-servers.json') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({
      openapi: '3.0.0',
      info: { title: 'No servers', version: '1.0.0' },
      paths: {
        '/ping': {
          get: {
            responses: { '200': { description: 'ok' } },
          },
        },
      },
    }))
    return
  }
  if (req.url === '/docs') {
    res.writeHead(200, { 'Content-Type': 'text/html' })
    res.end('<!doctype html><script>window.ui = SwaggerUIBundle({ url: "/openapi.json" })</script>')
    return
  }
  if (req.url === '/openapi.json') {
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end(JSON.stringify({
      openapi: '3.0.0',
      info: { title: 'Mock REST API', version: '1.0.0' },
      servers: [{ url: '/' }],
      paths: {
        '/roles': {
          get: {
            operationId: 'listRoles',
            summary: 'List roles',
            parameters: [{ name: 'country', in: 'query', required: false, schema: { type: 'string' } }],
            responses: {
              '200': {
                description: 'ok',
                content: {
                  'application/json': {
                    schema: {
                      type: 'object',
                      properties: {
                        data: {
                          type: 'array',
                          items: { type: 'object', properties: { id: { type: 'string' }, name: { type: 'string' } } },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
        '/users': {
          post: {
            operationId: 'createUser',
            summary: 'Create user',
            requestBody: {
              content: {
                'application/json': {
                  schema: {
                    type: 'object',
                    properties: { name: { type: 'string' }, email: { type: 'string' } },
                    required: ['name'],
                  },
                },
              },
            },
            responses: {
              '201': {
                description: 'created',
                content: { 'application/json': { schema: { type: 'object', properties: { id: { type: 'string' } } } } },
              },
            },
          },
        },
      },
    }))
    return
  }
  res.writeHead(404)
  res.end()
})
await new Promise(resolve => apiServer.listen(0, '127.0.0.1', resolve))
const apiBase = `http://127.0.0.1:${apiServer.address().port}`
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
  assert.deepEqual(tools.map(tool => tool.name).sort(), ['formily_api', 'formily_edit', 'formily_inspect', 'formily_project'])
  const edit = tools.find(tool => tool.name === 'formily_edit')
  const inspect = tools.find(tool => tool.name === 'formily_inspect')
  const apiTool = tools.find(tool => tool.name === 'formily_api')
  const projectTool = tools.find(tool => tool.name === 'formily_project')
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
      {
        op: 'upsert-field',
        name: 'agree',
        title: 'Agree',
        type: 'boolean',
        component: 'Switch',
        reactions: '{{$deps[0] === true}}',
        extra: { 'x-visible': true, 'x-disabled': false, 'x-decorator-props': { colon: false }, 'x-index': 2 },
      },
      {
        op: 'upsert-field',
        name: 'items',
        title: 'Items',
        type: 'array',
        component: 'ArrayCards',
        items: {
          type: 'object',
          properties: {
            title: { type: 'string', title: 'Title', 'x-decorator': 'FormItem', 'x-component': 'Input' },
            secret: { type: 'string', title: 'Secret', 'x-decorator': 'FormItem', 'x-component': 'Password' },
          },
        },
      },
      { op: 'upsert-field', name: 'layout', title: 'Layout', type: 'void', component: 'Card' },
      { op: 'upsert-field', name: 'layout.note', title: 'Note', component: 'Input' },
      { op: 'set-initial-values', values: { role: 'member', subscribe: false } },
      { op: 'set-form-effects', code: 'onFieldValueChange("name", (field) => { field.setSelfWarnings(["changed"]) })' },
    ],
  }, exec)
  assert.equal(created.valid, true)
  assert.equal(created.stats.fields, 11)
  assert.equal(created.stats.errors, 0)
  assert.ok(created.files.json.endsWith('user-registration.json'))
  assert.ok(created.files.schema.endsWith('user-registration.schema.json'))
  assert.ok(created.files.code.endsWith('user-registration.tsx'))
  assert.ok(created.files.vue.endsWith('user-registration.vue'))

  const model = JSON.parse(await readFile(created.files.json, 'utf8'))
  assert.equal(model.schema.properties.email.format, 'email')
  assert.equal(model.schema.properties.role.enum[0].value, 'admin')
  assert.equal(model.schema.properties.age['x-component'], 'InputNumber')
  assert.equal(model.schema.properties.profile.properties.bio['x-component'], 'Input.TextArea')
  assert.equal(model.schema.properties.agree['x-reactions'], '{{$deps[0] === true}}')
  assert.equal(model.schema.properties.agree['x-visible'], true)
  assert.equal(model.schema.properties.agree['x-disabled'], false)
  assert.deepEqual(model.schema.properties.agree['x-decorator-props'], { colon: false })
  assert.equal(model.schema.properties.agree['x-index'], 2)
  assert.equal(model.schema.properties.items['x-component'], 'ArrayCards')
  assert.equal(model.schema.properties.items.items.properties.title['x-component'], 'Input')
  assert.equal(model.schema.properties.items.items.properties.secret['x-component'], 'Password')
  assert.equal(model.schema.properties.layout.type, 'void')
  assert.equal(model.schema.properties.layout['x-component'], 'Card')
  assert.equal(model.schema.properties.layout.properties.note['x-component'], 'Input')
  assert.equal(model.initialValues.role, 'member')
  assert.ok(model.effects.includes('onFieldValueChange'))

  const code = await readFile(created.files.code, 'utf8')
  const vueCode = await readFile(created.files.vue, 'utf8')
  assert.ok(code.includes("import { createForm } from '@formily/core'"))
  assert.ok(code.includes("from '@formily/antd/esm/"))
  assert.ok(code.includes('export default function UserRegistrationForm()'))
  assert.ok(code.includes('"x-component": "Select"'))
  assert.ok(code.includes('NumberPicker'))
  assert.ok(code.includes('"x-component": "NumberPicker"'))
  assert.ok(code.includes('"x-reactions": "{{$deps[0] === true}}"'))
  assert.ok(code.includes('"x-visible": true'))
  assert.ok(code.includes('"x-decorator-props"'))
  assert.ok(code.includes('"type": "void"'))
  assert.ok(code.includes('"x-component": "Card"'))
  assert.ok(code.includes('"x-component": "ArrayCards"'))
  assert.ok(code.includes('Password'))
  assert.ok(code.includes('effects(form) {'))
  assert.ok(code.includes('FormilyCore'))
  assert.ok(code.includes('onFieldValueChange("name"'))
  assert.ok(vueCode.includes('<template>'))
  assert.ok(vueCode.includes("from '@formily/element-plus/esm/"))
  assert.ok(vueCode.includes('createSchemaField'))
  assert.ok(vueCode.includes('const schema ='))

  const apiResult = await apiTool.execute({ form: 'user-registration', url: `${apiBase}/docs` }, exec)
  assert.ok(apiResult.text.includes('GET /roles'))
  assert.ok(apiResult.text.includes('POST /users'))
  assert.ok(apiResult.text.includes('country(query)'))
  const apiModel = JSON.parse(await readFile(created.files.json, 'utf8'))
  assert.equal(apiModel.api.baseUrl, `${apiBase}/`)
  assert.equal(apiModel.api.documentUrl, `${apiBase}/openapi.json`)
  assert.equal(apiModel.api.endpoints.length, 2)
  const fallbackSummary = await fetchApiSummary(`${apiBase}/openapi-no-servers.json`, { fallbackBaseUrl: 'http://fallback.example/api' })
  assert.equal(fallbackSummary.api.baseUrl, 'http://fallback.example/api')
  const fallbackTemplate = projectTemplateFiles('base-test', 'react', 'http://api.example.com')
  assert.ok(fallbackTemplate['.env.example'].includes('http://api.example.com'))
  const vueFallbackTemplate = projectTemplateFiles('base-test', 'vue', '/api')
  assert.ok(vueFallbackTemplate['.env.example'].includes('VITE_API_BASE_URL=/api'))
  assert.throws(() => apply({}, { baseUrl: 'ftp://invalid' }), /baseUrl/)

  const bound = await edit.execute({
    form: 'user-registration',
    ops: [
      {
        op: 'upsert-field',
        name: 'apiRole',
        title: 'API Role',
        component: 'Select',
        apiOptions: {
          method: 'GET',
          path: '/roles',
          valueField: 'id',
          labelField: 'name',
          dataPath: 'data',
          params: { locale: 'zh' },
          pathParams: { tenant: 'name' },
          queryFields: { country: 'name' },
        },
      },
      { op: 'set-api-submit', method: 'POST', path: '/users' },
    ],
  }, exec)
  assert.equal(bound.valid, true)
  assert.equal(bound.stats.fields, 12)
  const boundModel = JSON.parse(await readFile(bound.files.json, 'utf8'))
  const reaction = boundModel.schema.properties.apiRole['x-reactions']
  assert.equal(reaction.dependencies.name, 'name')
  assert.ok(reaction.fulfill.run.includes('$api'))
  assert.ok(reaction.fulfill.run.includes('$self.setDataSource'))
  assert.ok(reaction.fulfill.run.includes('"country": $form.values?.["name"]'))
  assert.ok(reaction.fulfill.run.includes('"locale": "zh"'))
  assert.ok(reaction.fulfill.run.includes('"tenant": $form.values?.["name"]'))
  assert.equal(boundModel.api.submit.method, 'POST')
  assert.equal(boundModel.api.submit.path, '/users')
  assert.equal(boundModel.api.endpoints.length, 2)
  const boundCode = await readFile(bound.files.code, 'utf8')
  assert.ok(boundCode.includes('const apiRequest'))
  assert.ok(boundCode.includes('scope={{ $api: apiRequest }}'))
  assert.ok(boundCode.includes('path: "/users"'))
  assert.ok(boundCode.includes('const onAutoSubmit ='))
  assert.ok(boundCode.includes('onAutoSubmit={onAutoSubmit}'))
  assert.ok(boundCode.includes('"x-reactions"'))
  await transform(boundCode, { loader: 'tsx', jsx: 'transform' })
  assert.ok(boundCode.includes("import axios from 'axios'"))
  assert.ok(boundCode.includes('axios.request'))
  const boundVue = await readFile(bound.files.vue, 'utf8')
  assert.ok(boundVue.includes("import axios from 'axios'"))
  assert.ok(boundVue.includes('axios.request'))

  const project = await projectTool.execute({ action: 'create', directory: 'web-app', name: 'demo-web' }, exec)
  assert.ok(project.text.includes('Created Formily react frontend project'))
  assert.ok(project.text.includes('user-registration'))
  const projectDir = path.join(dir, 'web-app')
  const packageJson = JSON.parse(await readFile(path.join(projectDir, 'package.json'), 'utf8'))
  assert.equal(packageJson.name, 'demo-web')
  assert.equal(packageJson.dependencies['@formily/antd'], '2.3.7')
  assert.equal(packageJson.dependencies.antd, '4.22.8')
  assert.equal(packageJson.dependencies.react, '18.3.1')
  assert.equal(packageJson.dependencies.zustand, '5.1.0')
  assert.equal(packageJson.dependencies.axios, '1.22.0')
  const viteConfig = await readFile(path.join(projectDir, 'vite.config.ts'), 'utf8')
  assert.ok(viteConfig.includes('formilyAntdLess'))
  assert.ok(viteConfig.includes('javascriptEnabled: true'))
  assert.ok(viteConfig.includes('tmpdir'))
  assert.ok((await readFile(path.join(projectDir, 'src', 'App.tsx'), 'utf8')).includes('Formily Studio'))
  const projectForm = await readFile(path.join(projectDir, 'src', 'forms', 'user-registration.tsx'), 'utf8')
  assert.ok(projectForm.includes('const apiRequest'))
  assert.ok(projectForm.includes('scope={{ $api: apiRequest }}'))
  assert.ok(projectForm.includes("import { customComponents } from '../components'"))
  assert.ok(projectForm.includes('...customComponents'))
  assert.ok(projectForm.includes("import { useAppStore } from '../store/app'"))
  assert.ok(projectForm.includes('onFormValuesChange'))
  assert.ok(projectForm.includes('setFormValues'))
  assert.ok(projectForm.includes('setSubmitting'))
  assert.ok(projectForm.includes('setSubmission'))
  assert.ok(projectForm.includes('const onAutoSubmit = async'))
  assert.ok(projectForm.includes("import { apiRequest as httpRequest } from '../services/http'"))
  assert.ok(projectForm.includes('httpRequest({'))
  assert.ok(!projectForm.includes("import axios from 'axios'"))
  const reactStore = await readFile(path.join(projectDir, 'src', 'store', 'app.ts'), 'utf8')
  assert.ok(reactStore.includes('useAppStore'))
  assert.ok((await readFile(path.join(projectDir, 'src', 'pages', 'FormPage.tsx'), 'utf8')).includes('setActiveForm'))
  assert.ok((await readFile(path.join(projectDir, 'src', 'services', 'http.ts'), 'utf8')).includes('export async function apiRequest'))
  assert.ok((await readFile(path.join(projectDir, 'src', 'services', 'http.ts'), 'utf8')).includes("import axios from 'axios'"))
  assert.ok((await readFile(path.join(projectDir, 'src', 'services', 'http.ts'), 'utf8')).includes('axios.create'))
  assert.ok((await readFile(path.join(projectDir, 'src', 'services', 'websocket.ts'), 'utf8')).includes('class WebSocketClient'))
  assert.ok((await readFile(path.join(projectDir, 'src', 'hooks', 'useWebSocket.ts'), 'utf8')).includes('export function useWebSocket'))
  assert.ok((await readFile(path.join(projectDir, 'src', 'pages', 'NotFoundPage.tsx'), 'utf8')).includes('Page not found'))
  assert.ok((await readFile(path.join(projectDir, '.env.example'), 'utf8')).includes('VITE_API_BASE_URL'))
  const registry = await readFile(path.join(projectDir, 'src', 'forms', 'registry.ts'), 'utf8')
  assert.ok(registry.includes('./user-registration'))
  assert.ok(registry.includes('User registration'))

  const projectStatus = await projectTool.execute({ action: 'status', directory: 'web-app' }, exec)
  assert.ok(projectStatus.text.includes('Integrated forms (1): user-registration'))
  assert.ok(projectStatus.text.includes('Dependencies installed: no'))
  const synced = await projectTool.execute({ action: 'sync', directory: 'web-app' }, exec)
  assert.ok(synced.text.includes('Regenerated 1 workspace form(s)'))
  const removed = await projectTool.execute({ action: 'remove-form', directory: 'web-app', form: 'user-registration' }, exec)
  assert.ok(removed.text.includes('registry contains 0 form(s)'))
  assert.ok((await readFile(path.join(projectDir, 'src', 'forms', 'registry.ts'), 'utf8')).includes('forms: FormEntry[] = []'))
  const added = await projectTool.execute({ action: 'add-form', directory: 'web-app', form: 'user-registration' }, exec)
  assert.ok(added.text.includes('registry contains 1 form(s)'))
  const registeredComponent = await projectTool.execute({
    action: 'register-component',
    directory: 'web-app',
    name: 'ThirdPartyButton',
    module: 'my-ui',
    exportName: 'Button',
  }, exec)
  assert.ok(registeredComponent.text.includes('Registered component ThirdPartyButton'))
  assert.ok(registeredComponent.text.includes('custom component map contains 1 component(s)'))
  const customIndex = await readFile(path.join(projectDir, 'src', 'components', 'index.ts'), 'utf8')
  assert.ok(customIndex.includes('import { Button as CustomComponent0 } from "my-ui"'))
  assert.ok(customIndex.includes('"ThirdPartyButton": CustomComponent0'))
  const statusWithCustom = await projectTool.execute({ action: 'status', directory: 'web-app' }, exec)
  assert.ok(statusWithCustom.text.includes('Custom components: ThirdPartyButton'))
  assert.ok(statusWithCustom.text.includes('State management: Zustand'))
  assert.ok(statusWithCustom.text.includes('Routing: react-router-dom'))
  assert.ok(statusWithCustom.text.includes('Network: axios (src/services/http.ts)'))
  assert.ok(statusWithCustom.text.includes('WebSocket: src/services/websocket.ts'))
  const removedComponent = await projectTool.execute({ action: 'remove-component', directory: 'web-app', name: 'ThirdPartyButton' }, exec)
  assert.ok(removedComponent.text.includes('custom component map contains 0 component(s)'))

  const vueProject = await projectTool.execute({ action: 'create', directory: 'vue-app', name: 'demo-vue', framework: 'vue' }, exec)
  assert.ok(vueProject.text.includes('Created Formily vue frontend project'))
  const vueDir = path.join(dir, 'vue-app')
  const vuePackage = JSON.parse(await readFile(path.join(vueDir, 'package.json'), 'utf8'))
  assert.equal(vuePackage.dependencies.vue, '3.5.47')
  assert.equal(vuePackage.dependencies['@formily/vue'], '2.3.7')
  assert.equal(vuePackage.dependencies['@formily/element-plus'], '1.1.0')
  assert.equal(vuePackage.dependencies['element-plus'], '2.14.9')
  assert.equal(vuePackage.dependencies.pinia, '4.1.0')
  assert.equal(vuePackage.dependencies.axios, '1.22.0')
  const vueForm = await readFile(path.join(vueDir, 'src', 'forms', 'user-registration.vue'), 'utf8')
  assert.ok(vueForm.includes('<template>'))
  assert.ok(vueForm.includes("from '@formily/vue'"))
  assert.ok(vueForm.includes("from '@formily/element-plus/esm/"))
  assert.ok(vueForm.includes("import { customComponents } from '../components'"))
  assert.ok(vueForm.includes('...customComponents'))
  assert.ok(vueForm.includes('createSchemaField'))
  assert.ok(vueForm.includes("import { useAppStore } from '../stores/app'"))
  assert.ok(vueForm.includes('onFormValuesChange'))
  assert.ok(vueForm.includes('store.setFormValues'))
  assert.ok(vueForm.includes('store.setSubmitting'))
  assert.ok(vueForm.includes('store.setSubmission'))
  assert.ok(vueForm.includes('const onAutoSubmit = async'))
  assert.ok(vueForm.includes("import { apiRequest as httpRequest } from '../services/http'"))
  assert.ok(vueForm.includes('httpRequest({'))
  assert.ok(!vueForm.includes("import axios from 'axios'"))
  const vueStore = await readFile(path.join(vueDir, 'src', 'stores', 'app.ts'), 'utf8')
  assert.ok(vueStore.includes('defineStore'))
  assert.ok((await readFile(path.join(vueDir, 'src', 'main.ts'), 'utf8')).includes('createPinia'))
  assert.ok((await readFile(path.join(vueDir, 'src', 'main.ts'), 'utf8')).includes("@formily/element-plus/esm/style"))
  assert.ok((await readFile(path.join(vueDir, 'vite.config.ts'), 'utf8')).includes('tmpdir'))
  assert.ok((await readFile(path.join(vueDir, 'src', 'pages', 'FormPage.vue'), 'utf8')).includes('setActiveForm'))
  assert.ok((await readFile(path.join(vueDir, 'src', 'services', 'http.ts'), 'utf8')).includes('export async function apiRequest'))
  assert.ok((await readFile(path.join(vueDir, 'src', 'services', 'http.ts'), 'utf8')).includes("import axios from 'axios'"))
  assert.ok((await readFile(path.join(vueDir, 'src', 'services', 'websocket.ts'), 'utf8')).includes('class WebSocketClient'))
  assert.ok((await readFile(path.join(vueDir, 'src', 'composables', 'useWebSocket.ts'), 'utf8')).includes('export function useWebSocket'))
  assert.ok((await readFile(path.join(vueDir, 'src', 'pages', 'NotFoundPage.vue'), 'utf8')).includes('Page not found'))
  assert.ok((await readFile(path.join(vueDir, '.env.example'), 'utf8')).includes('VITE_API_BASE_URL'))
  const vueRegistry = await readFile(path.join(vueDir, 'src', 'forms', 'registry.ts'), 'utf8')
  assert.ok(vueRegistry.includes('./user-registration.vue'))
  assert.ok(vueRegistry.includes('Component'))
  const vueStatus = await projectTool.execute({ action: 'status', directory: 'vue-app' }, exec)
  assert.ok(vueStatus.text.includes('Framework: vue'))
  assert.ok(vueStatus.text.includes('State management: Pinia'))
  assert.ok(vueStatus.text.includes('Routing: vue-router'))
  assert.ok(vueStatus.text.includes('Integrated forms (1): user-registration'))
  const vueRegistered = await projectTool.execute({
    action: 'register-component',
    directory: 'vue-app',
    name: 'ThirdPartyButton',
    module: 'my-ui',
    exportName: 'Button',
  }, exec)
  assert.ok(vueRegistered.text.includes('Registered component ThirdPartyButton'))
  const vueComponents = await readFile(path.join(vueDir, 'src', 'components', 'index.ts'), 'utf8')
  assert.ok(vueComponents.includes("import type { Component } from 'vue'"))
  assert.ok(vueComponents.includes('Record<string, Component>'))
  assert.ok(vueComponents.includes('"ThirdPartyButton": CustomComponent0'))

  const configuredTools = []
  const configuredCtx = {
    get(name) {
      if (name === 'workingDirectory') return { defaultDirectory: dir, get: () => dir }
      if (name === 'workspaceRegistry') return { list: () => [{ path: dir }] }
      return undefined
    },
    effect(callback) {
      return callback()
    },
    tools: {
      register(definition) {
        configuredTools.push(definition)
        return () => {}
      },
    },
    inject() {
      return () => {}
    },
  }
  apply(configuredCtx, { baseUrl: 'http://fallback.example' })
  const configuredProject = configuredTools.find(tool => tool.name === 'formily_project')
  const configuredCreated = await configuredProject.execute({
    action: 'create',
    directory: 'configured-app',
    name: 'configured-app',
    includeForms: false,
  }, exec)
  assert.ok(configuredCreated.text.includes('Created Formily react frontend project'))
  assert.ok((await readFile(path.join(dir, 'configured-app', '.env.example'), 'utf8')).includes('VITE_API_BASE_URL=http://fallback.example'))
  const configuredApi = configuredTools.find(tool => tool.name === 'formily_api')
  const configuredInspect = configuredTools.find(tool => tool.name === 'formily_inspect')
  const configuredApiResult = await configuredApi.execute({ form: 'user-registration', url: `${apiBase}/openapi-no-servers.json` }, exec)
  assert.ok(configuredApiResult.text.includes('Base URL: http://fallback.example'))
  const configuredApiDetail = await configuredInspect.execute({ form: 'user-registration', detail: 'api' }, exec)
  assert.equal(JSON.parse(configuredApiDetail.text).baseUrl, 'http://fallback.example')

  await assert.rejects(
    () => projectTool.execute({ action: 'create', directory: 'web-app' }, exec),
    /already exists and is not empty/,
  )

  const list = await inspect.execute({}, exec)
  assert.ok(list.text.includes('user-registration'))
  const summary = await inspect.execute({ form: 'user-registration' }, exec)
  assert.ok(summary.text.includes('fields 12'))
  assert.ok(summary.text.includes('profile.bio'))
  assert.ok(summary.text.includes('submit POST /users'))
  const schema = await inspect.execute({ form: 'user-registration', detail: 'schema' }, exec)
  assert.equal(JSON.parse(schema.text).properties.name.required, true)
  const vueDetail = await inspect.execute({ form: 'user-registration', detail: 'vue' }, exec)
  assert.ok(vueDetail.text.includes('<template>'))
  const raw = await inspect.execute({ form: 'user-registration', detail: 'model' }, exec)
  assert.equal(JSON.parse(raw.text).id, 'user-registration')
  const apiDetail = await inspect.execute({ form: 'user-registration', detail: 'api' }, exec)
  assert.equal(JSON.parse(apiDetail.text).submit.path, '/users')

  const state = await callRoute('/formily-studio/state', '/formily-studio/state?cwd=' + encodeURIComponent(dir))
  assert.equal(state.status, 200)
  const panelState = JSON.parse(state.body)
  assert.equal(panelState.active.id, 'user-registration')
  assert.equal(panelState.active.stats.fields, 12)
  assert.ok(panelState.active.code.includes('SchemaField'))

  const schemaDownload = await callRoute('/formily-studio/file', `/formily-studio/file?id=user-registration&format=schema&cwd=${encodeURIComponent(dir)}`)
  assert.equal(schemaDownload.status, 200)
  assert.equal(JSON.parse(schemaDownload.body).type, 'object')
  const codeDownload = await callRoute('/formily-studio/file', `/formily-studio/file?id=user-registration&format=tsx&cwd=${encodeURIComponent(dir)}`)
  assert.equal(codeDownload.status, 200)
  assert.ok(codeDownload.body.includes('Formily studio'))
  const vueDownload = await callRoute('/formily-studio/file', `/formily-studio/file?id=user-registration&format=vue&cwd=${encodeURIComponent(dir)}`)
  assert.equal(vueDownload.status, 200)
  assert.ok(vueDownload.body.includes('<template>'))

  const saved = await callSave({
    id: 'user-registration',
    formProps: { labelCol: 4, wrapperCol: 20, layout: 'vertical' },
    initialValues: { name: 'Ada' },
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
  assert.equal(savedModel.initialValues.name, 'Ada')
  assert.ok(savedModel.effects.includes('onFieldValueChange'))
  assert.equal(savedModel.api.submit.path, '/users')
  assert.equal(savedModel.schema.properties.name.title, 'Name')
  assert.ok(savedBody.files.code.endsWith('user-registration.tsx'))
  const savedCode = await readFile(savedBody.files.code, 'utf8')
  assert.ok(savedCode.includes('"labelCol": 4'))
  assert.ok(savedCode.includes('const apiRequest'))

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
  const customComponent = await edit.execute({
    form: 'user-registration',
    ops: [{ op: 'upsert-field', name: 'custom', component: 'ThirdPartyButton' }],
  }, exec)
  assert.equal(customComponent.valid, true)
  assert.ok(customComponent.issues.some(issue => issue.code === 'COMPONENT_PREVIEW'))

  console.log('host smoke ok: tools, artifacts, routes, and validation')
} finally {
  await new Promise(resolve => apiServer.close(resolve))
  await rm(dir, { recursive: true, force: true })
}
