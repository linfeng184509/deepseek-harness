import assert from 'node:assert/strict'
import test from 'node:test'
import { languageForPath } from '../src/languages.js'
import { parseSource } from '../src/treesitter.js'
import { computeStableId, extractFileFacts } from '../src/extract.js'

async function facts(file, source) {
  const language = languageForPath(file)
  assert.ok(language, `no language for ${file}`)
  const tree = await parseSource(language, source)
  try {
    return extractFileFacts(tree.rootNode, { filePath: file, language })
  } finally {
    tree.delete()
  }
}

test('stable ids ignore line positions but include signature', () => {
  const first = computeStableId('a.ts', 'function', 'greet', '', '(name: string)')
  const second = computeStableId('a.ts', 'function', 'greet', '', '(name: string)')
  const renamed = computeStableId('a.ts', 'function', 'greet', '', '(name: number)')
  assert.equal(first, second)
  assert.notEqual(first, renamed)
})

test('extracts functions, classes, methods, and variables', async () => {
  const result = await facts('a.ts', `import { format } from './b'

const prefix = 'x'
export function greet(name: string): string {
  return format(name)
}
export class Greeter {
  private prefix = 'y'
  hello(name: string): string {
    return greet(name)
  }
}
`)
  const names = result.symbols.map(symbol => symbol.name)
  for (const name of ['prefix', 'greet', 'Greeter', 'hello']) assert.ok(names.includes(name), name)
  const hello = result.symbols.find(symbol => symbol.name === 'hello')
  assert.equal(hello.kind, 'method')
  const greeter = result.symbols.find(symbol => symbol.name === 'Greeter')
  assert.equal(hello.parent, greeter.id)
  assert.equal(result.imports.length, 1)
  assert.deepEqual(result.imports[0], { local: 'format', source: './b' })
})

test('records call sites with enclosing branch conditions', async () => {
  const result = await facts('a.ts', `import { format } from './b'
export function greet(name: string): string {
  if (name) {
    return format(name)
  }
  return 'hi'
}
`)
  const call = result.calls.find(item => item.name === 'format')
  assert.ok(call, JSON.stringify(result.calls))
  assert.match(call.condition, /if \(name\)/)
})

test('extracts python imports and calls', async () => {
  const result = await facts('c.py', `from b import format

def run(value):
    if value:
        return format(value)
    return None
`)
  assert.ok(result.symbols.some(symbol => symbol.name === 'run' && symbol.kind === 'function'))
  assert.deepEqual(result.imports, [{ local: 'format', source: 'b' }])
  assert.ok(result.calls.some(call => call.name === 'format'))
})

test('extracts heritage for typescript and java', async () => {
  const ts = await facts('a.ts', `class Base {}
class Child extends Base {}
`)
  const heritage = ts.heritage.find(item => item.name === 'Base')
  assert.ok(heritage)
  assert.equal(heritage.kind, 'extends')

  const java = await facts('f.java', `class Base {}
class Child extends Base {
  void run() {}
}
`)
  assert.ok(java.heritage.some(item => item.name === 'Base' && item.kind === 'extends'))
})
