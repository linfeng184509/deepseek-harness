import assert from 'node:assert/strict'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import test from 'node:test'
import { WorkspaceCodeMap } from '../src/service.js'
import { createProjectMapTool } from '../src/project-tool.js'
import { createGenerateTestsTool } from '../src/testgen-tool.js'
import { makeWorkspace } from './helpers.mjs'

const FILES = {
  'package.json': JSON.stringify({
    name: '@test/sample',
    version: '1.2.3',
    scripts: { build: 'tsc', test: 'vitest run', start: 'node .' },
    devDependencies: { vitest: '^1.0.0' },
  }, null, 2),
  'tsconfig.json': '{}',
  'src/app.ts': `export function greet(name: string): string {
  if (!name) {
    return 'hi'
  }
  return \`hello \${name}\`
}

export class Greeter {
  hello(name: string): string {
    return greet(name)
  }
}
`,
  'src/util/format.ts': `export function format(text: string): string {
  return text.trim()
}
`,
}

async function withWorkspace(run) {
  const workspace = await makeWorkspace(FILES)
  const index = new WorkspaceCodeMap(workspace.root, { stateDir: workspace.stateDir, indexBudgetMs: 60_000 })
  try {
    await run(workspace, index)
  } finally {
    index.close()
    await workspace.cleanup()
  }
}

test('project_map exposes identity, layers, domains, files, runbook, and projects', async () => {
  await withWorkspace(async (workspace, index) => {
    await index.ensureIndexed()
    const ctx = { workingDirectory: { ensure: async () => workspace.root } }
    const tool = createProjectMapTool({ ctx, indexFor: () => index })
    const signal = new AbortController().signal
    const exec = { agent: { id: 's' }, signal }

    const map = JSON.parse(await tool.execute({ operation: 'map', search: 'greet' }, exec))
    assert.equal(map.identity.name, '@test/sample')
    assert.equal(map.searchResult[0].name, 'greet')

    const layers = JSON.parse(await tool.execute({ operation: 'layers' }, exec))
    assert.ok(layers.layers.length >= 1)
    assert.equal(layers.coverage.filesTotal, 2)

    const list = JSON.parse(await tool.execute({ operation: 'list_files', layer: 'unclassified' }, exec))
    assert.ok(list.count >= 1)

    const runbook = JSON.parse(await tool.execute({ operation: 'runbook' }, exec))
    assert.match(runbook.testCommands[0], /test/)

    const testing = JSON.parse(await tool.execute({ operation: 'testing_guide' }, exec))
    assert.equal(testing.testFramework, 'vitest')

    const projects = JSON.parse(await tool.execute({ operation: 'projects' }, exec))
    assert.equal(projects.projects[0].dir, '.')
  })
})

test('generate_tests emits a branch-driven skeleton', async () => {
  await withWorkspace(async (workspace, index) => {
    await index.ensureIndexed()
    const ctx = { workingDirectory: { ensure: async () => workspace.root } }
    const tool = createGenerateTestsTool({ ctx, indexFor: () => index })
    const signal = new AbortController().signal
    const output = await tool.execute({ file_path: 'src/app.ts', symbol_name: 'greet' }, { agent: { id: 's' }, signal })
    assert.match(output, /Generated \d+ test case\(s\) for 'greet'/)
    assert.match(output, /Framework: vitest/)
    assert.match(output, /describe\('greet'/)
    await assert.rejects(
      () => tool.execute({ file_path: 'src/app.ts', symbol_name: 'missing' }, { agent: { id: 's' }, signal }),
      /No symbol found/,
    )
  })
})

test('domain and layer caches are persisted beside the database', async () => {
  await withWorkspace(async (workspace, index) => {
    await index.ensureIndexed()
    index.domainIndex()
    index.layerMap()
    await new Promise(resolve => setTimeout(resolve, 100))
    const { readdir } = await import('node:fs/promises')
    const derived = join(workspace.stateDir, 'derived')
    const dirs = await readdir(derived)
    assert.equal(dirs.length, 1)
    const entries = await readdir(join(derived, dirs[0]))
    assert.ok(entries.includes('domain-index.json.gz'))
    assert.ok(entries.includes('layers.json'))
  })
})

test('changing a source file invalidates its tree and symbols together', async () => {
  await withWorkspace(async (workspace, index) => {
    await index.ensureIndexed()
    await mkdir(join(workspace.root, 'src'), { recursive: true })
    await writeFile(join(workspace.root, 'src/app.ts'), 'export function greet(name: string): string {\n  return name\n}\n', 'utf8')
    const stats = await index.ensureIndexed()
    assert.equal(stats.parsed, 1)
    const resulting = index.getSymbols('src/app.ts')
    assert.ok(resulting.some(symbol => symbol.name === 'greet'))
    assert.equal(index.auditConsistency({ file: 'src/app.ts' }).violations.length, 0)
    assert.match(index.loadTree('src/app.ts').source, /return name/)
  })
})
