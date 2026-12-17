/**
 * Host half of the BPMN studio bundle: a process-requirement model the agent
 * maintains through `bpmn_edit` / `bpmn_inspect`, exported as BPMN 2.0 XML, JSON,
 * Markdown, and Word requirement documents inside the Session working directory, plus the
 * read-only Web route the BPMN panel renders from.
 */

import { processDir, readProcess, writeArtifacts, listProcesses } from './src/files.js'
import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { computeLayout } from './src/layout.js'
import { toBpmnXml } from './src/bpmn.js'
import { toRequirementMarkdown } from './src/markdown.js'
import { toWordDocument } from './src/docx.js'
import { toDataDictionaryCsv, toErSvg } from './src/er.js'
import { editModel, normalizeModel } from './src/model.js'
import { evaluate } from './src/validate.js'

export const name = 'bpmn-studio'

export const inject = ['tools']

const OPS = [
  'set-process', 'upsert-role', 'upsert-department', 'upsert-position', 'upsert-platform',
  'upsert-form', 'upsert-form-field', 'upsert-node', 'upsert-document', 'upsert-document-field',
  'upsert-flow', 'upsert-group', 'upsert-entity', 'upsert-entity-field', 'upsert-relation', 'remove',
]

const GUIDANCE = `## BPMN requirement modeling

Use \`bpmn_edit\` to create or update one business process model and \`bpmn_inspect\` to read it back. The model is exported to the workspace after every edit as \`BPMN 2.0 XML\` (\`<id>.bpmn\`), source JSON, a requirement document (\`<id>.md\`), a Word document (\`<id>.docx\`), an ER diagram (\`<id>-er.svg\`), and a data dictionary (\`<id>-data-dictionary.csv\`) in the \`bpmn/\` directory. The user sees the diagram, ER model, data dictionary, open gaps, and downloads in the **BPMN** panel of the left sidebar.

### One scenario, one diagram

One process document is one business scenario: one trigger, one end state, one readable end-to-end diagram. Never merge independent businesses into one process. When the user describes several scenarios, give each its own process id and its own diagram, for example order-fulfillment-online, order-return, stock-replenishment. Main-path and exception variants of the same business stay in that scenario; a different business object or a different trigger starts a new process.

Before creating a process, call \`bpmn_inspect\` without a process id to see the existing scenarios; update the matching one instead of duplicating it. When one scenario hands work to another, end at an end event that names the target scenario and mention its process id in the description instead of drawing both flows in one diagram. Shared roles, departments, positions, platforms, and forms are defined again inside each scenario that uses them.

### Domain model

A business scenario is one process document in which several department positions (部门职位), each carrying a role (角色), collaborate across platforms (平台) to complete one business outcome.

- roles: what a participant is responsible for, for example order entry, review, approval, or invoicing.
- departments: organizational units such as sales, warehouse, finance, or a customer/supplier group.
- positions: one seat inside a department that carries exactly one role, for example Sales / Sales Clerk carrying order entry.
- platforms: where the work happens. Platform kinds are third-party (existing third-party system), internal-system (internal system), offline (线下), pc-browser (PC 浏览器), mobile (手机移动端), pda (工业 PDA), phone, kiosk, wechat, api, and other. System platforms record an integration method.
- node: one step. A task or subprocess names its platform and, for a human platform, its position; it also records its form, business rules, and the documents it produces. Every node, including start/end events and gateways, must belong to a department position or a system platform; events and gateways inherit the owner of the step they belong to.

### Interview protocol

1. Establish scope first: business goal, trigger, start/end events, and which departments, positions, roles, and platforms take part. Ask at most three focused questions per turn.
2. Define roles, departments, positions, and platforms before or alongside the nodes that use them. Each position names one department and one role. Register the third-party systems, offline work, PC browser, mobile app, and industrial PDA as platforms of the matching kind.
3. Walk the happy path first as a chain of nodes and flows. Only then add branches.
4. For every task or subprocess collect: platform, position (for human platforms), form, a one-line description, node-specific business rules, the documents it produces, and any time limit. System platforms are system automation; offline platforms are offline work; pc-browser, mobile, and pda are interactive channels.
5. Node business rules (the \`rules\` array) are mandatory detail, not optional prose: validation, permission, approval, calculation, SLA, notification, exception handling, data sync, assignment. State the condition, the action, and the exception path.
6. Node documents (the \`documents\` array) record the paperwork a step produces or signs: management documents (application, approval, notice), operation documents (work order, picking list, inspection sheet, receipt, shipping note), and financial documents (invoice, payment voucher, statement, expense claim). Record when each is produced, its numbering rule, and the fields printed on it (label, type, required, source, validation), for example invoice number, amount, tax rate, date, and signer.
7. Close the loop: every branch reaches an end; add timeout, rejection, rework, cancellation, and offline fallback paths; a decision gateway always has readable conditions and one default branch.
8. After a batch of edits call \`bpmn_inspect\`; fix \`error\` findings first, then raise remaining \`warning\`/\`info\` findings to the user as open questions. Do not paste the whole JSON model into chat; summarize and ask.
9. When the user switches to another business scenario, create or open that scenario by its own process id; do not append it to the current diagram.

### ER model and data dictionary

After the forms and documents are modeled, analyze the business objects and generate an ER model with \`bpmn_edit\`; the data dictionary is derived from the entity fields. Do not leave the ER model empty when the scenario has business data.

- \`upsert-entity {id?, name, tableName?, description?, source?, fields?:[{id?, name, label, type, length?, required?, primaryKey?, foreignKey?, defaultValue?, description?}]}\`
- \`upsert-entity-field {entity, field:{id?, name, label, type, ...}}\`
- \`upsert-relation {id?, from, to, type, fromField?, toField?, description?}\`
- Field types: string, text, integer, decimal, number, boolean, date, datetime, enum, reference, file, json, other.
- Relation types: 1:1, 1:N, N:1, N:M.
- Derive entities from the forms, documents, and business objects; do not invent unrelated tables. Use stable ASCII table and field names, Chinese labels, and a description for every field. Mark primary keys and foreign keys, and connect every entity with a relationship. Use \`fromField\` and \`toField\` as field ids when a relationship depends on specific fields.

### Vocabulary

- Node kinds: start, task, decision, parallel, timer, message, subprocess, end.
- Platform kinds: third-party, internal-system, offline, pc-browser, mobile, pda, phone, kiosk, wechat, api, other.
- Integration methods: api, webhook, db, rpa, file, manual, message, other.
- Role kinds: internal, external, customer, supplier, system, device, other.
- Rule kinds: validation, permission, approval, calculation, sla, notification, exception, data-sync, assignment, other.
- Document categories: management, operation, financial, other.
- Form field types: string, text, number, date, datetime, boolean, enum, file, image, signature, reference, table, other.
- Field sources: user, system, api, device. Automation: manual, semi-auto, auto, rpa, batch.

### Rules

- Ids are ASCII slugs (\`[A-Za-z0-9_-]\`); omit an id to receive a generated one. \`upsert-*\` merges the fields you pass and keeps the rest.
- Every task or subprocess needs a \`platform\`. Human platforms (offline, pc-browser, mobile, pda, phone, kiosk, wechat) need a \`position\`; system platforms (third-party, internal-system, api) need no position.
- Every node, including start/end events and gateways, needs a lane owner: give it a \`position\` for human work or a system \`platform\` for system work. Do not leave events or gateways unassigned.
- A position belongs to one \`department\` and one \`role\`; register all three before the nodes that use them.
- Record each node's paperwork in \`documents\` with a category and the moment it is produced; ask who issues, signs, and archives a financial document instead of inventing it.
- Give every document its printed fields with a type and required flag; document fields use the same field types and sources as forms.
- Every decision gateway needs at least two outgoing flows; give each condition and mark exactly one \`isDefault: true\`.
- Use \`upsert-group\` for phases, subprocesses, loops, and exception regions.
- Give every entity at least one primary key, fields with data types and descriptions, and relationships that match the business cardinality.
- When the user changes a requirement, update the model immediately; do not keep a second description in chat.`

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

function issueLines(report, limit = 10) {
  const order = { error: 0, warning: 1, info: 2 }
  const sorted = [...report.issues].sort((a, b) => order[a.severity] - order[b.severity])
  const shown = sorted.slice(0, limit).map(issue => `- [${issue.severity}] ${issue.message}`)
  if (sorted.length > shown.length) shown.push(`- ... ${sorted.length - shown.length} more findings; run bpmn_inspect for the full list`)
  return shown.join('\n')
}

function summaryText(model, report) {
  const status = report.closed ? 'closed loop' : 'not closed yet'
  return `${model.name} (${model.id}) | coverage ${report.coverage}% | ${status} | nodes ${report.stats.nodes} | flows ${report.stats.flows} | documents ${report.stats.documents} | document-fields ${report.stats.documentFields} | entities ${report.stats.entities} | relations ${report.stats.relations} | errors ${report.stats.errors} | warnings ${report.stats.warnings}`
}

function describeNode(model, node) {
  const lines = []
  lines.push(`Node ${node.id}: ${node.name}`)
  lines.push(`  kind: ${node.kind}`)
  const platform = (model.platforms ?? []).find(entry => entry.id === node.platform)
  const position = (model.positions ?? []).find(entry => entry.id === node.position)
  const department = position === undefined ? undefined : (model.departments ?? []).find(entry => entry.id === position.department)
  const role = position === undefined ? undefined : (model.roles ?? []).find(entry => entry.id === position.role)
  const form = (model.forms ?? []).find(entry => entry.id === node.form)
  if (platform) lines.push(`  platform: ${platform.name} (${platform.kind}${platform.integration ? `, ${platform.integration}` : ''})`)
  if (department) lines.push(`  department: ${department.name}`)
  if (position) lines.push(`  position: ${position.name}`)
  if (role) lines.push(`  role: ${role.name} (${role.kind})`)
  if (form) lines.push(`  form: ${form.name} (${(form.fields ?? []).length} fields)`)
  if (node.sla) lines.push(`  sla: ${node.sla}`)
  if (node.description) lines.push(`  description: ${node.description}`)
  for (const rule of node.rules ?? []) lines.push(`  rule [${rule.kind}] ${rule.name}: ${rule.condition ? `when ${rule.condition}, ` : ''}${rule.action}${rule.exception ? ` (exception: ${rule.exception})` : ''}`)
  for (const document of node.documents ?? []) {
    lines.push(`  document ${document.id ?? '-'} [${document.category}] ${document.name}${document.timing ? ` (${document.timing})` : ''}${document.code ? ` code=${document.code}` : ''}`)
    const fields = (document.fields ?? []).map(field => `${field.label}(${field.id ?? '-'}):${field.type}${field.required ? '*' : ''}`).join(', ')
    if (fields !== '') lines.push(`    fields: ${fields}`)
  }
  const outgoing = (model.flows ?? []).filter(flow => flow.from === node.id)
  for (const flow of outgoing) lines.push(`  -> ${flow.to}${flow.isDefault ? ' (default)' : flow.condition ? ` when ${flow.condition}` : ''}`)
  return lines.join('\n')
}

function toolFailure(message) {
  return new Error(message)
}

/**
 * Apply, validate, export, and remember one process document.
 * @param ctx - host context.
 * @param cwd - Session working directory.
 * @param config - plugin configuration.
 * @param processId - process slug.
 * @param ops - operations for the model applier.
 * @param store - live process store.
 * @returns the tool value for one edit.
 */
async function editProcess(ctx, cwd, config, processId, ops, store) {
  const dir = processDir(cwd, config.directory)
  const current = await readProcess(dir, processId)
  const normalized = current === undefined ? undefined : normalizeModel(current)
  const model = editModel(normalized, processId, ops)
  const report = evaluate(model)
  const layout = computeLayout(model)
  const xml = toBpmnXml(model, layout)
  const markdown = toRequirementMarkdown(model, report, layout)
  const er = toErSvg(model)
  const dictionary = toDataDictionaryCsv(model)
  const docx = await toWordDocument(model, report, layout, er)
  const files = await writeArtifacts(dir, model, xml, markdown, docx, er.svg, dictionary)
  const value = {
    process: model.id,
    name: model.name,
    coverage: report.coverage,
    closed: report.closed,
    stats: report.stats,
    issues: report.issues.map(issue => ({ severity: issue.severity, message: issue.message, entityId: issue.entityId })),
    files,
  }
  store.latest = { dir, id: model.id }
  return value
}

function filesFor(dir, id) {
  return {
    json: path.join(dir, `${id}.json`),
    bpmn: path.join(dir, `${id}.bpmn`),
    markdown: path.join(dir, `${id}.md`),
    docx: path.join(dir, `${id}.docx`),
    er: path.join(dir, `${id}-er.svg`),
    dictionary: path.join(dir, `${id}-data-dictionary.csv`),
  }
}

async function loadScenario(dir, id) {
  const raw = await readProcess(dir, id)
  if (raw === undefined) return undefined
  const model = normalizeModel(raw)
  const report = evaluate(model)
  const layout = computeLayout(model)
  const er = toErSvg(model)
  return { id, model, report, layout, er, updatedAt: model.updatedAt, files: filesFor(dir, id) }
}

/**
 * Build the panel state from the artifact directory: every scenario in the
 * directory is listed, and one scenario is loaded as the active diagram.
 * @param store - remembers the directory and active scenario between calls.
 * @param dir - artifact directory to read.
 * @param requestedId - scenario the user selected, when it exists.
 * @returns the panel state.
 */
async function readState(store, dir, requestedId) {
  if (dir === undefined) return { processes: [], active: null, directory: '' }
  if (store.latest?.dir !== dir) store.latest = { dir, id: undefined }
  const summaries = await listProcesses(dir)
  if (summaries.length === 0) {
    store.latest = { dir, id: undefined }
    return { processes: [], active: null, directory: dir }
  }
  const known = id => summaries.some(item => item.id === id)
  const activeId = (requestedId !== undefined && known(requestedId) ? requestedId : undefined)
    ?? (store.latest?.id !== undefined && known(store.latest.id) ? store.latest.id : undefined)
    ?? summaries[0].id
  const entry = await loadScenario(dir, activeId)
  store.latest = { dir, id: entry === undefined ? undefined : activeId }
  if (entry === undefined) return { processes: summaries, active: null, directory: dir }
  return {
    processes: summaries.map(item => ({
      id: item.id,
      name: item.name,
      updatedAt: item.updatedAt,
      nodes: item.nodes,
      flows: item.flows,
    })),
    active: {
      id: entry.id,
      name: entry.model.name,
      description: entry.model.description,
      goal: entry.model.goal,
      updatedAt: entry.updatedAt,
      model: entry.model,
      layout: entry.layout,
      er: entry.er,
      issues: entry.report.issues,
      stats: entry.report.stats,
      coverage: entry.report.coverage,
      closed: entry.report.closed,
      files: entry.files,
    },
    directory: dir,
  }
}

function jsonResponse(res, value) {
  const body = JSON.stringify(value)
  res.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  })
  res.end(body)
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

function binaryResponse(res, data, contentType, filename) {
  res.writeHead(200, {
    'Content-Type': contentType,
    'Cache-Control': 'no-store',
    'Content-Disposition': `attachment; filename="${filename.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
    'Content-Length': data.length,
  })
  res.end(data)
}

function registerRoutes(webCtx, store, resolveDir) {
  return webCtx.effect(() => webCtx.webServer.register({
    kind: 'exact',
    path: '/bpmn-studio/state',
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
  }), 'bpmn-studio: state route')
}

function registerFileRoute(webCtx, store, resolveDir) {
  return webCtx.effect(() => webCtx.webServer.register({
    kind: 'exact',
    path: '/bpmn-studio/file',
    auth: 'anonymous',
    handler: async (req, res) => {
      const url = new URL(req.url ?? '/', 'http://localhost')
      const requestedCwd = url.searchParams.get('cwd') ?? undefined
      let dir
      try {
        dir = requestedCwd !== undefined && requestedCwd !== ''
          ? resolveDir(requestedCwd)
          : (store.latest?.dir ?? resolveDir(undefined))
      } catch {
        res.writeHead(400).end()
        return
      }
      if (res.writableEnded || dir === undefined) {
        if (!res.writableEnded) res.writeHead(404).end()
        return
      }
      const id = url.searchParams.get('id') ?? store.latest?.id ?? ''
      const format = url.searchParams.get('format') ?? 'bpmn'
      if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id)) {
        res.writeHead(400).end()
        return
      }
      const types = {
        bpmn: ['application/xml; charset=utf-8', `${id}.bpmn`],
        md: ['text/markdown; charset=utf-8', `${id}.md`],
        json: ['application/json; charset=utf-8', `${id}.json`],
        docx: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', `${id}.docx`],
        er: ['image/svg+xml; charset=utf-8', `${id}-er.svg`],
        dictionary: ['text/csv; charset=utf-8', `${id}-data-dictionary.csv`],
      }
      const entry = types[format]
      if (entry === undefined) {
        res.writeHead(400).end()
        return
      }
      try {
        const file = path.join(dir, entry[1])
        if (format === 'docx') binaryResponse(res, await fsp.readFile(file), entry[0], entry[1])
        else textResponse(res, await fsp.readFile(file, 'utf8'), entry[0], entry[1])
      } catch {
        res.writeHead(404).end()
      }
    },
  }), 'bpmn-studio: file route')
}

/**
 * Mount the BPMN tools and, when the deployment serves a Web GUI, the read-only
 * state and download routes the panel uses.
 * @param ctx - host plugin context.
 * @param config - `{ directory?: string }`, relative to the Session working directory.
 */
export function apply(ctx, config) {
  const settings = { directory: typeof config?.directory === 'string' && config.directory.trim() !== '' ? config.directory.trim() : 'bpmn' }
  if (settings.directory.includes('..') || settings.directory.startsWith('/') || /^[A-Za-z]:/.test(settings.directory)) {
    throw new Error(`bpmn-studio config.directory must be a relative directory inside the workspace: ${settings.directory}`)
  }
  const store = { latest: undefined }
  // Resolve lazily: the working-directory and workspace services may activate after this plugin.
  const resolveDir = (requestedCwd) => {
    const workingDirectory = ctx.get('workingDirectory')
    const defaultDirectory = workingDirectory === undefined ? undefined : path.resolve(workingDirectory.defaultDirectory)
    if (requestedCwd === undefined || requestedCwd === '') {
      return defaultDirectory === undefined ? undefined : processDir(defaultDirectory, settings.directory)
    }
    const requested = path.resolve(requestedCwd)
    if (defaultDirectory !== undefined && requested === defaultDirectory) {
      return processDir(requested, settings.directory)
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
    return processDir(requested, settings.directory)
  }
  ctx.effect(() => () => {
    store.latest = undefined
  }, 'bpmn-studio: store')

  const editTool = {
    name: 'bpmn_edit',
    description: [
      'One process document is one business scenario: create a separate process for every scenario instead of merging businesses into one diagram.',
      'Create or update one business process model that is exported as BPMN 2.0 XML and a requirement document.',
      'Pass `process` (ASCII slug) plus `ops`. Supported ops:',
      'set-process {name, description, goal, domain, notes, triggers:[{name,kind,detail}]};',
      'upsert-role {id?, name, kind, duties?};',
      'upsert-department {id?, name, description?};',
      'upsert-position {id?, name, department, role, duties?};',
      'upsert-platform {id?, name, kind, integration?, endpoint?, description?};',
      'upsert-form {id?, name, fields?:[{id?,label,type,required,source,rules,options}]};',
      'upsert-form-field {form, field:{label,type,...}};',
      'upsert-node {id?, name, kind, platform?, position?, form?, description?, automation?, sla?, inputs?, outputs?, rules?:[{name,kind,condition,action,exception}], documents?:[{id?,name,category,code?,timing?,notes?,fields?:[{id?,label,type,required,source,rules,options}]}]};',
      'upsert-document {node, document:{name,category,code?,timing?,notes?,fields?}};',
      'upsert-document-field {node, document, field:{label,type,required?,source?,rules?,options?}};',
      'upsert-flow {id?, from, to, condition?, label?, isDefault?};',
      'upsert-group {id?, name, kind, nodeIds, notes?};',
      'upsert-entity {id?, name, tableName?, description?, source?, fields?:[{id?, name, label, type, length?, required?, primaryKey?, foreignKey?, defaultValue?, description?}]};',
      'upsert-entity-field {entity, field:{id?, name, label, type, ...}};',
      'upsert-relation {id?, from, to, type, fromField?, toField?, description?};',
      'remove {entity, id} where entity is trigger|role|department|position|platform|form|field|node|flow|group|document|document-field|entity|entity-field|relation (field also needs `form`; document also needs `node`; document-field also needs `node` and `document`; entity-field also needs `owner`).',
      'Use upsert-entity, upsert-entity-field, and upsert-relation to analyze business objects and generate the ER model and data dictionary.',
      'Existing fields are preserved when omitted. The call returns coverage, closed-loop status, findings, and the written files.',
    ].join(' '),
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['process', 'ops'],
      properties: {
        process: { type: 'string', description: 'Process id, e.g. order-fulfillment.' },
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
          process: { type: 'string' },
          name: { type: 'string' },
          coverage: { type: 'number' },
          closed: { type: 'boolean' },
          stats: { type: 'object', additionalProperties: true },
          issues: { type: 'array', items: { type: 'object', additionalProperties: true } },
          files: { type: 'object', additionalProperties: true },
        },
      },
      render: (args, value) => {
        const report = value
        const lines = [`${report.name ?? report.process} | coverage ${report.coverage}% | ${report.closed ? 'closed loop' : 'not closed'}`]
        if (report.stats !== undefined) lines.push(`Entities: ${report.stats.entities ?? 0} | relations: ${report.stats.relations ?? 0}`)
        lines.push(`Files: ${Object.values(report.files ?? {}).join(' | ')}`)
        if ((report.issues ?? []).length > 0) lines.push('Findings:', issueLines(value, 12))
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    presentCall: args => ({ card: 'generic', title: `BPMN | ${String(args?.process ?? 'process')}`, kind: 'edit' }),
    guidance: { section: 'bpmn-requirements', order: 'TOOLS_SDK', text: GUIDANCE },
    async execute(args, exec) {
      const processId = String(args?.process ?? '').trim()
      if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(processId)) {
        throw toolFailure('process must be an ASCII slug matching [A-Za-z0-9][A-Za-z0-9_-]{0,63}')
      }
      try {
        return await editProcess(ctx, sessionCwd(ctx, exec), settings, processId, args.ops, store)
      } catch (error) {
        throw toolFailure(error instanceof Error ? error.message : String(error))
      }
    },
  }
  const inspectTool = {
    name: 'bpmn_inspect',
    description: [
      'Read one business scenario model: summary with coverage, closed-loop findings, entities, relations, and data dictionary coverage; one node in detail; or the raw JSON model.',
      'Without `process`, lists the scenarios in the workspace `bpmn/` directory; each scenario is a separate diagram.',
    ].join(' '),
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        process: { type: 'string', description: 'Process id; omit to list processes.' },
        node: { type: 'string', description: 'Show one node in detail.' },
        detail: { type: 'string', enum: ['summary', 'model'], description: 'summary (default) or the raw JSON model.' },
      },
    },
    output: {
      schema: { type: 'object', properties: { text: { type: 'string' } } },
      render: (args, value) => [{ type: 'text', text: value.text ?? '' }],
    },
    presentCall: args => ({ card: 'generic', title: `BPMN inspect${args?.process ? ` | ${String(args.process)}` : ''}`, kind: 'read' }),
    async execute(args, exec) {
      const cwd = sessionCwd(ctx, exec)
      const dir = processDir(cwd, settings.directory)
      const processId = typeof args?.process === 'string' ? args.process.trim() : ''
      if (processId === '') {
        const summaries = await listProcesses(dir)
        const text = summaries.length === 0
          ? `No process documents in ${dir}. Start one with bpmn_edit.`
          : [`Business scenarios in ${dir} (one diagram each):`, ...summaries.map(item => `- ${item.id}: ${item.name} (${item.nodes} nodes, ${item.flows} flows, updated ${item.updatedAt})`)].join('\n')
        return { text }
      }
      if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(processId)) throw toolFailure('process must be an ASCII slug')
      const raw = await readProcess(dir, processId)
      if (raw === undefined) throw toolFailure(`process ${processId} does not exist in ${dir}; create it with bpmn_edit`)
      const model = normalizeModel(raw)
      const report = evaluate(model)
      const layout = computeLayout(model)
      if (args?.node) {
        const node = (model.nodes ?? []).find(entry => entry.id === args.node)
        if (node === undefined) throw toolFailure(`node ${args.node} does not exist`)
        return { text: `${summaryText(model, report)}\n\n${describeNode(model, node)}` }
      }
      if (args?.detail === 'model') {
        return { text: JSON.stringify(model, null, 2) }
      }
      const scenarios = await listProcesses(dir)
      const others = scenarios.filter(item => item.id !== model.id)
      const lines = [summaryText(model, report), `Files: ${dir}`]
      if (others.length > 0) lines.push('Other scenarios: ' + others.map(item => `${item.id} (${item.name})`).join(', '))
      lines.push('')
      lines.push('Roles: ' + ((model.roles ?? []).map(role => `${role.id}=${role.name}`).join(', ') || 'none'))
      lines.push('Departments: ' + ((model.departments ?? []).map(department => `${department.id}=${department.name}`).join(', ') || 'none'))
      lines.push('Positions: ' + ((model.positions ?? []).map(position => `${position.id}=${position.name}[${position.department}/${position.role}]`).join(', ') || 'none'))
      lines.push('Platforms: ' + ((model.platforms ?? []).map(platform => `${platform.id}=${platform.name}[${platform.kind}${platform.integration ? `/${platform.integration}` : ''}]`).join(', ') || 'none'))
      lines.push('Forms: ' + ((model.forms ?? []).map(form => `${form.id}=${form.name}(${(form.fields ?? []).length})`).join(', ') || 'none'))
      lines.push(`Documents: ${report.stats.documents} (management ${report.stats.documentCategories.management}, operation ${report.stats.documentCategories.operation}, financial ${report.stats.documentCategories.financial}, other ${report.stats.documentCategories.other}); fields ${report.stats.documentFields}`)
      lines.push('Entities: ' + ((model.entities ?? []).map(entity => `${entity.id}=${entity.name}(${entity.tableName || entity.id}, ${(entity.fields ?? []).length} fields)`).join(', ') || 'none'))
      lines.push('Relations: ' + ((model.relations ?? []).map(relation => `${relation.id}=${relation.from}->${relation.to} [${relation.type}]`).join(', ') || 'none'))
      lines.push('')
      lines.push('Nodes (rank order):')
      for (const node of [...(model.nodes ?? [])].sort((a, b) => (layout.nodes.find(entry => entry.id === a.id)?.rank ?? 0) - (layout.nodes.find(entry => entry.id === b.id)?.rank ?? 0))) {
        const place = [node.platform, node.position, node.form].filter(Boolean).join('/')
        lines.push(`- ${node.id} ${node.name} [${node.kind}]${place === '' ? '' : ` {${place}}`} rules=${(node.rules ?? []).length}`)
      }
      lines.push('')
      lines.push('Flows:')
      if ((model.flows ?? []).length === 0) lines.push('- none')
      for (const flow of model.flows ?? []) {
        const suffix = flow.isDefault ? ' (default branch)' : flow.condition ? ` when ${flow.condition}` : ''
        lines.push(`- ${flow.id} ${flow.from} -> ${flow.to}${suffix}`)
      }
      lines.push('')
      lines.push('Findings:')
      lines.push(issueLines(report, 20))
      return { text: lines.join('\n') }
    },
  }

  const disposeEdit = ctx.tools.register(editTool)
  const disposeInspect = ctx.tools.register(inspectTool)
  ctx.effect(() => () => {
    disposeEdit()
    disposeInspect()
  }, 'bpmn-studio: tools')

  ctx.inject(['webServer'], webCtx => {
    registerRoutes(webCtx, store, resolveDir)
    registerFileRoute(webCtx, store, resolveDir)
  })
}
