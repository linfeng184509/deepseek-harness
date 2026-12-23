import test from 'node:test'
import assert from 'node:assert/strict'
import { makeAnalyzer, writeFile } from './helpers.mjs'
import { allDocs } from '../src/document.js'
import { collectRuleDiagnostics, collectSyntaxDiagnostics } from '../src/diagnostics.js'
import { getPatterns, getRules } from '../src/patterns.js'
import { runQuery } from '../src/query.js'
import { extractOutline } from '../src/outline.js'
import { indexToPosition, positionToIndex, buildLineStarts } from '../src/position.js'
import { searchWorkspace } from '../src/search.js'

test('Vue SFC injects TypeScript and exposes script symbols', async () => {
  const fixture = await makeAnalyzer({
    'src/App.vue': `<template>
  <div v-for="item in items" :key="item.id">{{ item.name }}</div>
  <Comp :schema="schema" />
</template>
<script setup lang="ts">
const schema = { type: 'object' }
const props = defineProps<{ items: string[] }>()
function login() { console.log('x') }
</script>
<style scoped>.x { color: red; }</style>
`,
  })
  try {
    const doc = await fixture.analyzer.getDocument('src/App.vue')
    assert.ok(doc.virtualDocs.some(item => item.languageId === 'typescript' && item.section === 'script'))
    assert.ok(doc.virtualDocs.some(item => item.languageId === 'css' && item.section === 'style'))
    const outline = extractOutline(doc)
    assert.ok(outline.items.some(item => item.kind === 'variable' && item.name === 'schema'))
    assert.ok(outline.items.some(item => item.kind === 'function' && item.name === 'login'))
    assert.ok(outline.items.some(item => item.kind === 'element' && item.name === 'Comp'))
    const result = await runQuery(doc, {
      querySource: '(call_expression function: (identifier) @fn (#eq? @fn "defineProps")) @call',
      languageId: 'typescript',
      timeoutMs: 2000,
    })
    assert.equal(result.matches.length, 1)
    assert.equal(collectSyntaxDiagnostics(doc).length, 0)
  } finally {
    await fixture.cleanup()
  }
})

test('Markdown injects fenced code and outlines headings', async () => {
  const fixture = await makeAnalyzer({
    'docs/README.md': '# Title\n\n```ts\nconst value = 1\neval("x")\n```\n\n## Section\n',
  })
  try {
    const doc = await fixture.analyzer.getDocument('docs/README.md')
    assert.ok(doc.virtualDocs.some(item => item.languageId === 'typescript' && item.section === 'fence'))
    const outline = extractOutline(doc)
    assert.ok(outline.items.some(item => item.kind === 'heading' && item.name === 'Title'))
    assert.ok(outline.items.some(item => item.kind === 'heading' && item.name === 'Section'))
    const result = await runQuery(doc, {
      querySource: '(call_expression function: (identifier) @fn (#eq? @fn "eval")) @call',
      languageId: 'typescript',
      timeoutMs: 2000,
    })
    assert.equal(result.matches.length, 1)
  } finally {
    await fixture.cleanup()
  }
})

test('Java outline, annotations, and rule diagnostics', async () => {
  const fixture = await makeAnalyzer({
    'src/Controller.java': `import org.springframework.web.bind.annotation.*;
@RestController
@RequestMapping("/api")
public class Controller {
  @GetMapping("/items")
  public String list() { return "x"; }
  @Autowired
  private Service service;
}
`,
  })
  try {
    const doc = await fixture.analyzer.getDocument('src/Controller.java')
    const outline = extractOutline(doc)
    assert.ok(outline.items.some(item => item.kind === 'class' && item.name === 'Controller'))
    assert.ok(outline.items.some(item => item.kind === 'method' && item.name === 'list'))
    const rules = await getRules()
    const patterns = await getPatterns()
    const diagnostics = await collectRuleDiagnostics(doc, rules, patterns)
    assert.ok(diagnostics.some(item => item.ruleId === 'autowired'))
    const result = await runQuery(doc, {
      querySource: patterns.find(pattern => pattern.id === 'java/mappings').query,
      languageIds: ['java'],
      timeoutMs: 2000,
    })
    assert.ok(result.matches.length >= 2)
  } finally {
    await fixture.cleanup()
  }
})

test('BPMN XML outline and process query', async () => {
  const fixture = await makeAnalyzer({
    'process.bpmn': `<?xml version="1.0"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL">
  <bpmn:process id="P1" name="Order">
    <bpmn:startEvent id="S1"/>
  </bpmn:process>
</bpmn:definitions>
`,
  })
  try {
    const doc = await fixture.analyzer.getDocument('process.bpmn')
    const outline = extractOutline(doc)
    assert.ok(outline.items.some(item => item.kind === 'element' && item.name === 'bpmn:process'))
    const patterns = await getPatterns()
    const result = await runQuery(doc, {
      querySource: patterns.find(pattern => pattern.id === 'xml/processes').query,
      languageIds: ['xml'],
      timeoutMs: 2000,
    })
    assert.equal(result.matches.length, 1)
  } finally {
    await fixture.cleanup()
  }
})

test('syntax errors and Unicode positions are reported in host coordinates', async () => {
  const fixture = await makeAnalyzer({
    'src/broken.ts': '// 中文注释\nexport function broken( {\n',
    'src/ok.ts': '// 中文注释\nexport const value = 1\n',
  })
  try {
    const broken = await fixture.analyzer.getDocument('src/broken.ts')
    const diagnostics = collectSyntaxDiagnostics(broken)
    assert.ok(diagnostics.length > 0)
    assert.ok(diagnostics[0].range.startLine >= 2)
    const ok = await fixture.analyzer.getDocument('src/ok.ts')
    assert.equal(collectSyntaxDiagnostics(ok).length, 0)
    const lineStarts = buildLineStarts(ok.text)
    const index = ok.text.indexOf('value')
    const position = indexToPosition(lineStarts, index)
    assert.equal(positionToIndex(ok.text, lineStarts, position.line, position.column), index)
    const result = await searchWorkspace(fixture.analyzer, { filePath: 'src/ok.ts', pattern: 'js/console' })
    assert.equal(result.matches.length, 0)
  } finally {
    await fixture.cleanup()
  }
})

test('Vue v-for without key and v-html are rule diagnostics', async () => {
  const fixture = await makeAnalyzer({
    'src/App.vue': `<template>
  <div v-for="item in items">{{ item }}</div>
  <div v-html="html"></div>
</template>
<script setup lang="ts">
const items: string[] = []
const html = '<b>x</b>'
</script>
`,
  })
  try {
    const doc = await fixture.analyzer.getDocument('src/App.vue')
    const diagnostics = await collectRuleDiagnostics(doc, await getRules(), await getPatterns())
    assert.ok(diagnostics.some(item => item.ruleId === 'v-for-key'))
    assert.ok(diagnostics.some(item => item.ruleId === 'v-html'))
    const results = await searchWorkspace(fixture.analyzer, { filePath: 'src/App.vue', pattern: 'vue/v-for' })
    assert.equal(results.matches.length, 1)
  } finally {
    await fixture.cleanup()
  }
})
