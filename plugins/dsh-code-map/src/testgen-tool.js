/**
 * Model-facing `generate_tests` tool.
 *
 * Test cases come from the function's control-flow report: every branch and
 * loop edge becomes a case, throw sites become error-path cases, and the
 * boundary goal adds comparison boundaries. The generated code is a starting
 * point; assertions must be filled in and run.
 */

import { basename } from 'node:path'

const FRAMEWORKS = ['vitest', 'jest', 'pytest', 'go', 'rust']
const MAX_CASES = 40

export const GENERATE_TESTS_DESCRIPTION = `Generate a test skeleton from one symbol's control-flow report.

Each control-flow branch and loop edge becomes a test case, each throw site becomes an error-path case, and coverage_goal=boundary adds comparison boundaries plus empty and zero inputs. The result is compile-valid starter code: each generated test fails with a TODO until its arrange/act/expect body is filled in and run.

The report is the same one code_map operation=control_flow returns: blocks, edges, calls, returns, throws, and metrics. Use control_flow directly when you need the raw structure. Supports TypeScript/JavaScript (vitest or jest), Python (pytest), Go (go test), and Rust (cargo test).`

export const GENERATE_TESTS_PARAMETERS = {
  type: 'object',
  additionalProperties: false,
  properties: {
    file_path: { type: 'string', description: 'Source file containing the symbol.' },
    symbol_name: { type: 'string', description: 'Function or method name.' },
    carrier: { type: 'string', description: 'Class/interface carrier, or "top".' },
    framework: {
      type: 'string',
      enum: FRAMEWORKS,
      description: 'Target test framework. Defaults to the language convention.',
    },
    coverage_goal: {
      type: 'string',
      enum: ['branches', 'boundary', 'happy-path'],
      description: 'branches covers every branch and loop edge; boundary adds comparison boundaries and empty/zero inputs; happy-path emits the baseline only.',
    },
  },
  required: ['file_path', 'symbol_name'],
}

/**
 * Escape a value for a single-quoted JavaScript string.
 * @param {string} value Raw text.
 * @returns {string} Escaped text.
 */
function escapeQuote(value) {
  return String(value).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r?\n/g, ' ')
}

/**
 * Turn a symbol name into an identifier-safe test name.
 * @param {string} name Symbol name.
 * @returns {string} Identifier-safe name.
 */
function safeIdentifier(name) {
  const cleaned = String(name).replace(/[^A-Za-z0-9_]/g, '_')
  return cleaned === '' ? 'symbol' : cleaned
}

/**
 * Build test cases from a control-flow report.
 *
 * Every condition block contributes one case per outgoing branch edge (true,
 * false, case, or default); throw sites become error-path cases. The baseline
 * happy path is always first.
 * @param {object} report Control-flow report from `controlFlowFor`.
 * @param {'branches'|'boundary'|'happy-path'} [coverageGoal] Coverage goal.
 * @returns {{kind: string, goal: string, detail: string, line: number}[]} Test cases.
 */
export function casesFromControlFlow(report, coverageGoal = 'branches') {
  const entry = report.blocks.find(block => block.kind === 'entry')
  const exit = report.blocks.find(block => block.kind === 'exit')
  const cases = [{
    kind: 'happy-path',
    goal: 'happy path: valid input reaches a normal return',
    detail: `walk ${entry?.id ?? 'entry'} -> ${exit?.id ?? 'exit'}`,
    line: report.symbol.line,
  }]
  if (coverageGoal === 'happy-path') return cases
  const blocks = new Map(report.blocks.map(block => [block.id, block]))
  for (const block of report.blocks) {
    if (block.kind !== 'condition') continue
    const isLoop = block.label.startsWith('loop ')
    for (const edge of report.edges) {
      if (edge.from !== block.id) continue
      const label = edge.label ?? 'always'
      if (label === 'always' || label === 'back') continue
      const target = blocks.get(edge.to)
      const action = isLoop
        ? (label === 'true' ? 'enter the loop body' : 'skip the loop')
        : (label === 'true' ? 'take the true branch' : label === 'false' ? 'take the false branch' : `take the ${label} branch`)
      cases.push({
        kind: isLoop ? 'loop' : 'branch',
        goal: `${isLoop ? 'loop' : 'decision'} ${block.id} L${block.line}: ${block.label} -> ${action}`,
        detail: `edge ${block.id} -> ${edge.to}${target === undefined ? '' : ` (${target.label})`}`,
        line: block.line,
      })
    }
  }
  for (const line of report.throws ?? []) {
    cases.push({
      kind: 'throw',
      goal: `throw path at L${line}`,
      detail: 'expect the error and assert its type or message',
      line,
    })
  }
  if (coverageGoal === 'boundary') {
    const boundaryPattern = /[<>=!]=?|\blength\b|\bempty\b|\bnull\b|\bundefined\b|\bzero\b/i
    for (const block of report.blocks) {
      if (block.kind !== 'condition' || !boundaryPattern.test(block.label)) continue
      cases.push({
        kind: 'boundary',
        goal: `boundary ${block.id} L${block.line}: ${block.label}`,
        detail: 'use the boundary value, one below, and one above',
        line: block.line,
      })
    }
    cases.push({ kind: 'boundary', goal: 'empty input', detail: 'call with empty strings, arrays, or objects', line: report.symbol.line })
    cases.push({ kind: 'boundary', goal: 'zero or missing input', detail: 'call with 0, null, undefined, or omitted arguments', line: report.symbol.line })
  }
  return cases
}

/**
 * Render a test skeleton.
 * @param {object} options Generation options.
 * @returns {string} Test source.
 */
function skeleton(options) {
  const { name, file, framework, cases, params, report, packageName } = options
  const stem = file.replace(/\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|py|go|rs)$/, '')
  const moduleName = basename(stem)
  const identifier = safeIdentifier(name)
  const argumentNote = params.length === 0 ? 'no arguments' : params.join(', ')
  const flowLine = `control flow: ${report.blocks.length} blocks, ${report.edges.length} edges, ${report.calls.length} call(s), ${report.returns.length} return(s), ${report.throws.length} throw(s)`
  if (framework === 'pytest') {
    const lines = [`from ${safeIdentifier(moduleName)} import ${name}`, '', `# ${flowLine}`]
    for (const [index, testCase] of cases.entries()) {
      lines.push('')
      lines.push(`def test_${identifier}_${index + 1}():`)
      lines.push(`    # ${testCase.goal}`)
      lines.push(`    # ${testCase.detail}`)
      lines.push('    # arrange')
      lines.push(testCase.kind === 'throw'
        ? `    # act: with pytest.raises(Exception): ${name}(${argumentNote})`
        : `    # act: result = ${name}(${argumentNote})`)
      lines.push("    raise NotImplementedError('TODO: implement this test')")
    }
    return lines.join('\n')
  }
  if (framework === 'go') {
    const title = identifier.charAt(0).toUpperCase() + identifier.slice(1)
    const lines = [`package ${packageName ?? 'main'}`, '', 'import "testing"', '', `// ${flowLine}`]
    for (const [index, testCase] of cases.entries()) {
      lines.push('', `func Test${title}${index + 1}(t *testing.T) {`)
      lines.push(`\t// ${testCase.goal}`)
      lines.push(`\t// ${testCase.detail}`)
      lines.push('\tt.Fatal("TODO: implement this test")')
      lines.push('}')
    }
    return lines.join('\n')
  }
  if (framework === 'rust') {
    const lines = ['#[cfg(test)]', 'mod tests {', '    use super::*;', '', `    // ${flowLine}`]
    for (const [index, testCase] of cases.entries()) {
      lines.push('', '    #[test]', `    fn ${identifier}_${index + 1}() {`)
      lines.push(`        // ${testCase.goal}`)
      lines.push(`        // ${testCase.detail}`)
      lines.push('        panic!("TODO: implement this test");')
      lines.push('    }')
    }
    lines.push('}')
    return lines.join('\n')
  }
  const lines = [
    `import { ${name} } from './${moduleName}'`,
    '',
    `// ${flowLine}`,
    `describe('${escapeQuote(name)}', () => {`,
  ]
  for (const [index, testCase] of cases.entries()) {
    const isThrow = testCase.kind === 'throw'
    lines.push(`  it('${escapeQuote(`${index + 1}: ${testCase.goal}`)}', () => {`)
    lines.push(`    // ${testCase.detail}`)
    lines.push('    // arrange')
    lines.push(isThrow
      ? `    // act: expect(() => ${name}(${argumentNote})).toThrow()`
      : `    // act: const result = ${name}(${argumentNote})`)
    lines.push('    // assert: replace this placeholder with the expected behavior.')
    lines.push("    throw new Error('TODO: implement this test')")
    lines.push('  })')
  }
  lines.push('})')
  return lines.join('\n')
}

/**
 * Create the `generate_tests` tool definition.
 * @param {object} deps Tool dependencies.
 * @param {object} deps.ctx Cordis context with `workingDirectory`.
 * @param {(workspaceRoot: string) => import('./service.js').WorkspaceCodeMap} deps.indexFor Workspace index resolver.
 * @returns {object} Registry-ready tool definition.
 */
export function createGenerateTestsTool({ ctx, indexFor }) {
  return {
    name: 'generate_tests',
    description: GENERATE_TESTS_DESCRIPTION,
    parameters: GENERATE_TESTS_PARAMETERS,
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
      if (workspaceRoot === undefined) throw new Error('generate_tests requires a session workspace directory')
      const index = indexFor(workspaceRoot)
      const file = String(args.file_path).replace(/\\/g, '/')
      await index.ensureIndexed({ budgetMs: index.settings.queryBudgetMs, focusFiles: [file] })
      const result = index.controlFlow(args.symbol_name, file, args.carrier)
      if (result.status === 'not_found') throw new Error(`No symbol found for "${args.symbol_name}" in ${file}`)
      if (result.status === 'ambiguous') {
        const candidates = result.candidates.map(candidate => `  ${candidate.carrier}.${candidate.name}${candidate.signature ?? ''} (${candidate.file}:${candidate.line})`).join('\n')
        throw new Error(`Symbol "${args.symbol_name}" is ambiguous:\n${candidates}\nProvide carrier.`)
      }
      if (result.status === 'not_indexed') throw new Error(`File is not indexed: ${result.reason}`)
      if (result.status === 'unavailable') throw new Error(`Control flow unavailable: ${result.reason}`)
      const report = result.report
      const goal = args.coverage_goal ?? 'branches'
      const allCases = casesFromControlFlow(report, goal)
      const cases = allCases.slice(0, MAX_CASES)
      const framework = args.framework ?? (file.endsWith('.py')
        ? 'pytest'
        : file.endsWith('.go')
          ? 'go'
          : file.endsWith('.rs')
            ? 'rust'
            : 'vitest')
      const params = report.parameters ?? []
      let packageName
      if (framework === 'go') {
        const source = index.loadTree(file)?.source ?? ''
        packageName = source.match(/^\s*package\s+([A-Za-z_]\w*)/m)?.[1] ?? 'main'
      }
      const code = skeleton({ name: report.symbol.name, file, framework, cases, params, report, packageName })
      const parseError = report.diagnostics.some(diagnostic => diagnostic.code === 'parse_error')
      const branchCases = cases.filter(testCase => testCase.kind === 'branch' || testCase.kind === 'loop').length
      const confidence = parseError
        ? 'low (syntax tree contains error nodes; control flow may be incomplete)'
        : branchCases > 0
          ? 'high (control flow supplies branch and loop paths)'
          : 'medium (control flow has no branch blocks; coverage relies on the happy path)'
      const callSummary = report.calls.slice(0, 8).map(call => `${call.name} L${call.line} (${call.args} arg(s))`).join(', ')
      const omitted = allCases.length - cases.length
      return [
        `Generated ${cases.length}${omitted > 0 ? ` of ${allCases.length}` : ''} test case(s) for '${report.symbol.name}'`,
        ...(result.matchedBySubstring === true ? [`Note: matched "${report.symbol.name}" by substring, not an exact symbol name.`] : []),
        `Coverage goal: ${goal}`,
        `Framework: ${framework}`,
        'Skeletons are compile-valid placeholders that fail with a TODO until filled in.',
        `Parameters: ${params.length === 0 ? 'none' : params.join(', ')}`,
        `Control flow: ${report.blocks.length} blocks, ${report.edges.length} edges, ${branchCases} branch case(s), ${report.returns.length} return(s), ${report.throws.length} throw(s), cyclomatic=${report.metrics.cyclomaticComplexity}`,
        `Calls: ${callSummary === '' ? 'none' : callSummary}`,
        `Confidence: ${confidence}${omitted > 0 ? `; ${omitted} case(s) beyond the ${MAX_CASES}-case limit were omitted` : ''}`,
        '',
        '---',
        code,
      ].join('\n')
    },
  }
}
