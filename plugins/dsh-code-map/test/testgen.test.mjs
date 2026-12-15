import assert from 'node:assert/strict'
import test from 'node:test'
import { WorkspaceCodeMap } from '../src/service.js'
import { createGenerateTestsTool } from '../src/testgen-tool.js'
import { languageForPath } from '../src/languages.js'
import { parseSource } from '../src/treesitter.js'
import { makeWorkspace } from './helpers.mjs'

const signal = new AbortController().signal

const SAMPLE = `export function greet(name: string): string {
  if (!name) {
    throw new Error('name required')
  }
  let out = ''
  for (let index = 0; index < name.length; index += 1) {
    out += name[index].toUpperCase()
  }
  return out
}
`

/**
 * Create the tool over one workspace.
 * @param {Record<string, string>} files Workspace files.
 * @param {object} [settings] Index settings.
 * @returns {Promise<{tool: object, index: object, cleanup: () => Promise<void>}>} Fixture.
 */
async function withTool(files, settings = {}) {
  const workspace = await makeWorkspace(files)
  const index = new WorkspaceCodeMap(workspace.root, { stateDir: workspace.stateDir, indexBudgetMs: 60_000, ...settings })
  const tool = createGenerateTestsTool({ ctx: { workingDirectory: { ensure: async () => workspace.root } }, indexFor: () => index })
  return {
    tool,
    index,
    cleanup: async () => {
      index.close()
      await workspace.cleanup()
    },
  }
}

test('test cases come from the control-flow report', async () => {
  const { tool, cleanup } = await withTool({ 'a.ts': SAMPLE })
  try {
    const output = await tool.execute({ file_path: 'a.ts', symbol_name: 'greet' }, { agent: { id: 's' }, signal })
    assert.match(output, /Generated 6 test case\(s\) for 'greet'/)
    assert.match(output, /Control flow: \d+ blocks, \d+ edges, 4 branch case\(s\)/)
    assert.match(output, /decision b2 L2: if \(!name\) -> take the true branch/)
    assert.match(output, /decision b2 L2: if \(!name\) -> take the false branch/)
    assert.match(output, /loop b\d+ L6: loop \(index < name\.length\) -> enter the loop body/)
    assert.match(output, /throw path at L3/)
    assert.match(output, /expect\(\(\) => greet\(name\)\)\.toThrow\(\)/)
    assert.match(output, /cyclomatic=/)
  } finally {
    await cleanup()
  }
})

test('generated vitest code parses as TypeScript', async () => {
  const { tool, cleanup } = await withTool({ 'a.ts': SAMPLE })
  try {
    const output = await tool.execute({ file_path: 'a.ts', symbol_name: 'greet' }, { agent: { id: 's' }, signal })
    const code = output.slice(output.indexOf('\n---\n') + 5)
    const language = languageForPath('sample.test.ts')
    const tree = await parseSource(language, code)
    try {
      assert.equal(tree.rootNode.hasError, false, code)
    } finally {
      tree.delete()
    }
  } finally {
    await cleanup()
  }
})

test('boundary adds comparison boundaries and empty/zero inputs', async () => {
  const { tool, cleanup } = await withTool({ 'a.ts': SAMPLE })
  try {
    const output = await tool.execute({ file_path: 'a.ts', symbol_name: 'greet', coverage_goal: 'boundary' }, { agent: { id: 's' }, signal })
    assert.match(output, /boundary b2 L2: if \(!name\)/)
    assert.match(output, /boundary b\d+ L6: loop \(index < name\.length\)/)
    assert.match(output, /empty input/)
    assert.match(output, /zero or missing input/)
  } finally {
    await cleanup()
  }
})

test('happy-path emits only the baseline case', async () => {
  const { tool, cleanup } = await withTool({ 'a.ts': SAMPLE })
  try {
    const output = await tool.execute({ file_path: 'a.ts', symbol_name: 'greet', coverage_goal: 'happy-path' }, { agent: { id: 's' }, signal })
    assert.match(output, /Generated 1 test case\(s\)/)
    assert.doesNotMatch(output, /decision b/)
  } finally {
    await cleanup()
  }
})

test('python, go, and rust skeletons follow their frameworks', async () => {
  const { tool, cleanup } = await withTool({
    'c.py': 'def run(value):\n    if value:\n        return value\n    return None\n',
    'd.go': 'package main\n\nfunc run(value int) int {\n\tif value > 0 {\n\t\treturn value\n\t}\n\treturn 0\n}\n',
    'e.rs': 'fn run(value: i32) -> i32 {\n    if value > 0 {\n        return value\n    }\n    0\n}\n',
  })
  try {
    const python = await tool.execute({ file_path: 'c.py', symbol_name: 'run' }, { agent: { id: 's' }, signal })
    assert.match(python, /Framework: pytest/)
    assert.match(python, /def test_run_1\(\):/)
    assert.match(python, /from c import run/)

    const go = await tool.execute({ file_path: 'd.go', symbol_name: 'run' }, { agent: { id: 's' }, signal })
    assert.match(go, /Framework: go/)
    assert.match(go, /func TestRun1\(t \*testing\.T\)/)

    const rust = await tool.execute({ file_path: 'e.rs', symbol_name: 'run' }, { agent: { id: 's' }, signal })
    assert.match(rust, /Framework: rust/)
    assert.match(rust, /fn run_1\(\)/)
  } finally {
    await cleanup()
  }
})

test('ambiguous and missing symbols are refused', async () => {
  const { tool, cleanup } = await withTool({
    'a.ts': `${SAMPLE}\nexport class Greeter {\n  hello(): string {\n    return 'x'\n  }\n}\n\nexport class Other {\n  hello(): string {\n    return 'y'\n  }\n}\n`,
  })
  try {
    await assert.rejects(
      () => tool.execute({ file_path: 'a.ts', symbol_name: 'hello' }, { agent: { id: 's' }, signal }),
      /ambiguous/,
    )
    await assert.rejects(
      () => tool.execute({ file_path: 'a.ts', symbol_name: 'missing' }, { agent: { id: 's' }, signal }),
      /No symbol found/,
    )
  } finally {
    await cleanup()
  }
})

test('nested JavaScript skeletons import relatively and contain no TypeScript annotations', async () => {
  const { tool, cleanup } = await withTool({
    'src/greet.js': 'export function greet(name) {\n  if (!name) {\n    throw new Error("name required")\n  }\n  return name\n}\n',
  })
  try {
    const output = await tool.execute({ file_path: 'src/greet.js', symbol_name: 'greet' }, { agent: { id: 's' }, signal })
    assert.match(output, /from '\.\/greet'/)
    assert.match(output, /throw new Error\('TODO: implement this test'\)/)
    assert.doesNotMatch(output, /: unknown/)
    const code = output.slice(output.indexOf('\n---\n') + 5)
    const tree = await parseSource(languageForPath('sample.test.js'), code)
    try {
      assert.equal(tree.rootNode.hasError, false, code)
    } finally {
      tree.delete()
    }
  } finally {
    await cleanup()
  }
})

test('Go skeletons use the source package name', async () => {
  const { tool, cleanup } = await withTool({
    'svc/run.go': 'package svc\n\nfunc run(value int) int {\n\tif value > 0 {\n\t\treturn value\n\t}\n\treturn 0\n}\n',
  })
  try {
    const output = await tool.execute({ file_path: 'svc/run.go', symbol_name: 'run' }, { agent: { id: 's' }, signal })
    assert.match(output, /package svc/)
    assert.match(output, /t\.Fatal\("TODO: implement this test"\)/)
  } finally {
    await cleanup()
  }
})
