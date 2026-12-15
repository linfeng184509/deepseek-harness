/**
 * Model-facing `goal_graph` tool.
 *
 * The graph is the requirement turned into a target state: acceptance
 * criteria, roles, interactions, file carriers, methods, dependencies, and
 * ordered tasks. `write` records it, `read` restores it, `check` validates
 * closure, and `verify` checks it against AST-derived symbols in the indexed
 * workspace.
 */

import { existsSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, isAbsolute, resolve } from 'node:path'
import { indexTruncationNote, workspaceRelative } from './service.js'
import { renderGraphSvg } from './graph-svg.js'
import {
  GoalGraphStore,
  checkGraph,
  executionPlan,
  formatCheck,
  formatExecutionPlan,
  formatGraph,
  formatGraphMermaid,
  formatVerify,
  topologicalOrder,
  validateGraph,
  verifyGraph,
} from './goal-graph.js'

export const GOAL_GRAPH_DESCRIPTION = `Maintain the session's goal graph: the requirement turned into an implementable target state.

Operations:
- write: replace the graph with a complete target graph.
- read: show the stored graph and its task order.
- check: validate closure: every role has a carrier, every interaction has a method, every AC is covered, every file change is scheduled by a task, and dependencies are acyclic.
- plan: dependency-ordered execution plan. Files appear after everything they depend on; deletions are deferred to the end in reverse dependency order.
- graph: render the graph. format=mermaid returns a Mermaid flowchart; format=svg writes a rendered diagram file and returns its path; format=both (default) does both. Roles point at carrier files, files at methods, methods at interactions, and files at dependencies; change type is styled (create green, modify amber, delete red). Pass path to write the SVG inside the workspace instead of the state directory.
- verify: check the graph against the indexed code. Each check resolves to ok, not_started (the target symbol is not declared yet), or mismatch (the code contradicts the graph, e.g. a method exists under a different carrier). Source files must be indexed unless marked for deletion; non-source files are checked on disk. Role carriers must be class, interface, function, or method declarations, methods must exist under their carrier, deletion targets must be gone from disk and the index, and roles sharing an interaction must be connected by a call path. Only a fully ok graph verifies; a verified graph plus passing tests is the completion evidence. Verification is structural: it confirms declarations, placement, and call-path connectivity, not behavior, so it never replaces the tests.

A role maps responsibility and interactions; a file carries roles and declares whether it is created, modified, or deleted; a method implements an interaction and states its input/output, which is where the interaction's data structure lands; a task names the files, methods, and ACs it completes in dependency order. Write the graph before editing production code, then implement it.

Minimal valid graph for write (exact field names; every role needs a carrier, every interaction needs a method, every AC needs a task, and every file needs a task):

{
  "version": 1,
  "requirement": "one sentence",
  "acs": [{ "id": "AC-1", "text": "observable acceptance criterion" }],
  "roles": [{ "id": "R1", "name": "Greeter", "responsibility": "what it owns", "carrier": { "fileId": "F1", "symbol": "Greeter" }, "interactions": ["I1"] }],
  "interactions": [{ "id": "I1", "name": "hello", "data": "name string -> greeting string" }],
  "files": [{ "id": "F1", "path": "src/greeter.ts", "change": "create", "dependsOn": [] }],
  "methods": [{ "id": "M1", "fileId": "F1", "carrier": "Greeter", "name": "hello", "implements": "I1", "input": "name: string", "output": "string" }],
  "tasks": [{ "id": "T1", "order": 1, "fileIds": ["F1"], "methodIds": ["M1"], "acs": ["AC-1"] }]
}

files[].change is one of create, modify, delete and defaults to modify. Role carriers reference files[].id through carrier.fileId and the class or interface name through carrier.symbol. Methods reference files[].id through fileId and interactions[].id through implements. Tasks reference files[].id, methods[].id, and acs[].id. On write failure the error lists every problem with its JSON path; fix all of them and write again.`

export const GOAL_GRAPH_PARAMETERS = {
  type: 'object',
  additionalProperties: false,
  properties: {
    operation: {
      type: 'string',
      enum: ['write', 'read', 'check', 'plan', 'graph', 'verify'],
      description: 'write, read, check, plan, graph, or verify.',
    },
    graph: {
      type: 'object',
      additionalProperties: true,
      description: 'Required for write. The complete target graph: { version: 1, requirement, acs, roles, interactions, files, methods, tasks }.',
    },
    format: {
      type: 'string',
      enum: ['mermaid', 'svg', 'both'],
      description: 'For graph: mermaid, svg, or both (default both).',
    },
    path: {
      type: 'string',
      description: 'For graph: optional workspace-relative SVG output path. Defaults to the code-map state directory.',
    },
  },
  required: ['operation'],
}

/**
 * Create the `goal_graph` tool definition.
 * @param {object} deps Tool dependencies.
 * @param {object} deps.ctx Cordis context with `workingDirectory`.
 * @param {(workspaceRoot: string) => import('./service.js').WorkspaceCodeMap} deps.indexFor Workspace index resolver.
 * @param {GoalGraphStore} deps.store Graph storage.
 * @returns {object} Registry-ready tool definition.
 */
export function createGoalGraphTool({ ctx, indexFor, store }) {
  return {
    name: 'goal_graph',
    description: GOAL_GRAPH_DESCRIPTION,
    parameters: GOAL_GRAPH_PARAMETERS,
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          text: { type: 'string' },
          graph: { type: 'object', additionalProperties: true },
        },
        required: ['text'],
      },
      render: (_args, value) => [{ type: 'text', text: String(value.text) }],
      // Persisted with the result for the client card; never model-visible.
      presentationMeta: (_args, value) => ({ graph: value.graph ?? null }),
    },
    timeoutMs: 120_000,
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      if (exec.agent === undefined) throw new Error('goal_graph requires a session agent')
      const sessionId = String(exec.agent.id)
      const operation = args.operation
      if (operation === 'write') {
        if (args.graph === undefined || typeof args.graph !== 'object') {
          throw new Error('goal_graph write requires a graph object')
        }
        const validation = validateGraph(args.graph)
        if (validation.errors.length > 0) {
          return {
            text: [
              'Goal graph rejected; nothing was stored. Fix every item below and call write again:',
              ...validation.errors.map(error => `- ${error}`),
            ].join('\n'),
          }
        }
        // Capture whether each file already existed, so verify can tell a real
        // creation or deletion from a mislabelled modify.
        const workspaceRoot = exec.agent === undefined
          ? undefined
          : await ctx.workingDirectory.ensure(exec.agent, exec.signal)
        if (workspaceRoot !== undefined) {
          const index = indexFor(workspaceRoot)
          const paths = (validation.graph.files ?? []).map(file => workspaceRelative(workspaceRoot, file.path))
          const stats = await index.ensureIndexed({ budgetMs: index.settings.queryBudgetMs, focusFiles: paths })
          const indexNote = indexTruncationNote(stats, index.settings)
          const baseline = {}
          for (const file of validation.graph.files ?? []) {
            baseline[file.path] = existsSync(resolve(workspaceRoot, file.path))
          }
          validation.graph.baseline = { files: baseline }
          await store.write(sessionId, validation.graph)
          const check = checkGraph(validation.graph)
          const order = topologicalOrder(validation.graph)
          return {
            text: [
              `Goal graph written: ${validation.graph.requirement}`,
              `Acceptance criteria: ${(validation.graph.acs ?? []).length}, roles: ${(validation.graph.roles ?? []).length}, files: ${(validation.graph.files ?? []).length}, methods: ${(validation.graph.methods ?? []).length}, tasks: ${(validation.graph.tasks ?? []).length}`,
              `Dependency order: ${(order ?? []).join(' -> ') || '(none)'}`,
              check.ok ? 'Graph check: ok' : `Graph check issues:\n${check.issues.map(issue => `  - ${issue}`).join('\n')}`,
            ].join('\n') + indexNote,
            graph: validation.graph,
          }
        }
        await store.write(sessionId, validation.graph)
        const check = checkGraph(validation.graph)
        const order = topologicalOrder(validation.graph)
        return {
          text: [
            `Goal graph written: ${validation.graph.requirement}`,
            `Acceptance criteria: ${(validation.graph.acs ?? []).length}, roles: ${(validation.graph.roles ?? []).length}, files: ${(validation.graph.files ?? []).length}, methods: ${(validation.graph.methods ?? []).length}, tasks: ${(validation.graph.tasks ?? []).length}`,
            `Dependency order: ${(order ?? []).join(' -> ') || '(none)'}`,
            check.ok ? 'Graph check: ok' : `Graph check issues:\n${check.issues.map(issue => `  - ${issue}`).join('\n')}`,
          ].join('\n'),
          graph: validation.graph,
        }
      }

      let graph
      try {
        graph = await store.read(sessionId)
      } catch (error) {
        return { text: String(error?.message ?? error) }
      }
      if (graph === undefined) return { text: 'No goal graph stored for this session. Use goal_graph write to create one.' }
      const validation = validateGraph(graph)
      if (validation.errors.length > 0) {
        return { text: `Stored goal graph is invalid:\n${validation.errors.map(error => `- ${error}`).join('\n')}` }
      }
      if (operation === 'read') return { text: formatGraph(validation.graph), graph: validation.graph }
      if (operation === 'check') return { text: formatCheck(checkGraph(validation.graph)), graph: validation.graph }
      if (operation === 'plan') {
        const plan = executionPlan(validation.graph)
        if (plan === undefined) return { text: 'Cannot build a plan: file dependencies contain a cycle.', graph: validation.graph }
        return { text: formatExecutionPlan(plan), graph: validation.graph }
      }
      if (operation === 'graph') {
        const format = ['mermaid', 'svg', 'both'].includes(args.format) ? args.format : 'both'
        const mermaid = format === 'svg' ? undefined : formatGraphMermaid(validation.graph)
        let svgPath
        if (format !== 'mermaid') {
          const svg = renderGraphSvg(validation.graph)
          if (typeof args.path === 'string' && args.path !== '') {
            const workspaceRoot = exec.agent === undefined
              ? undefined
              : await ctx.workingDirectory.ensure(exec.agent, exec.signal)
            if (workspaceRoot === undefined) {
              throw new Error('goal_graph graph with a path requires a session workspace directory')
            }
            const relativePath = workspaceRelative(workspaceRoot, args.path)
            if (relativePath === '' || relativePath === '..' || relativePath.startsWith('../') || isAbsolute(relativePath)) {
              throw new Error(`goal_graph graph path must stay inside the workspace; received ${args.path}`)
            }
            svgPath = resolve(workspaceRoot, relativePath)
            await indexFor(workspaceRoot).assertInsideWorkspace(svgPath, args.path)
          } else {
            svgPath = store.graphPathFor(sessionId, 'svg')
          }
          await mkdir(dirname(svgPath), { recursive: true })
          await writeFile(svgPath, svg, 'utf8')
        }
        const counts = [
          `${(validation.graph.roles ?? []).length} roles`,
          `${(validation.graph.files ?? []).length} files`,
          `${(validation.graph.methods ?? []).length} methods`,
          `${(validation.graph.interactions ?? []).length} interactions`,
        ].join(', ')
        const output = [`Goal graph visualization: ${counts}`]
        if (svgPath !== undefined) {
          output.push(`SVG: ${svgPath}`)
          output.push(`![Goal graph](<${svgPath}>)`)
        }
        if (mermaid !== undefined) output.push('', '```mermaid', mermaid, '```')
        return { text: output.join('\n'), graph: validation.graph }
      }
      if (operation !== 'verify') throw new Error(`Unknown goal_graph operation: ${String(operation)}`)
      const workspaceRoot = exec.agent === undefined
        ? undefined
        : await ctx.workingDirectory.ensure(exec.agent, exec.signal)
      if (workspaceRoot === undefined) throw new Error('goal_graph verify requires a session workspace directory')
      const index = indexFor(workspaceRoot)
      const files = (validation.graph.files ?? []).map(file => workspaceRelative(workspaceRoot, file.path))
      const stats = await index.ensureIndexed({ budgetMs: index.settings.queryBudgetMs, focusFiles: files })
      const indexNote = indexTruncationNote(stats, index.settings)
      const result = await verifyGraph(validation.graph, index)
      const check = checkGraph(validation.graph)
      return {
        text: [
          formatVerify(result),
          check.ok ? 'Graph check: ok' : `Graph check issues:\n${check.issues.map(issue => `  - ${issue}`).join('\n')}`,
        ].join('\n') + indexNote,
        graph: validation.graph,
      }
    },
  }
}
