/**
 * Model-facing `project_map` tool: project snapshot, layer/domain views,
 * file listing, runbook, testing guide, and nested projects.
 *
 * These are the reference system's `project_map`, `get_layer_map`,
 * `get_domain_summary`, `list_files`, `get_runbook`, `get_testing_guide`, and
 * `get_projects` capabilities grouped into one tool to keep the schema budget
 * bounded. All results are deterministic; no language model is called.
 */

import { indexTruncationNote, workspaceRelative } from './service.js'

export const PROJECT_MAP_DESCRIPTION = `Read the indexed project's structure and runbook.

Operations:
- map: project identity, source tree, file counts, modules, domains, index counts, and an optional symbol search.
- layers: layer/domain map with file counts, symbols, entry points, dependencies, submodules, and coverage; zoom with domain.
- domain: one domain's files, symbols, entry points, dependencies, and submodules.
- list_files: source files grouped by layer (system, business, unclassified) and optional domain.
- runbook: install, build, run, test, entry points, and scripts for the workspace and nested projects.
- testing_guide: test commands, framework, scripts, and project organization.
- projects: every discovered project directory with its runbook and testing guide.`

export const PROJECT_MAP_PARAMETERS = {
  type: 'object',
  additionalProperties: false,
  properties: {
    operation: {
      type: 'string',
      enum: ['map', 'layers', 'domain', 'list_files', 'runbook', 'testing_guide', 'projects'],
      description: 'The project view to read.',
    },
    search: {
      type: 'string',
      description: 'Symbol search text for map. Appends matching symbols with file and line.',
    },
    domain: {
      type: 'string',
      description: 'Domain name or key for layers (zoom), domain, or list_files.',
    },
    layer: {
      type: 'string',
      enum: ['system', 'business', 'unclassified'],
      description: 'Layer filter for list_files.',
    },
    path: {
      type: 'string',
      description: 'Optional subdirectory filter for map; relative to the workspace.',
    },
  },
  required: ['operation'],
}

/**
 * Create the `project_map` tool definition.
 * @param {object} deps Tool dependencies.
 * @param {object} deps.ctx Cordis context with `workingDirectory`.
 * @param {(workspaceRoot: string) => import('./service.js').WorkspaceCodeMap} deps.indexFor Workspace index resolver.
 * @returns {object} Registry-ready tool definition.
 */
export function createProjectMapTool({ ctx, indexFor }) {
  return {
    name: 'project_map',
    description: PROJECT_MAP_DESCRIPTION,
    parameters: PROJECT_MAP_PARAMETERS,
    output: {
      schema: { type: 'string' },
      render: (_args, value) => [{ type: 'text', text: String(value) }],
    },
    timeoutMs: 120_000,
    isConcurrencySafe: () => false,
    async execute(args, exec) {
      const workspaceRoot = exec.agent === undefined
        ? undefined
        : await ctx.workingDirectory.ensure(exec.agent, exec.signal)
      if (workspaceRoot === undefined) throw new Error('project_map requires a session workspace directory')
      const index = indexFor(workspaceRoot)
      const stats = await index.ensureIndexed({ budgetMs: index.settings.queryBudgetMs })
      const indexNote = indexTruncationNote(stats, index.settings)
      switch (args.operation) {
        case 'map': {
          const map = await index.projectMap({ search: args.search })
          if (typeof args.path === 'string' && args.path !== '') {
            const prefix = workspaceRelative(workspaceRoot, args.path)
            map.tree = map.tree.filter(file => file === prefix || file.startsWith(`${prefix}/`))
            map.path = prefix
          }
          return JSON.stringify(map, null, 2) + indexNote
        }
        case 'layers':
          return JSON.stringify(index.layerMap({ domain: args.domain }), null, 2) + indexNote
        case 'domain': {
          if (typeof args.domain !== 'string' || args.domain === '') throw new Error('domain is required for this operation')
          const summary = index.domainSummary(args.domain)
          if (summary === undefined) return `Domain not found: ${args.domain}`
          return JSON.stringify(summary, null, 2) + indexNote
        }
        case 'list_files': {
          if (args.layer !== 'system' && args.layer !== 'business' && args.layer !== 'unclassified') {
            throw new Error('layer is required for list_files')
          }
          return JSON.stringify(index.listFilesByLayer(args.layer, args.domain), null, 2) + indexNote
        }
        case 'runbook':
          return JSON.stringify(await index.runbook(), null, 2) + indexNote
        case 'testing_guide':
          return JSON.stringify(await index.testingGuide(), null, 2) + indexNote
        case 'projects':
          return JSON.stringify({ projects: await index.projects() }, null, 2) + indexNote
        default:
          throw new Error(`Unknown project_map operation: ${String(args.operation)}`)
      }
    },
  }
}
