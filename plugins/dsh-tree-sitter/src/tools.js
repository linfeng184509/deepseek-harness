import { disposeDocument } from './document.js'
import { collectRuleDiagnostics, collectSyntaxDiagnostics, formatDiagnostics } from './diagnostics.js'
import { contextAt, describeNode, extractOutline, formatContext, formatNode, formatOutline } from './outline.js'
import { getPatterns, getRules, formatPatterns } from './patterns.js'
import { formatPlanDraft, formatProjectProfile, formatImpact, buildProjectProfile, computeImpact, planDraft } from './project.js'
import { analysisCacheStatus, clearAnalysisCache } from './cache.js'
import { formatSearch, searchWorkspace } from './search.js'
import { formatStatus, computeStatus } from './status.js'
import { formatEditPreview, renamePreview, rewritePreview } from './edit.js'
import { listLanguages } from './languages.js'
import { DEFAULT_PLAN_PATH, buildExecutionPlan, formatReview, readPlan, validateAndBaseline, validatePlanShape } from './plan.js'
import { formatVerification, verifyPlan } from './verify.js'
import { sessionCwd } from './service.js'
import { buildGoalGraphMermaid } from './goal-graph.js'

function requireString(value, name) {
  if (typeof value !== 'string' || value === '') throw new Error(`${name} is required`)
  return value
}

function requireNumber(value, name) {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 1) throw new Error(`${name} must be a positive number`)
  return value
}

async function resolvePlanArgs(analyzer, args) {
  if (args.plan !== undefined) {
    let plan = args.plan
    if (typeof plan === 'string') {
      try {
        plan = JSON.parse(plan)
      } catch (error) {
        throw new Error(`plan is not valid JSON: ${error.message}`)
      }
    }
    const planPath = args.plan_path ?? DEFAULT_PLAN_PATH
    const planRel = analyzer.resolveInput(planPath).rel
    return { plan, planRel }
  }
  return await readPlan(analyzer, args.plan_path ?? DEFAULT_PLAN_PATH)
}

/** Execute one read-only tree_sitter action. */
export async function runTreeSitterAction(analyzer, args) {
  const action = requireString(args.action, 'action')
  switch (action) {
    case 'languages': {
      const languages = listLanguages()
      return {
        text: languages.map(language => `- ${language.id}: ${language.label} (${language.extensions.join(', ')})`).join('\n'),
      }
    }
    case 'patterns': {
      const patterns = await getPatterns(analyzer)
      return { text: formatPatterns(patterns) }
    }
    case 'project': {
      const profile = await buildProjectProfile(analyzer, { scope: args.scope })
      return { text: formatProjectProfile(profile, args.detail) }
    }
    case 'outline': {
      const resolved = analyzer.resolveInput(requireString(args.file_path, 'file_path'))
      const doc = await analyzer.getDocument(resolved.rel)
      return { text: formatOutline(extractOutline(doc)) }
    }
    case 'node': {
      const resolved = analyzer.resolveInput(requireString(args.file_path, 'file_path'))
      const doc = await analyzer.getDocument(resolved.rel)
      return { text: formatNode(describeNode(doc, requireNumber(args.line, 'line'), requireNumber(args.column, 'column'))) }
    }
    case 'context': {
      const resolved = analyzer.resolveInput(requireString(args.file_path, 'file_path'))
      const doc = await analyzer.getDocument(resolved.rel)
      const maxChars = args.max_chars === undefined ? 4000 : requireNumber(args.max_chars, 'max_chars')
      return { text: formatContext(contextAt(doc, requireNumber(args.line, 'line'), requireNumber(args.column, 'column'), maxChars)) }
    }
    case 'search': {
      const result = await searchWorkspace(analyzer, {
        filePath: requireString(args.file_path, 'file_path'),
        pattern: args.pattern,
        query: args.query,
        language: args.language,
        capture: args.capture,
        limit: args.limit,
      })
      return { text: formatSearch(result) }
    }
    case 'impact': {
      const files = Array.isArray(args.files) ? args.files : []
      const symbols = Array.isArray(args.symbols) ? args.symbols : []
      if (files.length === 0 && symbols.length === 0) throw new Error('impact needs files or symbols')
      const impact = await computeImpact(analyzer, { files, symbols, scope: args.scope })
      return { text: formatImpact(impact) }
    }
    case 'cache': {
      const operation = args.cache_action ?? 'status'
      if (operation === 'clear') {
        await clearAnalysisCache(analyzer)
        return { text: 'Analysis cache cleared.' }
      }
      if (operation === 'refresh') {
        const profile = await buildProjectProfile(analyzer, { scope: args.scope })
        const cache = await analysisCacheStatus(analyzer)
        return {
          text: `Analysis cache refreshed: files=${profile.files.parsed}, entries=${cache.entries}, hits=${profile.cache.hits}, misses=${profile.cache.misses}, updated=${profile.cache.updated}`,
        }
      }
      const status = await analysisCacheStatus(analyzer)
      return {
        text: [
          `Analysis cache: ${status.path}`,
          `version=${status.version}; entries=${status.entries}; updatedAt=${status.updatedAt ?? 'never'}; fingerprint=${status.fingerprint}`,
        ].join('\n'),
      }
    }
    case 'check': {
      const resolved = analyzer.resolveInput(requireString(args.file_path, 'file_path'))
      let doc
      let temporary = false
      if (typeof args.text === 'string') {
        doc = await analyzer.parseText(resolved.rel, args.text)
        temporary = true
      } else {
        doc = await analyzer.getDocument(resolved.rel)
      }
      try {
        const syntax = collectSyntaxDiagnostics(doc)
        const rules = await getRules(analyzer)
        const patterns = await getPatterns(analyzer)
        const ruleDiagnostics = await collectRuleDiagnostics(doc, rules, patterns, 100)
        const diagnostics = [...syntax, ...ruleDiagnostics].sort((a, b) => a.range.startIndex - b.range.startIndex)
        return { text: formatDiagnostics(diagnostics, resolved.rel) }
      } finally {
        if (temporary) disposeDocument(doc)
      }
    }
    default:
      throw new Error(`Unknown tree_sitter action: ${action}`)
  }
}

/** Execute one plan/monitor/verify action. */
export async function runDevAction(analyzer, args) {
  const action = requireString(args.action, 'action')
  switch (action) {
    case 'plan_draft': {
      const draft = await planDraft(analyzer, {
        requirement: requireString(args.requirement, 'requirement'),
        scope: args.scope,
      })
      return { text: formatPlanDraft(draft) }
    }
    case 'plan_validate': {
      const { plan, planRel } = await resolvePlanArgs(analyzer, args)
      const result = await validateAndBaseline(plan, analyzer, planRel)
      const lines = [
        `Plan: ${planRel}`,
        `Valid: ${result.ok ? 'YES' : 'NO'}`,
      ]
      if (result.errors.length > 0) {
        lines.push('Errors:')
        for (const error of result.errors) lines.push(`- ${error}`)
      }
      if (result.warnings.length > 0) {
        lines.push('Warnings:')
        for (const warning of result.warnings) lines.push(`- ${warning}`)
      }
      if (result.ok) {
        lines.push(`Baseline recorded at ${result.baseline.validatedAt}; files snapshotted: ${Object.keys(result.baseline.files).length}`)
      }
      if (result.review !== undefined) {
        lines.push('')
        lines.push(formatReview(result.review))
      }
      return { text: lines.join('\n') }
    }
    case 'review': {
      const { plan, planRel } = await resolvePlanArgs(analyzer, args)
      const result = await validatePlanShape(plan, analyzer)
      return { text: `Plan: ${planRel}\n${formatReview(result.review)}` }
    }
    case 'execution': {
      const { plan, planRel } = await resolvePlanArgs(analyzer, args)
      const result = buildExecutionPlan(plan, analyzer)
      if (!result.ok) return { text: `Plan: ${planRel}\nExecution plan failed:\n${result.errors.map(error => `- ${error}`).join('\n')}` }
      const lines = [`Plan: ${planRel}`, 'Execution order:']
      for (const item of result.execution) lines.push(`${item.order}. ${item.action} ${item.file}`)
      lines.push('JSON:')
      lines.push(JSON.stringify(result.execution, null, 2))
      return { text: lines.join('\n') }
    }
    case 'graph': {
      const { plan, planRel } = await resolvePlanArgs(analyzer, args)
      return { text: `Plan: ${planRel}\n${buildGoalGraphMermaid(plan)}` }
    }
    case 'status': {
      const status = await computeStatus(analyzer, args.plan_path ?? DEFAULT_PLAN_PATH)
      return { text: formatStatus(status) }
    }
    case 'verify': {
      const report = await verifyPlan(analyzer, args.plan_path ?? DEFAULT_PLAN_PATH, Array.isArray(args.evidence) ? args.evidence : [])
      return { text: formatVerification(report) }
    }
    default:
      throw new Error(`Unknown tree_sitter_dev action: ${action}`)
  }
}

/** Execute one preview-only edit action. */
export async function runEditAction(analyzer, args) {
  const action = requireString(args.action, 'action')
  switch (action) {
    case 'rewrite': {
      const preview = await rewritePreview(analyzer, {
        filePath: requireString(args.file_path, 'file_path'),
        pattern: args.pattern,
        query: args.query,
        language: args.language,
        replacement: args.replacement,
        capture: args.capture,
        limit: args.limit,
      })
      return { text: formatEditPreview(preview) }
    }
    case 'rename': {
      const preview = await renamePreview(analyzer, {
        filePath: requireString(args.file_path, 'file_path'),
        symbol: requireString(args.symbol, 'symbol'),
        newName: requireString(args.new_name, 'new_name'),
      })
      return { text: formatEditPreview(preview) }
    }
    default:
      throw new Error(`Unknown tree_sitter_edit action: ${action}`)
  }
}

const OUTPUT = {
  schema: { type: 'object', properties: { text: { type: 'string' } } },
  render: (_args, value) => [{ type: 'text', text: value?.text ?? '' }],
}

const COMMON_READ_PROPERTIES = {
  action: { type: 'string', required: true, description: 'Operation to run.' },
  file_path: { type: 'string', description: 'Workspace-relative or absolute file/directory path.' },
  line: { type: 'number', description: 'One-based line.' },
  column: { type: 'number', description: 'One-based column.' },
  pattern: { type: 'string', description: 'Built-in pattern id.' },
  query: { type: 'string', description: 'SCM query source.' },
  language: { type: 'string', description: 'Language id for a query.' },
  capture: { type: 'string', description: 'Only return matches containing this capture name.' },
  limit: { type: 'number', description: 'Maximum matches.' },
  max_chars: { type: 'number', description: 'Maximum context characters.' },
  text: { type: 'string', description: 'Unsaved text to check.' },
  scope: { type: 'string', description: 'Workspace-relative directory scope.' },
  detail: { type: 'string', enum: ['summary', 'components', 'endpoints', 'bpmn', 'docs', 'imports', 'symbols'], description: 'Project detail section.' },
  files: { type: 'array', items: { type: 'string' }, description: 'Target files for impact.' },
  symbols: { type: 'array', items: { type: 'string' }, description: 'Target symbol names for impact.' },
}

/** Build the read-only tree_sitter tool. */
export function createTreeSitterTool(ctx, service, notifier) {
  return {
    name: 'tree_sitter',
    description: 'Read-only tree-sitter structural analysis for application development. Use it to understand an existing project and locate code before planning or editing. Actions: languages; patterns; project (scope/detail) for a project profile; outline file_path; node file_path line column; search file_path with pattern or query (+language/capture/limit); context file_path line column; impact files/symbols; check file_path (+text) for syntax and rule diagnostics; cache with cache_action status|refresh|clear for the persistent AST-analysis cache. Positions are 1-based line and column. Workspace .tree-sitter/patterns/*.json packs are included in patterns/search.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['action'],
      properties: {
        ...COMMON_READ_PROPERTIES,
        action: { type: 'string', required: true, enum: ['languages', 'patterns', 'project', 'outline', 'node', 'search', 'context', 'impact', 'check', 'cache'] },
        cache_action: { type: 'string', enum: ['status', 'refresh', 'clear'], description: 'Cache operation for action=cache.' },
      },
    },
    output: OUTPUT,
    isConcurrencySafe: () => true,
    presentCall: args => ({ card: 'generic', title: `tree_sitter | ${String(args?.action ?? 'action')}`, kind: 'read' }),
    async execute(args, exec) {
      notifier?.track(exec?.agent)
      const analyzer = service.analyzerFor(requireWorkingDirectory(ctx, exec))
      return await runTreeSitterAction(analyzer, args)
    },
  }
}

/** Build the plan/monitor/verify tool. */
export function createTreeSitterDevTool(ctx, service, notifier) {
  return {
    name: 'tree_sitter_dev',
    description: 'Plan, monitor, and verify development work with tree-sitter. Workflow: understand with tree_sitter; write a goal graph/plan JSON to .tree-sitter/plan.json; call plan_validate to check it and record a baseline; call execution to derive dependency-sorted file operations; implement; call status while working; run tests; call verify with test evidence. Actions: plan_draft requirement (+scope) returns candidate facts and an empty goal-graph skeleton; plan_validate plan_path or inline plan; review plan_path or inline plan; execution plan_path or inline plan; graph plan_path or inline plan returns Mermaid; status plan_path; verify plan_path + evidence. Goal graph fields: requirement, context[], clarifications[], roles[{id,name,responsibility,interactions[]}], dataStructures[{id,name,fields[]}], interactions[{id,name,from,to,dataStructures[]}], files[{path,change,dependsOn[],carriers[{id,role,kind,name}],methods[{id,interaction,carrier,name,inputs[],outputs[]}]}], execution[{order,file,action}], acceptance[{id,text,checks[]}], tasks[{id,title,files,acs,dependsOn}]. Check types: file, symbol, annotation, component, query, syntax, test. Test checks need evidence entries {acId, command, exitCode}. verify is structural plus caller-supplied test evidence; it does not run commands. No source files are written; only the plugin baseline under DSH_HOME.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['action'],
      properties: {
        action: { type: 'string', required: true, enum: ['plan_draft', 'plan_validate', 'review', 'execution', 'graph', 'status', 'verify'] },
        requirement: { type: 'string', description: 'Requirement text for plan_draft.' },
        scope: { type: 'string', description: 'Workspace-relative directory scope.' },
        plan_path: { type: 'string', description: 'Plan path, default .tree-sitter/plan.json.' },
        plan: { type: 'json', description: 'Inline plan object instead of a plan file.' },
        evidence: { type: 'array', items: { type: 'object', additionalProperties: true }, description: 'Test evidence entries {acId, command, exitCode}.' },
      },
    },
    output: OUTPUT,
    guidance: {
      section: 'tree-sitter-workflow',
      order: 'TOOLS_SDK',
      text: 'For application development use the tree-sitter loop: understand the existing project with tree_sitter (project/search/context/impact); write a goal graph to .tree-sitter/plan.json with roles, interactions, data structures, file carriers/methods, dependencies, acceptance checks and tasks; review it with tree_sitter_dev review; validate it with plan_validate; derive the dependency-sorted execution plan with execution; implement in that order; monitor with status; then run tests and call verify with evidence. Use tree_sitter_edit for previews only; apply changes with the standard edit tool.',
    },
    presentCall: args => ({ card: 'generic', title: `tree_sitter_dev | ${String(args?.action ?? 'action')}`, kind: args?.action === 'verify' ? 'read' : 'edit' }),
    async execute(args, exec) {
      notifier?.track(exec?.agent)
      const analyzer = service.analyzerFor(requireWorkingDirectory(ctx, exec))
      return await runDevAction(analyzer, args)
    },
  }
}

/** Build the preview-only edit tool. */
export function createTreeSitterEditTool(ctx, service, notifier) {
  return {
    name: 'tree_sitter_edit',
    description: 'Preview-only tree-sitter rewrites. Never writes files. rewrite uses pattern or query with language and replacement (capture placeholders like $fn or $1; $0 is the whole match; capture selects the replaced capture). rename is a syntactic name-based rename in one file. Returns edits, a unified diff, and syntax diagnostics after reparsing. Apply with the standard edit tool.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['action'],
      properties: {
        action: { type: 'string', required: true, enum: ['rewrite', 'rename'] },
        file_path: { type: 'string', description: 'Workspace-relative or absolute file path.' },
        pattern: { type: 'string', description: 'Built-in pattern id for rewrite.' },
        query: { type: 'string', description: 'SCM query source for rewrite.' },
        language: { type: 'string', description: 'Language id for the query.' },
        replacement: { type: 'string', description: 'Replacement template with $capture placeholders.' },
        capture: { type: 'string', description: 'Capture name to replace; omit to replace the whole match.' },
        symbol: { type: 'string', description: 'Identifier to rename.' },
        new_name: { type: 'string', description: 'New identifier name.' },
        limit: { type: 'number', description: 'Maximum matches.' },
      },
    },
    output: OUTPUT,
    isConcurrencySafe: () => true,
    presentCall: args => ({ card: 'generic', title: `tree_sitter_edit | ${String(args?.action ?? 'action')}`, kind: 'edit' }),
    async execute(args, exec) {
      notifier?.track(exec?.agent)
      const analyzer = service.analyzerFor(requireWorkingDirectory(ctx, exec))
      return await runEditAction(analyzer, args)
    },
  }
}

function requireWorkingDirectory(ctx, exec) {
  // Kept as a small wrapper so tool registration and tests use the same source.
  return sessionCwd(ctx, exec)
}
