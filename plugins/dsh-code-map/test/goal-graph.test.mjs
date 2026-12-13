import assert from 'node:assert/strict'
import test from 'node:test'
import { WorkspaceCodeMap } from '../src/service.js'
import { parseSource } from '../src/treesitter.js'
import { languageForPath } from '../src/languages.js'
import { deserializeTree, encodeTreeBlob, decodeTreeBlob, serializeTree } from '../src/tree-serial.js'
import {
  GoalGraphStore,
  checkGraph,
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

test('goal_graph tool writes, reads, checks, and verifies', async () => {
  await withWorkspace(async (workspace, index) => {
    await index.ensureIndexed()
    const store = new GoalGraphStore(workspace.stateDir)
    const ctx = { workingDirectory: { ensure: async () => workspace.root } }
    const tool = createGoalGraphTool({ ctx, indexFor: () => index, store })
    const signal = new AbortController().signal
    const agent = { id: 'session-test' }
    const written = await tool.execute({ operation: 'write', graph: sampleGraph() }, { agent, signal })
    assert.match(written, /Goal graph written/)
    assert.match(written, /Dependency order: F2 -> F1/)
    const read = await tool.execute({ operation: 'read' }, { agent, signal })
    assert.match(read, /Requirement: Greet a person/)
    const checked = await tool.execute({ operation: 'check' }, { agent, signal })
    assert.match(checked, /ok/)
    const verified = await tool.execute({ operation: 'verify' }, { agent, signal })
    assert.match(verified, /Goal graph verify: verified/)
    const rejected = await tool.execute({ operation: 'write', graph: { version: 1 } }, { agent, signal })
    assert.match(rejected, /Goal graph rejected/)
    assert.match(rejected, /roles\[0\]|acs must be an array/)
  })
})
