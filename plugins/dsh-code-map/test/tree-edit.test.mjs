import assert from 'node:assert/strict'
import test from 'node:test'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { WorkspaceCodeMap } from '../src/service.js'
import { languageForPath } from '../src/languages.js'
import { computeEdit, parseSource } from '../src/treesitter.js'
import { extractFileFacts } from '../src/extract.js'
import { makeWorkspace } from './helpers.mjs'

const ORIGINAL = `// path → target × markers
export function greet(name: string): string {
  if (name) {
    return \`hello \${name}\`
  }
  return 'hi'
}

export class Greeter {
  hello(): string {
    return greet('x')
  }
}
`

const EDITED = `// path → target × markers
export function greet(name: string): string {
  if (name) {
    const trimmed = name.trim()
    return \`hello \${trimmed}\`
  }
  return 'hi'
}

export class Greeter {
  hello(): string {
    return greet('x')
  }
}

export function extra(): number {
  return 1
}
`

async function freshSymbols(source) {
  const language = languageForPath('a.ts')
  const tree = await parseSource(language, source)
  try {
    return extractFileFacts(tree.rootNode, { filePath: 'a.ts', language }).symbols
      .map(symbol => `${symbol.name}|${symbol.kind}|${symbol.range.start.line}`)
  } finally {
    tree.delete()
  }
}

test('computeEdit produces an edit accepted by tree-sitter', async () => {
  const language = languageForPath('a.ts')
  const oldTree = await parseSource(language, ORIGINAL)
  try {
    oldTree.edit(computeEdit(ORIGINAL, EDITED))
    const newTree = await parseSource(language, EDITED, oldTree)
    try {
      const names = extractFileFacts(newTree.rootNode, { filePath: 'a.ts', language }).symbols.map(symbol => symbol.name)
      assert.ok(names.includes('extra'))
      assert.ok(names.includes('greet'))
    } finally {
      newTree.delete()
    }
  } finally {
    oldTree.delete()
  }
})

test('reindexing an edited file uses incremental parse and matches a fresh parse', async () => {
  const workspace = await makeWorkspace({ 'a.ts': ORIGINAL })
  const index = new WorkspaceCodeMap(workspace.root, { stateDir: workspace.stateDir, indexBudgetMs: 60_000 })
  try {
    await index.ensureIndexed()
    await writeFile(join(workspace.root, 'a.ts'), EDITED, 'utf8')
    const stats = await index.ensureIndexed()
    assert.equal(stats.parsed, 1)
    const indexed = index.getSymbols('a.ts').map(symbol => `${symbol.name}|${symbol.kind}|${symbol.range.start.line}`)
    assert.deepEqual(indexed, await freshSymbols(EDITED))
    assert.equal(index.auditConsistency({ file: 'a.ts' }).violations.length, 0)
  } finally {
    index.close()
    await workspace.cleanup()
  }
})
