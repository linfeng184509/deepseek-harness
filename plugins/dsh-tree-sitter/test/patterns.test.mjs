import test from 'node:test'
import assert from 'node:assert/strict'
import { PATTERNS, getPatterns, getRules, resolveRuleQuery } from '../src/patterns.js'
import { compileQuery } from '../src/query.js'
import { makeAnalyzer } from './helpers.mjs'
import { runQuery } from '../src/query.js'
import { collectRuleDiagnostics } from '../src/diagnostics.js'

test('every built-in pattern compiles for every declared language', async () => {
  for (const pattern of PATTERNS) {
    for (const language of pattern.languages) {
      await assert.doesNotReject(() => compileQuery(language, pattern.query), `${pattern.id} for ${language}`)
    }
  }
})

test('built-in patterns match representative code', async () => {
  const fixture = await makeAnalyzer({
    'src/a.ts': '// TODO fix\neval("1")\nconsole.log("x")\ndebugger\n',
    'src/b.vue': '<template><div v-for="x in xs">{{ x }}</div><div v-html="h"></div></template>\n<script setup lang="ts">const xs = []</script>\n',
    'src/C.java': '@RestController class C { @GetMapping("/x") public String x() { return "x"; } @Autowired private B b; }\n',
    'src/d.py': 'eval("1")  # TODO fix\n',
    'src/e.xml': '<root id="a"><child id="b"/></root>\n',
    'src/f.md': '# T\n\n```ts\nconst x = 1\n```\n',
  })
  try {
    const patterns = await getPatterns()
    const checks = [
      ['src/a.ts', 'js/todo'],
      ['src/a.ts', 'js/eval'],
      ['src/a.ts', 'js/console'],
      ['src/a.ts', 'js/debugger'],
      ['src/b.vue', 'vue/v-for'],
      ['src/b.vue', 'vue/v-html'],
      ['src/C.java', 'java/mappings'],
      ['src/C.java', 'java/autowired'],
      ['src/d.py', 'python/eval'],
      ['src/e.xml', 'xml/ids'],
      ['src/f.md', 'markdown/fences'],
    ]
    for (const [file, id] of checks) {
      const doc = await fixture.analyzer.getDocument(file)
      const pattern = patterns.find(item => item.id === id)
      const result = await runQuery(doc, { querySource: pattern.query, languageIds: pattern.languages, timeoutMs: 2000 })
      assert.ok(result.matches.length > 0, `${id} should match ${file}`)
    }
    const vueDoc = await fixture.analyzer.getDocument('src/b.vue')
    const rules = await getRules()
    const diagnostics = await collectRuleDiagnostics(vueDoc, rules, patterns)
    assert.ok(diagnostics.some(item => item.ruleId === 'v-for-key'))
    assert.ok(diagnostics.some(item => item.ruleId === 'v-html'))
    assert.ok(resolveRuleQuery(rules.find(rule => rule.id === 'eval'), patterns).includes('eval'))
  } finally {
    await fixture.cleanup()
  }
})
