import test from 'node:test'
import assert from 'node:assert/strict'
import { makeAnalyzer, writeFile } from './helpers.mjs'
import { buildProjectProfile } from '../src/project.js'
import { analysisCacheStatus, clearAnalysisCache } from '../src/cache.js'
import { runTreeSitterAction } from '../src/tools.js'

test('persistent analysis cache reuses facts and resynchronizes changed files', async () => {
  const fixture = await makeAnalyzer({ 'src/app.ts': 'export function first() { return 1 }\n' })
  try {
    const first = await buildProjectProfile(fixture.analyzer)
    assert.ok(first.cache.entries >= 1)
    assert.ok(first.cache.misses >= 1)
    assert.equal(first.cache.hits, 0)
    assert.equal(first.cache.updated, true)
    assert.ok(first.symbols.some(item => item.name === 'first'))

    const second = await buildProjectProfile(fixture.analyzer)
    assert.ok(second.cache.hits >= 1)
    assert.equal(second.cache.misses, 0)
    assert.equal(second.cache.updated, false)

    await writeFile(fixture.root, 'src/app.ts', 'export function first() { return 2 }\nexport function second() { return 3 }\n')
    const third = await buildProjectProfile(fixture.analyzer)
    assert.ok(third.cache.misses >= 1)
    assert.equal(third.cache.updated, true)
    assert.ok(third.symbols.some(item => item.name === 'second'))

    const status = await analysisCacheStatus(fixture.analyzer)
    assert.ok(status.entries >= 1)
    const statusAction = await runTreeSitterAction(fixture.analyzer, { action: 'cache', cache_action: 'status' })
    assert.match(statusAction.text, /Analysis cache/)
    const refreshAction = await runTreeSitterAction(fixture.analyzer, { action: 'cache', cache_action: 'refresh' })
    assert.match(refreshAction.text, /Analysis cache refreshed/)
    await clearAnalysisCache(fixture.analyzer)
    const cleared = await analysisCacheStatus(fixture.analyzer)
    assert.equal(cleared.entries, 0)
  } finally {
    await fixture.cleanup()
  }
})
