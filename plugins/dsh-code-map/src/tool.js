/**
 * Model-facing `code_map` tool over the workspace code map.
 *
 * One tool, nineteen read-only operations. Names, parameters, and result text are
 * model-facing: paths are workspace-relative, lines are one-based, and failures
 * explain how to make the query resolvable (for example by naming a carrier).
 */

import { workspaceRelative } from './service.js'

const OPERATIONS = [
  'getSymbols',
  'callees',
  'trace',
  'flow',
  'callers',
  'metrics',
  'control_flow',
  'roles',
  'flow_domain',
  'find',
  'context',
  'impact',
  'stats',
  'summary',
  'tour',
  'chunk',
  'neighbors',
  'nouns',
  'files_by_nouns',
]
const EDGE_KINDS = [
  'calls',
  'extends',
  'implements',
  'instantiates',
  'decorates',
  'type_of',
]

/** Tool description shown to the model. */
export const CODE_MAP_DESCRIPTION = `Read a tree-sitter symbol, call, control-flow, and role map of the session workspace.

Operations:
- getSymbols: list the symbols declared in one file.
- callees: list what one symbol calls, split into project symbols and external packages. Project edges carry the enclosing branch condition.
- trace: find the shortest call path between two symbols. Pass symbol_name as "source -> target".
- flow: generate a Mermaid flowchart for one file or directory.
- callers: list what calls one symbol, with offset/limit pagination.
- metrics: per-function line count, parameter count, cyclomatic complexity, and nesting depth.
- control_flow: a block/edge control-flow report for one symbol, with call sites, returns, throws, and diagnostics.
- roles: roles, responsibilities, interactions, and entry points for one file, a directory, an explicit file list, or an indexed domain.
- flow_domain: discover a business domain by keyword and render its call-graph components as Mermaid processes.
- find: locate symbols by name substring and optional file/carrier.
- context: show the symbol at a line and the surrounding source lines.
- impact: walk callers and callees around one symbol to a bounded depth.
- stats: index counters, last-indexed time, and ambiguity/unresolved-call counts with samples.
- summary: top-called symbols and the files that declare them.
- tour: a bounded reading tour from entry points through call edges.
- chunk: symbol-based source chunks of one file.
- neighbors: outgoing project edges of one symbol (no external targets).
- nouns: per-file noun index.
- files_by_nouns: rank files by query nouns.

The index refreshes before indexed operations; flow parses source directly. Use this instead of text search to see structure, callers, and call chains; read the actual file when behavior, boundaries, or error paths matter.`

/** Parameter schema in raw JSON Schema form, as the tool registry stores it. */
export const CODE_MAP_PARAMETERS = {
  type: 'object',
  additionalProperties: false,
  properties: {
    operation: {
      type: 'string',
      enum: OPERATIONS,
      description: 'Operation to run; the operation list above names every supported value.',
    },
    file_path: {
      type: 'string',
      description: 'File to inspect or scope the lookup to, relative to the workspace or absolute. Required by the per-file operations; optional for callers, roles, find, and files_by_nouns.',
    },
    symbol_name: {
      type: 'string',
      description: 'Symbol name for callees, control_flow, neighbors, impact, and find; "source -> target" for trace.',
    },
    carrier: {
      type: 'string',
      description: 'Class or interface that declares the symbol, or "top" for file-level declarations. Disambiguates same-named symbols.',
    },
    max_depth: {
      type: 'number',
      description: 'Maximum call-graph hops for trace. Defaults to 10.',
    },
    edge_kinds: {
      type: 'array',
      items: { type: 'string', enum: EDGE_KINDS },
      description: 'Restrict callees project edges and trace traversal to these edge kinds. External edges are always kept.',
    },
    format: {
      type: 'string',
      enum: ['mermaid', 'md', 'text', 'json'],
      description: 'flow: mermaid or md. control_flow and roles: text or json. Defaults are operation-specific.',
    },
    direction: {
      type: 'string',
      description: 'flowchart direction for flow, such as TD or LR. Defaults to TD.',
    },
    offset: {
      type: 'number',
      description: 'One-based caller page offset for callers. Defaults to 1.',
    },
    limit: {
      type: 'number',
      description: 'Page size for callers. Defaults to 50.',
    },
    depth: {
      type: 'number',
      description: 'Interaction depth for roles. Defaults to 1.',
    },
    domain: {
      type: 'string',
      description: 'Directory, file, or symbol keyword for flow_domain.',
    },
    line: {
      type: 'number',
      description: 'One-based line for context.',
    },
    column: {
      type: 'number',
      description: 'One-based column for context. Defaults to the start of the line.',
    },
    top_n: {
      type: 'number',
      description: 'How many top symbols summary reports. Defaults to 20.',
    },
    max_steps: {
      type: 'number',
      description: 'Maximum tour steps. Defaults to 10.',
    },
    nouns: {
      type: 'array',
      items: { type: 'string' },
      description: 'Query nouns for files_by_nouns.',
    },
    files: {
      type: 'array',
      items: { type: 'string' },
      description: 'Explicit files for roles; relative to the workspace.',
    },
  },
  required: ['operation'],
}

/**
 * Format a symbol as `name (kind) file:line`.
 * @param {object} symbol Code-map symbol.
 * @returns {string} One line.
 */
function describeSymbol(symbol) {
  return `${symbol.name} (${symbol.kind}) ${symbol.file ?? ''}:${symbol.range.start.line + 1}`
}

/**
 * Format one adjacent-edge list.
 * @param {{edge: object, symbol: object}[]} edges Adjacent edges.
 * @param {boolean} external Whether these are external targets.
 * @returns {string[]} Rendered lines.
 */
function formatEdges(edges, external) {
  if (edges.length === 0) return ['  (none)']
  return edges.map(({ edge, symbol }) => {
    const condition = edge.condition === undefined ? '' : ` ${edge.condition}`
    const kind = `[${edge.kind}]`
    if (external) {
      const pkg = symbol.package ?? '<global>'
      const label = pkg === '<global>' ? (symbol.detail ?? symbol.name) : `${pkg}.${symbol.name}`
      return `  ${label} ${kind}[external]${condition}`
    }
    return `  ${symbol.name} ${kind}${condition}`
  })
}

/**
 * Render a consistency report.
 * @param {object} report Audit result.
 * @returns {string} Report text.
 */
export function renderConsistencyReport(report) {
  const lines = ['', '## Index Consistency', `Checked: ${report.checked} file(s)`]
  if (report.violations.length > 0) {
    lines.push(`Violations: ${report.violations.length}`)
    for (const violation of report.violations.slice(0, 20)) {
      lines.push(`  ${violation.kind}: ${violation.detail}`)
    }
  }
  if (report.repaired.length > 0) {
    lines.push(`Repaired: ${report.repaired.length}`)
    for (const item of report.repaired.slice(0, 20)) {
      lines.push(`  ${item.kind}: ${item.detail}`)
    }
  }
  if (report.errors.length > 0) {
    lines.push(`Errors: ${report.errors.length}`)
    for (const error of report.errors.slice(0, 20)) lines.push(`  ${error}`)
  }
  return lines.join('\n')
}

/**
 * Create the `code_map` tool definition.
 * @param {object} deps Tool dependencies.
 * @param {object} deps.ctx Cordis context that injected `workingDirectory`.
 * @param {(workspaceRoot: string) => import('./service.js').WorkspaceCodeMap} deps.indexFor Workspace index resolver.
 * @returns {object} Registry-ready tool definition.
 */
export function createCodeMapTool({ ctx, indexFor }) {
  return {
    name: 'code_map',
    description: CODE_MAP_DESCRIPTION,
    parameters: CODE_MAP_PARAMETERS,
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
      if (workspaceRoot === undefined) {
        throw new Error('code_map requires a session workspace directory')
      }
      const index = indexFor(workspaceRoot)
      const operation = args.operation
      let indexNote = ''
      const relativeFile = typeof args.file_path === 'string' && args.file_path !== ''
        ? workspaceRelative(workspaceRoot, args.file_path)
        : undefined
      if (operation !== 'flow') {
        const stats = await index.ensureIndexed(relativeFile === undefined
          ? { budgetMs: index.settings.queryBudgetMs }
          : { budgetMs: index.settings.queryBudgetMs, focusFiles: [relativeFile] })
        if (stats.truncated) {
          // The partial index is still useful; report the budget rather than fail.
          indexNote = `\n\nIndex note: parsing paused after ${stats.durationMs}ms with ${stats.parsed} file(s) updated; background indexing continues.`
          index.scheduleBackground()
        }
        if (stats.discoveryTruncated) {
          indexNote += `\n\nIndex note: discovery stopped at maxFiles=${index.settings.maxFiles}; files past the cap are not indexed. Raise maxFiles or add excludes to index the rest of the workspace.`
        }
      }
      const output = await runOperation(index, operation, args, workspaceRoot)
      let report = ''
      if (operation !== 'flow' && relativeFile !== undefined) {
        const consistency = index.auditConsistency({ file: relativeFile })
        if (consistency.violations.length > 0 || consistency.errors.length > 0) {
          report = renderConsistencyReport(consistency)
        }
      }
      return output + indexNote + report
    },
  }
}

/**
 * Run one tool operation.
 * @param {import('./service.js').WorkspaceCodeMap} index Workspace index.
 * @param {string} operation Operation name.
 * @param {Record<string, unknown>} args Validated tool arguments.
 * @returns {Promise<string>} Model-facing text.
 */
async function runOperation(index, operation, args, workspaceRoot) {
  switch (operation) {
    case 'getSymbols': {
      const file = workspaceRelative(workspaceRoot, requireFile(args))
      const symbols = index.getSymbols(file)
      return JSON.stringify(symbols, null, 2)
    }
    case 'callees': {
      const file = workspaceRelative(workspaceRoot, requireFile(args))
      const name = requireSymbol(args)
      const result = index.callees(name, file, args.carrier, args.edge_kinds)
      if (result.status === 'not_found') return `No symbol found for "${name}"`
      if (result.status === 'ambiguous') {
        const candidates = result.candidates.map(candidate =>
          `  ${candidate.carrier ?? 'top'}.${candidate.name}${candidate.signature ?? ''} (${candidate.file}:${candidate.line})`)
        return [
          `Symbol "${name}" is ambiguous; ${result.candidates.length} candidates found:`,
          ...candidates,
          "Provide 'carrier' to disambiguate.",
        ].join('\n')
      }
      const { symbol, internal, external, matchedCount } = result
      return [
        `Symbol: ${symbol.name} (${symbol.kind}) in ${symbol.file}:${symbol.range.start.line + 1}`,
        `Matched: ${matchedCount} symbol(s)`,
        `Callees (${internal.length} internal):`,
        ...formatEdges(internal, false),
        `External (${external.length}):`,
        ...formatEdges(external, true),
      ].join('\n')
    }
    case 'trace': {
      const file = workspaceRelative(workspaceRoot, requireFile(args))
      const raw = requireSymbol(args)
      const parts = raw.split('->').map(part => part.trim())
      if (parts.length !== 2 || parts[0] === '' || parts[1] === '') {
        throw new Error('symbol_name for trace must be in the form "source -> target"')
      }
      const result = index.trace(parts[0], parts[1], file, args.carrier, args.max_depth ?? 10, args.edge_kinds)
      if (result === undefined) return `No path found between ${parts[0]} and ${parts[1]}`
      const lines = [`Path found (${result.hops} hops):`, result.names.join(' -> ')]
      if (result.truncatedTargets === true) {
        lines.push('Note: the target lookup hit its 50-candidate limit, so a path may exist through an omitted target.')
      }
      return lines.join('\n')
    }
    case 'flow': {
      const file = requireFile(args)
      return index.flow(file, { format: args.format, direction: args.direction })
    }
    case 'callers': {
      const name = requireSymbol(args)
      const file = typeof args.file_path === 'string' && args.file_path !== ''
        ? workspaceRelative(workspaceRoot, args.file_path)
        : undefined
      const result = index.callers(name, file, args.carrier, {
        offset: typeof args.offset === 'number' ? args.offset : 1,
        limit: typeof args.limit === 'number' ? args.limit : 50,
      })
      if (result.status === 'usage_error') {
        return `Usage error: ${result.reason}`
      }
      if (result.status === 'not_found') return `No symbol found for "${name}"`
      if (result.status === 'ambiguous') {
        return [
          `Symbol "${name}" is ambiguous; ${result.candidates.length} candidates found:`,
          ...result.candidates.map(candidate => `  ${candidate.carrier ?? 'top'}.${candidate.name}${candidate.signature ?? ''} (${candidate.file}:${candidate.line})`),
          "Provide 'carrier' and a file to disambiguate.",
        ].join('\n')
      }
      const output = formatCallers(result)
      return index.settings.indexTestCalls === false
        ? `${output}\nNote: static call graph only; calls inside test files are not indexed.`
        : output
    }
    case 'metrics': {
      const file = workspaceRelative(workspaceRoot, requireFile(args))
      const result = index.metrics(file)
      return JSON.stringify(result, null, 2)
    }
    case 'control_flow': {
      const file = workspaceRelative(workspaceRoot, requireFile(args))
      const name = requireSymbol(args)
      const result = index.controlFlow(name, file, args.carrier)
      if (result.status === 'not_found') return `No symbol found for "${name}"`
      if (result.status === 'ambiguous') {
        return [
          `Symbol "${name}" is ambiguous; ${result.candidates.length} candidates found:`,
          ...result.candidates.map(candidate => `  ${candidate.carrier ?? 'top'}.${candidate.name}${candidate.signature ?? ''} (${candidate.file}:${candidate.line})`),
          "Provide 'carrier' to disambiguate.",
        ].join('\n')
      }
      if (result.status === 'not_indexed') return `File is not indexed: ${result.reason}`
      if (result.status === 'unavailable') return `Control flow unavailable: ${result.reason}`
      if (args.format === 'json') return JSON.stringify(result.report, null, 2)
      const text = formatControlFlow(result.report)
      return result.matchedBySubstring === true
        ? `Note: matched "${result.report.symbol.name}" by substring, not an exact symbol name.\n${text}`
        : text
    }
    case 'roles': {
      const files = Array.isArray(args.files) && args.files.length > 0
        ? args.files.map(file => workspaceRelative(workspaceRoot, String(file)))
        : undefined
      const file = typeof args.file_path === 'string' && args.file_path !== ''
        ? workspaceRelative(workspaceRoot, args.file_path)
        : undefined
      const result = index.roles({
        file,
        files,
        domain: typeof args.domain === 'string' && args.domain !== '' ? args.domain : undefined,
        depth: typeof args.depth === 'number' ? args.depth : 1,
      })
      if (args.format === 'json') return JSON.stringify(result, null, 2)
      return formatRoles(result)
    }
    case 'neighbors': {
      const name = requireSymbol(args)
      const file = workspaceRelative(workspaceRoot, requireFile(args))
      const result = index.neighbors(name, file, args.carrier, args.edge_kinds)
      if (result.status === 'not_found') return `No symbol found for "${name}"`
      if (result.status === 'ambiguous') {
        return [
          `Symbol "${name}" is ambiguous; ${result.candidates.length} candidates found:`,
          ...result.candidates.map(candidate => `  ${candidate.carrier}.${candidate.name} (${candidate.file}:${candidate.line})`),
        ].join('\n')
      }
      const lines = [
        `Symbol: ${result.symbol.name} (${result.symbol.kind}) in ${result.symbol.file}:${result.symbol.range.start.line + 1}`,
        `Neighbors (${result.outgoing.length}):`,
      ]
      if (result.outgoing.length === 0) lines.push('  (none)')
      for (const item of result.outgoing) {
        const condition = item.edge.condition === undefined ? '' : ` ${item.edge.condition}`
        lines.push(`  ${item.symbol.name} [${item.edge.kind}]${condition}`)
      }
      return lines.join('\n')
    }
    case 'nouns': {
      const file = workspaceRelative(workspaceRoot, requireFile(args))
      return JSON.stringify({ file, nouns: index.getNouns(file) }, null, 2)
    }
    case 'files_by_nouns': {
      if (!Array.isArray(args.nouns) || args.nouns.length === 0) throw new Error('nouns is required for files_by_nouns')
      const result = index.findFilesByNouns(args.nouns.map(String), typeof args.limit === 'number' ? args.limit : 20)
      return JSON.stringify({ nouns: args.nouns, files: result }, null, 2)
    }
    case 'flow_domain': {
      if (typeof args.domain !== 'string' || args.domain === '') throw new Error('domain is required for flow_domain')
      const result = await index.flowDomain(args.domain, { direction: args.direction })
      return JSON.stringify(result, null, 2)
    }
    case 'find': {
      if (typeof args.symbol_name !== 'string' || args.symbol_name === '') throw new Error('symbol_name is required for find')
      const file = typeof args.file_path === 'string' && args.file_path !== ''
        ? workspaceRelative(workspaceRoot, args.file_path)
        : undefined
      const matches = index.find(args.symbol_name, { file, carrier: args.carrier })
      if (matches.length === 0) return `No symbol matches "${args.symbol_name}"`
      const shown = matches.slice(0, 50)
      const lines = [
        `Matches: ${matches.length}`,
        ...shown.map(symbol => `  ${symbol.name} (${symbol.kind}) ${symbol.file}:${symbol.range.start.line + 1}${symbol.detail === undefined ? '' : ` ${symbol.detail}`}`),
      ]
      if (matches.length > shown.length) lines.push(`  … ${matches.length - shown.length} more match(es) not shown`)
      return lines.join('\n')
    }
    case 'context': {
      const file = workspaceRelative(workspaceRoot, requireFile(args))
      if (typeof args.line !== 'number' || args.line < 1) throw new Error('line is required for context')
      const context = index.contextAt(file, args.line, args.column)
      if (context === undefined) return `No symbol contains ${file}:${args.line}`
      const lines = [
        `Symbol: ${context.symbol.name} (${context.symbol.kind}) ${context.symbol.file}:${context.symbol.range.start.line + 1}`,
        ...context.lines.map(line => `${String(line.number).padStart(5)}  ${line.text}`),
      ]
      return lines.join('\n')
    }
    case 'impact': {
      const name = requireSymbol(args)
      const file = workspaceRelative(workspaceRoot, requireFile(args))
      const result = index.impact(name, file, args.carrier, typeof args.max_depth === 'number' ? args.max_depth : 3)
      if (result.status === 'not_found') return `No symbol found for "${name}"`
      if (result.status === 'ambiguous') {
        return [
          `Symbol "${name}" is ambiguous; ${result.candidates.length} candidates found:`,
          ...result.candidates.map(candidate => `  ${candidate.carrier}.${candidate.name} (${candidate.file}:${candidate.line})`),
        ].join('\n')
      }
      return [
        `Symbol: ${result.symbol.name} (${result.symbol.kind}) in ${result.symbol.file}:${result.symbol.range.start.line + 1}`,
        `Depth: ${result.depth}`,
        `Callers (${result.callers.length}):`,
        ...(result.callers.length === 0 ? ['  (none)'] : result.callers.map(symbol => `  ${symbol.name} (${symbol.kind}) ${symbol.file}:${symbol.range.start.line + 1}`)),
        `Related symbols (${result.symbols.length}):`,
        ...(result.symbols.length === 0 ? ['  (none)'] : result.symbols.slice(0, 60).map(symbol => `  ${symbol.name} (${symbol.kind}) ${symbol.file}:${symbol.range.start.line + 1}`)),
        ...(result.symbols.length > 60 ? [`  … ${result.symbols.length - 60} more symbol(s) not shown`] : []),
      ].join('\n')
    }
    case 'stats':
      return JSON.stringify(index.stats(), null, 2)
    case 'summary':
      return JSON.stringify(index.summary(typeof args.top_n === 'number' ? args.top_n : 20), null, 2)
    case 'tour': {
      const result = index.tour({ maxSteps: typeof args.max_steps === 'number' ? args.max_steps : 10 })
      return [
        `Entry points: ${result.entryPoints.length}, steps: ${result.steps.length}, estimated minutes: ${result.estimatedMinutes}`,
        ...result.steps.map((step, index) => `  ${index + 1}. ${step.name} ${step.file}:${step.line} out=${step.outDegree} (${step.reason})`),
      ].join('\n')
    }
    case 'chunk': {
      const file = workspaceRelative(workspaceRoot, requireFile(args))
      const chunks = index.chunk(file)
      if (chunks.length === 0) return `No chunks for ${file}`
      const shown = chunks.slice(0, 80)
      return JSON.stringify({
        file,
        truncated: chunks.length > shown.length,
        totalChunks: chunks.length,
        chunks: shown.map(chunk => ({
        ...chunk,
        text: chunk.text.length > 4000 ? `${chunk.text.slice(0, 4000)}\n… (truncated)` : chunk.text,
        })),
      }, null, 2)
    }
    default:
      throw new Error(`Unknown code_map operation: ${String(operation)}`)
  }
}

/**
 * Render a callers result.
 * @param {object} result Callers result.
 * @returns {string} Text form.
 */
function formatCallers(result) {
  const lines = [
    `Symbol: ${result.symbol.name} (${result.symbol.kind}) in ${result.symbol.file}:${result.symbol.range.start.line + 1}`,
  ]
  if (result.total === 0) {
    lines.push('Callers: 0')
    lines.push('  (none)')
    return lines.join('\n')
  }
  if (result.callers.length === 0) {
    lines.push(`Callers: ${result.total}, showing 0`)
    lines.push(`Note: offset=${result.offset} is past the end of ${result.total} caller(s).`)
    return lines.join('\n')
  }
  const start = result.offset
  const end = Math.min(result.offset + result.callers.length - 1, result.total)
  lines.push(`Callers: ${result.total}, showing ${start}-${end}`)
  for (const item of result.callers) {
    const condition = item.edge.condition === undefined ? '' : ` ${item.edge.condition}`
    lines.push(`  ${item.symbol.name} (${item.symbol.kind}) ${item.symbol.file}:${item.symbol.range.start.line + 1} [${item.edge.kind}]${condition}`)
  }
  // Three-state pagination note, matching the reference's find_callers output.
  if (end >= result.total) lines.push(`Note: showing callers ${start}-${end} of ${result.total} - end of results.`)
  else lines.push(`Note: showing callers ${start}-${end} of ${result.total}. Use offset=${end + 1} to continue.`)
  return lines.join('\n')
}

/**
 * Render a control-flow report.
 * @param {object} report Control-flow report.
 * @returns {string} Text form.
 */
function formatControlFlow(report) {
  const blocks = report.blocks.slice(0, 80)
  const edges = report.edges.slice(0, 120)
  const calls = report.calls.slice(0, 60)
  const lines = [
    `Symbol: ${report.symbol.name} (${report.symbol.kind}) in ${report.symbol.file}:${report.symbol.line}-${report.symbol.endLine}`,
    `Parameters: ${report.parameters.length === 0 ? 'none' : report.parameters.join(', ')}`,
    `Control flow: ${report.blocks.length} block(s), ${report.edges.length} edge(s)`,
  ]
  for (const block of blocks) {
    lines.push(`  ${block.id} [${block.kind}] L${block.line} ${block.label === block.kind ? '' : block.label}`.trimEnd())
  }
  if (report.blocks.length > blocks.length) lines.push(`  … ${report.blocks.length - blocks.length} more block(s) not shown`)
  for (const edge of edges) {
    lines.push(`  ${edge.from} -> ${edge.to} [${edge.label ?? 'always'}]`)
  }
  if (report.edges.length > edges.length) lines.push(`  … ${report.edges.length - edges.length} more edge(s) not shown`)
  lines.push(`Calls: ${report.calls.length}`)
  for (const call of calls) {
    const condition = call.condition === undefined ? '' : ` [${call.condition}]`
    lines.push(`  ${call.name} @ L${call.line} (${call.args} arg(s))${condition}`)
  }
  if (report.calls.length > calls.length) lines.push(`  … ${report.calls.length - calls.length} more call(s) not shown`)
  lines.push(`Returns: ${report.returns.length}${report.returns.length > 0 ? ` at L${report.returns.join(', L')}` : ''}`)
  lines.push(`Throws: ${report.throws.length}${report.throws.length > 0 ? ` at L${report.throws.join(', L')}` : ''}`)
  lines.push(`Metrics: cyclomatic=${report.metrics.cyclomaticComplexity}, nesting=${report.metrics.nestingDepth}, lines=${report.metrics.lineCount}, params=${report.metrics.parameterCount}`)
  lines.push(`Diagnostics: ${report.diagnostics.length}`)
  for (const diagnostic of report.diagnostics) {
    lines.push(`  [${diagnostic.code}] line ${diagnostic.line}: ${diagnostic.message}`)
  }
  return lines.join('\n')
}

/**
 * Render a roles result.
 * @param {object} result Roles result.
 * @returns {string} Text form.
 */
function formatRoles(result) {
  const lines = [`Roles: ${result.roles.length}`]
  for (const role of result.roles) {
    const flags = []
    if (role.responsibilities.publicApi) flags.push('publicApi')
    if (role.responsibilities.entry) flags.push('entry')
    if (role.responsibilities.sideEffects > 0) flags.push(`${role.responsibilities.sideEffects} sideEffect(s)`)
    if (role.responsibilities.decisions > 0) flags.push(`${role.responsibilities.decisions} decision(s)`)
    if (role.responsibilities.returns > 0) flags.push(`${role.responsibilities.returns} return(s)`)
    if (role.responsibilities.throws > 0) flags.push(`${role.responsibilities.throws} throw(s)`)
    lines.push(`  ${role.name} (${role.kind}) ${role.file}:${role.line}`)
    lines.push(`    responsibilities: ${flags.join(', ') || '(none)'}`)
    if (role.members > 0) lines.push(`    members: ${role.members}`)
  }
  lines.push(`Interactions: ${result.interactions.length}`)
  const interactions = result.interactions.slice(0, 80)
  for (const interaction of interactions) {
    const condition = interaction.condition === undefined ? '' : ` (${interaction.condition})`
    lines.push(`  ${interaction.from} -> ${interaction.to} [${interaction.kind}]${condition} ${interaction.fromFile}:${interaction.line}`)
  }
  if (result.interactions.length > interactions.length) {
    lines.push(`  … ${result.interactions.length - interactions.length} more interaction(s) not shown`)
  }
  lines.push(`Entry points: ${result.entryPoints.length}`)
  const entries = result.entryPoints.slice(0, 40)
  for (const entry of entries) lines.push(`  ${entry.name} ${entry.file}:${entry.line}`)
  if (result.entryPoints.length > entries.length) lines.push(`  … ${result.entryPoints.length - entries.length} more entry point(s) not shown`)
  if (result.skipped.length > 0) {
    lines.push(`Skipped: ${result.skipped.length}`)
    const skippedShown = result.skipped.slice(0, 10)
    for (const skipped of skippedShown) lines.push(`  ${skipped}`)
    if (result.skipped.length > skippedShown.length) lines.push(`  … ${result.skipped.length - skippedShown.length} more skipped file(s) not shown`)
  }
  return lines.join('\n')
}

/** @param {Record<string, unknown>} args */
function requireFile(args) {
  if (typeof args.file_path !== 'string' || args.file_path === '') {
    throw new Error('file_path is required for this code_map operation')
  }
  return args.file_path
}

/** @param {Record<string, unknown>} args */
function requireSymbol(args) {
  if (typeof args.symbol_name !== 'string' || args.symbol_name === '') {
    throw new Error('symbol_name is required for this code_map operation')
  }
  return args.symbol_name
}

/** Symbol listing helper kept for the preset's exploration guidance. */
export { describeSymbol }
