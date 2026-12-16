import path from 'node:path'
import { promises as fsp } from 'node:fs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { listForms, readForm } from './files.js'
import { toReactCode } from './codegen.js'
import { toVueCode } from './vue-codegen.js'
import { isFormId } from './model.js'

const execFileAsync = promisify(execFile)
const DEFAULT_DIRECTORY = 'formily-project'
const PROJECT_FORMS = path.join('src', 'forms')
const PROJECT_COMPONENTS = path.join('src', 'components')
const PROJECT_MANIFEST = '.formily-project.json'
const PACKAGE_MANAGERS = new Set(['npm', 'pnpm', 'yarn'])
const FRAMEWORKS = new Set(['react', 'vue'])

const HTTP_SERVICE = `import axios from 'axios'

export type ApiRequestOptions = {
  baseUrl?: string
  method?: string
  path?: string
  params?: Record<string, string | number | boolean | null | undefined>
  query?: Record<string, string | number | boolean | null | undefined>
  headers?: Record<string, string>
  body?: unknown
}

export const defaultApiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? ''

export const http = axios.create({
  timeout: 30000,
})

http.interceptors.request.use(config => {
  // Add authentication headers or other request interceptors here.
  return config
})

http.interceptors.response.use(
  response => response,
  error => Promise.reject(error),
)

export async function apiRequest(options: ApiRequestOptions = {}) {
  let path = typeof options.path === 'string' ? options.path : ''
  for (const [key, value] of Object.entries(options.params || {})) {
    if (value !== undefined && value !== null) path = path.split('{' + key + '}').join(encodeURIComponent(String(value)))
  }
  const base = options.baseUrl || defaultApiBaseUrl || window.location.origin
  const absoluteBase = /^https?:\\/\\//.test(base) ? base : new URL(base, window.location.origin).toString()
  const url = new URL(path, absoluteBase)
  const response = await http.request({
    url: url.toString(),
    method: typeof options.method === 'string' ? options.method.toUpperCase() : 'GET',
    headers: options.headers,
    params: options.query,
    data: options.body,
  })
  return response.data
}
`

const WEBSOCKET_SERVICE = `export type WebSocketStatus = 'idle' | 'connecting' | 'open' | 'closed' | 'error'

export type WebSocketClientOptions = {
  url: string
  protocols?: string | string[]
  reconnect?: boolean
  reconnectInterval?: number
  maxReconnectAttempts?: number
  heartbeatInterval?: number
  heartbeatMessage?: string | (() => string | ArrayBuffer | Blob)
  onMessage?: (message: unknown) => void
  onStatusChange?: (status: WebSocketStatus) => void
  onError?: (event: Event) => void
}

export class WebSocketClient {
  private socket: WebSocket | null = null
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null
  private reconnectAttempts = 0
  private manuallyClosed = false
  private currentStatus: WebSocketStatus = 'idle'
  private readonly options: WebSocketClientOptions

  constructor(options: WebSocketClientOptions) {
    this.options = options
  }

  get status() {
    return this.currentStatus
  }

  private setStatus(status: WebSocketStatus) {
    this.currentStatus = status
    this.options.onStatusChange?.(status)
  }

  connect() {
    if (this.socket && (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)) return
    this.manuallyClosed = false
    this.setStatus('connecting')
    const socket = new WebSocket(this.options.url, this.options.protocols)
    this.socket = socket
    socket.onopen = () => {
      this.reconnectAttempts = 0
      this.setStatus('open')
      this.startHeartbeat()
    }
    socket.onmessage = event => {
      let message: unknown = event.data
      if (typeof event.data === 'string') {
        try {
          message = JSON.parse(event.data)
        } catch (error) {
          void error
        }
      }
      this.options.onMessage?.(message)
    }
    socket.onerror = event => {
      this.setStatus('error')
      this.options.onError?.(event)
    }
    socket.onclose = () => {
      this.stopHeartbeat()
      this.socket = null
      if (this.manuallyClosed || this.options.reconnect === false) {
        this.setStatus('closed')
        return
      }
      const maxAttempts = this.options.maxReconnectAttempts ?? 5
      if (this.reconnectAttempts >= maxAttempts) {
        this.setStatus('closed')
        return
      }
      this.reconnectAttempts += 1
      this.reconnectTimer = setTimeout(() => this.connect(), this.options.reconnectInterval ?? 2000)
    }
  }

  disconnect() {
    this.manuallyClosed = true
    this.stopHeartbeat()
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    this.socket?.close()
    this.socket = null
    this.setStatus('closed')
  }

  send(data: string | ArrayBuffer | Blob | ArrayBufferView) {
    if (this.socket && this.socket.readyState === WebSocket.OPEN) {
      this.socket.send(data)
      return true
    }
    return false
  }

  private startHeartbeat() {
    if (this.options.heartbeatInterval === undefined || this.options.heartbeatInterval <= 0) return
    this.stopHeartbeat()
    this.heartbeatTimer = setInterval(() => {
      const message = typeof this.options.heartbeatMessage === 'function'
        ? this.options.heartbeatMessage()
        : this.options.heartbeatMessage ?? 'ping'
      this.send(message)
    }, this.options.heartbeatInterval)
  }

  private stopHeartbeat() {
    if (this.heartbeatTimer !== null) {
      clearInterval(this.heartbeatTimer)
      this.heartbeatTimer = null
    }
  }
}

export function createWebSocketClient(options: WebSocketClientOptions) {
  return new WebSocketClient(options)
}
`

const REACT_WEBSOCKET_HOOK = `import { useCallback, useEffect, useRef, useState } from 'react'
import { WebSocketClient, type WebSocketClientOptions, type WebSocketStatus } from '../services/websocket'

export function useWebSocket(options: WebSocketClientOptions) {
  const clientRef = useRef<WebSocketClient | null>(null)
  const [status, setStatus] = useState<WebSocketStatus>('idle')
  const [lastMessage, setLastMessage] = useState<unknown>(null)

  useEffect(() => {
    const client = new WebSocketClient({
      ...options,
      onStatusChange: next => {
        setStatus(next)
        options.onStatusChange?.(next)
      },
      onMessage: message => {
        setLastMessage(message)
        options.onMessage?.(message)
      },
    })
    clientRef.current = client
    client.connect()
    return () => {
      client.disconnect()
      clientRef.current = null
    }
  }, [options.url])

  const send = useCallback((data: string | ArrayBuffer | Blob | ArrayBufferView) => {
    return clientRef.current?.send(data) ?? false
  }, [])
  const connect = useCallback(() => clientRef.current?.connect(), [])
  const disconnect = useCallback(() => clientRef.current?.disconnect(), [])
  return { status, lastMessage, send, connect, disconnect }
}
`

const VUE_WEBSOCKET_COMPOSABLE = `import { onScopeDispose, ref } from 'vue'
import { WebSocketClient, type WebSocketClientOptions, type WebSocketStatus } from '../services/websocket'

export function useWebSocket(options: WebSocketClientOptions) {
  const status = ref<WebSocketStatus>('idle')
  const lastMessage = ref<unknown>(null)
  const client = new WebSocketClient({
    ...options,
    onStatusChange: next => {
      status.value = next
      options.onStatusChange?.(next)
    },
    onMessage: message => {
      lastMessage.value = message
      options.onMessage?.(message)
    },
  })
  client.connect()
  onScopeDispose(() => client.disconnect())
  return {
    status,
    lastMessage,
    send: (data: string | ArrayBuffer | Blob | ArrayBufferView) => client.send(data),
    connect: () => client.connect(),
    disconnect: () => client.disconnect(),
  }
}
`

function packageName(value) {
  const name = String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^[._-]+|[._-]+$/g, '')
  return name === '' ? 'formily-frontend' : name
}

/** Resolve the standalone frontend project directory inside the workspace. */
export function projectDirectory(cwd, directory) {
  const raw = typeof directory === 'string' && directory.trim() !== '' ? directory.trim() : DEFAULT_DIRECTORY
  if (path.isAbsolute(raw) || /^[A-Za-z]:/.test(raw) || raw.split(/[\\/]/).includes('..')) {
    throw new Error('project directory must be a relative path inside the workspace')
  }
  const resolved = path.resolve(cwd, raw)
  const root = path.resolve(cwd)
  if (resolved !== root && !resolved.startsWith(`${root}${path.sep}`)) {
    throw new Error('project directory must stay inside the workspace')
  }
  return resolved
}

function reactTemplateFiles(name, baseUrl = '') {
  return {
    'package.json': `${JSON.stringify({
      name,
      private: true,
      version: '0.0.0',
      type: 'module',
      scripts: {
        dev: 'vite',
        build: 'tsc --noEmit && vite build',
        preview: 'vite preview',
      },
      dependencies: {
        '@ant-design/icons': '4.8.3',
        '@formily/antd': '2.3.7',
        '@formily/core': '2.3.7',
        '@formily/react': '2.3.7',
        antd: '4.22.8',
        axios: '1.22.0',
        react: '18.3.1',
        'react-dom': '18.3.1',
        'react-is': '18.3.1',
        'react-router-dom': '6.28.0',
        zustand: '5.1.0',
      },
      devDependencies: {
        '@types/react': '18.3.12',
        '@types/react-dom': '18.3.1',
        '@vitejs/plugin-react': '4.3.4',
        less: '4.2.0',
        typescript: '5.7.2',
        vite: '5.4.11',
      },
    }, null, 2)}\n`,
    'vite.config.ts': `import { defineConfig } from 'vite'
import type { Plugin } from 'vite'
import react from '@vitejs/plugin-react'

function formilyAntdLess(): Plugin {
  return {
    name: 'formily-antd-less',
    enforce: 'pre',
    transform(code, id) {
      if (id.includes('@formily/antd') && id.endsWith('.less')) {
        return code.replaceAll('~antd/', 'antd/')
      }
    },
  }
}

export default defineConfig({
  plugins: [react(), formilyAntdLess()],
  server: {
    watch: {
      ignored: ['**/.*.tmpdir/**', '**/*.tmp'],
    },
  },
  css: {
    preprocessorOptions: {
      less: {
        javascriptEnabled: true,
      },
    },
  },
})
`,
    'tsconfig.json': `${JSON.stringify({
      compilerOptions: {
        target: 'ES2020',
        useDefineForClassFields: true,
        lib: ['ES2020', 'DOM', 'DOM.Iterable'],
        allowJs: false,
        skipLibCheck: true,
        esModuleInterop: true,
        allowSyntheticDefaultImports: true,
        strict: true,
        forceConsistentCasingInFileNames: true,
        module: 'ESNext',
        moduleResolution: 'Bundler',
        resolveJsonModule: true,
        isolatedModules: true,
        noEmit: true,
        jsx: 'react-jsx',
      },
      include: ['src'],
    }, null, 2)}\n`,
    'index.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Formily Studio</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
`,
    '.gitignore': `node_modules
dist
*.local
.DS_Store
`,
    '.env.example': `VITE_API_BASE_URL=${baseUrl || 'http://localhost:3000'}
`,
    'src/vite-env.d.ts': `/// <reference types="vite/client" />
`,
    'src/index.css': `body {
  margin: 0;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
}
`,
    'src/main.tsx': `import React from 'react'
import ReactDOM from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import App from './App'
import 'antd/dist/antd.css'
import '@formily/antd/esm/style'
import './index.css'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
)
`,
    'src/App.tsx': `import { Layout, Menu } from 'antd'
import { Link, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { forms } from './forms/registry'
import FormPage from './pages/FormPage'
import NotFoundPage from './pages/NotFoundPage'

const { Header, Sider, Content } = Layout

export default function App() {
  const location = useLocation()
  const selected = forms.find(form => location.pathname === \`/forms/\${form.id}\`)?.id
  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Header style={{ display: 'flex', alignItems: 'center', color: '#fff', fontSize: 18 }}>
        Formily Studio
      </Header>
      <Layout>
        <Sider width={220} theme="dark">
          <Menu
            theme="dark"
            mode="inline"
            selectedKeys={selected ? [selected] : []}
            items={forms.map(form => ({
              key: form.id,
              label: <Link to={\`/forms/\${form.id}\`}>{form.title}</Link>,
            }))}
          />
        </Sider>
        <Content style={{ padding: 24, background: '#f5f5f5' }}>
          <div style={{ background: '#fff', borderRadius: 8, minHeight: 'calc(100vh - 88px)', padding: 24 }}>
            <Routes>
              <Route path="/" element={<Navigate to={forms[0] ? \`/forms/\${forms[0].id}\` : '/empty'} replace />} />
              <Route path="/forms/:id" element={<FormPage />} />
              <Route path="/empty" element={<div>No forms yet. Add a form from the Formily studio plugin.</div>} />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </div>
        </Content>
      </Layout>
    </Layout>
  )
}
`,
    'src/pages/NotFoundPage.tsx': `export default function NotFoundPage() {
  return <div>Page not found.</div>
}
`,
    'src/pages/FormPage.tsx': `import { useEffect } from 'react'
import { useParams } from 'react-router-dom'
import { useAppStore } from '../store/app'
import { forms } from '../forms/registry'

export default function FormPage() {
  const { id } = useParams()
  const form = forms.find(item => item.id === id)
  useEffect(() => {
    if (form) useAppStore.getState().setActiveForm(form.id)
  }, [form?.id])
  if (!form) return <div>Form not found.</div>
  const Component = form.component
  return (
    <div>
      <h1 style={{ marginTop: 0 }}>{form.title}</h1>
      <Component />
    </div>
  )
}
`,
    'src/forms/registry.ts': `import type { ComponentType } from 'react'

export type FormEntry = {
  id: string
  title: string
  component: ComponentType
}

export const forms: FormEntry[] = []
`,
    'src/components/index.ts': `import type { ComponentType } from 'react'

export const customComponents: Record<string, ComponentType> = {}
`,
    'src/components/manifest.json': `${JSON.stringify({ components: [] }, null, 2)}\n`,
    'src/services/http.ts': HTTP_SERVICE,
    'src/services/websocket.ts': WEBSOCKET_SERVICE,
    'src/hooks/useWebSocket.ts': REACT_WEBSOCKET_HOOK,
    'src/store/app.ts': `import { create } from 'zustand'

export type FormSubmission = {
  ok: boolean
  value?: unknown
  error?: string
}

type AppState = {
  activeFormId: string
  formValues: Record<string, unknown>
  formSubmitting: Record<string, boolean>
  lastSubmission: Record<string, FormSubmission | undefined>
  setActiveForm: (formId: string) => void
  setFormValues: (formId: string, values: Record<string, unknown>) => void
  setSubmitting: (formId: string, submitting: boolean) => void
  setSubmission: (formId: string, submission: FormSubmission) => void
  resetForm: (formId: string) => void
}

export const useAppStore = create<AppState>((set) => ({
  activeFormId: '',
  formValues: {},
  formSubmitting: {},
  lastSubmission: {},
  setActiveForm: formId => set({ activeFormId: formId }),
  setFormValues: (formId, values) => set(state => ({ formValues: { ...state.formValues, [formId]: values } })),
  setSubmitting: (formId, submitting) => set(state => ({ formSubmitting: { ...state.formSubmitting, [formId]: submitting } })),
  setSubmission: (formId, submission) => set(state => ({ lastSubmission: { ...state.lastSubmission, [formId]: submission } })),
  resetForm: formId => set(state => {
    const formValues = { ...state.formValues }
    const formSubmitting = { ...state.formSubmitting }
    const lastSubmission = { ...state.lastSubmission }
    delete formValues[formId]
    delete formSubmitting[formId]
    delete lastSubmission[formId]
    return { formValues, formSubmitting, lastSubmission }
  }),
}))
`,
    'README.md': `# ${name}

Formily frontend project generated by Formily studio.

## Commands

\`\`\`sh
npm install
npm run dev
npm run build
\`\`\`

Forms live in \`src/forms\` and are registered in \`src/forms/registry.ts\`. Third-party components can be registered in \`src/components/index.ts\`; generated forms spread that map into \`createSchemaField\`.

State management uses Zustand in \`src/store/app.ts\`. Generated forms sync their values by form id and record submission state.

Routing uses \`react-router-dom\`. Network requests use axios via \`src/services/http.ts\` (\`http\` and \`apiRequest\`). WebSocket support is in \`src/services/websocket.ts\` and \`src/hooks/useWebSocket.ts\`.

Copy \`.env.example\` to \`.env\` and set \`VITE_API_BASE_URL\` to change the default API base URL.
`,
  }
}

function vueTemplateFiles(name, baseUrl = '') {
  return {
    'package.json': `${JSON.stringify({
      name,
      private: true,
      version: '0.0.0',
      type: 'module',
      scripts: {
        dev: 'vite',
        build: 'vue-tsc --noEmit && vite build',
        preview: 'vite preview',
      },
      dependencies: {
        '@vue/devtools-api': '8.2.1',
        '@formily/core': '2.3.7',
        '@formily/element-plus': '1.1.0',
        '@formily/vue': '2.3.7',
        axios: '1.22.0',
        'element-plus': '2.14.9',
        pinia: '4.1.0',
        vue: '3.5.47',
        'vue-router': '4.5.1',
      },
      devDependencies: {
        '@vitejs/plugin-vue': '5.2.1',
        sass: '1.83.0',
        typescript: '5.7.2',
        vite: '5.4.11',
        'vue-tsc': '2.2.8',
      },
    }, null, 2)}\n`,
    'vite.config.ts': `import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  server: {
    watch: {
      ignored: ['**/.*.tmpdir/**', '**/*.tmp'],
    },
  },
})
`,
    'tsconfig.json': `${JSON.stringify({
      compilerOptions: {
        target: 'ES2020',
        useDefineForClassFields: true,
        module: 'ESNext',
        lib: ['ES2020', 'DOM', 'DOM.Iterable'],
        skipLibCheck: true,
        moduleResolution: 'Bundler',
        allowImportingTsExtensions: true,
        resolveJsonModule: true,
        isolatedModules: true,
        esModuleInterop: true,
        allowSyntheticDefaultImports: true,
        strict: true,
        noEmit: true,
        jsx: 'preserve',
        types: ['vite/client'],
      },
      include: ['src/**/*.ts', 'src/**/*.d.ts', 'src/**/*.tsx', 'src/**/*.vue'],
    }, null, 2)}\n`,
    'index.html': `<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Formily Studio</title>
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="/src/main.ts"></script>
  </body>
</html>
`,
    '.gitignore': `node_modules
dist
*.local
.DS_Store
`,
    '.env.example': `VITE_API_BASE_URL=${baseUrl || 'http://localhost:3000'}
`,
    'src/vite-env.d.ts': `/// <reference types="vite/client" />
`,
    'src/style.css': `body {
  margin: 0;
  font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
}
`,
    'src/main.ts': `import { createApp } from 'vue'
import { createPinia } from 'pinia'
import ElementPlus from 'element-plus'
import 'element-plus/dist/index.css'
import '@formily/element-plus/esm/style'
import App from './App.vue'
import router from './router'
import './style.css'

const app = createApp(App)
const pinia = createPinia()
app.use(ElementPlus)
app.use(pinia)
app.use(router)
app.mount('#app')
`,
    'src/router.ts': `import { createRouter, createWebHistory } from 'vue-router'
import { forms } from './forms/registry'
import FormPage from './pages/FormPage.vue'
import EmptyPage from './pages/EmptyPage.vue'
import NotFoundPage from './pages/NotFoundPage.vue'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', redirect: forms[0] ? '/forms/' + forms[0].id : '/empty' },
    { path: '/forms/:id', component: FormPage },
    { path: '/empty', component: EmptyPage },
    { path: '/:pathMatch(.*)*', component: NotFoundPage },
  ],
})

export default router
`,
    'src/App.vue': `<template>
  <el-container class="layout">
    <el-header class="header">Formily Studio</el-header>
    <el-container>
      <el-aside width="220px">
        <el-menu :default-active="active" router>
          <el-menu-item v-for="form in forms" :key="form.id" :index="'/forms/' + form.id">
            {{ form.title }}
          </el-menu-item>
        </el-menu>
      </el-aside>
      <el-main>
        <div class="content">
          <router-view />
        </div>
      </el-main>
    </el-container>
  </el-container>
</template>

<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { forms } from './forms/registry'

const route = useRoute()
const active = computed(() => route.path)
</script>

<style scoped>
.layout {
  min-height: 100vh;
}
.header {
  display: flex;
  align-items: center;
  font-size: 18px;
  color: #fff;
  background: #001529;
}
.content {
  padding: 24px;
  background: #fff;
  border-radius: 8px;
  min-height: calc(100vh - 112px);
}
</style>
`,
    'src/pages/FormPage.vue': `<template>
  <div>
    <h1 style="margin-top: 0">{{ form ? form.title : '' }}</h1>
    <component :is="form.component" v-if="form" />
    <p v-else>Form not found.</p>
  </div>
</template>

<script setup lang="ts">
import { computed, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useAppStore } from '../stores/app'
import { forms } from '../forms/registry'

const route = useRoute()
const form = computed(() => forms.find(item => item.id === String(route.params.id)))
const store = useAppStore()
watch(() => form.value?.id, (id) => {
  if (id) store.setActiveForm(id)
}, { immediate: true })
</script>
`,
    'src/pages/EmptyPage.vue': `<template>
  <div>No forms yet. Add a form from the Formily studio plugin.</div>
</template>
`,
    'src/pages/NotFoundPage.vue': `<template>
  <div>Page not found.</div>
</template>
`,
    'src/forms/registry.ts': `import type { Component } from 'vue'

export type FormEntry = {
  id: string
  title: string
  component: Component
}

export const forms: FormEntry[] = []
`,
    'src/components/index.ts': `import type { Component } from 'vue'

export const customComponents: Record<string, Component> = {}
`,
    'src/components/manifest.json': `${JSON.stringify({ components: [] }, null, 2)}\n`,
    'src/services/http.ts': HTTP_SERVICE,
    'src/services/websocket.ts': WEBSOCKET_SERVICE,
    'src/composables/useWebSocket.ts': VUE_WEBSOCKET_COMPOSABLE,
    'src/stores/app.ts': `import { defineStore } from 'pinia'

export type FormSubmission = {
  ok: boolean
  value?: unknown
  error?: string
}

export const useAppStore = defineStore('app', {
  state: () => ({
    activeFormId: '',
    formValues: {} as Record<string, unknown>,
    formSubmitting: {} as Record<string, boolean>,
    lastSubmission: {} as Record<string, FormSubmission | undefined>,
  }),
  actions: {
    setActiveForm(formId: string) {
      this.activeFormId = formId
    },
    setFormValues(formId: string, values: Record<string, unknown>) {
      this.formValues = { ...this.formValues, [formId]: values }
    },
    setSubmitting(formId: string, submitting: boolean) {
      this.formSubmitting = { ...this.formSubmitting, [formId]: submitting }
    },
    setSubmission(formId: string, submission: FormSubmission) {
      this.lastSubmission = { ...this.lastSubmission, [formId]: submission }
    },
    resetForm(formId: string) {
      delete this.formValues[formId]
      delete this.formSubmitting[formId]
      delete this.lastSubmission[formId]
    },
  },
})
`,
    'README.md': `# ${name}

Formily Vue frontend project generated by Formily studio.

## Commands

\`\`\`sh
npm install
npm run dev
npm run build
\`\`\`

Forms live in \`src/forms\` and are registered in \`src/forms/registry.ts\`. Third-party components can be registered in \`src/components/index.ts\`; generated forms spread that map into \`createSchemaField\`.

State management uses Pinia in \`src/stores/app.ts\`. Generated forms sync their values by form id and record submission state.

Routing uses \`vue-router\`. Network requests use axios via \`src/services/http.ts\` (\`http\` and \`apiRequest\`). WebSocket support is in \`src/services/websocket.ts\` and \`src/composables/useWebSocket.ts\`.

Copy \`.env.example\` to \`.env\` and set \`VITE_API_BASE_URL\` to change the default API base URL.
`,
  }
}

function templateFiles(name, framework, baseUrl = '') {
  return framework === 'vue' ? vueTemplateFiles(name, baseUrl) : reactTemplateFiles(name, baseUrl)
}

async function writeFiles(root, files) {
  for (const [relative, content] of Object.entries(files)) {
    const target = path.join(root, relative)
    await fsp.mkdir(path.dirname(target), { recursive: true })
    await fsp.writeFile(target, content, 'utf8')
  }
}

async function readProjectFramework(projectDir) {
  try {
    const raw = JSON.parse(await fsp.readFile(path.join(projectDir, PROJECT_MANIFEST), 'utf8'))
    if (FRAMEWORKS.has(raw.framework)) return raw.framework
  } catch (error) {
    if (!error || error.code !== 'ENOENT') throw error
  }
  try {
    const pkg = JSON.parse(await fsp.readFile(path.join(projectDir, 'package.json'), 'utf8'))
    if (pkg.dependencies?.vue) return 'vue'
    if (pkg.dependencies?.react) return 'react'
  } catch (error) {
    if (!error || error.code !== 'ENOENT') throw error
  }
  return 'react'
}

function formExtension(framework) {
  return framework === 'vue' ? 'vue' : 'tsx'
}

function formCode(model, framework) {
  return framework === 'vue'
    ? toVueCode(model, { customComponents: true, store: true, http: true })
    : toReactCode(model, { customComponents: true, store: true, http: true })
}

async function writeRegistry(projectDir, formDir, framework) {
  const formsDir = path.join(projectDir, PROJECT_FORMS)
  const extension = formExtension(framework)
  let entries = []
  try {
    entries = await fsp.readdir(formsDir, { withFileTypes: true })
  } catch (error) {
    if (!error || error.code !== 'ENOENT') throw error
  }
  const files = entries
    .filter(entry => entry.isFile() && entry.name.endsWith(`.${extension}`))
    .map(entry => entry.name.slice(0, -(extension.length + 1)))
    .sort()
  const workspace = new Map((await listForms(formDir)).map(model => [model.id, model]))
  const imports = files.map((id, index) => `import Form${index} from ${JSON.stringify(framework === 'vue' ? `./${id}.vue` : `./${id}`)}`).join('\n')
  const rows = files.map((id, index) => {
    const title = workspace.get(id)?.name ?? id
    return `  { id: ${JSON.stringify(id)}, title: ${JSON.stringify(title)}, component: Form${index} },`
  }).join('\n')
  const arrayText = files.length === 0 ? '[]' : `[\n${rows}\n]`
  const typeName = framework === 'vue' ? 'Component' : 'ComponentType'
  const typeImport = framework === 'vue' ? 'vue' : 'react'
  const text = `import type { ${typeName} } from '${typeImport}'
${imports === '' ? '' : `${imports}\n`}
export type FormEntry = {
  id: string
  title: string
  component: ${typeName}
}

export const forms: FormEntry[] = ${arrayText}
`
  await fsp.mkdir(formsDir, { recursive: true })
  await fsp.writeFile(path.join(formsDir, 'registry.ts'), text, 'utf8')
  return files
}

async function readComponentManifest(projectDir) {
  try {
    const raw = JSON.parse(await fsp.readFile(path.join(projectDir, PROJECT_COMPONENTS, 'manifest.json'), 'utf8'))
    return Array.isArray(raw.components) ? raw.components.filter(item => item && typeof item.name === 'string') : []
  } catch (error) {
    if (!error || error.code !== 'ENOENT') throw error
    return []
  }
}

async function writeComponentManifest(projectDir, components) {
  const dir = path.join(projectDir, PROJECT_COMPONENTS)
  await fsp.mkdir(dir, { recursive: true })
  await fsp.writeFile(path.join(dir, 'manifest.json'), `${JSON.stringify({ components }, null, 2)}\n`, 'utf8')
}

async function writeCustomComponents(projectDir, framework) {
  const components = await readComponentManifest(projectDir)
  const imports = components.map((entry, index) => {
    const variable = `CustomComponent${index}`
    if (entry.exportName === 'default') {
      return `import ${variable} from ${JSON.stringify(String(entry.module))}`
    }
    return `import { ${String(entry.exportName ?? entry.name)} as ${variable} } from ${JSON.stringify(String(entry.module))}`
  })
  const rows = components.map((entry, index) => `  ${JSON.stringify(entry.name)}: CustomComponent${index},`).join('\n')
  const typeName = framework === 'vue' ? 'Component' : 'ComponentType'
  const typeImport = framework === 'vue' ? 'vue' : 'react'
  const text = `import type { ${typeName} } from '${typeImport}'
${imports.length === 0 ? '' : `${imports.join('\n')}\n`}
export const customComponents: Record<string, ${typeName}> = {
${rows}
}
`
  const dir = path.join(projectDir, PROJECT_COMPONENTS)
  await fsp.mkdir(dir, { recursive: true })
  await fsp.writeFile(path.join(dir, 'index.ts'), text, 'utf8')
  return components
}

/** Create a Vite React or Vue Formily project and optionally integrate existing forms. */
export async function createProject(cwd, options = {}) {
  const projectDir = projectDirectory(cwd, options.directory)
  const framework = FRAMEWORKS.has(options.framework) ? options.framework : 'react'
  const name = packageName(options.name ?? path.basename(projectDir))
  let existing = []
  try {
    existing = await fsp.readdir(projectDir)
  } catch (error) {
    if (!error || error.code !== 'ENOENT') throw error
  }
  if (existing.length > 0) {
    throw new Error(`project directory already exists and is not empty: ${projectDir}`)
  }
  await fsp.mkdir(projectDir, { recursive: true })
  await writeFiles(projectDir, templateFiles(name, framework, options.baseUrl))
  await fsp.writeFile(path.join(projectDir, PROJECT_MANIFEST), `${JSON.stringify({ framework }, null, 2)}\n`, 'utf8')
  const integrated = options.includeForms === false ? [] : (await syncProject(projectDir, options.formDir)).selected
  return { directory: projectDir, name, framework, integrated }
}

/** Copy or regenerate every workspace form in the frontend project. */
export async function syncProject(projectDir, formDir, formIds) {
  const framework = await readProjectFramework(projectDir)
  const extension = formExtension(framework)
  const forms = await listForms(formDir)
  const selected = formIds === undefined ? forms : forms.filter(model => formIds.includes(model.id))
  await fsp.mkdir(path.join(projectDir, PROJECT_FORMS), { recursive: true })
  for (const model of selected) {
    await fsp.writeFile(path.join(projectDir, PROJECT_FORMS, `${model.id}.${extension}`), formCode(model, framework), 'utf8')
  }
  const registered = await writeRegistry(projectDir, formDir, framework)
  return { selected: selected.map(model => model.id), registered, framework }
}

/** Copy one workspace form into the frontend project. */
export async function addProjectForm(projectDir, formDir, formId) {
  const model = await readForm(formDir, formId)
  if (model === undefined) throw new Error(`form ${formId} does not exist in ${formDir}`)
  const framework = await readProjectFramework(projectDir)
  const extension = formExtension(framework)
  await fsp.mkdir(path.join(projectDir, PROJECT_FORMS), { recursive: true })
  await fsp.writeFile(path.join(projectDir, PROJECT_FORMS, `${model.id}.${extension}`), formCode(model, framework), 'utf8')
  const registered = await writeRegistry(projectDir, formDir, framework)
  return { form: model.id, registered, framework }
}

/** Remove one integrated form from the frontend project. */
export async function removeProjectForm(projectDir, formDir, formId) {
  if (!isFormId(formId)) throw new Error('form id must be an ASCII slug')
  const framework = await readProjectFramework(projectDir)
  const extension = formExtension(framework)
  await fsp.rm(path.join(projectDir, PROJECT_FORMS, `${formId}.${extension}`), { force: true })
  const registered = await writeRegistry(projectDir, formDir, framework)
  return { form: formId, registered, framework }
}

/** Add or replace a third-party component in the project's custom component map. */
export async function registerProjectComponent(projectDir, input) {
  const name = String(input?.name ?? '').trim()
  if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(name)) {
    throw new Error('component name must be a simple JavaScript identifier; register the root component and use Root.Sub for subcomponents')
  }
  const moduleName = String(input?.module ?? '').trim()
  if (moduleName === '') throw new Error('module is required')
  const exportName = String(input?.exportName ?? name).trim() || name
  const components = await readComponentManifest(projectDir)
  const next = components.filter(entry => entry.name !== name)
  next.push({ name, module: moduleName, exportName })
  next.sort((a, b) => String(a.name).localeCompare(String(b.name)))
  await writeComponentManifest(projectDir, next)
  const framework = await readProjectFramework(projectDir)
  await writeCustomComponents(projectDir, framework)
  return { name, module: moduleName, exportName, count: next.length }
}

/** Remove a registered third-party component. */
export async function removeProjectComponent(projectDir, name) {
  const components = await readComponentManifest(projectDir)
  const next = components.filter(entry => entry.name !== name)
  await writeComponentManifest(projectDir, next)
  const framework = await readProjectFramework(projectDir)
  await writeCustomComponents(projectDir, framework)
  return { name, count: next.length }
}

/** Report the project, its integrated forms, dependencies, and build output. */
export async function projectStatus(projectDir, formDir) {
  let packageJson = null
  try {
    packageJson = JSON.parse(await fsp.readFile(path.join(projectDir, 'package.json'), 'utf8'))
  } catch (error) {
    if (!error || error.code !== 'ENOENT') throw error
  }
  if (packageJson === null) {
    return { exists: false, text: `No frontend project at ${projectDir}. Call formily_project with action create.` }
  }
  const framework = await readProjectFramework(projectDir)
  const extension = formExtension(framework)
  let files = []
  try {
    files = await fsp.readdir(path.join(projectDir, PROJECT_FORMS))
  } catch (error) {
    if (!error || error.code !== 'ENOENT') throw error
  }
  const integrated = files.filter(name => name.endsWith(`.${extension}`)).map(name => name.slice(0, -(extension.length + 1))).sort()
  const workspace = new Set((await listForms(formDir)).map(model => model.id))
  const missing = [...workspace].filter(id => !integrated.includes(id)).sort()
  const hasModules = await fsp.access(path.join(projectDir, 'node_modules')).then(() => true, () => false)
  const hasDist = await fsp.access(path.join(projectDir, 'dist')).then(() => true, () => false)
  const customComponents = await readComponentManifest(projectDir)
  const lines = [
    `Project: ${projectDir}`,
    `Package: ${String(packageJson.name ?? '')}`,
    `Framework: ${framework}`,
    `State management: ${framework === 'vue' ? 'Pinia' : 'Zustand'}`,
    `Routing: ${framework === 'vue' ? 'vue-router' : 'react-router-dom'}`,
    'Network: axios (src/services/http.ts)',
    'WebSocket: src/services/websocket.ts',
    `Integrated forms (${integrated.length}): ${integrated.length === 0 ? 'none' : integrated.join(', ')}`,
    ...(missing.length > 0 ? [`Workspace forms not yet integrated: ${missing.join(', ')}`] : []),
    `Custom components: ${customComponents.length === 0 ? 'none' : customComponents.map(entry => entry.name).join(', ')}`,
    `Dependencies installed: ${hasModules ? 'yes' : 'no'}`,
    `Build output: ${hasDist ? 'present' : 'absent'}`,
    `Scripts: ${Object.keys(packageJson.scripts ?? {}).join(', ')}`,
  ]
  return { exists: true, text: lines.join('\n') }
}

function packageManagerCommand(packageManager) {
  if (!PACKAGE_MANAGERS.has(packageManager)) throw new Error('packageManager must be npm, pnpm, or yarn')
  return packageManager
}

/** Run install or build for the standalone frontend project. */
export async function runProjectCommand(projectDir, packageManager, action) {
  const command = packageManagerCommand(packageManager)
  await fsp.access(path.join(projectDir, 'package.json'))
  const args = action === 'install'
    ? ['install']
    : command === 'npm'
      ? ['run', 'build']
      : ['build']
  try {
    const result = await execFileAsync(command, args, {
      cwd: projectDir,
      timeout: 300_000,
      maxBuffer: 10 * 1024 * 1024,
      windowsHide: true,
      shell: process.platform === 'win32',
    })
    return { ok: true, stdout: result.stdout ?? '', stderr: result.stderr ?? '' }
  } catch (error) {
    return {
      ok: false,
      stdout: typeof error.stdout === 'string' ? error.stdout : '',
      stderr: typeof error.stderr === 'string' ? error.stderr : '',
      message: error instanceof Error ? error.message : String(error),
    }
  }
}

/** Return the generated project template files for tests and inspection. */
export function projectTemplateFiles(name, framework = 'react', baseUrl = '') {
  return templateFiles(packageName(name), framework, baseUrl)
}
