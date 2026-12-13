/**
 * Model-facing `goal_graph` tool.
 *
 * The graph is the requirement turned into a target state: acceptance
 * criteria, roles, interactions, file carriers, methods, dependencies, and
 * ordered tasks. `write` records it, `read` restores it, `check` validates
 * closure, and `verify` checks it against AST-derived symbols in the indexed
 * workspace.
 */

import { workspaceRelative } from './service.js'
import {
  GoalGraphStore,
  checkGraph,
  formatCheck,
  formatGraph,
  formatVerify,
  topologicalOrder,
  validateGraph,
  verifyGraph,
} from './goal-graph.js'

export const GOAL_GRAPH_DESCRIPTION = `Maintain the session's goal graph: the requirement turned into an implementable target state.

Operations:
- write: replace the graph with a complete target graph.
- read: show the stored graph and its task order.
- check: validate closure: every role has a carrier, every interaction has a method, every AC is covered, and dependencies are acyclic.
- verify: check the graph against the indexed code. Each check resolves to ok, not_started (the target symbol is not declared yet), or mismatch (the code contradicts the graph, e.g. a method exists under a different carrier). Files must be indexed, role carriers must be class/interface declarations, and methods must exist under their carrier. Only a fully ok graph verifies; a verified graph plus passing tests is the completion evidence.

A role maps responsibility and interactions; a file carries roles; a method implements an interaction and states its input/output; a task names the files, methods, and ACs it completes in dependency order. Write the graph before editing production code, then implement it.

Minimal valid graph for write (exact field names; every role needs a carrier, every interaction needs a method, every AC needs a task):

{
  "version": 1,
  "requirement": "one sentence",
  "acs": [{ "id": "AC-1", "text": "observable acceptance criterion" }],
  "roles": [{ "id": "R1", "name": "Greeter", "responsibility": "what it owns", "carrier": { "fileId": "F1", "symbol": "Greeter" }, "interactions": ["I1"] }],
  "interactions": [{ "id": "I1", "name": "hello", "data": "name string -> greeting string" }],
  "files": [{ "id": "F1", "path": "src/greeter.ts", "dependsOn": [] }],
  "methods": [{ "id": "M1", "fileId": "F1", "carrier": "Greeter", "name": "hello", "implements": "I1", "input": "name: string", "output": "string" }],
  "tasks": [{ "id": "T1", "order": 1, "fileIds": ["F1"], "methodIds": ["M1"], "acs": ["AC-1"] }]
}

Role carriers reference files[].id through carrier.fileId and the class or interface name through carrier.symbol. Methods reference files[].id through fileId and interactions[].id through implements. Tasks reference files[].id, methods[].id, and acs[].id. On write failure the error lists every problem with its JSON path; fix all of them and write again.`

export const GOAL_GRAPH_PARAMETERS = {
  type: 'object',
  additionalProperties: false,
  properties: {
    operation: {
      type: 'string',
      enum: ['write', 'read', 'check', 'verify'],
      description: 'write, read, check, or verify.',
    },
    graph: {
      type: 'object',
      additionalProperties: true,
      description: 'Required for write. The complete target graph: { version: 1, requirement, acs, roles, interactions, files, methods, tasks }.',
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
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: String(value) }],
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
          return [
            'Goal graph rejected; nothing was stored. Fix every item below and call write again:',
            ...validation.errors.map(error => `- ${error}`),
          ].join('\n')
        }
        await store.write(sessionId, validation.graph)
        const check = checkGraph(validation.graph)
        const order = topologicalOrder(validation.graph)
        return [
          `Goal graph written: ${validation.graph.requirement}`,
          `Acceptance criteria: ${(validation.graph.acs ?? []).length}, roles: ${(validation.graph.roles ?? []).length}, files: ${(validation.graph.files ?? []).length}, methods: ${(validation.graph.methods ?? []).length}, tasks: ${(validation.graph.tasks ?? []).length}`,
          `Dependency order: ${(order ?? []).join(' -> ') || '(none)'}`,
          check.ok ? 'Graph check: ok' : `Graph check issues:\n${check.issues.map(issue => `  - ${issue}`).join('\n')}`,
        ].join('\n')
      }

      const graph = await store.read(sessionId)
      if (graph === undefined) return 'No goal graph stored for this session. Use goal_graph write to create one.'
      const validation = validateGraph(graph)
      if (validation.errors.length > 0) {
        return `Stored goal graph is invalid:\n${validation.errors.map(error => `- ${error}`).join('\n')}`
      }
      if (operation === 'read') return formatGraph(validation.graph)
      if (operation === 'check') return formatCheck(checkGraph(validation.graph))
      if (operation !== 'verify') throw new Error(`Unknown goal_graph operation: ${String(operation)}`)
      const workspaceRoot = exec.agent === undefined
        ? undefined
        : await ctx.workingDirectory.ensure(exec.agent, exec.signal)
      if (workspaceRoot === undefined) throw new Error('goal_graph verify requires a session workspace directory')
      const index = indexFor(workspaceRoot)
      const files = (validation.graph.files ?? []).map(file => workspaceRelative(workspaceRoot, file.path))
      await index.ensureIndexed({ budgetMs: index.settings.queryBudgetMs, focusFiles: files })
      const result = await verifyGraph(validation.graph, index)
      const check = checkGraph(validation.graph)
      return [
        formatVerify(result),
        check.ok ? 'Graph check: ok' : `Graph check issues:\n${check.issues.map(issue => `  - ${issue}`).join('\n')}`,
      ].join('\n')
    },
  }
}
