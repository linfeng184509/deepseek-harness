import assert from 'node:assert/strict'
import test from 'node:test'
import { WorkspaceCodeMap } from '../src/service.js'
import { createCodeMapTool } from '../src/tool.js'
import { createGenerateTestsTool } from '../src/testgen-tool.js'
import { makeWorkspace } from './helpers.mjs'

const signal = new AbortController().signal

const FIXTURES = {
  'pick.ts': {
    symbol: 'pick',
    source: `export function pick(a: number[]): number {
  if (a.length > 0) { return 1 } else { return 2 }
  for (const x of a) { if (x === 0) break }
  switch (a.length) { case 1: return 1; default: return 0 }
}
`,
  },
  'pick.py': {
    symbol: 'pick',
    source: `def pick(a):
    if len(a) > 0:
        return 1
    else:
        return 2
    for x in a:
        if x == 0:
            break
    match len(a):
        case 1:
            return 1
        case _:
            return 0
`,
  },
  'pick.go': {
    symbol: 'pick',
    source: `package main

func pick(a []int) int {
	if len(a) > 0 {
		return 1
	} else {
		return 2
	}
	for _, x := range a {
		if x == 0 {
			break
		}
	}
	switch len(a) {
	case 1:
		return 1
	default:
		return 0
	}
}
`,
  },
  'pick.rs': {
    symbol: 'pick',
    source: `fn pick(a: &[i32]) -> i32 {
    if a.len() > 0 { return 1 } else { return 2 }
    for x in a { if *x == 0 { break; } }
    match a.len() { 1 => return 1, _ => return 0 }
}
`,
  },
  'Pick.java': {
    symbol: 'pick',
    source: `class App {
  int pick(int[] a) {
    if (a.length > 0) { return 1; } else { return 2; }
    for (int x : a) { if (x == 0) { break; } }
    switch (a.length) {
      case 1: return 1;
      default: return 0;
    }
  }
}
`,
  },
  'pick.kt': {
    symbol: 'pick',
    source: `fun pick(a: IntArray): Int {
    if (a.size > 0) {
        return 1
    } else {
        return 2
    }
    for (x in a) {
        if (x == 0) {
            break
        }
    }
    when (a.size) {
        1 -> return 1
        else -> return 0
    }
}
`,
  },
  'pick.c': {
    symbol: 'pick',
    source: `int pick(int *a, int n) {
  if (n > 0) { return 1; } else { return 2; }
  for (int i = 0; i < n; i++) { if (a[i] == 0) break; }
  switch (n) { case 1: return 1; default: return 0; }
}
`,
  },
  'pick.cpp': {
    symbol: 'pick',
    source: `int pick(int *a, int n) {
  if (n > 0) { return 1; } else { return 2; }
  for (int i = 0; i < n; i++) { if (a[i] == 0) break; }
  switch (n) { case 1: return 1; default: return 0; }
}
`,
  },
  'pick.rb': {
    symbol: 'pick',
    source: `def pick(a)
  if a.length > 0
    return 1
  else
    return 2
  end
  for x in a
    break if x == 0
  end
  case a.length
  when 1
    return 1
  else
    return 0
  end
end
`,
  },
  'pick.php': {
    symbol: 'pick',
    source: `<?php
function pick($a) {
  if (count($a) > 0) {
    return 1;
  } else {
    return 2;
  }
  foreach ($a as $x) {
    if ($x == 0) {
      break;
    }
  }
  switch (count($a)) {
    case 1:
      return 1;
    default:
      return 0;
  }
}
`,
  },
  'pick.sh': {
    symbol: 'pick',
    source: `pick() {
  if [ "$1" -gt 0 ]; then
    return 1
  else
    return 2
  fi
  for x in a; do
    if [ "$x" = 0 ]; then break; fi
  done
  case "$1" in
    1) return 1 ;;
    *) return 0 ;;
  esac
}
`,
  },
  'Pick.ps1': {
    symbol: 'Pick',
    source: `function Pick($a) {
  if ($a.Count -gt 0) {
    return 1
  } else {
    return 2
  }
  foreach ($x in $a) {
    if ($x -eq 0) {
      break
    }
  }
  switch ($a.Count) {
    1 {
      return 1
    }
    default {
      return 0
    }
  }
}
`,
  },
}

/** @param {object} files Workspace files. @param {object} [settings] Index settings. @returns {Promise<{index: WorkspaceCodeMap, tool: object, generate: object, cleanup: () => Promise<void>}>} Fixture. */
async function withWorkspace(files, settings = {}) {
  const workspace = await makeWorkspace(files)
  const index = new WorkspaceCodeMap(workspace.root, { stateDir: workspace.stateDir, indexBudgetMs: 60_000, ...settings })
  const ctx = { workingDirectory: { ensure: async () => workspace.root } }
  return {
    index,
    tool: createCodeMapTool({ ctx, indexFor: () => index }),
    generate: createGenerateTestsTool({ ctx, indexFor: () => index }),
    cleanup: async () => {
      index.close()
      await workspace.cleanup()
    },
  }
}

test('every supported language walks branches, loops, and switch arms', async () => {
  const files = Object.fromEntries(Object.entries(FIXTURES).map(([file, fixture]) => [file, fixture.source]))
  const { index, cleanup } = await withWorkspace(files)
  try {
    await index.ensureIndexed()
    for (const [file, fixture] of Object.entries(FIXTURES)) {
      const result = index.controlFlow(fixture.symbol, file)
      assert.equal(result.status, 'ok', `${file}: ${result.status} ${result.reason ?? ''}`)
      const report = result.report
      const conditions = report.blocks.filter(block => block.kind === 'condition')
      const caseEdges = report.edges.filter(edge => edge.label === 'case')
      const defaultEdges = report.edges.filter(edge => edge.label === 'default')
      assert.ok(conditions.length >= 3, `${file}: expected >=3 conditions, got ${conditions.map(block => block.label).join(' | ')}`)
      assert.ok(caseEdges.length >= 1, `${file}: expected a case edge`)
      assert.ok(defaultEdges.length >= 1, `${file}: expected a default edge`)
      assert.ok(report.returns.length >= 4, `${file}: expected >=4 returns, got ${report.returns.length}`)
      assert.ok(!report.diagnostics.some(diagnostic => diagnostic.code === 'parse_error'), `${file}: unexpected parse error`)
    }
  } finally {
    await cleanup()
  }
})

test('a declaration on the first line is analyzed', async () => {
  const { index, cleanup } = await withWorkspace({
    'first.ts': 'function first(x: number): number {\n  if (x > 0) {\n    return 1\n  }\n  return 0\n}\n',
    'first.py': 'def first(x):\n    if x:\n        return 1\n    return 0\n',
    'first.rb': 'def first(x)\n  if x\n    return 1\n  end\n  0\nend\n',
  })
  try {
    await index.ensureIndexed()
    for (const [file, symbol] of [['first.ts', 'first'], ['first.py', 'first'], ['first.rb', 'first']]) {
      const result = index.controlFlow(symbol, file)
      assert.equal(result.status, 'ok', file)
      assert.ok(result.report.blocks.some(block => block.kind === 'condition'), `${file}: missing condition block`)
      assert.ok(result.report.returns.length >= 1, `${file}: missing return`)
    }
    const metrics = index.metrics('first.ts').metrics
    assert.equal(metrics[0].cyclomaticComplexity, 2)
    assert.equal(metrics[0].parameterCount, 1)
  } finally {
    await cleanup()
  }
})

test('break and continue target the loop instead of the exit', async () => {
  const { index, cleanup } = await withWorkspace({
    'loop.ts': `export function loop(items: number[]): number {
  let total = 0
  for (const item of items) {
    if (item === 0) break
    if (item < 0) continue
    total += item
  }
  return total
}
`,
  })
  try {
    await index.ensureIndexed()
    const report = index.controlFlow('loop', 'loop.ts').report
    const exitId = report.blocks.find(block => block.kind === 'exit').id
    const breakEdge = report.edges.find(edge => edge.label === 'break')
    const continueEdge = report.edges.find(edge => edge.label === 'continue')
    assert.ok(breakEdge, 'missing break edge')
    assert.ok(continueEdge, 'missing continue edge')
    assert.notEqual(breakEdge.to, exitId)
    assert.notEqual(continueEdge.to, exitId)
    const loopHeader = report.blocks.find(block => block.kind === 'condition' && /^(loop|for)\b/.test(block.label))
    assert.ok(loopHeader, 'missing loop header')
    assert.equal(continueEdge.to, loopHeader.id)
  } finally {
    await cleanup()
  }
})

test('calls are collected once with their branch condition', async () => {
  const { index, cleanup } = await withWorkspace({
    'nested.ts': `export function nested(x: number): number {
  if (x > 0) {
    if (x > 10) return big()
    small()
  }
  return 0
}
`,
  })
  try {
    await index.ensureIndexed()
    const report = index.controlFlow('nested', 'nested.ts').report
    const big = report.calls.filter(call => call.name === 'big')
    const small = report.calls.filter(call => call.name === 'small')
    assert.equal(big.length, 1)
    assert.equal(small.length, 1)
    assert.match(small[0].condition, /if \(x > 0\)/)
  } finally {
    await cleanup()
  }
})

test('a declaration without a body is reported as unavailable', async () => {
  const { index, cleanup } = await withWorkspace({
    'iface.ts': `export interface Runner {
  run(x: number): number
}
`,
  })
  try {
    await index.ensureIndexed()
    const result = index.controlFlow('run', 'iface.ts', 'Runner')
    assert.equal(result.status, 'unavailable')
    assert.match(result.reason, /no body/)
  } finally {
    await cleanup()
  }
})

test('switch arms are counted once in metrics', async () => {
  const { index, cleanup } = await withWorkspace({
    'switch.ts': `export function choose(x: number): number {
  switch (x) {
    case 1:
      return 1
    case 2:
      return 2
    default:
      return 0
  }
}
`,
  })
  try {
    await index.ensureIndexed()
    const report = index.controlFlow('choose', 'switch.ts').report
    assert.equal(report.metrics.cyclomaticComplexity, 3)
    assert.equal(report.metrics.nestingDepth, 1)
    assert.equal(report.returns.length, 3)
    assert.ok(report.edges.some(edge => edge.label === 'case'))
    assert.ok(report.edges.some(edge => edge.label === 'default'))
  } finally {
    await cleanup()
  }
})

test('text output names omitted blocks and substring matches', async () => {
  const ifs = Array.from({ length: 40 }, (_, index) => `  if (x > ${index}) {\n    x -= 1\n  }`).join('\n')
  const { tool, index, cleanup } = await withWorkspace({
    'big.ts': `export function big(x: number): number {\n${ifs}\n  return x\n}\n`,
    'sub.ts': 'export function runAll(): number {\n  return 1\n}\n',
  })
  try {
    const output = await tool.execute({ operation: 'control_flow', file_path: 'big.ts', symbol_name: 'big' }, { agent: { id: 's' }, signal })
    assert.match(output, /more block\(s\) not shown/)
    const substring = await tool.execute({ operation: 'control_flow', file_path: 'sub.ts', symbol_name: 'run' }, { agent: { id: 's' }, signal })
    assert.match(substring, /matched "runAll" by substring/)
  } finally {
    index.close()
    await cleanup()
  }
})

test('generate_tests turns switch arms into cases', async () => {
  const { generate, cleanup } = await withWorkspace({
    'switch.ts': `export function choose(x: number): number {
  switch (x) {
    case 1:
      return 1
    default:
      return 0
  }
}
`,
  })
  try {
    const output = await generate.execute({ file_path: 'switch.ts', symbol_name: 'choose' }, { agent: { id: 's' }, signal })
    assert.match(output, /take the case branch/)
    assert.match(output, /take the default branch/)
    assert.match(output, /Generated 3 test case\(s\)/)
  } finally {
    await cleanup()
  }
})
