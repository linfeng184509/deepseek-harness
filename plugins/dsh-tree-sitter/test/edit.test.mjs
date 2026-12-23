import test from 'node:test'
import assert from 'node:assert/strict'
import { makeAnalyzer } from './helpers.mjs'
import { renamePreview, rewritePreview } from '../src/edit.js'

test('rewrite preview replaces a capture and validates the result', async () => {
  const fixture = await makeAnalyzer({
    'src/a.ts': 'export function login() {\n  eval("1")\n}\n',
  })
  try {
    const preview = await rewritePreview(fixture.analyzer, {
      filePath: 'src/a.ts',
      pattern: 'js/eval',
      capture: 'fn',
      replacement: 'safeEval',
    })
    assert.equal(preview.valid, true)
    assert.equal(preview.edits.length, 1)
    assert.match(preview.afterText, /safeEval\("1"\)/)
    assert.match(preview.diff, /-  eval\("1"\)/)
    assert.match(preview.diff, /\+  safeEval\("1"\)/)
  } finally {
    await fixture.cleanup()
  }
})

test('rewrite preview can replace the whole match with $0', async () => {
  const fixture = await makeAnalyzer({
    'src/a.ts': 'eval("1")\n',
  })
  try {
    const preview = await rewritePreview(fixture.analyzer, {
      filePath: 'src/a.ts',
      pattern: 'js/eval',
      replacement: 'safeEval($0)',
    })
    assert.match(preview.afterText, /safeEval\(eval\("1"\)\)/)
    assert.equal(preview.valid, true)
  } finally {
    await fixture.cleanup()
  }
})

test('rename preview changes script and simple template bindings', async () => {
  const fixture = await makeAnalyzer({
    'src/App.vue': `<template><Comp :schema="schema" /></template>
<script setup lang="ts">
const schema = { type: 'object' }
const value = schema
</script>
`,
  })
  try {
    const preview = await renamePreview(fixture.analyzer, {
      filePath: 'src/App.vue',
      symbol: 'schema',
      newName: 'formSchema',
    })
    assert.ok(preview.edits.length >= 3)
    assert.match(preview.afterText, /:schema="formSchema"/)
    assert.match(preview.afterText, /const formSchema =/)
    assert.equal(preview.valid, true)
    assert.match(preview.note, /syntactic/)
  } finally {
    await fixture.cleanup()
  }
})
