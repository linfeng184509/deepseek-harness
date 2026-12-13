import assert from 'node:assert/strict'
import test from 'node:test'
import { diffSymbols } from '../src/node-diff.js'

/** @param {string} name @param {number} line @param {string} [detail] */
function symbol(name, line, detail = '()') {
  return {
    id: name,
    name,
    kind: 'function',
    file: 'a.ts',
    range: { start: { line, col: 0 }, end: { line, col: 1 } },
    detail,
  }
}

test('diffSymbols reports body-only modifications via source text', () => {
  const beforeSource = 'function greet() {\n  return 1\n}\n'
  const afterSource = 'function greet() {\n  return 2\n}\n'
  const symbol = { id: 'greet', name: 'greet', kind: 'function', file: 'a.ts', range: { start: { line: 0, col: 0 }, end: { line: 2, col: 1 } }, detail: '()' }
  const { entries, summary } = diffSymbols([symbol], [symbol], { beforeSource, afterSource })
  assert.equal(entries[0].kind, 'modified')
  assert.equal(summary.modified, 1)
  assert.equal(summary.unchanged, 0)
})

test('diffSymbols reports added, removed, modified, moved, and renamed', () => {
  const before = [symbol('keep', 1), symbol('edit', 3), symbol('move', 5), symbol('gone', 7), symbol('oldName', 40)]
  const after = [
    { ...symbol('keep', 1) },
    { ...symbol('edit', 3), detail: '(x: string)' },
    symbol('move', 20),
    symbol('newName', 40),
    symbol('added', 70),
  ]
  const { entries, summary } = diffSymbols(before, after)
  assert.equal(entries.find(item => item.name === 'edit').kind, 'modified')
  assert.equal(entries.find(item => item.name === 'move').kind, 'moved')
  assert.equal(entries.find(item => item.kind === 'renamed').name, 'newName')
  assert.ok(entries.some(item => item.kind === 'removed' && item.name === 'gone'))
  assert.ok(entries.some(item => item.kind === 'added' && item.name === 'added'))
  assert.equal(summary.renamed, 1)
  assert.equal(summary.added, 1)
  assert.equal(summary.removed, 1)
})
