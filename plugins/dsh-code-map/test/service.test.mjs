import assert from 'node:assert/strict'
import { mkdir, rm, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { WorkspaceCodeMap, isTestPath } from '../src/service.js'
import { defaultDbPath } from '../src/store.js'
import { SAMPLE_FILES, makeWorkspace } from './helpers.mjs'

async function withIndex(run) {
  const workspace = await makeWorkspace()
  const index = new WorkspaceCodeMap(workspace.root, { stateDir: workspace.stateDir, indexBudgetMs: 60_000 })
  try {
    await run(index, workspace)
  } finally {
    index.close()
    await workspace.cleanup()
  }
}

test('indexes a multi-language workspace', async () => {
  await withIndex(async index => {
    const stats = await index.ensureIndexed()
    assert.equal(stats.files, Object.keys(SAMPLE_FILES).length)
    assert.equal(stats.discovered, Object.keys(SAMPLE_FILES).length)
    assert.deepEqual(stats.errors, [])
    assert.ok(stats.symbols > 0)
    assert.ok(stats.edges > 0)
  })
})

test('tsconfig paths aliases resolve cross-file imports', async () => {
  const workspace = await makeWorkspace({
    'tsconfig.json': JSON.stringify({
      compilerOptions: {
        baseUrl: '.',
        paths: { '@core/*': ['src/core/*'] },
      },
    }),
    'src/app.ts': `import { helper } from '@core/util'\nexport function run() { return helper() }\n`,
    'src/core/util.ts': `export function helper(): number { return 1 }\n`,
  })
  const index = new WorkspaceCodeMap(workspace.root, { stateDir: workspace.stateDir, indexBudgetMs: 60_000 })
  try {
    await index.ensureIndexed()
    const result = index.callees('run', 'src/app.ts')
    assert.equal(result.status, 'ok')
    assert.ok(result.internal.some(item => item.symbol.name === 'helper' && item.symbol.file === 'src/core/util.ts'),
      JSON.stringify(result.internal))
  } finally {
    index.close()
    await workspace.cleanup()
  }
})

test('external calls respect declared packages and versions', async () => {
  const workspace = await makeWorkspace({
    'package.json': JSON.stringify({ name: 'sample', dependencies: { 'left-pad': '1.3.0' } }),
    'a.ts': `import * as leftPad from 'left-pad'
import * as zipLib from 'zip-lib'
export function run() {
  leftPad.format('x')
  zipLib.compress()
}
`,
  })
  const index = new WorkspaceCodeMap(workspace.root, { stateDir: workspace.stateDir, indexBudgetMs: 60_000 })
  try {
    await index.ensureIndexed()
    const result = index.callees('run', 'a.ts')
    assert.equal(result.status, 'ok')
    assert.ok(result.external.some(item => item.symbol.package === 'left-pad'))
    assert.ok(!result.external.some(item => item.symbol.package === 'zip-lib'))
  } finally {
    index.close()
    await workspace.cleanup()
  }
})

test('fs observations queue an incremental reindex', async () => {
  await withIndex(async (index, workspace) => {
    await index.ensureIndexed()
    await writeFile(join(workspace.root, 'b.ts'), 'export function observed(): number {\n  return 2\n}\n', 'utf8')
    index.noteObserved('b.ts')
    await new Promise(resolve => setTimeout(resolve, 700))
    assert.ok(index.getSymbols('b.ts').some(symbol => symbol.name === 'observed'))
  })
})

test('skips call edges inside test trees but keeps their symbols', async () => {  const workspace = await makeWorkspace({
    'src/app.ts': 'export function app() { return 1 }\n',
    'tests/app.test.ts': "import { app } from '../src/app'\nit('works', () => { expect(app()).toBe(1) })\n",
  })
  const index = new WorkspaceCodeMap(workspace.root, { stateDir: workspace.stateDir, indexBudgetMs: 60_000 })
  try {
    await index.ensureIndexed()
    assert.ok(index.getSymbols('tests/app.test.ts').length > 0)
    assert.equal(index.callees('app', 'tests/app.test.ts').status, 'not_found')
  } finally {
    index.close()
    await workspace.cleanup()
  }
})

test('detects test and fixture paths', () => {
  assert.equal(isTestPath('packages/a/tests/foo.spec.ts'), true)
  assert.equal(isTestPath('src/__tests__/foo.ts'), true)
  assert.equal(isTestPath('fixtures/sample.ts'), true)
  assert.equal(isTestPath('packages/a/src/index.ts'), false)
  assert.equal(isTestPath('packages/test-support/tool-testkit/src/index.ts'), false)
})

test('callees splits internal and external targets and keeps conditions', async () => {
  await withIndex(async index => {
    await index.ensureIndexed()
    const result = index.callees('greet', 'a.ts')
    assert.equal(result.status, 'ok')
    const format = result.internal.find(item => item.symbol.name === 'format')
    assert.ok(format)
    assert.equal(format.symbol.file, 'b.ts')
    assert.match(format.edge.condition, /if \(name\)/)
  })
})

test('carrier disambiguates same-named methods', async () => {
  await withIndex(async index => {
    await index.ensureIndexed()
    const ambiguous = index.callees('hello', 'a.ts')
    assert.equal(ambiguous.status, 'ambiguous')
    assert.equal(ambiguous.candidates.length, 2)
    const scoped = index.callees('hello', 'a.ts', 'Greeter')
    assert.equal(scoped.status, 'ok')
    assert.equal(scoped.symbol.name, 'hello')
  })
})

test('trace finds a cross-file call path', async () => {
  await withIndex(async index => {
    await index.ensureIndexed()
    const trace = index.trace('hello', 'format', 'a.ts', 'Greeter')
    assert.ok(trace)
    assert.deepEqual(trace.names, ['hello', 'greet', 'format'])
    assert.equal(trace.hops, 2)
  })
})

test('second index pass is incremental and detects edits and deletions', async () => {
  await withIndex(async (index, workspace) => {
    const first = await index.ensureIndexed()
    assert.equal(first.parsed, first.files)
    const second = await index.ensureIndexed()
    assert.equal(second.parsed, 0)
    assert.equal(second.unchanged, second.files)

    await writeFile(join(workspace.root, 'b.ts'), `export function format(text: string): string {
  return text.trim().toUpperCase()
}

export function extra(): number {
  return 1
}
`, 'utf8')
    const third = await index.ensureIndexed()
    assert.equal(third.parsed, 1)
    assert.ok(index.getSymbols('b.ts').some(symbol => symbol.name === 'extra'))

    await unlink(join(workspace.root, 'c.py'))
    const fourth = await index.ensureIndexed()
    assert.equal(fourth.removed, 1)
    assert.deepEqual(index.getSymbols('c.py'), [])
  })
})

test('audit reports and repairs dangling edges and orphan symbols', async () => {
  await withIndex(async index => {
    await index.ensureIndexed()
    const db = index.store()
    // The calls table enforces foreign keys, so a dangling edge can only arise
    // from a legacy or corrupted database. Toggle the pragma to simulate it.
    db.exec('PRAGMA foreign_keys = OFF')
    db.prepare("INSERT INTO calls (id, file, source_id, target_id, kind, line, condition) VALUES ('bad', 'a.ts', 'missing_source', 'missing_target', 'calls', 1, NULL)").run()
    db.exec('PRAGMA foreign_keys = ON')
    const report = index.auditConsistency({})
    assert.ok(report.violations.some(violation => violation.kind === 'dangling_edge'))
    const repaired = index.auditConsistency({ repair: true })
    assert.ok(repaired.repaired.some(violation => violation.kind === 'dangling_edge'))
    const residual = index.auditConsistency({})
    assert.equal(residual.violations.length, 0)
  })
})

test('audit repairs orphan symbols whose file row is gone', async () => {
  await withIndex(async index => {
    await index.ensureIndexed()
    const db = index.store()
    const symbol = index.getSymbols('a.ts')[0]
    assert.ok(symbol)
    db.exec('PRAGMA foreign_keys = OFF')
    db.prepare('DELETE FROM files WHERE path = ?').run('a.ts')
    db.exec('PRAGMA foreign_keys = ON')
    const report = index.auditConsistency({})
    assert.ok(report.violations.some(violation => violation.kind === 'orphan_symbol'))
    index.auditConsistency({ repair: true })
    const residual = index.auditConsistency({})
    assert.equal(residual.violations.length, 0)
    assert.equal(index.getSymbols('a.ts').length, 0)
  })
})

test('flow renders one mermaid diagram for a directory', async () => {
  await withIndex(async index => {
    await index.ensureIndexed()
    const flow = await index.flow('.', { format: 'md' })
    assert.match(flow, /^```mermaid\nflowchart TD/)
    assert.match(flow, /subgraph/)
    assert.match(flow, /```\s*$/)
  })
})

test('removing one file keeps the rest and an empty scan keeps the index', async () => {
  const workspace = await makeWorkspace({ 'one.ts': 'export function one() {}\n', 'two.ts': 'export function two() {}\n' })
  const index = new WorkspaceCodeMap(workspace.root, { stateDir: workspace.stateDir, indexBudgetMs: 60_000 })
  try {
    await index.ensureIndexed()
    await unlink(join(workspace.root, 'two.ts'))
    const stats = await index.ensureIndexed()
    assert.equal(stats.removed, 1)
    assert.equal(index.getSymbols('two.ts').length, 0)
    assert.equal(index.getSymbols('one.ts').length, 1)

    await unlink(join(workspace.root, 'one.ts'))
    const empty = await index.ensureIndexed()
    assert.equal(empty.removed, 0)
    assert.ok(empty.errors.some(message => message.includes('no source files')))
    assert.equal(index.getSymbols('one.ts').length, 1)
  } finally {
    index.close()
    await workspace.cleanup()
  }
})

test('stale database handle cleanup leaves no lock', async () => {
  const workspace = await makeWorkspace({ 'x.ts': 'export const x = 1\n' })
  const index = new WorkspaceCodeMap(workspace.root, { stateDir: workspace.stateDir, indexBudgetMs: 60_000 })
  await index.ensureIndexed()
  index.close()
  await rm(workspace.stateDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  await workspace.cleanup()
  assert.ok(true)
})

test('reports discovery truncation instead of silently indexing part of the workspace', async () => {
  const files = {}
  for (let index = 0; index < 6; index++) files[`f${index}.ts`] = `export const value${index} = ${index}\n`
  const workspace = await makeWorkspace(files)
  const index = new WorkspaceCodeMap(workspace.root, { stateDir: workspace.stateDir, indexBudgetMs: 60_000, maxFiles: 2 })
  try {
    const stats = await index.ensureIndexed()
    assert.equal(stats.discoveryTruncated, true)
    assert.ok(stats.errors.some(message => message.includes('maxFiles=2')), JSON.stringify(stats.errors))
    assert.equal(stats.files, 2)
    assert.equal(index.stats().discoveryTruncated, true)
  } finally {
    index.close()
    await workspace.cleanup()
  }
})

test('flow refuses paths outside the workspace', async () => {
  const workspace = await makeWorkspace({ 'a.ts': 'export function a() { return 1 }\n' })
  const index = new WorkspaceCodeMap(workspace.root, { stateDir: workspace.stateDir, indexBudgetMs: 60_000 })
  try {
    await index.ensureIndexed()
    await assert.rejects(() => index.flow('../outside.ts'), /inside the workspace/)
    const output = await index.flow('.', { format: 'md' })
    assert.match(output, /^```mermaid/)
  } finally {
    index.close()
    await workspace.cleanup()
  }
})

test('unindexed files are reported as unindexed, not as missing trees', async () => {
  const workspace = await makeWorkspace({ 'a.ts': 'export function a() { return 1 }\n' })
  const index = new WorkspaceCodeMap(workspace.root, { stateDir: workspace.stateDir, indexBudgetMs: 60_000 })
  try {
    await index.ensureIndexed()
    const metrics = index.metrics('never-indexed.ts')
    assert.equal(metrics.metrics.length, 0)
    assert.match(metrics.errors[0], /not indexed/)
    assert.equal(index.controlFlow('a', 'never-indexed.ts').status, 'not_indexed')
  } finally {
    index.close()
    await workspace.cleanup()
  }
})

test('disabling tree persistence explains missing metrics and control flow', async () => {
  const workspace = await makeWorkspace({ 'a.ts': 'export function a() { return 1 }\n' })
  const index = new WorkspaceCodeMap(workspace.root, { stateDir: workspace.stateDir, indexBudgetMs: 60_000, persistTrees: false })
  try {
    await index.ensureIndexed()
    assert.match(index.metrics('a.ts').errors[0], /persistTrees is disabled/)
    assert.equal(index.controlFlow('a', 'a.ts').status, 'unavailable')
  } finally {
    index.close()
    await workspace.cleanup()
  }
})

test('a focus request queued behind an in-flight pass runs its own pass', async () => {
  const workspace = await makeWorkspace({ 'a.ts': 'export function a() { return 1 }\n' })
  const index = new WorkspaceCodeMap(workspace.root, { stateDir: workspace.stateDir, indexBudgetMs: 60_000 })
  const calls = []
  index.runIndex = async options => {
    calls.push(options)
    await new Promise(resolve => setTimeout(resolve, 20))
    return { truncated: false, discoveryTruncated: false }
  }
  try {
    const background = index.ensureIndexed({ budgetMs: 10 })
    const foreground = index.ensureIndexed({ budgetMs: 10, focusFiles: ['a.ts'] })
    await Promise.all([background, foreground])
    assert.equal(calls.length, 2)
    assert.deepEqual(calls[0], { budgetMs: 10 })
    assert.deepEqual(calls[1], { budgetMs: 10, focusFiles: ['a.ts'] })
  } finally {
    index.close()
    await workspace.cleanup()
  }
})

test('dispose waits for the in-flight pass before closing the database', async () => {
  const workspace = await makeWorkspace({ 'a.ts': 'export function a() { return 1 }\n' })
  const index = new WorkspaceCodeMap(workspace.root, { stateDir: workspace.stateDir, indexBudgetMs: 60_000 })
  let finished = false
  index.runIndex = async () => {
    await new Promise(resolve => setTimeout(resolve, 20))
    index.store().prepare('SELECT 1').get()
    finished = true
    return { truncated: false, discoveryTruncated: false }
  }
  try {
    const pending = index.ensureIndexed()
    await index.dispose()
    assert.equal(finished, true)
    assert.equal(index.closed, true)
    assert.equal(index.db, undefined)
    await assert.rejects(() => index.ensureIndexed(), /closed/)
    await pending.catch(() => undefined)
  } finally {
    index.close()
    await workspace.cleanup()
  }
})

test('domain overrides invalidate the domain cache without a count change', async () => {
  const workspace = await makeWorkspace({ 'a.ts': 'export function a() { return 1 }\n' })
  const index = new WorkspaceCodeMap(workspace.root, { stateDir: workspace.stateDir, indexBudgetMs: 60_000 })
  try {
    await index.ensureIndexed()
    const before = index.domainIndex()
    assert.ok(!before.domains.some(domain => domain.key.endsWith(':custom')))
    await mkdir(join(workspace.root, '.o143code'), { recursive: true })
    await writeFile(join(workspace.root, '.o143code', 'domains.json'), JSON.stringify({ domains: { custom: ['a.ts'] } }), 'utf8')
    const after = index.domainIndex()
    assert.ok(after.domains.some(domain => domain.key.endsWith(':custom')))
  } finally {
    index.close()
    await workspace.cleanup()
  }
})

test('defaultDbPath separates case-sensitive workspaces outside Windows', () => {
  const upper = defaultDbPath('/state', '/tmp/Repo')
  const lower = defaultDbPath('/state', '/tmp/repo')
  if (process.platform === 'win32') assert.equal(upper, lower)
  else assert.notEqual(upper, lower)
})

test('queries after close fail instead of reopening the database', async () => {
  const workspace = await makeWorkspace({ 'a.ts': 'export function a() { return 1 }\n' })
  const index = new WorkspaceCodeMap(workspace.root, { stateDir: workspace.stateDir, indexBudgetMs: 60_000 })
  try {
    await index.ensureIndexed()
    index.close()
    assert.throws(() => index.stats(), /closed/)
    assert.throws(() => index.getSymbols('a.ts'), /closed/)
  } finally {
    await workspace.cleanup()
  }
})

test('hidden source directories and bin directories are indexed', async () => {
  const workspace = await makeWorkspace({
    'bin/cli.ts': 'export function cli() { return 1 }\n',
    '.config/tool.ts': 'export function tool() { return 2 }\n',
  })
  const index = new WorkspaceCodeMap(workspace.root, { stateDir: workspace.stateDir, indexBudgetMs: 60_000 })
  try {
    await index.ensureIndexed()
    assert.ok(index.getSymbols('bin/cli.ts').some(symbol => symbol.name === 'cli'))
    assert.ok(index.getSymbols('.config/tool.ts').some(symbol => symbol.name === 'tool'))
  } finally {
    index.close()
    await workspace.cleanup()
  }
})

test('call sites in different branches keep their own edge conditions', async () => {
  const workspace = await makeWorkspace({
    'a.ts': `export function target(): number { return 1 }
export function run(flag: boolean): number {
  if (flag) return target()
  return target()
}
`,
  })
  const index = new WorkspaceCodeMap(workspace.root, { stateDir: workspace.stateDir, indexBudgetMs: 60_000 })
  try {
    await index.ensureIndexed()
    const result = index.callees('run', 'a.ts')
    const edges = result.internal.filter(item => item.symbol.name === 'target')
    assert.equal(edges.length, 2, JSON.stringify(edges))
    assert.ok(edges.some(item => /if \(flag\)/.test(item.edge.condition ?? '')))
    assert.ok(edges.some(item => item.edge.condition === null || item.edge.condition === undefined))
  } finally {
    index.close()
    await workspace.cleanup()
  }
})

test('stats exposes ambiguous and unresolved calls', async () => {
  const workspace = await makeWorkspace({
    'a.ts': 'export function dup() { return 1 }\n',
    'b.ts': 'export function dup() { return 2 }\n',
    'c.ts': 'export function run() { return dup() }\n',
  })
  const index = new WorkspaceCodeMap(workspace.root, { stateDir: workspace.stateDir, indexBudgetMs: 60_000 })
  try {
    await index.ensureIndexed()
    const stats = index.stats()
    assert.ok(stats.ambiguities >= 1, JSON.stringify(stats))
    assert.ok(stats.unresolvedCalls >= 1, JSON.stringify(stats))
    assert.ok(stats.ambiguitySamples.some(sample => sample.name === 'dup'))
    assert.ok(stats.unresolvedSamples.some(sample => sample.name === 'dup'))
  } finally {
    index.close()
    await workspace.cleanup()
  }
})
