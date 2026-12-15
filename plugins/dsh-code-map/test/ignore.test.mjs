import assert from 'node:assert/strict'
import test from 'node:test'
import { IgnoreStack, compileLine } from '../src/ignore.js'

test('compiles directory-only and anchored patterns', () => {
  assert.equal(compileLine('lib/', '').directoryOnly, true)
  assert.equal(compileLine('lib/', '').pattern.test('packages/a/lib'), true)
  assert.equal(compileLine('lib/', '').pattern.test('packages/a/lib/index.ts'), false)
  assert.equal(compileLine('/dist/', '').pattern.test('dist'), true)
  assert.equal(compileLine('/dist/', '').pattern.test('packages/dist'), false)
  assert.equal(compileLine('*.tsbuildinfo', '').pattern.test('packages/a/tsconfig.tsbuildinfo'), true)
  assert.equal(compileLine('node_modules/', '').pattern.test('node_modules'), true)
})

test('ignores comments and empty lines', () => {
  assert.equal(compileLine('', ''), undefined)
  assert.equal(compileLine('   ', ''), undefined)
  assert.equal(compileLine('# comment', ''), undefined)
})

test('last matching rule wins with negation', async () => {
  const stack = new IgnoreStack()
  stack.scopes.push({
    base: '',
    rules: ['*.log', '!keep.log'].map(line => compileLine(line, '')),
    depth: 1,
  })
  assert.equal(stack.ignored('debug.log', false), true)
  assert.equal(stack.ignored('keep.log', false), false)
  assert.equal(stack.ignored('src/index.ts', false), false)
})

test('nested scopes stop applying after pop', async () => {
  const stack = new IgnoreStack()
  stack.scopes.push({ base: '', rules: [compileLine('*.tmp', '')], depth: 1 })
  assert.equal(stack.ignored('a.tmp', false), true)
  stack.pop()
  assert.equal(stack.ignored('a.tmp', false), false)
})

test('double-star, character classes, and escapes follow gitignore semantics', () => {
  const anyFoo = compileLine('**/foo', '')
  assert.equal(anyFoo.pattern.test('foo'), true)
  assert.equal(anyFoo.pattern.test('a/b/foo'), true)
  assert.equal(anyFoo.pattern.test('barfoo'), false)
  const notA = compileLine('[!a].ts', '')
  assert.equal(notA.pattern.test('b.ts'), true)
  assert.equal(notA.pattern.test('a.ts'), false)
  const literal = compileLine('\\#file', '')
  assert.equal(literal.pattern.test('#file'), true)
})
