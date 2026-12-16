import React from 'react'

// The embedded Vue designer is a page singleton: a client reload reuses its
// mounted container and engine instead of importing the cached module again.
const NS = 'formilyStudio'
const TAB_KIND = 'formily-studio'
const TAB_ID = '@local/formily-studio'

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

const EN = {
  panel: 'Formily forms',
  title: 'Formily studio',
  subtitle: 'Design Formily JSON Schema forms, preview them with Formily, and export schema and React code for frontend development.',
  designer: 'Designer',
  reloadDesigner: 'Reload from workspace',
  saveDesigner: 'Save',
  publishDesigner: 'Publish',
  languageZh: '简体中文',
  languageEn: 'English',
  saving: 'Saving…',
  saved: 'Saved to workspace',
  saveFailed: 'Save failed',
  designerError: 'Designer error',
  workspaceChanged: 'Workspace changed; reload to apply',
  emptyTitle: 'No Formily form yet',
  emptyBody: 'Ask the agent to build a form. It updates the schema with the Formily tools and this panel follows it automatically.',
  emptyExample: 'Example: “帮我做一个用户注册表单：姓名、邮箱、角色（管理员/成员）、订阅通知。”',
  refresh: 'Refresh',
  loading: 'Loading form…',
  error: 'The Formily state route did not answer. Rebuild or re-enable the bundle, then refresh.',
  form: 'Form',
}

const ZH = {
  panel: 'Formily 表单',
  title: 'Formily 表单',
  subtitle: '用 Formily JSON Schema 设计表单，在 DSH 中实时预览，并导出 Schema 与 React 代码用于前端开发。',
  designer: '设计器',
  reloadDesigner: '从工作区重新加载',
  saveDesigner: '保存',
  publishDesigner: '发布',
  languageZh: '简体中文',
  languageEn: 'English',
  saving: '保存中…',
  saved: '已保存到工作区',
  saveFailed: '保存失败',
  designerError: '设计器错误',
  workspaceChanged: '工作区已更新，点击从工作区重新加载',
  emptyTitle: '还没有 Formily 表单',
  emptyBody: '在对话中让模型设计一个表单。它会用 Formily 工具更新 Schema，这个面板会自动同步。',
  emptyExample: '例如：“帮我做一个用户注册表单：姓名、邮箱、角色（管理员/成员）、订阅通知。”',
  refresh: '刷新',
  loading: '正在读取表单…',
  error: '无法读取 Formily 状态。请确认插件已启用，然后刷新页面。',
  form: '表单',
}

const pageStyles = {
  display: 'flex',
  flexDirection: 'column',
  width: '100%',
  height: '100%',
  minWidth: 0,
  minHeight: 0,
  overflow: 'hidden',
  color: 'var(--dsw-alias-label-primary)',
  background: 'var(--dsw-alias-bg-base)',
  fontSize: 13,
  lineHeight: 1.5,
}

function ToolbarButton({ label, onClick, title }) {
  return (
    <button
      type="button"
      title={title || label}
      onClick={onClick}
      style={{
        height: 28,
        padding: '0 10px',
        borderRadius: 7,
        border: '1px solid var(--dsw-alias-border-l2)',
        background: 'transparent',
        color: 'var(--dsw-alias-label-primary)',
        fontSize: 12,
        cursor: 'pointer',
      }}
    >
      {label}
    </button>
  )
}

function PanelIcon({ size }) {
  return (
    <svg viewBox="0 0 36 36" width={size || 20} height={size || 20} aria-hidden="true" style={{ display: 'block', overflow: 'visible' }}>
      <rect x="5" y="5" width="26" height="26" rx="5" fill="none" stroke="currentColor" strokeWidth="1.6" opacity="0.9" />
      <path d="M10 13 H26" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" opacity="0.75" />
      <rect x="10" y="17" width="6" height="5" rx="1.2" fill="none" stroke="currentColor" strokeWidth="1.4" />
      <path d="M20 18.2 H26" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
      <path d="M20 21 H24" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" opacity="0.65" />
      <path d="M10 27 H26" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" opacity="0.55" />
    </svg>
  )
}

function useWide() {
  const [wide, setWide] = React.useState(() => (typeof window === 'undefined' ? true : window.innerWidth >= 900))
  React.useEffect(() => {
    const update = () => setWide(window.innerWidth >= 900)
    window.addEventListener('resize', update)
    return () => window.removeEventListener('resize', update)
  }, [])
  return wide
}

function useFormilyState(reloadKey, formId, cwd) {
  const [state, setState] = React.useState(null)
  const [error, setError] = React.useState('')
  const last = React.useRef('')
  React.useEffect(() => {
    let alive = true
    let timer
    const load = async () => {
      try {
        const params = []
        if (formId) params.push(`id=${encodeURIComponent(formId)}`)
        if (cwd) params.push(`cwd=${encodeURIComponent(cwd)}`)
        const query = params.length > 0 ? `?${params.join('&')}` : ''
        const response = await fetch(`/formily-studio/state${query}`, { cache: 'no-store', headers: { accept: 'application/json' } })
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const data = await response.json()
        if (!alive) return
        const serialized = JSON.stringify(data)
        if (serialized !== last.current) {
          last.current = serialized
          setState(data)
        }
        setError('')
      } catch (failure) {
        if (!alive) return
        setError(String(failure?.message || failure))
      }
      if (alive) timer = setTimeout(load, 2500)
    }
    load()
    return () => {
      alive = false
      if (timer) clearTimeout(timer)
    }
  }, [reloadKey, formId, cwd])
  return { state, error }
}

function EmptyState({ error, onReload, t }) {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', justifyContent: 'center', flex: 1, minHeight: 0, padding: '40px 28px', color: 'var(--dsw-alias-label-secondary)' }}>
      <div style={{ marginBottom: 14, color: 'var(--dsw-alias-label-tertiary)' }}>
        <PanelIcon size={44} />
      </div>
      <h2 style={{ margin: '0 0 6px', fontSize: 16, fontWeight: 500, color: 'var(--dsw-alias-label-primary)' }}>{t('emptyTitle')}</h2>
      {error ? <p style={{ margin: '0 0 10px', maxWidth: 520, fontSize: 12, lineHeight: '19px', color: 'var(--dsw-alias-state-error-primary)' }}>{t('error')} {error}</p> : null}
      <p style={{ margin: '0 0 8px', maxWidth: 520, fontSize: 13, lineHeight: '20px' }}>{t('emptyBody')}</p>
      <p style={{ margin: '0 0 16px', maxWidth: 560, fontSize: 12, lineHeight: '19px', color: 'var(--dsw-alias-label-tertiary)' }}>{t('emptyExample')}</p>
      <ToolbarButton label={t('refresh')} onClick={onReload} />
    </div>
  )
}

function LoadingState({ t }) {
  return (
    <div
      role="status"
      aria-label={t('loading')}
      style={{ display: 'flex', flex: 1, alignItems: 'center', justifyContent: 'center', color: 'var(--dsw-alias-label-tertiary)' }}
    >
      <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
        <circle cx="9" cy="9" r="7" fill="none" stroke="currentColor" strokeWidth="1.5" opacity="0.25" />
        <path d="M9 2 A7 7 0 0 1 16 9" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round">
          <animateTransform attributeName="transform" type="rotate" from="0 9 9" to="360 9 9" dur="0.9s" repeatCount="indefinite" />
        </path>
      </svg>
    </div>
  )
}

const DESIGNER_ROOT = '/formily-studio/designer'
const DESIGNER_APP_ID = 'formily-designer-app'
const DESIGNER_STORAGE_KEY = 'formily-schema'

const DESIGNER_THEME = `
#formily-designer-app {
  position: relative;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}
#formily-designer-app .dn-main-panel-container.root.fixed {
  position: absolute;
  inset: 0;
  z-index: auto;
}
#formily-designer-app .dn-main-panel-header {
  display: none;
}
#formily-designer-app.formily-preview-only .dn-composite-panel,
#formily-designer-app.formily-preview-only .dn-settings-panel,
#formily-designer-app.formily-preview-only .dn-toolbar-panel {
  display: none;
}
#formily-designer-app.formily-preview-only .dn-workspace-panel {
  flex: 1;
  width: 100%;
}
`

function createDesignerController() {
  const listeners = new Set()
  const api = {
    status: { kind: 'idle', message: '' },
    container: null,
    app: null,
    engine: null,
    toSchema: null,
    toTree: null,
    setLanguageFn: null,
    getLanguageFn: null,
    styleLink: null,
    themeStyle: null,
    importPromise: null,
    loaded: false,
    disposed: false,
    detachRequested: false,
    formId: '',
    formProps: {},
    cwd: '',
    loadedFormId: '',
    loadedUpdatedAt: '',
    lastLoadedSchema: null,
    apiConfig: {},
    pending: null,
    view: 'DESIGNABLE',
    originalMonaco: undefined,
    monacoCaptured: false,
    saveHook: null,
    subscribe(listener) {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    emit() {
      for (const listener of listeners) {
        try {
          listener(api.status)
        } catch (error) {
          void error
        }
      }
    },
    setStatus(kind, message = '') {
      api.status = { kind, message, at: Date.now() }
      api.emit()
    },
    ensureContainer() {
      if (api.container === null) {
        const container = document.createElement('div')
        container.id = DESIGNER_APP_ID
        container.style.width = '100%'
        container.style.height = '100%'
        container.style.minHeight = '0'
        container.style.overflow = 'hidden'
        api.container = container
      }
      return api.container
    },
    injectStyles() {
      if (api.styleLink === null) {
        const existingLink = document.querySelector('link[data-formily-designer="style"]')
        if (existingLink !== null) {
          api.styleLink = existingLink
        } else {
          const link = document.createElement('link')
          link.rel = 'stylesheet'
          link.href = `${DESIGNER_ROOT}/assets/designer.css`
          link.dataset.formilyDesigner = 'style'
          document.head.appendChild(link)
          api.styleLink = link
        }
      }
      if (api.themeStyle === null) {
        const existingStyle = document.querySelector('style[data-formily-designer="theme"]')
        if (existingStyle !== null) {
          api.themeStyle = existingStyle
        } else {
          const style = document.createElement('style')
          style.dataset.formilyDesigner = 'theme'
          style.textContent = DESIGNER_THEME
          document.head.appendChild(style)
          api.themeStyle = style
        }
      }
    },
    removeStyles() {
      api.styleLink?.remove()
      api.themeStyle?.remove()
      api.styleLink = null
      api.themeStyle = null
    },
    setupMonacoEnvironment() {
      if (!api.monacoCaptured) {
        api.originalMonaco = window.MonacoEnvironment
        api.monacoCaptured = true
      }
      const original = window.MonacoEnvironment
      window.MonacoEnvironment = {
        ...(original && typeof original === 'object' ? original : {}),
        globalAPI: false,
        getWorkerUrl(moduleId, label) {
          return label === 'json'
            ? `${DESIGNER_ROOT}/monacoeditorwork/json.worker.bundle.js`
            : `${DESIGNER_ROOT}/monacoeditorwork/editor.worker.bundle.js`
        },
      }
    },
    restoreMonacoEnvironment() {
      if (!api.monacoCaptured) return
      if (api.originalMonaco === undefined) delete window.MonacoEnvironment
      else window.MonacoEnvironment = api.originalMonaco
      api.originalMonaco = undefined
      api.monacoCaptured = false
    },
    async request(options = {}) {
      const config = isRecord(api.apiConfig) ? api.apiConfig : {}
      const baseUrl = typeof config.baseUrl === 'string' ? config.baseUrl : ''
      let path = typeof options.path === 'string' ? options.path : ''
      for (const [key, value] of Object.entries(isRecord(options.params) ? options.params : {})) {
        if (value !== undefined && value !== null) path = path.replaceAll(`{${key}}`, encodeURIComponent(String(value)))
      }
      const url = new URL(path, baseUrl || window.location.origin)
      for (const [key, value] of Object.entries(isRecord(options.query) ? options.query : {})) {
        if (value !== undefined && value !== null) url.searchParams.set(key, String(value))
      }
      const method = typeof options.method === 'string' ? options.method.toUpperCase() : 'GET'
      const headers = {
        ...(isRecord(config.headers) ? config.headers : {}),
        ...(isRecord(options.headers) ? options.headers : {}),
      }
      const init = { method, headers }
      if (options.body !== undefined) {
        if (!Object.keys(headers).some(key => key.toLowerCase() === 'content-type')) headers['Content-Type'] = 'application/json'
        init.body = typeof options.body === 'string' ? options.body : JSON.stringify(options.body)
      }
      const response = await fetch(url, init)
      if (!response.ok) {
        let detail = ''
        try {
          detail = await response.text()
        } catch (error) {
          void error
        }
        throw new Error(`API ${response.status}${detail ? `: ${detail.slice(0, 200)}` : ''}`)
      }
      const contentType = response.headers.get('content-type') || ''
      return contentType.includes('application/json') ? response.json() : response.text()
    },
    installSaveHook() {
      api.saveHook = payload => {
        void api.saveFromDesigner(payload)
      }
      window.__FORMILY_DESIGNER_SAVE__ = api.saveHook
    },
    removeSaveHook() {
      if (api.saveHook !== null && window.__FORMILY_DESIGNER_SAVE__ === api.saveHook) {
        delete window.__FORMILY_DESIGNER_SAVE__
      }
      api.saveHook = null
    },
    storageValue(schema, formProps) {
      return JSON.stringify({ form: formProps ?? {}, schema })
    },
    loadSchema(schema, formProps, updatedAt, initialValues = {}, apiConfig = {}) {
      if (!api.loaded || api.engine === null || api.toTree === null) return
      api.apiConfig = isRecord(apiConfig) ? apiConfig : {}
      const form = { ...(isRecord(formProps) ? formProps : {}) }
      if (isRecord(initialValues)) form.initialValues = initialValues
      api.engine.setCurrentTree(api.toTree({ form, schema }))
      api.lastLoadedSchema = JSON.parse(JSON.stringify(api.toSchema(api.engine.getCurrentTree()).schema))
      api.loadedUpdatedAt = updatedAt ?? ''
      try {
        localStorage.setItem(DESIGNER_STORAGE_KEY, api.storageValue(schema, form))
      } catch (error) {
        void error
      }
    },
    setView(view) {
      api.view = view
      if (api.container !== null) api.container.classList.toggle('formily-preview-only', view === 'PREVIEW')
      if (api.engine !== null && api.engine.workbench) api.engine.workbench.type = view
    },
    applyPending() {
      if (!api.loaded || api.pending === null) return
      const pending = api.pending
      api.pending = null
      api.loadSchema(pending.schema, pending.formProps, pending.updatedAt, pending.initialValues, pending.apiConfig)
      api.loadedFormId = pending.formId
    },
    adoptExisting() {
      if (api.loaded) return true
      const node = document.querySelector('#formily-designer-app')
      const existing = window.__FORMILY_DESIGNER__ ?? node?.__FORMILY_DESIGNER__
      if (existing && !existing.container) existing.container = node ?? undefined
      if (existing && !window.__FORMILY_DESIGNER__) window.__FORMILY_DESIGNER__ = existing
      if (!existing || !existing.app || !existing.engine || !existing.container) return false
      if (!existing.container._vnode) return false
      if (typeof existing.toSchema !== 'function' || typeof existing.toTree !== 'function') return false
      api.app = existing.app
      api.engine = existing.engine
      api.toSchema = existing.toSchema
      api.toTree = existing.toTree
      api.setLanguageFn = typeof existing.setLanguage === 'function' ? existing.setLanguage : null
      api.getLanguageFn = typeof existing.getLanguage === 'function' ? existing.getLanguage : null
      api.container = existing.container
      api.loaded = true
      api.injectStyles()
      api.setupMonacoEnvironment()
      api.installSaveHook()
      existing.request = options => api.request(options)
      return true
    },
    ensureApp() {
      if (api.loaded) return Promise.resolve()
      if (api.importPromise !== null) return api.importPromise
      api.importPromise = (async () => {
        if (api.disposed) return
        api.injectStyles()
        api.setupMonacoEnvironment()
        api.installSaveHook()
        if (api.pending !== null) {
          try {
            localStorage.setItem(DESIGNER_STORAGE_KEY, api.storageValue(api.pending.schema, api.pending.formProps))
          } catch (error) {
            void error
          }
        }
        await import(`${DESIGNER_ROOT}/assets/designer.js`)
        const readExposed = () => api.container?.__FORMILY_DESIGNER__ ?? window.__FORMILY_DESIGNER__
        const exposed = readExposed()
        if (!exposed || !exposed.engine || typeof exposed.toSchema !== 'function' || typeof exposed.toTree !== 'function') {
          throw new Error('the embedded Formily designer did not expose its engine; refresh the page to reload it')
        }
        exposed.container = api.container
        api.app = exposed.app
        api.engine = exposed.engine
        api.toSchema = exposed.toSchema
        api.toTree = exposed.toTree
        api.setLanguageFn = typeof exposed.setLanguage === 'function' ? exposed.setLanguage : null
        api.getLanguageFn = typeof exposed.getLanguage === 'function' ? exposed.getLanguage : null
        api.loaded = true
        exposed.request = options => api.request(options)
        if (!window.__FORMILY_DESIGNER__) window.__FORMILY_DESIGNER__ = exposed
        api.applyPending()
        api.setView(api.view)
        api.setStatus('idle')
        api.emit()
        if (api.detachRequested || api.disposed) {
          api.container?.remove()
          api.detachRequested = false
        }
      })().catch(error => {
        api.importPromise = null
        api.setStatus('load-error', String(error?.message || error))
        throw error
      })
      return api.importPromise
    },
    attach(host, schema, formId, formProps, cwd, view = 'DESIGNABLE', updatedAt = '', initialValues = {}, apiConfig = {}) {
      if (api.disposed) return
      api.formId = formId
      api.formProps = formProps ?? {}
      api.cwd = cwd ?? ''
      api.view = view
      api.adoptExisting()
      const container = api.ensureContainer()
      container.classList.toggle('formily-preview-only', view === 'PREVIEW')
      if (container.parentElement !== host) host.appendChild(container)
      api.detachRequested = false
      if (api.loaded) {
        if (api.loadedFormId !== formId) {
          api.loadSchema(schema, formProps, updatedAt, initialValues, apiConfig)
          api.loadedFormId = formId
          api.setStatus('idle')
        }
        api.setView(view)
      } else {
        api.pending = { schema, formProps, formId, updatedAt, initialValues, apiConfig }
      }
      api.ensureApp().catch(error => {
        void error
      })
    },
    detach() {
      if (api.container === null) return
      if (api.loaded) api.container.remove()
      else api.detachRequested = true
    },
    reload(schema, formId, formProps, updatedAt = '', initialValues = {}, apiConfig = {}) {
      api.formId = formId
      api.formProps = formProps ?? {}
      api.adoptExisting()
      if (api.loaded) {
        api.loadSchema(schema, formProps, updatedAt, initialValues, apiConfig)
        api.loadedFormId = formId
        api.setStatus('idle')
      } else {
        api.pending = { schema, formProps, formId, updatedAt, initialValues, apiConfig }
        try {
          localStorage.setItem(DESIGNER_STORAGE_KEY, api.storageValue(schema, formProps))
        } catch (error) {
          void error
        }
      }
    },
    sync(schema, formId, formProps, updatedAt, initialValues = {}, apiConfig = {}) {
      if (!api.loaded) {
        api.adoptExisting()
        if (!api.loaded) return false
      }
      if (api.loadedFormId !== formId) return false
      if (updatedAt === api.loadedUpdatedAt) return false
      const current = api.toSchema(api.engine.getCurrentTree()).schema
      const dirty = api.lastLoadedSchema !== null && JSON.stringify(current) !== JSON.stringify(api.lastLoadedSchema)
      if (dirty) {
        api.setStatus('stale', '')
        return false
      }
      api.loadSchema(schema, formProps, updatedAt, initialValues, apiConfig)
      api.loadedFormId = formId
      api.setStatus('idle')
      return true
    },
    setLanguage(language) {
      if (typeof api.setLanguageFn === 'function') api.setLanguageFn(language)
    },
    getLanguage() {
      if (typeof api.getLanguageFn !== 'function') return 'zh-cn'
      try {
        return String(api.getLanguageFn()).toLowerCase()
      } catch (error) {
        void error
        return 'zh-cn'
      }
    },
    saveCurrent() {
      if (!api.loaded || api.engine === null || api.toSchema === null) {
        api.setStatus('error', 'the designer is not ready')
        return Promise.resolve()
      }
      const result = api.toSchema(api.engine.getCurrentTree())
      try {
        localStorage.setItem(DESIGNER_STORAGE_KEY, JSON.stringify(result))
      } catch (error) {
        void error
      }
      return api.saveToWorkspace(result.schema, result.form ?? {})
    },
    async saveFromDesigner(payload) {
      let parsed
      try {
        parsed = typeof payload === 'string' ? JSON.parse(payload) : payload
      } catch (error) {
        void error
        api.setStatus('error', 'the designer produced invalid schema JSON')
        return
      }
      if (!parsed || typeof parsed !== 'object' || !parsed.schema) {
        api.setStatus('error', 'the designer produced no schema')
        return
      }
      await api.saveToWorkspace(parsed.schema, parsed.form ?? {})
    },
    async saveToWorkspace(schema, formProps) {
      if (api.formId === '') {
        api.setStatus('error', 'no form is selected')
        return
      }
      api.setStatus('saving')
      try {
        const query = api.cwd === '' ? '' : `?cwd=${encodeURIComponent(api.cwd)}`
        const form = isRecord(formProps) ? formProps : {}
        const { initialValues, ...cleanFormProps } = form
        const body = { id: api.formId, schema, formProps: cleanFormProps }
        if (isRecord(initialValues)) body.initialValues = initialValues
        const response = await fetch(`/formily-studio/save${query}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', accept: 'application/json' },
          body: JSON.stringify(body),
        })
        let data = {}
        try {
          data = await response.json()
        } catch (error) {
          void error
        }
        if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`)
        api.lastLoadedSchema = JSON.parse(JSON.stringify(schema))
        api.loadedUpdatedAt = typeof data.updatedAt === 'string' ? data.updatedAt : api.loadedUpdatedAt
        api.setStatus('saved')
      } catch (error) {
        api.setStatus('error', String(error?.message || error))
      }
    },
    dispose() {
      api.disposed = true
      api.container?.remove()
      api.removeSaveHook()
      api.restoreMonacoEnvironment()
      api.container = null
      api.app = null
      api.engine = null
      listeners.clear()
    },
  }
  return api
}

function Page(props) {
  const t = props.t
  const designer = props.designer
  const wide = useWide()
  const useSessions = props.useSessions
  const cwdFromSessions = typeof useSessions === 'function'
    ? useSessions(state => {
      const rows = Object.values(state.byId || {})
      const current = rows.find(row => ((row.retainedBy && row.retainedBy.mainView) || 0) > 0)
      return current && typeof current.cwd === 'string' ? current.cwd : ''
    })
    : ''
  const cwd = typeof props.cwd === 'string' ? props.cwd : cwdFromSessions
  const [reloadKey, setReloadKey] = React.useState(0)
  const [formId, setFormId] = React.useState('')
  const [designerStatus, setDesignerStatus] = React.useState(() => designer?.status ?? { kind: 'idle', message: '' })
  const [designerLanguage, setDesignerLanguage] = React.useState('zh-cn')
  const designerHostRef = React.useRef(null)
  const { state, error } = useFormilyState(reloadKey, formId, cwd)
  const active = state && state.active
  const onReload = () => setReloadKey(value => value + 1)
  React.useEffect(() => {
    if (!designer) return undefined
    const update = status => {
      setDesignerStatus(status)
      if (typeof designer.getLanguage === 'function') {
        const language = designer.getLanguage()
        if (typeof language === 'string' && language !== '') setDesignerLanguage(language)
      }
    }
    setDesignerStatus(designer.status)
    if (typeof designer.getLanguage === 'function') setDesignerLanguage(designer.getLanguage())
    return designer.subscribe(update)
  }, [designer])
  React.useEffect(() => {
    if (!active || !designer) return undefined
    const host = designerHostRef.current
    if (!host) return undefined
    designer.attach(host, active.schema, active.id, active.formProps ?? {}, cwd, 'DESIGNABLE', active.updatedAt, active.initialValues ?? {}, active.api ?? {})
    return () => designer.detach()
  }, [active?.id, cwd, designer])
  React.useEffect(() => {
    if (!active || !designer) return
    designer.sync(active.schema, active.id, active.formProps ?? {}, active.updatedAt, active.initialValues ?? {}, active.api ?? {})
  }, [active?.updatedAt, active?.id, cwd, designer])
  if (!active && state === null && error === '') {
    return (
      <div style={pageStyles}>
        <LoadingState t={t} />
      </div>
    )
  }
  if (!active) {
    return (
      <div style={pageStyles}>
        <EmptyState error={error} onReload={onReload} t={t} />
      </div>
    )
  }
  const statusColor = designerStatus.kind === 'error' || designerStatus.kind === 'load-error'
    ? 'var(--dsw-alias-state-error-primary)'
    : designerStatus.kind === 'stale'
      ? 'var(--dsw-alias-state-warn-primary)'
    : designerStatus.kind === 'saved'
      ? 'var(--dsw-alias-state-success-primary)'
      : 'var(--dsw-alias-label-tertiary)'
  const statusText = designerStatus.kind === 'saving'
    ? t('saving')
    : designerStatus.kind === 'saved'
      ? t('saved')
      : designerStatus.kind === 'stale'
        ? t('workspaceChanged')
      : designerStatus.kind === 'load-error'
        ? `${t('designerError')}${designerStatus.message ? `: ${designerStatus.message}` : ''}`
        : designerStatus.kind === 'error'
          ? `${t('saveFailed')}${designerStatus.message ? `: ${designerStatus.message}` : ''}`
          : ''
  return (
    <div style={pageStyles}>
      <header style={{ flex: 'none', padding: wide ? '12px 16px 8px' : '10px 10px 8px', borderBottom: '1px solid var(--dsw-alias-border-l1)' }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
          <h1 style={{ margin: 0, flex: 1, minWidth: 120, fontSize: 16, lineHeight: '22px', fontWeight: 500 }}>{active.name}</h1>
          {state.forms.length > 1 ? (
            <select
              value={active.id}
              onChange={event => setFormId(event.target.value)}
              title={t('form')}
              style={{ height: 26, borderRadius: 6, border: '1px solid var(--dsw-alias-border-l2)', background: 'var(--dsw-alias-bg-layer-2)', color: 'var(--dsw-alias-label-primary)', fontSize: 12 }}
            >
              {state.forms.map(form => (
                <option key={form.id} value={form.id}>{`${form.name} (${form.id})`}</option>
              ))}
            </select>
          ) : null}
          <span style={{ flex: 1 }} />
          <select
            value={designerLanguage}
            onChange={event => {
              const language = event.target.value
              setDesignerLanguage(language)
              if (designer) designer.setLanguage(language)
            }}
            title={t('designer')}
            style={{ height: 26, borderRadius: 6, border: '1px solid var(--dsw-alias-border-l2)', background: 'var(--dsw-alias-bg-layer-2)', color: 'var(--dsw-alias-label-primary)', fontSize: 12 }}
          >
            <option value="zh-cn">{t('languageZh')}</option>
            <option value="en-us">{t('languageEn')}</option>
          </select>
          <ToolbarButton label={t('saveDesigner')} onClick={() => { if (designer) void designer.saveCurrent() }} />
          <ToolbarButton label={t('publishDesigner')} onClick={() => { if (designer) void designer.saveCurrent() }} />
          <ToolbarButton label={t('reloadDesigner')} onClick={() => { if (designer) designer.reload(active.schema, active.id, active.formProps ?? {}, active.updatedAt, active.initialValues ?? {}, active.api ?? {}) }} />
        </div>
        {statusText !== '' ? <div style={{ marginTop: 6, fontSize: 11, lineHeight: '16px', color: statusColor }}>{statusText}</div> : null}
      </header>
      <div style={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
        <div ref={designerHostRef} style={{ width: '100%', height: '100%', minHeight: 0 }} />
      </div>
    </div>
  )
}

export const inject = ['slots']

export function apply(ctx) {
  const designer = createDesignerController()
  ctx.effect(() => () => designer.dispose(), 'formily-studio: designer')
  const locale = ctx.get('locale')
  let t = key => ZH[key] ?? EN[key] ?? key
  if (locale) {
    ctx.effect(() => locale.register(NS, 'en', EN), 'formily-studio: en dictionary')
    ctx.effect(() => locale.register(NS, 'zh', ZH), 'formily-studio: zh dictionary')
    t = locale.bind(NS)
  }
  let nativeDispose = null
  ctx.inject(['sidebarRightTabs'], rightCtx => {
    if (ctx.get('betterSidebar') !== undefined) return
    const disposeType = rightCtx.effect(() => rightCtx.sidebarRightTabs.register({
      id: TAB_ID,
      kind: TAB_KIND,
      title: () => t('panel'),
      guide: [{
        id: TAB_KIND,
        order: 40,
        title: () => t('panel'),
        description: () => t('subtitle'),
        icon: PanelIcon,
      }],
    }), 'formily-studio: right tab')
    const disposeBody = rightCtx.effect(() => rightCtx.slots.inject('sidebar.right.pane.tab', () => rightCtx.slots.register({
      name: 'sidebar.right.pane.tab',
      key: TAB_ID,
      locale: NS,
      inject: () => ({ designer }),
    }, Page)), 'formily-studio: right tab body')
    nativeDispose = () => {
      disposeType()
      disposeBody()
    }
    rightCtx.effect(() => () => {
      nativeDispose = null
    }, 'formily-studio: native fallback state')
  })
  ctx.inject(['betterSidebar'], betterCtx => {
    if (nativeDispose !== null) {
      nativeDispose()
      nativeDispose = null
    }
    betterCtx.effect(() => betterCtx.betterSidebar.registerTab({
      id: TAB_ID,
      title: () => t('panel'),
      description: () => t('subtitle'),
      icon: size => React.createElement(PanelIcon, { size }),
      order: 40,
      single: true,
      component: ({ scope }) => React.createElement(Page, { t, designer, cwd: scope?.cwd ?? '' }),
    }), 'formily-studio: better-sidebar tab')
  })
}
