import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { WorkspaceCodeMap } from '../src/service.js'
import { writeFiles } from '../src/store.js'
import { languageForPath } from '../src/languages.js'
import { parseSource } from '../src/treesitter.js'
import { extractFileFacts } from '../src/extract.js'
import { makeWorkspace } from './helpers.mjs'

/**
 * Extract the facts a normal index pass would write for one file.
 * @param {string} root Workspace root.
 * @param {string} file Workspace-relative path.
 * @returns {Promise<object>} Extracted facts.
 */
async function factsOf(root, file) {
  const source = await readFile(join(root, file), 'utf8')
  const language = languageForPath(file)
  const tree = await parseSource(language, source)
  try {
    return extractFileFacts(tree.rootNode, { filePath: file, language })
  } finally {
    tree.delete()
  }
}

/** @param {string} file Workspace-relative path. @returns {object} File row identity. */
function metaOf(file) {
  return { file, hash: `inline-${file}`, language: 'typescript', mtimeMs: Date.now(), size: 1 }
}

test('incremental reindex keeps edges other files hold into the re-parsed file', async () => {
  const workspace = await makeWorkspace({
    'a.ts': "import { target } from './b'\nexport function caller(): number { return target() }\n",
    'b.ts': 'export function target(): number {\n  return 1\n}\n',
  })
  const index = new WorkspaceCodeMap(workspace.root, { stateDir: workspace.stateDir, indexBudgetMs: 60_000 })
  try {
    await index.ensureIndexed()
    assert.equal(index.callers('target', 'b.ts').total, 1)

    // A truncated pass re-parses one file and re-resolves only that file.
    await writeFile(join(workspace.root, 'b.ts'), 'export function target(): number {\n  return 2\n}\n', 'utf8')
    writeFiles(index.store(), [{ meta: metaOf('b.ts'), facts: await factsOf(workspace.root, 'b.ts') }])
    index.resolveGraph(['b.ts'])

    assert.equal(index.callers('target', 'b.ts').total, 1)
    const callees = index.callees('caller', 'a.ts')
    assert.ok(callees.internal.some(item => item.symbol.name === 'target'), JSON.stringify(callees.internal))
    assert.equal(index.trace('caller', 'target', 'a.ts').hops, 1)
  } finally {
    index.close()
    await workspace.cleanup()
  }
})

test('incremental reindex keeps external edges declared in other files', async () => {
  const workspace = await makeWorkspace({
    'a.ts': "import * as fs from 'node:fs'\nexport function readA(): string {\n  return fs.readFileSync('a', 'utf8')\n}\n",
    'c.ts': "import * as fs from 'node:fs'\nexport function readC(): string {\n  return fs.readFileSync('c', 'utf8')\n}\n",
  })
  const index = new WorkspaceCodeMap(workspace.root, { stateDir: workspace.stateDir, indexBudgetMs: 60_000 })
  const externalEdges = () => Number(index.store().prepare(
    "SELECT COUNT(*) AS n FROM calls c JOIN symbols s ON s.id = c.target_id WHERE s.package = 'node:fs' AND s.name = 'readFileSync'",
  ).get().n)
  try {
    await index.ensureIndexed()
    assert.equal(externalEdges(), 2)

    writeFiles(index.store(), [{ meta: metaOf('a.ts'), facts: await factsOf(workspace.root, 'a.ts') }])
    index.resolveGraph(['a.ts'])

    assert.equal(externalEdges(), 2)
  } finally {
    index.close()
    await workspace.cleanup()
  }
})

test('adding a symbol re-resolves calls from files this pass did not parse', async () => {
  const workspace = await makeWorkspace({
    'a.ts': "import { later } from './b'\nexport function caller(): number { return later() }\n",
    'b.ts': 'export function first(): number {\n  return 1\n}\n',
  })
  const index = new WorkspaceCodeMap(workspace.root, { stateDir: workspace.stateDir, indexBudgetMs: 60_000 })
  try {
    await index.ensureIndexed()
    assert.equal(index.callers('later', 'b.ts').status, 'not_found')

    await writeFile(join(workspace.root, 'b.ts'), 'export function first(): number {\n  return 1\n}\n\nexport function later(): number {\n  return 2\n}\n', 'utf8')
    const stats = await index.ensureIndexed()
    assert.equal(stats.parsed, 1)
    assert.equal(index.callers('later', 'b.ts').total, 1)
  } finally {
    index.close()
    await workspace.cleanup()
  }
})
