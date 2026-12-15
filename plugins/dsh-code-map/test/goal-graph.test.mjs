import assert from 'node:assert/strict'
import test from 'node:test'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { WorkspaceCodeMap } from '../src/service.js'
import { parseSource } from '../src/treesitter.js'
import { languageForPath } from '../src/languages.js'
import { deserializeTree, encodeTreeBlob, decodeTreeBlob, serializeTree } from '../src/tree-serial.js'
import { renderGraphSvg } from '../src/graph-svg.js'
import {
  GoalGraphStore,
  checkGraph,
  executionPlan,
  formatExecutionPlan,
  formatVerify,
  topologicalOrder,
  validateGraph,
  verifyGraph,
} from '../src/goal-graph.js'
import { createGoalGraphTool } from '../src/graph-tool.js'
import { SAMPLE_FILES, makeWorkspace } from './helpers.mjs'

function sampleGraph() {
  return {
    version: 1,
    requirement: 'Greet a person with a formatted message',
    acs: [{ id: 'AC-1', text: 'greet returns the formatted name' }],
    roles: [{
      id: 'R1',
      name: 'Greeter',
      responsibility: 'produce greetings',
      carrier: { fileId: 'F1', symbol: 'Greeter' },
      interactions: ['I1'],
    }],
    interactions: [{ id: 'I1', name: 'hello', data: 'name string' }],
    files: [
      { id: 'F1', path: 'a.ts', dependsOn: ['F2'] },
      { id: 'F2', path: 'b.ts', dependsOn: [] },
    ],
    methods: [{
      id: 'M1',
      fileId: 'F1',
      carrier: 'Greeter',
      name: 'hello',
      implements: 'I1',
      input: 'name: string',
      output: 'string',
    }],
    tasks: [{ id: 'T1', order: 1, fileIds: ['F1'], methodIds: ['M1'], acs: ['AC-1'], status: 'pending' }],
  }
}

async function withWorkspace(run) {
  const workspace = await makeWorkspace(SAMPLE_FILES)
  const index = new WorkspaceCodeMap(workspace.root, { stateDir: workspace.stateDir, indexBudgetMs: 60_000 })
  try {
    await run(workspace, index)
  } finally {
    index.close()
    await workspace.cleanup()
  }
}

test('tree serialization round-trips text, children, and fields', async () => {
  const language = languageForPath('a.ts')
  const source = `// path → target × two multibyte markers\n${SAMPLE_FILES['a.ts']}`
  const tree = await parseSource(language, source)
  try {
    const document = serializeTree(tree.rootNode, source)
    const blob = encodeTreeBlob(document)
    const restored = deserializeTree(decodeTreeBlob(blob))
    assert.equal(restored.source, source)
    const find = (node, type) => {
      if (node.type === type) return node
      for (const child of node.namedChildren()) {
        const found = find(child, type)
        if (found !== undefined) return found
      }
      return undefined
    }
    const greet = find(restored.root, 'function_declaration')
    assert.ok(greet)
    assert.match(greet.text, /function greet/)
    const name = greet.childForFieldName('name')
    assert.equal(name?.text, 'greet')
  } finally {
    tree.delete()
  }
})

test('persists trees and audits symbols against them', async () => {
  await withWorkspace(async (workspace, index) => {
    await index.ensureIndexed()
    const tree = index.loadTree('a.ts')
    assert.ok(tree)
    const db = index.store()
    const greet = index.getSymbols('a.ts').find(symbol => symbol.name === 'greet')
    db.prepare('UPDATE symbols SET name = ? WHERE id = ?').run('renamed', greet.id)
    const report = index.auditConsistency({ file: 'a.ts' })
    assert.ok(report.violations.some(violation => violation.kind === 'tree_symbol_mismatch'))
    index.auditConsistency({ file: 'a.ts', repair: true })
    assert.ok(index.getSymbols('a.ts').some(symbol => symbol.name === 'greet'))
  })
})

test('validateGraph rejects incomplete graphs', () => {
  const invalid = sampleGraph()
  invalid.tasks = []
  const result = validateGraph(invalid)
  assert.equal(result.errors.some(error => error.includes('AC-1')), true)
  const graph = sampleGraph()
  assert.deepEqual(validateGraph(graph).errors, [])
})

test('validateGraph normalizes graph file paths and rejects escapes', () => {
  const windows = sampleGraph()
  windows.files[0].path = '.\\a.ts'
  const normalized = validateGraph(windows)
  assert.deepEqual(normalized.errors, [])
  assert.equal(normalized.graph.files[0].path, 'a.ts')

  const escaping = sampleGraph()
  escaping.files[0].path = '../outside.ts'
  assert.ok(validateGraph(escaping).errors.some(error => error.includes('must stay inside the workspace')))

  const absolute = sampleGraph()
  absolute.files[0].path = '/tmp/a.ts'
  assert.ok(validateGraph(absolute).errors.some(error => error.includes('must stay inside the workspace')))
})

test('validateGraph folds common field-name mistakes', () => {
  const graph = sampleGraph()
  graph.roles[0].carrier = { file: 'F1', symbol: 'Greeter' }
  graph.methods[0].file = 'F1'
  delete graph.methods[0].fileId
  graph.methods[0].interaction = 'I1'
  delete graph.methods[0].implements
  graph.tasks[0].files = ['F1']
  delete graph.tasks[0].fileIds
  graph.tasks[0].methods = ['M1']
  delete graph.tasks[0].methodIds
  assert.deepEqual(validateGraph(graph).errors, [])
})

test('validateGraph errors name the JSON path and expected shape', () => {
  const graph = sampleGraph()
  graph.roles[0].carrier = { symbol: '' }
  const result = validateGraph(graph)
  assert.ok(result.errors.some(error => error.includes('roles[0].carrier.symbol must be a non-empty string')), JSON.stringify(result.errors))
  assert.ok(result.errors.some(error => error.includes('carrier.fileId must reference files[].id')), JSON.stringify(result.errors))
  const stringCarrier = sampleGraph()
  stringCarrier.roles[0].carrier = 'F1'
  assert.ok(validateGraph(stringCarrier).errors.some(error => error.includes('roles[0].carrier must be')), JSON.stringify(validateGraph(stringCarrier).errors))
})

test('checkGraph reports missing carriers and methods', () => {
  const graph = sampleGraph()
  graph.methods = []
  const result = checkGraph(graph)
  assert.equal(result.ok, false)
  assert.ok(result.issues.some(issue => issue.includes('interaction')))
})

test('topologicalOrder follows file dependencies', () => {
  const graph = sampleGraph()
  assert.deepEqual(topologicalOrder(graph), ['F2', 'F1'])
})

test('verifyGraph checks roles and methods against AST symbols', async () => {
  await withWorkspace(async (_workspace, index) => {
    await index.ensureIndexed()
    const graph = sampleGraph()
    const result = await verifyGraph(graph, index)
    assert.equal(result.status, 'verified', formatVerify(result))

    const windowsPaths = sampleGraph()
    windowsPaths.files[0].path = '.\\a.ts'
    const normalized = await verifyGraph(windowsPaths, index)
    assert.equal(normalized.status, 'verified', formatVerify(normalized))

    // A method that is not declared anywhere is "not started", not a mismatch.
    const notStarted = sampleGraph()
    notStarted.methods[0].name = 'missingMethod'
    const pending = await verifyGraph(notStarted, index)
    assert.equal(pending.status, 'not_started')
    assert.ok(pending.checks.some(check => check.state === 'not_started' && check.node.includes('missingMethod')))

    // A method that exists but under the wrong carrier is a mismatch. `greet`
    // is a top-level function, so claiming it lives in Greeter contradicts the code.
    const wrongCarrier = sampleGraph()
    wrongCarrier.methods[0].name = 'greet'
    wrongCarrier.methods[0].carrier = 'Greeter'
    const mismatch = await verifyGraph(wrongCarrier, index)
    assert.equal(mismatch.status, 'mismatch')
    assert.ok(mismatch.checks.some(check => check.state === 'mismatch' && check.node.includes('greet')))
  })
})

test('GoalGraphStore distinguishes a missing graph from a corrupt one', async () => {
  await withWorkspace(async (workspace) => {
    const store = new GoalGraphStore(workspace.stateDir)
    assert.equal(await store.read('missing-session'), undefined)
    const path = store.pathFor('corrupt-session')
    await mkdir(join(path, '..'), { recursive: true })
    await writeFile(path, '{not json', 'utf8')
    await assert.rejects(() => store.read('corrupt-session'), /not valid JSON/)
  })
})

test('verifyGraph checks non-source files on disk and delete targets on disk', async () => {
  await withWorkspace(async (workspace, index) => {
    await index.ensureIndexed()
    await mkdir(join(workspace.root, 'docs'), { recursive: true })
    await writeFile(join(workspace.root, 'docs', 'readme.md'), '# docs\n', 'utf8')
    const modify = {
      files: [{ id: 'F1', path: 'docs/readme.md', change: 'modify', dependsOn: [] }],
      roles: [],
      interactions: [],
      methods: [],
      tasks: [],
      acs: [],
    }
    assert.equal((await verifyGraph(modify, index)).status, 'verified')

    const remove = {
      ...modify,
      files: [{ id: 'F1', path: 'docs/readme.md', change: 'delete', dependsOn: [] }],
    }
    const stillThere = await verifyGraph(remove, index)
    assert.equal(stillThere.status, 'mismatch')
    assert.match(formatVerify(stillThere), /still exists on disk/)
    await rm(join(workspace.root, 'docs', 'readme.md'))
    assert.equal((await verifyGraph(remove, index)).status, 'verified')
  })
})

test('verifyGraph accepts a function as a role carrier', async () => {
  await withWorkspace(async (_workspace, index) => {
    await index.ensureIndexed()
    const graph = {
      files: [{ id: 'F1', path: 'a.ts', change: 'modify', dependsOn: [] }],
      roles: [{ id: 'R1', name: 'Greeter', carrier: { fileId: 'F1', symbol: 'greet' }, interactions: [] }],
      interactions: [],
      methods: [],
      tasks: [],
      acs: [],
    }
    const result = await verifyGraph(graph, index)
    assert.equal(result.status, 'verified', formatVerify(result))
  })
})

test('write captures a baseline so mislabelled create is a mismatch', async () => {
  await withWorkspace(async (workspace, index) => {
    await index.ensureIndexed()
    const store = new GoalGraphStore(workspace.stateDir)
    const ctx = { workingDirectory: { ensure: async () => workspace.root } }
    const tool = createGoalGraphTool({ ctx, indexFor: () => index, store })
    const signal = new AbortController().signal
    const agent = { id: 'session-baseline' }
    const graph = sampleGraph()
    graph.files[0].change = 'create'
    const written = await tool.execute({ operation: 'write', graph }, { agent, signal })
    assert.match(written.text, /Goal graph written/)
    const verified = await tool.execute({ operation: 'verify' }, { agent, signal })
    assert.match(verified.text, /mismatch/)
    assert.match(verified.text, /already existed when the graph was written/)
  })
})

test('renderGraphSvg draws nodes, change styling, edges, and escaped text', () => {
  const graph = sampleGraph()
  graph.files[0].change = 'create'
  graph.files[1].change = 'delete'
  graph.requirement = 'Greet a person & return <string>'
  const svg = renderGraphSvg(graph)
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)
  assert.match(svg, /Greet a person &amp; return &lt;string&gt;/)
  assert.match(svg, /role="img"/)
  assert.match(svg, /#d7f5dd/) // create
  assert.match(svg, /#ffd7d5/) // delete
  assert.match(svg, /carrier/)
  assert.match(svg, /declares/)
  assert.match(svg, /implements/)
  assert.match(svg, /depends on/)
  assert.match(svg, /<\/svg>$/)
})

test('goal_graph graph writes an SVG deliverable and rejects escaping the workspace', async () => {
  await withWorkspace(async (workspace, index) => {
    await index.ensureIndexed()
    const store = new GoalGraphStore(workspace.stateDir)
    const ctx = { workingDirectory: { ensure: async () => workspace.root } }
    const tool = createGoalGraphTool({ ctx, indexFor: () => index, store })
    const signal = new AbortController().signal
    const agent = { id: 'session-svg' }
    await tool.execute({ operation: 'write', graph: sampleGraph() }, { agent, signal })

    const both = await tool.execute({ operation: 'graph' }, { agent, signal })
    assert.match(both.text, /Goal graph visualization/)
    assert.match(both.text, /```mermaid/)
    assert.match(both.text, /\.svg/)
    const defaultPath = both.text.match(/^SVG: (.+)$/m)?.[1]
    assert.ok(defaultPath)
    assert.match(await readFile(defaultPath, 'utf8'), /^<svg /)

    const written = await tool.execute({
      operation: 'graph',
      format: 'svg',
      path: 'docs/goal-graph.svg',
    }, { agent, signal })
    assert.doesNotMatch(written.text, /```mermaid/)
    const inside = written.text.match(/^SVG: (.+)$/m)?.[1]
    assert.ok(inside)
    assert.ok(inside.endsWith(join('docs', 'goal-graph.svg')))
    assert.match(await readFile(inside, 'utf8'), /subgraph|\<svg /)

    await assert.rejects(
      tool.execute({ operation: 'graph', format: 'svg', path: '../outside.svg' }, { agent, signal }),
      /must stay inside the workspace/,
    )
  })
})

test('goal_graph tool writes, reads, checks, and verifies', async () => {
  await withWorkspace(async (workspace, index) => {
    await index.ensureIndexed()
    const store = new GoalGraphStore(workspace.stateDir)
    const ctx = { workingDirectory: { ensure: async () => workspace.root } }
    const tool = createGoalGraphTool({ ctx, indexFor: () => index, store })
    const signal = new AbortController().signal
    const agent = { id: 'session-test' }
    const written = await tool.execute({ operation: 'write', graph: sampleGraph() }, { agent, signal })
    assert.match(written.text, /Goal graph written/)
    assert.match(written.text, /Dependency order: F2 -> F1/)
    const read = await tool.execute({ operation: 'read' }, { agent, signal })
    assert.match(read.text, /Requirement: Greet a person/)
    assert.match(read.text, /a\.ts \(modify\)/)
    const checked = await tool.execute({ operation: 'check' }, { agent, signal })
    assert.match(checked.text, /ok/)
    const plan = await tool.execute({ operation: 'plan' }, { agent, signal })
    assert.match(plan.text, /Execution plan: 2 step\(s\)/)
    assert.ok(plan.text.indexOf('b.ts') < plan.text.indexOf('a.ts'), plan)
    const mermaid = await tool.execute({ operation: 'graph' }, { agent, signal })
    assert.match(mermaid.text, /```mermaid\nflowchart LR/)
    assert.match(mermaid.text, /subgraph roles/)
    assert.match(mermaid.text, /subgraph files/)
    assert.match(mermaid.text, /implements/)
    const verified = await tool.execute({ operation: 'verify' }, { agent, signal })
    assert.match(verified.text, /Goal graph verify: verified/)
    const rejected = await tool.execute({ operation: 'write', graph: { version: 1 } }, { agent, signal })
    assert.match(rejected.text, /Goal graph rejected/)
    assert.match(rejected.text, /roles\[0\]|acs must be an array/)
  })
})

test('change type is validated and defaults to modify', () => {
  const graph = sampleGraph()
  graph.files[0].change = 'create'
  graph.files[1].change = 'delete'
  const valid = validateGraph(graph)
  assert.deepEqual(valid.errors, [])
  assert.equal(valid.graph.files[0].change, 'create')

  const invalid = sampleGraph()
  invalid.files[0].change = 'rename'
  const rejected = validateGraph(invalid)
  assert.ok(rejected.errors.some(error => error.includes('files[0].change must be one of create, modify, delete')))

  const defaulted = validateGraph(sampleGraph())
  assert.equal(defaulted.graph.files[0].change, 'modify')
})

test('executionPlan orders dependencies first and defers deletions', () => {
  const graph = sampleGraph()
  graph.files[0].change = 'create'
  graph.files[1].change = 'delete'
  graph.tasks[0].fileIds = ['F1', 'F2']
  const plan = executionPlan(graph)
  assert.ok(plan)
  assert.deepEqual(plan.steps.map(step => step.path), ['a.ts', 'b.ts'])
  assert.equal(plan.steps[0].change, 'create')
  assert.equal(plan.steps[1].change, 'delete')
  assert.equal(plan.deletesDeferred, 1)
  const text = formatExecutionPlan(plan)
  assert.match(text, /1\. a\.ts \[create\]/)
  assert.match(text, /scheduled last/)
})

test('verifyGraph enforces create and delete against the index', async () => {
  await withWorkspace(async (_workspace, index) => {
    await index.ensureIndexed()

    const create = sampleGraph()
    create.files[0].change = 'create'
    create.files[0].path = 'new-file.ts'
    create.roles = []
    create.interactions = []
    create.methods = []
    create.files = [{ id: 'F1', path: 'new-file.ts', change: 'create', dependsOn: [] }]
    create.tasks = [{ id: 'T1', order: 1, fileIds: ['F1'], methodIds: [], acs: ['AC-1'] }]
    const pending = await verifyGraph(create, index)
    assert.equal(pending.status, 'not_started')

    const remove = sampleGraph()
    remove.roles = []
    remove.interactions = []
    remove.methods = []
    remove.files = [{ id: 'F2', path: 'b.ts', change: 'delete', dependsOn: [] }]
    remove.tasks = [{ id: 'T1', order: 1, fileIds: ['F2'], methodIds: [], acs: ['AC-1'] }]
    const stillThere = await verifyGraph(remove, index)
    assert.equal(stillThere.status, 'mismatch')
    assert.match(formatVerify(stillThere), /still indexed/)
  })
})
