import assert from 'node:assert/strict'
import test from 'node:test'
import { resolve } from 'node:path'
import { WorkspaceCodeMap } from '../src/service.js'
import { createCodeMapTool } from '../src/tool.js'
import { makeWorkspace } from './helpers.mjs'

const signal = new AbortController().signal

async function withTool(run) {
  const workspace = await makeWorkspace()
  const index = new WorkspaceCodeMap(workspace.root, { stateDir: workspace.stateDir, indexBudgetMs: 60_000 })
  const ctx = {
    workingDirectory: {
      ensure: async () => workspace.root,
    },
  }
  const tool = createCodeMapTool({ ctx, indexFor: () => index })
  try {
    await run(tool, index, workspace)
  } finally {
    index.close()
    await workspace.cleanup()
  }
}

test('defines the code_map tool shape', () => {
  const tool = createCodeMapTool({ ctx: {}, indexFor: () => { throw new Error('unused') } })
  assert.equal(tool.name, 'code_map')
  assert.deepEqual(tool.parameters.required, ['operation'])
  assert.deepEqual(tool.parameters.properties.operation.enum, [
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
  ])
  assert.equal(tool.output.schema.type, 'string')
})

test('getSymbols returns JSON symbols', async () => {
  await withTool(async tool => {
    const output = await tool.execute({ operation: 'getSymbols', file_path: 'a.ts' }, { agent: { id: 's' }, signal })
    const symbols = JSON.parse(output)
    assert.ok(symbols.some(symbol => symbol.name === 'greet'))
    assert.ok(symbols.some(symbol => symbol.name === 'Greeter'))
  })
})

test('absolute paths resolve inside the workspace', async () => {
  await withTool(async (tool, index, workspace) => {
    const output = await tool.execute({ operation: 'getSymbols', file_path: resolve(workspace.root, 'a.ts') }, { agent: { id: 's' }, signal })
    assert.ok(JSON.parse(output).some(symbol => symbol.name === 'greet'))
  })
})

test('callees renders internal and external sections', async () => {
  await withTool(async tool => {
    const output = await tool.execute({ operation: 'callees', file_path: 'a.ts', symbol_name: 'greet' }, { agent: { id: 's' }, signal })
    assert.match(output, /Symbol: greet \(function\) in a\.ts:3/)
    assert.match(output, /Callees \(1 internal\):/)
    assert.match(output, /format \[calls\] if \(name\)/)
    assert.match(output, /External \(0\):/)
  })
})

test('ambiguous callees lists carriers and asks for one', async () => {
  await withTool(async tool => {
    const output = await tool.execute({ operation: 'callees', file_path: 'a.ts', symbol_name: 'hello' }, { agent: { id: 's' }, signal })
    assert.match(output, /is ambiguous/)
    assert.match(output, /Greeter/)
    assert.match(output, /Provide 'carrier'/)
  })
})

test('trace reports a path and hops', async () => {
  await withTool(async tool => {
    const output = await tool.execute({ operation: 'trace', file_path: 'a.ts', symbol_name: 'hello -> format', carrier: 'Greeter' }, { agent: { id: 's' }, signal })
    assert.match(output, /Path found \(2 hops\)/)
    assert.match(output, /hello -> greet -> format/)
  })
})

test('flow returns markdown-fenced mermaid', async () => {
  await withTool(async tool => {
    const output = await tool.execute({ operation: 'flow', file_path: 'a.ts', format: 'md' }, { agent: { id: 's' }, signal })
    assert.match(output, /^```mermaid\nflowchart TD/)
    assert.match(output, /subgraph/)
  })
})

test('missing required parameters fail with actionable messages', async () => {
  await withTool(async tool => {
    await assert.rejects(
      () => tool.execute({ operation: 'getSymbols' }, { agent: { id: 's' }, signal }),
      /file_path is required/,
    )
    await assert.rejects(
      () => tool.execute({ operation: 'trace', file_path: 'a.ts', symbol_name: 'nope' }, { agent: { id: 's' }, signal }),
      /source -> target/,
    )
  })
})

test('a call without a session workspace is refused', async () => {
  const tool = createCodeMapTool({ ctx: { workingDirectory: { ensure: async () => undefined } }, indexFor: () => { throw new Error('unused') } })
  await assert.rejects(
    () => tool.execute({ operation: 'getSymbols', file_path: 'a.ts' }, { agent: { id: 's' }, signal }),
    /session workspace/,
  )
})

test('tool output reports discovery truncation', async () => {
  const workspace = await makeWorkspace()
  const index = new WorkspaceCodeMap(workspace.root, { stateDir: workspace.stateDir, indexBudgetMs: 60_000, maxFiles: 1 })
  const tool = createCodeMapTool({ ctx: { workingDirectory: { ensure: async () => workspace.root } }, indexFor: () => index })
  try {
    const output = await tool.execute({ operation: 'getSymbols', file_path: 'a.ts' }, { agent: { id: 's' }, signal })
    assert.match(output, /discovery stopped at maxFiles=1/)
  } finally {
    index.close()
    await workspace.cleanup()
  }
})

test('callers, metrics, control_flow, and roles render', async () => {
  await withTool(async tool => {
    const callers = await tool.execute({ operation: 'callers', file_path: 'a.ts', symbol_name: 'greet' }, { agent: { id: 's' }, signal })
    assert.match(callers, /Callers: 1/)
    const beyond = await tool.execute({ operation: 'callers', file_path: 'a.ts', symbol_name: 'greet', offset: 100 }, { agent: { id: 's' }, signal })
    assert.match(beyond, /Callers: 1, showing 0/)
    assert.doesNotMatch(beyond, /showing 100-/)

    const metrics = JSON.parse(await tool.execute({ operation: 'metrics', file_path: 'a.ts' }, { agent: { id: 's' }, signal }))
    assert.ok(metrics.metrics.some(item => item.name === 'greet' && item.cyclomaticComplexity >= 2))

    const flow = await tool.execute({ operation: 'control_flow', file_path: 'a.ts', symbol_name: 'greet' }, { agent: { id: 's' }, signal })
    assert.match(flow, /Control flow:/)
    assert.match(flow, /Diagnostics:/)

    const roles = await tool.execute({ operation: 'roles', file_path: 'a.ts' }, { agent: { id: 's' }, signal })
    assert.match(roles, /Roles:/)
    assert.match(roles, /Greeter/)

    const found = await tool.execute({ operation: 'find', symbol_name: 'gre' }, { agent: { id: 's' }, signal })
    assert.match(found, /greet/)

    const context = await tool.execute({ operation: 'context', file_path: 'a.ts', line: 3 }, { agent: { id: 's' }, signal })
    assert.match(context, /Symbol: greet/)

    const impact = await tool.execute({ operation: 'impact', file_path: 'a.ts', symbol_name: 'greet' }, { agent: { id: 's' }, signal })
    assert.match(impact, /Callers \([12]\)/)

    const stats = JSON.parse(await tool.execute({ operation: 'stats' }, { agent: { id: 's' }, signal }))
    assert.ok(stats.files >= 1)

    const summary = JSON.parse(await tool.execute({ operation: 'summary' }, { agent: { id: 's' }, signal }))
    assert.ok(summary.topSymbols.length >= 1)

    const tour = await tool.execute({ operation: 'tour' }, { agent: { id: 's' }, signal })
    assert.match(tour, /Entry points:/)

    const chunks = JSON.parse(await tool.execute({ operation: 'chunk', file_path: 'a.ts' }, { agent: { id: 's' }, signal }))
    assert.ok(chunks.chunks.some(chunk => chunk.name === 'greet'))

    const neighbors = await tool.execute({ operation: 'neighbors', file_path: 'a.ts', symbol_name: 'greet' }, { agent: { id: 's' }, signal })
    assert.match(neighbors, /format \[calls\]/)

    const nouns = JSON.parse(await tool.execute({ operation: 'nouns', file_path: 'a.ts' }, { agent: { id: 's' }, signal }))
    assert.ok(nouns.nouns.some(item => item.noun === 'greet'))

    const ranked = JSON.parse(await tool.execute({ operation: 'files_by_nouns', nouns: ['greet', 'format'] }, { agent: { id: 's' }, signal }))
    assert.ok(ranked.files.some(item => item.file === 'a.ts'))

    const listedRoles = await tool.execute({ operation: 'roles', files: ['a.ts', 'b.ts'] }, { agent: { id: 's' }, signal })
    assert.match(listedRoles, /Roles:/)
  })
})
