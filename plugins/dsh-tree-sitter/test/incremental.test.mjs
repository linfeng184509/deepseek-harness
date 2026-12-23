import test from 'node:test'
import assert from 'node:assert/strict'
import { makeAnalyzer, writeFile } from './helpers.mjs'
import { validateTreePositions } from '../src/document.js'
import { extractOutline } from '../src/outline.js'

test('incremental tree.edit parses edits and validates positions', async () => {
  const fixture = await makeAnalyzer({
    'src/app.ts': '// 中文注释\nexport function first() {\n  return 1\n}\n',
  })
  try {
    const initial = await fixture.analyzer.getDocument('src/app.ts')
    assert.equal(initial.incremental, false)
    assert.equal(validateTreePositions(initial.hostTree, initial.text), true)
    await writeFile(fixture.root, 'src/app.ts', '// 中文注释\nexport function first() {\n  return 2\n}\nexport function second() { return 3 }\n')
    const updated = await fixture.analyzer.getDocument('src/app.ts')
    assert.equal(updated.incremental, true)
    assert.equal(validateTreePositions(updated.hostTree, updated.text), true)
    const outline = extractOutline(updated)
    assert.ok(outline.items.some(item => item.name === 'first'))
    assert.ok(outline.items.some(item => item.name === 'second'))
  } finally {
    await fixture.cleanup()
  }
})

test('incremental parsing falls back when a large Unicode edit drifts positions', async () => {
  const before = '// 中文注释\nconst prefix = "中文内容中文内容中文内容";\n' + 'export function oldName() {\n  return 1\n}\n'
  const fixture = await makeAnalyzer({ 'src/app.ts': before })
  try {
    const initial = await fixture.analyzer.getDocument('src/app.ts')
    assert.equal(initial.incremental, false)
    const replacement = 'const prefix = "中文内容中文内容中文内容";\n' + 'export function newName() {\n  return 2\n}\n' + 'export function extra() { return 3 }\n'
    const after = '// 中文注释\n' + replacement
    await writeFile(fixture.root, 'src/app.ts', after)
    const updated = await fixture.analyzer.getDocument('src/app.ts')
    assert.equal(validateTreePositions(updated.hostTree, updated.text), true)
    const outline = extractOutline(updated)
    assert.ok(outline.items.some(item => item.name === 'newName'))
    assert.ok(outline.items.some(item => item.name === 'extra'))
  } finally {
    await fixture.cleanup()
  }
})
