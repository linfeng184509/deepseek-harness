import assert from 'node:assert/strict'
import test from 'node:test'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { WorkspaceCodeMap } from '../src/service.js'
import { languageForPath } from '../src/languages.js'
import { parseSource } from '../src/treesitter.js'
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

/** @param {string} source */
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

test('reindexing an edited file matches a fresh parse, including non-ASCII context', async () => {
  const withComment = `// 中文注释：偏移量必须以 UTF-8 字节计算\n${ORIGINAL}`
  const edited = `// 中文注释：偏移量必须以 UTF-8 字节计算\n${EDITED}`
  const workspace = await makeWorkspace({ 'a.ts': withComment })
  const index = new WorkspaceCodeMap(workspace.root, { stateDir: workspace.stateDir, indexBudgetMs: 60_000 })
  try {
    await index.ensureIndexed()
    await writeFile(join(workspace.root, 'a.ts'), edited, 'utf8')
    const stats = await index.ensureIndexed()
    assert.equal(stats.parsed, 1)
    const indexed = index.getSymbols('a.ts').map(symbol => `${symbol.name}|${symbol.kind}|${symbol.range.start.line}`)
    assert.deepEqual(indexed.sort(), (await freshSymbols(edited)).sort())
    assert.ok(indexed.some(entry => entry.startsWith('extra|')))
    assert.equal(index.auditConsistency({ file: 'a.ts' }).violations.length, 0)
    assert.equal(index.loadTree('a.ts').source, edited)
  } finally {
    index.close()
    await workspace.cleanup()
  }
})
