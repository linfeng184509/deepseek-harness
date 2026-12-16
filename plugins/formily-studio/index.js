/**
 * Host half of the Formily studio bundle: the agent maintains Formily JSON
 * Schema forms with `formily_edit` / `formily_inspect`, the workspace receives
 * schema and React artifacts, and the read-only Web routes feed the Formily
 * preview panel.
 */

import path from 'node:path'
import { promises as fsp } from 'node:fs'
import { applyOps, isFormId, isPlainObject, validateModel } from './src/model.js'
import { formDirectory, formFiles, listForms, newForm, readArtifact, readForm, writeForm } from './src/files.js'
import { toReactCode } from './src/codegen.js'
import { toVueCode } from './src/vue-codegen.js'
import { fetchApiSummary } from './src/api.js'
import { addProjectForm, createProject, projectDirectory, projectStatus, registerProjectComponent, removeProjectComponent, removeProjectForm, runProjectCommand, syncProject } from './src/project.js'

export const name = 'formily-studio'

export const inject = ['tools']

const OPS = ['set-form', 'upsert-field', 'remove-field', 'set-schema', 'set-initial-values', 'set-form-props', 'set-form-effects', 'set-api-submit']

const DESIGNER_ROOT = path.resolve(import.meta.dirname, 'designer')

const GUIDANCE = `## Formily forms

**Use this plugin by default for forms in React/Vue frontend work.** When the user asks for a frontend app with forms (login, registration, settings, etc.), create the form with \`formily_edit\`, validate it, and integrate the generated schema/component instead of hand-writing the form fields. For a new frontend app, prefer \`formily_project\` to scaffold and integrate the forms, then customize the generated app.

Use \`formily_edit\` to create or update one Formily JSON Schema form and \`formily_inspect\` to read it back. Each form is exported to the workspace as \`formily/<id>.json\`, \`formily/<id>.schema.json\`, \`formily/<id>.tsx\`, and \`formily/<id>.vue\`; the user designs, previews, edits the schema, and saves changes in the **Formily forms** tab of the right sidebar.

### Model

- One form document is one form. Use an ASCII slug id such as \`user-registration\`; never merge unrelated forms into one document.
- The schema is a Formily JSON Schema object. The root must have \`type: "object"\` and \`properties\`. Each field records \`type\`, \`title\`, \`x-component\`, \`x-decorator\`, optional \`required\`, \`description\`, \`enum\`, \`format\`, \`x-component-props\`, \`x-validator\`, and \`default\`.
- Supported field types: string, number, boolean, array, object, void. Use void for layout containers such as Card, Space, FormGrid, FormLayout, FormTab, and FormCollapse.
- The **Formily forms** tab contains only the embedded element-formily-designer: drag-and-drop palette, canvas, outline tree, history, property settings, its own JSON Schema editor and preview view tools, and Element Plus components. The panel has no separate preview, Schema, React, or findings tabs. Its Save and Publish buttons write the edited schema and form props back to the workspace.
- The generated React file maps supported fields to \`@formily/antd\` components (InputNumber becomes NumberPicker); the generated Vue file maps them to \`@formily/element-plus\`/Element Plus. Advanced designer components are preserved in the schema and mapped to the available runtime components.
- Use Formily component names. The designer palette includes Input, Input.TextArea, Password, InputNumber, Rate, Slider, Select, TreeSelect, Cascader, Transfer, Radio, Radio.Group, Checkbox, Checkbox.Group, Switch, DatePicker, TimePicker, Upload, Text, Card, Space, FormGrid, FormLayout, FormTab, FormCollapse, ArrayCards, ArrayTable, and Form; \`upsert-field\` also accepts ArrayItems for the generated React code and custom component names registered in the frontend project. Unknown component names produce a preview warning. Layout components use type void and nested fields use dotted names. Use \`set-schema\` when a form needs subcomponents such as FormGrid.GridColumn, FormTab.TabPane, FormCollapse.Item, ArrayTable.Column, ArrayCards.Index/Addition/Remove, or ArrayItems.Item/Addition/Remove.
- Select, Radio.Group, and Checkbox.Group need \`enum\` options. Array fields rendered with Select use \`x-component-props.multiple\`. DatePicker and TimePicker render string fields.
- Use \`upsert-field\` with a dotted name such as \`user.name\` for nested objects. Use \`set-schema\` only for advanced Formily features the field operations do not cover.
- Formily schema features are preserved end to end. \`upsert-field\` accepts \`reactions\` (x-reactions: expression string, object, or array), \`items\` (array item schema), and \`extra\` (any Formily field schema keys, including x-visible, x-disabled, x-read-pretty, x-editable, x-content, x-display, x-pattern, x-decorator-props, x-index, x-effect). \`rules\` sets x-validator. The designer's property setters, ReactionsSetter, and JSON Schema editor support these fields, and the preview and generated React/Vue code keep them.
- Form initial values are stored separately from the schema, used by the designer preview and generated React/Vue code, and maintained with \`set-initial-values\`.
- Formily JS functions such as createEffect callbacks or custom validator/reaction functions are not JSON. Use expression strings in x-reactions/x-validator or add the functions in the generated React/Vue code.
- Use \`set-form-effects {code}\` to store JavaScript effects code for the generated React/Vue component. The code is inserted inside \`createForm({ effects(form) { ... } })\` with the Formily effect hooks available; the designer preview executes x-reactions expressions, while arbitrary JS effects run in the generated app.
- When the user provides a REST API website address, call \`formily_api {form, url}\` to fetch its OpenAPI/Swagger document. The tool stores the base URL and endpoint summary in the form and returns the endpoints; use \`search\` to narrow the list. Bind the correct endpoint to the interaction with \`upsert-field apiOptions\` for option loading or \`set-api-submit\` for form submission. Custom interactions can use \`extra\`/\`reactions\` expressions that call \`$api({...})\`; \`$api\` and \`$self\` are available in x-reactions expressions. The designer preview and generated React/Vue code provide \`$api\` with the stored base URL and headers.
- API-enabled generated form components import axios; install axios when using a standalone React/Vue artifact. Generated frontend projects include axios and route form API calls through \`src/services/http.ts\`.

### REST API integration

- Call \`formily_api {form, url}\` with the provided REST API website address. It accepts an OpenAPI/Swagger JSON or YAML document URL and Swagger UI HTML pages that expose a spec URL. It stores \`documentUrl\`, \`baseUrl\`, \`headers\`, and an endpoint summary; the returned list includes method, path, summary, parameters, request fields, and response fields.
- Choose an endpoint whose parameters and response fields match the interaction. For a Select/Radio/Checkbox/Cascader/TreeSelect, use \`upsert-field\` with \`apiOptions: {method?, path, params?, pathParams?, query?, queryFields?, headers?, body?, dataPath?, valueField?, labelField?}\`. \`params\` sets static path parameters; \`pathParams\` maps path parameter names to form field paths; \`queryFields\` maps query parameter names to form field paths and both dynamic maps re-run the request when those fields change. \`dataPath\` selects the response array; \`valueField\`/\`labelField\` map response items to options.
- For form submission, use \`set-api-submit {method?, path, headers?}\`. The generated React/Vue component submits form values to that endpoint.
- For custom API calls, write x-reactions expressions using \`$api({ method, path, query, params, headers, body })\` and \`$self.setDataSource(...)\`. The preview and generated code resolve relative paths against the stored base URL.
- Do not invent endpoints, parameters, or field names. Use the endpoint summary returned by \`formily_api\`; if the document is unavailable, ask the user for the OpenAPI/Swagger JSON or YAML URL.

### Operations

- \`set-form {name, description?}\`
- \`upsert-field {name, title?, type?, component?, required?, description?, enum?, format?, props?, rules?, pattern?, default?, reactions?, items?, extra?, apiOptions?}\`
- \`remove-field {name}\`
- \`set-schema {schema}\` (replaces the whole schema)
- \`set-initial-values {values}\`
- \`set-form-props {props}\` (form-level layout props such as labelCol, wrapperCol, layout)
- \`set-form-effects {code}\` (JavaScript effects code for the generated React/Vue component)
- \`set-api-submit {method?, path, headers?}\` (form submission endpoint)

### Workflow

1. Before creating a form, call \`formily_inspect\` without a form id to see existing forms. Update the matching one instead of duplicating it.
2. Ask for the form's purpose, fields, labels, required fields, option lists, and validation rules. Do not invent business rules or options.
3. Create the form with \`set-form\`, add fields with \`upsert-field\`, then call \`formily_inspect\` and fix \`error\` findings first.
4. Use the right-side Formily forms tab to drag components and edit properties; use the designer's own view tools for preview and JSON Schema. The generated files are React (\`@formily/antd\`) and Vue (\`@formily/element-plus\`) handoffs; the designer uses Element Plus components.
5. When the user changes a field, update the model immediately; do not keep a second description in chat.`

const PROJECT_GUIDANCE = `## Formily frontend projects

**Prefer this tool over hand-scaffolding when the user asks to create a React or Vue frontend project.** Scaffold with \`create\`, integrate the forms, then customize the generated app.

Use \`formily_project\` to create and manage a standalone Vite + TypeScript frontend project for the workspace forms. Choose \`framework: "react"\` (React 18 + antd 4 + @formily/antd + Zustand) or \`framework: "vue"\` (Vue 3 + Element Plus + @formily/vue + @formily/element-plus + Pinia). The generated project includes a layout, a sidebar menu, a route per form, a registry in \`src/forms/registry.ts\`, and a state store (\`src/store/app.ts\` for React, \`src/stores/app.ts\` for Vue). It also includes an axios-based shared HTTP client in \`src/services/http.ts\`, a WebSocket client in \`src/services/websocket.ts\`, and framework routing (react-router-dom or vue-router).

### Actions

- \`create {directory?, name?, includeForms?, framework?}\`: scaffold a Vite project (default directory \`formily-project\`, framework \`react\`) and integrate existing workspace forms unless \`includeForms\` is false.
- \`sync {directory?}\`: regenerate every workspace form in the project and rebuild the form registry. Use this after the model or the user edits a form.
- \`add-form {form, directory?}\`: integrate one form by id.
- \`remove-form {form, directory?}\`: remove one integrated form.
- \`install {directory?, packageManager?}\`: install dependencies with npm (default), pnpm, or yarn.
- \`build {directory?, packageManager?}\`: run the production build and report failures.
- \`status {directory?}\`: report integrated forms, workspace forms not yet integrated, custom components, dependency installation, build output, and scripts.
- \`register-component {name, module, exportName?}\`: add a third-party component to the project's \`src/components/index.ts\`. The generated forms spread this map into \`createSchemaField\`; use the registered name as \`x-component\` in a form schema. Set \`exportName: "default"\` for a default export. Register the root component name and use \`Root.Sub\` for subcomponents.
- \`remove-component {name}\`: remove a registered third-party component.

### Workflow

1. Create the project with \`formily_project {action: "create", framework: "react" | "vue"}\`; existing forms are integrated by default.
2. Call \`install\` to install dependencies.
3. Call \`build\` to verify the generated frontend; fix any TypeScript or build errors before reporting success.
4. After editing a form, call \`sync\` to update \`src/forms/<id>.tsx\` (React) or \`src/forms/<id>.vue\` (Vue) and the registry. Forms are regenerated from the current workspace model, so do not hand-edit the generated component unless the user asks for custom code.
5. The React project uses React 18, antd 4, @formily/antd 2.3.7, @formily/core 2.3.7, @formily/react 2.3.7, Zustand, axios, react-router-dom, Vite, and TypeScript. The Vue project uses Vue 3, Element Plus, @formily/vue 2.3.7, @formily/element-plus 1.1.0, Pinia, axios, vue-router, Vite, and TypeScript. Generated forms sync values by form id, record submission state in the store, and use the axios-based \`src/services/http.ts\` for API calls. Use \`src/services/websocket.ts\` with the React \`useWebSocket\` hook (\`src/hooks/useWebSocket.ts\`) or Vue composable (\`src/composables/useWebSocket.ts\`) for live connections. Run the dev server with the project's \`npm run dev\` command.
6. For a third-party component library, call \`register-component\` with the component name, module specifier, and export name, then use that component name in the form schema (via \`upsert-field\` or \`set-schema\`). The designer preview warns for components it cannot render, but the generated React/Vue project renders them through the custom component map.
7. The form panel remains the visual designer; use \`formily_project\` to manage the frontend application that hosts the forms.`

function sessionCwd(ctx, exec) {
  const workingDirectory = ctx.get('workingDirectory')
  const session = exec?.agent?.session
  if (workingDirectory !== undefined && session !== undefined) {
    try {
      const directory = workingDirectory.get(session)
      if (typeof directory === 'string' && directory.length > 0) return directory
    } catch (error) {
      void error
    }
  }
  return process.cwd()
}

function issueLines(issues, limit = 12) {
  const order = { error: 0, warning: 1, info: 2 }
  const sorted = [...issues].sort((a, b) => order[a.severity] - order[b.severity])
  const shown = sorted.slice(0, limit).map(issue => `- [${issue.severity}] ${issue.message}`)
  if (sorted.length > shown.length) shown.push(`- ... ${sorted.length - shown.length} more findings; run formily_inspect for the full list`)
  return shown.join('\n')
}

function fieldLines(schema) {
  const lines = []
  const visitItems = (field, fieldPath) => {
    const items = Array.isArray(field.items) ? field.items : field.items === undefined ? [] : [field.items]
    for (const item of items) {
      if (!isPlainObject(item)) continue
      if (isPlainObject(item.properties)) {
        visit(item, `${fieldPath}[]`)
      } else {
        const component = typeof item['x-component'] === 'string' ? item['x-component'] : '-'
        lines.push(`- ${fieldPath}[] [${String(item.type ?? '?')}/${component}] ${String(item.title ?? 'item')}`)
      }
    }
  }
  const visit = (node, prefix) => {
    if (!isPlainObject(node) || !isPlainObject(node.properties)) return
    for (const [key, field] of Object.entries(node.properties)) {
      if (!isPlainObject(field)) continue
      const fieldPath = prefix === '' ? key : `${prefix}.${key}`
      const component = typeof field['x-component'] === 'string' ? field['x-component'] : '-'
      lines.push(`- ${fieldPath} [${String(field.type ?? '?')}/${component}] ${String(field.title ?? key)}${field.required === true ? ' *' : ''}`)
      visit(field, fieldPath)
      visitItems(field, fieldPath)
    }
  }
  visit(schema, '')
  return lines
}

function summaryText(model, report) {
  return `${model.name} (${model.id}) | fields ${report.stats.fields} | components ${report.stats.components} | errors ${report.stats.errors} | warnings ${report.stats.warnings}`
}

function apiSummaryText(formId, api, search = '') {
  const lines = [
    `API for ${formId}${api.title ? ` | ${api.title}${api.version ? ` ${api.version}` : ''}` : ''}`,
  ]
  if (api.documentUrl) lines.push(`Document: ${api.documentUrl}`)
  lines.push(`Base URL: ${api.baseUrl || '(not set)'}`)
  if (isPlainObject(api.submit)) lines.push(`Submit: ${String(api.submit.method)} ${String(api.submit.path)}`)
  const endpoints = Array.isArray(api.endpoints) ? api.endpoints : []
  const needle = search.trim().toLowerCase()
  const filtered = needle === ''
    ? endpoints
    : endpoints.filter(endpoint => `${endpoint.method} ${endpoint.path} ${endpoint.summary ?? ''} ${endpoint.operationId ?? ''}`.toLowerCase().includes(needle))
  lines.push(`Endpoints (${filtered.length}${needle ? ` matching "${search}"` : ''}):`)
  if (filtered.length === 0) lines.push('- none')
  for (const endpoint of filtered.slice(0, 60)) {
    lines.push(`- ${endpoint.method} ${endpoint.path}${endpoint.operationId ? ` (${endpoint.operationId})` : ''}${endpoint.summary ? ` — ${endpoint.summary}` : ''}`)
    if (Array.isArray(endpoint.parameters) && endpoint.parameters.length > 0) {
      lines.push(`  parameters: ${endpoint.parameters.map(parameter => `${parameter.name}(${parameter.in}${parameter.required ? ', required' : ''}): ${parameter.type}`).join(', ')}`)
    }
    if (Array.isArray(endpoint.requestFields) && endpoint.requestFields.length > 0) {
      lines.push(`  request: ${endpoint.requestFields.map(field => `${field.name}:${field.type}${field.required ? '*' : ''}`).join(', ')}`)
    }
    if (Array.isArray(endpoint.responseFields) && endpoint.responseFields.length > 0) {
      lines.push(`  response: ${endpoint.responseFields.map(field => `${field.name}:${field.type}`).join(', ')}`)
    }
  }
  if (filtered.length > 60) lines.push(`- ... ${filtered.length - 60} more endpoints; call formily_api with search to narrow them`)
  if (api.truncated) lines.push('The stored endpoint list was truncated at 200 endpoints.')
  return lines.join('\n')
}

function truncateText(value, limit) {
  const text = String(value ?? '')
  return text.length > limit ? `${text.slice(0, limit)}\n... ${text.length - limit} more characters` : text
}

function jsonResponse(res, value, status = 200) {
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  })
  res.end(body)
}

function readJsonBody(req, limit = 4 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let settled = false
    const fail = error => {
      if (settled) return
      settled = true
      reject(error)
    }
    req.on('data', chunk => {
      if (settled) return
      size += chunk.length
      if (size > limit) {
        fail(new Error('request body is too large'))
        req.resume()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (settled) return
      settled = true
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch (error) {
        reject(new Error('request body must be JSON'))
      }
    })
    req.on('error', fail)
  })
}

function contentType(file) {
  switch (path.extname(file).toLowerCase()) {
    case '.js':
    case '.mjs':
      return 'text/javascript; charset=utf-8'
    case '.css':
      return 'text/css; charset=utf-8'
    case '.json':
      return 'application/json; charset=utf-8'
    case '.svg':
      return 'image/svg+xml'
    case '.ttf':
      return 'font/ttf'
    case '.woff2':
      return 'font/woff2'
    case '.png':
      return 'image/png'
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg'
    default:
      return 'application/octet-stream'
  }
}

function textResponse(res, value, contentType, filename) {
  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
    'Content-Disposition': `attachment; filename="${filename.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    'Content-Length': Buffer.byteLength(value),
  })
  res.end(value)
}

async function readState(store, dir, requestedId) {
  if (dir === undefined) return { forms: [], active: null, directory: '' }
  if (store.latest?.dir !== dir) store.latest = { dir, id: undefined }
  const models = await listForms(dir)
  if (models.length === 0) {
    store.latest = { dir, id: undefined }
    return { forms: [], active: null, directory: dir }
  }
  const known = id => models.some(item => item.id === id)
  const activeId = (requestedId !== undefined && known(requestedId) ? requestedId : undefined)
    ?? (store.latest?.id !== undefined && known(store.latest.id) ? store.latest.id : undefined)
    ?? models[0].id
  const model = models.find(item => item.id === activeId)
  if (model === undefined) {
    store.latest = { dir, id: undefined }
    return { forms: [], active: null, directory: dir }
  }
  store.latest = { dir, id: activeId }
  const report = validateModel(model)
  return {
    forms: models.map(item => {
      const itemReport = validateModel(item)
      return {
        id: item.id,
        name: item.name,
        updatedAt: item.updatedAt,
        fields: itemReport.stats.fields,
        errors: itemReport.stats.errors,
      }
    }),
    active: {
      ...model,
      issues: report.issues,
      stats: report.stats,
      valid: report.valid,
      code: toReactCode(model),
      files: formFiles(dir, model.id),
    },
    directory: dir,
  }
}

function registerStateRoute(webCtx, store, resolveDir) {
  return webCtx.effect(() => webCtx.webServer.register({
    kind: 'exact',
    path: '/formily-studio/state',
    auth: 'anonymous',
    handler: async (req, res) => {
      if (res.writableEnded) return
      try {
        const url = new URL(req.url ?? '/', 'http://localhost')
        const requestedId = url.searchParams.get('id') ?? undefined
        const requestedCwd = url.searchParams.get('cwd') ?? undefined
        const dir = requestedCwd !== undefined && requestedCwd !== ''
          ? resolveDir(requestedCwd)
          : (store.latest?.dir ?? resolveDir(undefined))
        jsonResponse(res, await readState(store, dir, requestedId))
      } catch (error) {
        const body = JSON.stringify({ error: error instanceof Error ? error.message : 'state unavailable' })
        res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
        res.end(body)
      }
    },
  }), 'formily-studio: state route')
}

function registerFileRoute(webCtx, store, resolveDir) {
  return webCtx.effect(() => webCtx.webServer.register({
    kind: 'exact',
    path: '/formily-studio/file',
    auth: 'anonymous',
    handler: async (req, res) => {
      const url = new URL(req.url ?? '/', 'http://localhost')
      const requestedCwd = url.searchParams.get('cwd') ?? undefined
      let dir
      try {
        dir = requestedCwd !== undefined && requestedCwd !== ''
          ? resolveDir(requestedCwd)
          : (store.latest?.dir ?? resolveDir(undefined))
      } catch (error) {
        void error
        res.writeHead(400).end()
        return
      }
      if (res.writableEnded || dir === undefined) {
        if (!res.writableEnded) res.writeHead(404).end()
        return
      }
      const id = url.searchParams.get('id') ?? store.latest?.id ?? ''
      const format = url.searchParams.get('format') ?? 'json'
      if (!isFormId(id)) {
        res.writeHead(400).end()
        return
      }
      const types = {
        json: ['application/json; charset=utf-8', `${id}.json`],
        schema: ['application/json; charset=utf-8', `${id}.schema.json`],
        tsx: ['text/plain; charset=utf-8', `${id}.tsx`],
        vue: ['text/plain; charset=utf-8', `${id}.vue`],
      }
      const entry = types[format]
      if (entry === undefined) {
        res.writeHead(400).end()
        return
      }
      try {
        textResponse(res, await readArtifact(dir, id, format), entry[0], entry[1])
      } catch (error) {
        void error
        res.writeHead(404).end()
      }
    },
  }), 'formily-studio: file route')
}

function registerDesignerAssetsRoute(webCtx) {
  return webCtx.effect(() => webCtx.webServer.register({
    kind: 'prefix',
    path: '/formily-studio/designer',
    auth: 'anonymous',
    handler: async (req, res) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        res.writeHead(405, { Allow: 'GET, HEAD' }).end()
        return
      }
      let relative
      try {
        const url = new URL(req.url ?? '/', 'http://localhost')
        relative = decodeURIComponent(url.pathname.slice('/formily-studio/designer/'.length))
      } catch (error) {
        void error
        res.writeHead(400).end()
        return
      }
      if (relative === '' || relative.includes('\0') || relative.includes('..')) {
        res.writeHead(400).end()
        return
      }
      const file = path.resolve(DESIGNER_ROOT, relative)
      if (!file.startsWith(DESIGNER_ROOT + path.sep)) {
        res.writeHead(400).end()
        return
      }
      try {
        const stat = await fsp.stat(file)
        if (!stat.isFile()) throw new Error('not a file')
        const body = await fsp.readFile(file)
        res.writeHead(200, {
          'Content-Type': contentType(file),
          'Content-Length': body.length,
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        })
        res.end(req.method === 'HEAD' ? undefined : body)
      } catch (error) {
        void error
        res.writeHead(404).end()
      }
    },
  }), 'formily-studio: designer assets')
}

function registerSaveRoute(webCtx, store, resolveDir) {
  return webCtx.effect(() => webCtx.webServer.register({
    kind: 'exact',
    path: '/formily-studio/save',
    handler: async (req, res) => {
      if (req.method !== 'POST') {
        res.writeHead(405, { Allow: 'POST' }).end()
        return
      }
      let body
      try {
        body = await readJsonBody(req)
      } catch (error) {
        jsonResponse(res, { error: error instanceof Error ? error.message : 'invalid request body' }, 400)
        return
      }
      const id = typeof body?.id === 'string' ? body.id.trim() : ''
      if (!isFormId(id)) {
        jsonResponse(res, { error: 'id must be an ASCII slug' }, 400)
        return
      }
      if (!isPlainObject(body.schema) || body.schema.type !== 'object' || !isPlainObject(body.schema.properties)) {
        jsonResponse(res, { error: 'schema must be an object with type "object" and a properties object' }, 400)
        return
      }
      if (body.formProps !== undefined && !isPlainObject(body.formProps)) {
        jsonResponse(res, { error: 'formProps must be an object' }, 400)
        return
      }
      if (body.initialValues !== undefined && !isPlainObject(body.initialValues)) {
        jsonResponse(res, { error: 'initialValues must be an object' }, 400)
        return
      }
      if (body.effects !== undefined && typeof body.effects !== 'string') {
        jsonResponse(res, { error: 'effects must be a string' }, 400)
        return
      }
      try {
        const requestedCwd = new URL(req.url ?? '/', 'http://localhost').searchParams.get('cwd') ?? undefined
        const dir = requestedCwd !== undefined && requestedCwd !== ''
          ? resolveDir(requestedCwd)
          : (store.latest?.dir ?? resolveDir(undefined))
        if (dir === undefined) {
          jsonResponse(res, { error: 'no workspace directory is available' }, 404)
          return
        }
        const existing = await readForm(dir, id)
        if (existing === undefined) {
          jsonResponse(res, { error: `form ${id} does not exist` }, 404)
          return
        }
        const next = {
          ...existing,
          schema: JSON.parse(JSON.stringify(body.schema)),
          formProps: body.formProps === undefined ? (existing.formProps ?? {}) : JSON.parse(JSON.stringify(body.formProps)),
          initialValues: body.initialValues === undefined
            ? (existing.initialValues ?? {})
            : JSON.parse(JSON.stringify(body.initialValues)),
          effects: body.effects === undefined ? (existing.effects ?? '') : body.effects,
          updatedAt: new Date().toISOString(),
        }
        const report = validateModel(next)
        const files = await writeForm(dir, next)
        store.latest = { dir, id }
        jsonResponse(res, {
          ok: true,
          id,
          valid: report.valid,
          issues: report.issues,
          stats: report.stats,
          files,
          updatedAt: next.updatedAt,
        })
      } catch (error) {
        jsonResponse(res, { error: error instanceof Error ? error.message : 'save failed' }, 500)
      }
    },
  }), 'formily-studio: save route')
}

async function editForm(ctx, cwd, settings, formId, ops, store) {
  const dir = formDirectory(cwd, settings.directory)
  const existing = await readForm(dir, formId)
  const model = existing ?? newForm(formId)
  const next = applyOps(model, ops)
  const report = validateModel(next)
  const files = await writeForm(dir, next)
  store.latest = { dir, id: formId }
  return {
    form: formId,
    name: next.name,
    valid: report.valid,
    stats: report.stats,
    issues: report.issues,
    files,
  }
}

/**
 * Mount the Formily tools and, when the deployment serves a Web GUI, the
 * read-only state and download routes the panel uses.
 * @param ctx - host plugin context.
 * @param config - `{ directory?: string, baseUrl?: string }`. `directory` is relative to the Session working directory; `baseUrl` is an http(s) URL or a path starting with `/` used as the API fallback and project default.
 */
export function apply(ctx, config) {
  const settings = { directory: typeof config?.directory === 'string' && config.directory.trim() !== '' ? config.directory.trim() : 'formily' }
  const baseUrl = typeof config?.baseUrl === 'string' && config.baseUrl.trim() !== '' ? config.baseUrl.trim() : ''
  if (baseUrl !== '' && !/^https?:\/\//.test(baseUrl) && !baseUrl.startsWith('/')) {
    throw new Error('formily-studio config.baseUrl must be an http(s) URL or a path starting with /')
  }
  settings.baseUrl = baseUrl
  if (settings.directory.includes('..') || settings.directory.startsWith('/') || /^[A-Za-z]:/.test(settings.directory)) {
    throw new Error(`formily-studio config.directory must be a relative directory inside the workspace: ${settings.directory}`)
  }
  const store = { latest: undefined }
  // Resolve lazily: the working-directory and workspace services may activate after this plugin.
  const resolveDir = requestedCwd => {
    const workingDirectory = ctx.get('workingDirectory')
    const defaultDirectory = workingDirectory === undefined ? undefined : path.resolve(workingDirectory.defaultDirectory)
    if (requestedCwd === undefined || requestedCwd === '') {
      return defaultDirectory === undefined ? undefined : formDirectory(defaultDirectory, settings.directory)
    }
    const requested = path.resolve(requestedCwd)
    if (defaultDirectory !== undefined && requested === defaultDirectory) {
      return formDirectory(requested, settings.directory)
    }
    const registry = ctx.get('workspaceRegistry')
    let registered = false
    if (registry !== undefined) {
      try {
        registered = registry.list().some(workspace => typeof workspace.path === 'string' && path.resolve(workspace.path) === requested)
      } catch (error) {
        void error
      }
    }
    if (!registered) throw new Error(`cwd is not a registered workspace: ${requestedCwd}`)
    return formDirectory(requested, settings.directory)
  }
  ctx.effect(() => () => {
    store.latest = undefined
  }, 'formily-studio: store')

  const editTool = {
    name: 'formily_edit',
    description: [
      'Create or update one Formily JSON Schema form that is exported as a schema, React component, and Vue component. Use this by default for form UI in frontend work.',
      'Pass `form` (ASCII slug) plus `ops`. Supported ops:',
      'set-form {name, description?};',
      'upsert-field {name, title?, type?, component?, required?, description?, enum?, format?, props?, rules?, pattern?, default?, reactions?, items?, extra?, apiOptions?}; component names match the designer palette; layout containers use type void and nested fields use dotted names; reactions sets x-reactions, items sets the array item schema, extra merges any Formily field schema keys, and apiOptions loads field options from a REST endpoint;',
      'remove-field {name};',
      'set-schema {schema};',
      'set-initial-values {values};',
      'set-form-props {props};',
      'set-form-effects {code};',
      'set-api-submit {method?, path, headers?}.',
      'Existing fields are preserved when omitted. Dotted names create nested objects. The call returns findings and the written files.',
    ].join(' '),
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['form', 'ops'],
      properties: {
        form: { type: 'string', description: 'Form id, e.g. user-registration.' },
        ops: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'object',
            additionalProperties: true,
            required: ['op'],
            properties: { op: { type: 'string', enum: OPS } },
          },
          description: 'Operations applied in order.',
        },
      },
    },
    output: {
      schema: {
        type: 'object',
        properties: {
          form: { type: 'string' },
          name: { type: 'string' },
          valid: { type: 'boolean' },
          stats: { type: 'object', additionalProperties: true },
          issues: { type: 'array', items: { type: 'object', additionalProperties: true } },
          files: { type: 'object', additionalProperties: true },
        },
      },
      render: (args, value) => {
        const report = value
        const lines = [`${report.name ?? report.form} | ${report.valid ? 'valid' : 'needs fixes'} | fields ${report.stats?.fields ?? 0} | errors ${report.stats?.errors ?? 0} | warnings ${report.stats?.warnings ?? 0}`]
        lines.push(`Files: ${Object.values(report.files ?? {}).join(' | ')}`)
        if ((report.issues ?? []).length > 0) lines.push('Findings:', issueLines(report.issues, 12))
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    presentCall: args => ({ card: 'generic', title: `Formily | ${String(args?.form ?? 'form')}`, kind: 'edit' }),
    guidance: { section: 'formily-forms', order: 'TOOLS_SDK', text: GUIDANCE },
    async execute(args, exec) {
      const formId = String(args?.form ?? '').trim()
      if (!isFormId(formId)) throw new Error('form must be an ASCII slug matching [A-Za-z0-9][A-Za-z0-9_-]{0,63}')
      try {
        return await editForm(ctx, sessionCwd(ctx, exec), settings, formId, args.ops, store)
      } catch (error) {
        throw new Error(error instanceof Error ? error.message : String(error))
      }
    },
  }

  const inspectTool = {
    name: 'formily_inspect',
    description: [
      'Read one Formily form: a summary with fields and findings, the schema, the generated React or Vue code, the raw model, or the stored API configuration.',
      'Without `form`, lists the forms in the workspace `formily/` directory.',
    ].join(' '),
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        form: { type: 'string', description: 'Form id; omit to list forms.' },
        detail: { type: 'string', enum: ['summary', 'schema', 'code', 'vue', 'model', 'api'], description: 'summary (default), schema, React code, Vue code, model, or api.' },
      },
    },
    output: {
      schema: { type: 'object', properties: { text: { type: 'string' } } },
      render: (args, value) => [{ type: 'text', text: value.text ?? '' }],
    },
    presentCall: args => ({ card: 'generic', title: `Formily inspect${args?.form ? ` | ${String(args.form)}` : ''}`, kind: 'read' }),
    async execute(args, exec) {
      const cwd = sessionCwd(ctx, exec)
      const dir = formDirectory(cwd, settings.directory)
      const formId = typeof args?.form === 'string' ? args.form.trim() : ''
      if (formId === '') {
        const forms = await listForms(dir)
        const text = forms.length === 0
          ? `No Formily forms in ${dir}. Start one with formily_edit.`
          : [`Formily forms in ${dir}:`, ...forms.map(item => {
            const report = validateModel(item)
            return `- ${item.id}: ${item.name} (${report.stats.fields} fields, ${report.stats.errors} errors, updated ${String(item.updatedAt ?? '')})`
          })].join('\n')
        return { text }
      }
      if (!isFormId(formId)) throw new Error('form must be an ASCII slug')
      const model = await readForm(dir, formId)
      if (model === undefined) throw new Error(`form ${formId} does not exist in ${dir}; create it with formily_edit`)
      if (args?.detail === 'model') return { text: JSON.stringify(model, null, 2) }
      if (args?.detail === 'schema') return { text: JSON.stringify(model.schema, null, 2) }
      if (args?.detail === 'code') return { text: toReactCode(model) }
      if (args?.detail === 'vue') return { text: toVueCode(model) }
      if (args?.detail === 'api') return { text: JSON.stringify(isPlainObject(model.api) ? model.api : {}, null, 2) }
      const report = validateModel(model)
      const lines = [summaryText(model, report), `Files: ${Object.values(formFiles(dir, formId)).join(' | ')}`]
      if (model.description) lines.push(`Description: ${model.description}`)
      if (isPlainObject(model.formProps) && Object.keys(model.formProps).length > 0) {
        lines.push(`Form props: ${JSON.stringify(model.formProps)}`)
      }
      if (isPlainObject(model.api) && (model.api.baseUrl || Array.isArray(model.api.endpoints) || model.api.submit)) {
        const endpointCount = Array.isArray(model.api.endpoints) ? model.api.endpoints.length : 0
        lines.push(`API: ${String(model.api.baseUrl ?? '(no base URL)')} | ${endpointCount} endpoints${isPlainObject(model.api.submit) ? ` | submit ${String(model.api.submit.method)} ${String(model.api.submit.path)}` : ''}`)
      }
      lines.push('')
      lines.push('Fields:')
      const fields = fieldLines(model.schema)
      lines.push(fields.length > 0 ? fields.join('\n') : '- none')
      lines.push('')
      lines.push('Findings:')
      lines.push(issueLines(report.issues, 20))
      return { text: lines.join('\n') }
    },
  }

  const apiTool = {
    name: 'formily_api',
    description: [
      'Fetch an OpenAPI/Swagger REST API document for a form from a URL, store its base URL and endpoint summary, and return the endpoints.',
      'Call with only `form` to read the stored API; use `search` to filter endpoints.',
      'Supports JSON/YAML documents and Swagger UI HTML pages with a discoverable spec URL.',
      'Bind endpoints to form interactions with `formily_edit` upsert-field `apiOptions` or `set-api-submit`.',
    ].join(' '),
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['form'],
      properties: {
        form: { type: 'string', description: 'Form id.' },
        url: { type: 'string', description: 'OpenAPI/Swagger JSON or YAML URL, or a Swagger UI page; omit to read the stored API.' },
        baseUrl: { type: 'string', description: 'Optional runtime API base URL override.' },
        headers: { type: 'object', additionalProperties: { type: 'string' }, description: 'Optional headers for fetching the document and for runtime API calls.' },
        search: { type: 'string', description: 'Case-insensitive filter for returned endpoints.' },
      },
    },
    output: {
      schema: { type: 'object', properties: { text: { type: 'string' } } },
      render: (args, value) => [{ type: 'text', text: value.text ?? '' }],
    },
    presentCall: args => ({ card: 'generic', title: `Formily API | ${String(args?.form ?? 'form')}`, kind: args?.url ? 'edit' : 'read' }),
    async execute(args, exec) {
      const formId = String(args?.form ?? '').trim()
      if (!isFormId(formId)) throw new Error('form must be an ASCII slug matching [A-Za-z0-9][A-Za-z0-9_-]{0,63}')
      const cwd = sessionCwd(ctx, exec)
      const dir = formDirectory(cwd, settings.directory)
      const model = await readForm(dir, formId)
      if (model === undefined) throw new Error(`form ${formId} does not exist in ${dir}; create it with formily_edit`)
      const search = typeof args?.search === 'string' ? args.search : ''
      const url = typeof args?.url === 'string' ? args.url.trim() : ''
      if (url === '') {
        const api = isPlainObject(model.api) ? model.api : {}
        if (Object.keys(api).length === 0) return { text: `No API source is stored for ${formId}. Call formily_api with a URL.` }
        return { text: apiSummaryText(formId, api, search) }
      }
      if (args?.headers !== undefined && !isPlainObject(args.headers)) throw new Error('headers must be an object')
      if (args?.baseUrl !== undefined && typeof args.baseUrl !== 'string') throw new Error('baseUrl must be a string')
      try {
        const summary = await fetchApiSummary(url, { baseUrl: args?.baseUrl, fallbackBaseUrl: settings.baseUrl, headers: args?.headers })
        const next = {
          ...model,
          api: { ...(isPlainObject(model.api) ? model.api : {}), ...summary.api },
          updatedAt: new Date().toISOString(),
        }
        validateModel(next)
        const files = await writeForm(dir, next)
        store.latest = { dir, id: formId }
        return { text: `${apiSummaryText(formId, next.api, search)}\nFiles: ${Object.values(files).join(' | ')}` }
      } catch (error) {
        throw new Error(error instanceof Error ? error.message : String(error))
      }
    },
  }

  const projectTool = {
    name: 'formily_project',
    description: [
      'Create and manage a standalone Vite + TypeScript Formily frontend project for the workspace forms, using React or Vue. Prefer this tool over hand-scaffolding when the user asks to build a React or Vue frontend.',
      'React projects include Zustand; Vue projects include Pinia. Generated forms sync values and submission state with the store.',
      'Actions: create, sync, add-form, remove-form, register-component, remove-component, install, build, status.',
      'create scaffolds the project (framework react or vue) and integrates existing forms; sync regenerates every workspace form and the registry; register-component adds a third-party component to the generated custom component map; install/build run npm, pnpm, or yarn; status reports integrated forms, dependencies, custom components, and build output.',
    ].join(' '),
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['action'],
      properties: {
        action: { type: 'string', enum: ['create', 'sync', 'add-form', 'remove-form', 'register-component', 'remove-component', 'install', 'build', 'status'] },
        directory: { type: 'string', description: 'Project directory relative to the workspace; default formily-project.' },
        name: { type: 'string', description: 'For create: package name; for register-component/remove-component: component name.' },
        form: { type: 'string', description: 'Form id for add-form or remove-form.' },
        includeForms: { type: 'boolean', description: 'For create: integrate existing workspace forms (default true).' },
        framework: { type: 'string', enum: ['react', 'vue'], description: 'For create: frontend framework; default react.' },
        module: { type: 'string', description: 'For register-component: package or module specifier, e.g. my-ui or @scope/ui.' },
        exportName: { type: 'string', description: 'For register-component: named export; default the component name. Use "default" for a default export.' },
        packageManager: { type: 'string', enum: ['npm', 'pnpm', 'yarn'], description: 'For install or build; default npm.' },
      },
    },
    output: {
      schema: { type: 'object', properties: { text: { type: 'string' } } },
      render: (args, value) => [{ type: 'text', text: value.text ?? '' }],
    },
    presentCall: args => ({ card: 'generic', title: `Formily project | ${String(args?.action ?? 'status')}`, kind: args?.action === 'status' ? 'read' : 'edit' }),
    guidance: { section: 'formily-projects', order: 'TOOLS_SDK', text: PROJECT_GUIDANCE },
    async execute(args, exec) {
      const action = String(args?.action ?? '').trim()
      if (!['create', 'sync', 'add-form', 'remove-form', 'register-component', 'remove-component', 'install', 'build', 'status'].includes(action)) {
        throw new Error('action must be create, sync, add-form, remove-form, register-component, remove-component, install, build, or status')
      }
      const cwd = sessionCwd(ctx, exec)
      const projectDir = projectDirectory(cwd, args?.directory)
      const formDir = formDirectory(cwd, settings.directory)
      if (action === 'create') {
        const result = await createProject(cwd, {
          directory: args?.directory,
          name: args?.name,
          includeForms: args?.includeForms,
          framework: args?.framework,
          baseUrl: settings.baseUrl,
          formDir,
        })
        return {
          text: [
            `Created Formily ${result.framework} frontend project at ${result.directory} (${result.name}).`,
            `Integrated forms: ${result.integrated.length === 0 ? 'none' : result.integrated.join(', ')}`,
            'Next: formily_project {action: "install"} then {action: "build"}.',
          ].join('\n'),
        }
      }
      const status = await projectStatus(projectDir, formDir)
      if (action === 'status') return { text: status.text }
      if (!status.exists) throw new Error(status.text)
      if (action === 'sync') {
        const result = await syncProject(projectDir, formDir)
        return {
          text: [
            `Regenerated ${result.selected.length} workspace form(s): ${result.selected.length === 0 ? 'none' : result.selected.join(', ')}`,
            `Registry contains ${result.registered.length} form(s).`,
          ].join('\n'),
        }
      }
      if (action === 'add-form' || action === 'remove-form') {
        const formId = String(args?.form ?? '').trim()
        if (!isFormId(formId)) throw new Error('form must be an ASCII slug matching [A-Za-z0-9][A-Za-z0-9_-]{0,63}')
        const result = action === 'add-form'
          ? await addProjectForm(projectDir, formDir, formId)
          : await removeProjectForm(projectDir, formDir, formId)
        return {
          text: `${action === 'add-form' ? 'Integrated' : 'Removed'} ${result.form}; registry contains ${result.registered.length} form(s).`,
        }
      }
      if (action === 'register-component' || action === 'remove-component') {
        const componentName = String(args?.name ?? '').trim()
        if (componentName === '') throw new Error('name is required for register-component or remove-component')
        const result = action === 'register-component'
          ? await registerProjectComponent(projectDir, { name: componentName, module: args?.module, exportName: args?.exportName })
          : await removeProjectComponent(projectDir, componentName)
        return {
          text: `${action === 'register-component' ? 'Registered' : 'Removed'} component ${result.name}; custom component map contains ${result.count} component(s).`,
        }
      }
      const commandResult = await runProjectCommand(projectDir, args?.packageManager ?? 'npm', action)
      const output = [
        `${action === 'install' ? 'Install' : 'Build'} ${commandResult.ok ? 'succeeded' : 'failed'} in ${projectDir}.`,
        commandResult.message ? truncateText(commandResult.message, 4000) : '',
        commandResult.stdout ? truncateText(commandResult.stdout, 4000) : '',
        commandResult.stderr ? truncateText(commandResult.stderr, 4000) : '',
      ].filter(Boolean).join('\n')
      return { text: output }
    },
  }

  const disposeEdit = ctx.tools.register(editTool)
  const disposeInspect = ctx.tools.register(inspectTool)
  const disposeApi = ctx.tools.register(apiTool)
  const disposeProject = ctx.tools.register(projectTool)
  ctx.effect(() => () => {
    disposeEdit()
    disposeInspect()
    disposeApi()
    disposeProject()
  }, 'formily-studio: tools')

  ctx.inject(['webServer'], webCtx => {
    registerStateRoute(webCtx, store, resolveDir)
    registerFileRoute(webCtx, store, resolveDir)
    registerDesignerAssetsRoute(webCtx)
    registerSaveRoute(webCtx, store, resolveDir)
  })
}
