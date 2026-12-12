/**
 * Model-facing `generate_tests` tool.
 *
 * Builds a branch-driven test skeleton from the stored syntax tree: one case
 * per branch condition plus a happy-path baseline, in the project's likely
 * test framework. It generates a starting point, not verified assertions.
 */

import { findDeclaration } from './ast-analysis.js'

const BRANCH_TYPES = new Set([
  'if_statement',
  'if_expression',
  'while_statement',
  'while_expression',
  'for_statement',
  'for_in_statement',
  'for_expression',
  'switch_statement',
  'switch_expression',
  'match_expression',
  'ternary_expression',
  'conditional_expression',
  'catch_clause',
])

export const GENERATE_TESTS_DESCRIPTION = `Generate a branch-driven test skeleton for one symbol from its syntax tree.

Each branch condition becomes a test case plus a happy-path baseline. The result is starter code: arrange/act/expect bodies are placeholders, and assertions must be filled in and run. Supports TypeScript/JavaScript (vitest or jest), Python (pytest), Go (go test), and Rust (cargo test).`

export const GENERATE_TESTS_PARAMETERS = {
  type: 'object',
  additionalProperties: false,
  properties: {
    file_path: { type: 'string', description: 'Source file containing the symbol.' },
    symbol_name: { type: 'string', description: 'Function or method name.' },
    carrier: { type: 'string', description: 'Class/interface carrier, or "top".' },
    framework: {
      type: 'string',
      enum: ['vitest', 'jest', 'pytest', 'go', 'rust'],
      description: 'Target test framework. Defaults to the language convention.',
    },
    coverage_goal: {
      type: 'string',
      enum: ['branches', 'boundary', 'happy-path'],
      description: 'branches covers every branch; boundary adds empty/zero edges; happy-path emits the baseline only.',
    },
  },
  required: ['file_path', 'symbol_name'],
}

/** @param {any} node tree-sitter node. */
function children(node) {
  const out = []
  for (let index = 0; index < node.childCount; index++) {
    const child = node.child(index)
    if (child !== null) out.push(child)
  }
  return out
}

/** @param {any} node tree-sitter node. */
function conditionText(node) {
  const condition = node.childForFieldName('condition')
  if (condition !== null) return condition.text
  const right = node.childForFieldName('right')
  if (right !== null) return right.text
  return node.text.slice(0, 60)
}

/** @param {any} declaration Declaration node. */
function collectBranches(declaration) {
  const branches = []
  const walk = node => {
    if (BRANCH_TYPES.has(node.type)) {
      branches.push({ condition: conditionText(node).replace(/\s+/g, ' ').trim(), line: node.startPosition.row + 1 })
    }
    for (const child of children(node)) {
      if (child.isNamed) walk(child)
    }
  }
  walk(declaration)
  return branches
}

/** @param {any} declaration Declaration node. */
function parameterNames(declaration) {
  const params = declaration.childForFieldName('parameters')
  if (params === null) return []
  return children(params)
    .filter(child => child.isNamed)
    .map(child => child.childForFieldName('pattern')?.text ?? child.childForFieldName('name')?.text ?? child.text.replace(/:.*$/, ''))
}

/**
 * Render a test skeleton.
 * @param {object} options Generation options.
 * @returns {string} Test source.
 */
function skeleton(options) {
  const { name, file, framework, branches, goals } = options
  const importPath = file.replace(/\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|py|go|rs)$/, '')
  if (framework === 'pytest') {
    const lines = [`from ${importPath.replace(/\//g, '.')} import ${name}`, '']
    for (const [index, goal] of goals.entries()) {
      lines.push(`def test_${name}_${index + 1}():`)
      lines.push(`    # ${goal}`)
      lines.push('    # arrange')
      lines.push(`    result = ${name}()`)
      lines.push('    # assert')
      lines.push('    assert result is not None')
      lines.push('')
    }
    return lines.join('\n')
  }
  if (framework === 'go') {
    const title = name.charAt(0).toUpperCase() + name.slice(1)
    const lines = ['package main', '', 'import "testing"', '']
    for (const [index, goal] of goals.entries()) {
      lines.push(`func Test${title}${index + 1}(t *testing.T) {`)
      lines.push(`\t// ${goal}`)
      lines.push('\tt.Log("TODO: assert")')
      lines.push('}')
      lines.push('')
    }
    return lines.join('\n')
  }
  if (framework === 'rust') {
    const lines = ['#[cfg(test)]', 'mod tests {', '    use super::*;', '']
    for (const [index, goal] of goals.entries()) {
      lines.push('    #[test]')
      lines.push(`    fn ${name}_${index + 1}() {`)
      lines.push(`        // ${goal}`)
      lines.push('        // assert!(...)')
      lines.push('    }')
      lines.push('')
    }
    lines.push('}')
    return lines.join('\n')
  }
  const lines = [`import { ${name} } from '${importPath}'`, '', `describe('${name}', () => {`]
  for (const [index, goal] of goals.entries()) {
    lines.push(`  it('${index + 1}: ${goal.replace(/'/g, "\\'")}', () => {`)
    lines.push('    // arrange')
    lines.push(`    // const result = ${name}(${''})`)
    lines.push(`    expect(result).toBeDefined()`)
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
      const matches = index.findSymbols(args.symbol_name, { file, carrier: args.carrier })
      if (matches.length === 0) throw new Error(`No symbol found for "${args.symbol_name}" in ${file}`)
      if (matches.length > 1) {
        const candidates = index.candidates(matches).map(candidate => `  ${candidate.carrier}.${candidate.name} (${candidate.file}:${candidate.line})`)
        throw new Error(`Symbol "${args.symbol_name}" is ambiguous:\n${candidates.join('\n')}\nProvide carrier.`)
      }
      const symbol = matches[0]
      const tree = index.loadTree(file)
      if (tree === undefined) throw new Error(`No stored syntax tree for ${file}`)
      const declaration = findDeclaration(tree.root, symbol)
      if (declaration === undefined) throw new Error(`Declaration for ${symbol.name} not found`)
      const branches = collectBranches(declaration)
      const goal = args.coverage_goal ?? 'branches'
      const goals = goal === 'happy-path'
        ? ['happy path']
        : [...branches.map(branch => `branch at L${branch.line}: ${branch.condition}`), ...(goal === 'boundary' ? ['empty input', 'zero or missing input'] : [])]
      const framework = args.framework ?? (file.endsWith('.py')
        ? 'pytest'
        : file.endsWith('.go')
          ? 'go'
          : file.endsWith('.rs')
            ? 'rust'
            : 'vitest')
      const code = skeleton({ name: symbol.name, file, framework, branches, goals })
      const params = parameterNames(declaration)
      return [
        `Generated ${goals.length} test case(s) for '${symbol.name}'`,
        `Coverage goal: ${goal}`,
        `Framework: ${framework}`,
        `Parameters: ${params.length === 0 ? 'none' : params.join(', ')}`,
        `Confidence: ${branches.length > 0 ? 'medium (AST branch data available)' : 'low (no branch data; heuristic baseline)'}`,
        '',
        '---',
        code,
      ].join('\n')
    },
  }
}
