import test from 'node:test'
import assert from 'node:assert/strict'
import { promises as fsp } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { apply } from '../index.js'
import { makeWorkspace, mockContext, makeExec } from './helpers.mjs'

test('plugin registers three tools and executes through the DSH tool surface', async () => {
  const root = await makeWorkspace({
    'src/app.ts': 'export function login() {\n  eval("1")\n}\n',
    'src/App.vue': '<template><Comp /></template>\n<script setup lang="ts">const x = 1</script>\n',
  })
  const state = await fsp.mkdtemp(path.join(os.tmpdir(), 'tree-sitter-tool-state-'))
  const { ctx, tools, listeners } = mockContext(root)
  apply(ctx, { stateDir: state })
  try {
    assert.deepEqual(tools.map(tool => tool.name), ['tree_sitter', 'tree_sitter_dev', 'tree_sitter_edit'])
    assert.ok(listeners.some(item => item.event === 'fs/observed'))
    assert.ok(listeners.some(item => item.event === 'agent/created'))
    assert.ok(listeners.some(item => item.event === 'agent/disposed'))
    assert.ok(tools.every(tool => tool.parameters.required.includes('action')))
    assert.ok(tools.every(tool => typeof tool.output.render === 'function'))
    const dev = tools.find(tool => tool.name === 'tree_sitter_dev')
    assert.match(dev.guidance.text, /plan_validate/)

    const exec = makeExec()
    const treeSitter = tools.find(tool => tool.name === 'tree_sitter')
    const languages = await treeSitter.execute({ action: 'languages' }, exec)
    assert.match(languages.text, /typescript/)
    const outline = await treeSitter.execute({ action: 'outline', file_path: 'src/app.ts' }, exec)
    assert.match(outline.text, /login/)
    const check = await treeSitter.execute({ action: 'check', file_path: 'src/app.ts' }, exec)
    assert.match(check.text, /eval/)
    const search = await treeSitter.execute({ action: 'search', file_path: 'src/App.vue', pattern: 'vue/components' }, exec)
    assert.match(search.text, /Comp/)

    const draft = await dev.execute({ action: 'plan_draft', requirement: 'login' }, exec)
    assert.match(draft.text, /Empty plan skeleton/)
    const edit = tools.find(tool => tool.name === 'tree_sitter_edit')
    const preview = await edit.execute({ action: 'rewrite', file_path: 'src/app.ts', pattern: 'js/eval', capture: 'fn', replacement: 'safeEval' }, exec)
    assert.match(preview.text, /No files were written/)
    assert.match(preview.text, /safeEval/)
    const rename = await edit.execute({ action: 'rename', file_path: 'src/app.ts', symbol: 'login', new_name: 'signIn' }, exec)
    assert.match(rename.text, /signIn/)
    const rendered = treeSitter.output.render({ action: 'languages' }, languages)
    assert.equal(rendered[0].type, 'text')
    assert.match(rendered[0].text, /typescript/)
  } finally {
    await fsp.rm(root, { recursive: true, force: true })
    await fsp.rm(state, { recursive: true, force: true })
  }
})
