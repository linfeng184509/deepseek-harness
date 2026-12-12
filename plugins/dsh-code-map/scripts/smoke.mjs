/**
 * Local smoke test for the code-map engine, without a DSH runtime.
 *
 * Creates a small multi-language fixture in the OS temp directory, indexes it,
 * and asserts the core query results. Run with `node scripts/smoke.mjs`.
 */

import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WorkspaceCodeMap } from '../src/service.js'

const fixture = {
  'a.ts': `import { format } from './b'

export function greet(name: string): string {
  if (name) {
    return format(\`hello \${name}\`)
  }
  return 'hi'
}

export class Greeter {
  private prefix = 'x'

  hello(name: string): string {
    return greet(name)
  }
}
`,
  'b.ts': `export function format(text: string): string {
  return text.trim()
}
`,
  'c.py': `from b import format

def run(value):
    if value:
        return format(value)
    return None
`,
  'd.go': `package main

func main() {
	helper()
}

func helper() {}
`,
  'e.rs': `fn main() {
    helper();
}

fn helper() {}
`,
  'f.java': `class App {
  void run() {
    helper();
  }

  void helper() {}
}
`,
}

const root = await mkdtemp(join(tmpdir(), 'code-map-smoke-'))
const stateDir = join(root, '.state')
try {
  for (const [name, content] of Object.entries(fixture)) {
    await writeFile(join(root, name), content, 'utf8')
  }
  await mkdir(stateDir, { recursive: true })
  const index = new WorkspaceCodeMap(root, { stateDir, indexBudgetMs: 30_000 })
  const stats = await index.ensureIndexed()
  console.log('stats', stats)

  const failures = []
  const check = (label, condition, detail) => {
    if (condition) {
      console.log(`ok   ${label}`)
    } else {
      failures.push(label)
      console.log(`FAIL ${label}`, detail ?? '')
    }
  }

  check('indexed every fixture file', stats.files === Object.keys(fixture).length, stats.files)
  check('parsed without errors', stats.errors.length === 0, stats.errors)

  const symbols = index.getSymbols('a.ts')
  check('a.ts symbols include greet and Greeter', symbols.some(s => s.name === 'greet') && symbols.some(s => s.name === 'Greeter'), symbols.map(s => s.name))
  check('Greeter method hello is a method', symbols.some(s => s.name === 'hello' && s.kind === 'method'), symbols)

  const callees = index.callees('greet', 'a.ts')
  check('callees greet returns ok', callees.status === 'ok', callees)
  if (callees.status === 'ok') {
    const names = callees.internal.map(item => item.symbol.name)
    check('greet calls format across files', names.includes('format'), names)
    const conditions = callees.internal.map(item => item.edge.condition).filter(Boolean)
    check('internal edge carries the branch condition', conditions.some(value => value.includes('name')), conditions)
  }

  const trace = index.trace('hello', 'format', 'a.ts')
  check('trace hello -> format finds a path', trace !== undefined && trace.names.at(-1) === 'format', trace)

  const callers = index.callers('greet', 'a.ts')
  check('callers greet returns the hello caller', callers.status === 'ok' && callers.total >= 1, callers)

  const metrics = index.metrics('a.ts')
  check('metrics returns function metrics', metrics.metrics.some(item => item.name === 'greet' && item.cyclomaticComplexity >= 2), metrics)

  const control = index.controlFlow('greet', 'a.ts')
  check('control flow reports blocks and calls', control.status === 'ok' && control.report.calls.length > 0, control)

  const roles = index.roles({ file: 'a.ts' })
  check('roles includes Greeter', roles.roles.some(role => role.name === 'Greeter'), roles.roles)

  const tree = index.loadTree('a.ts')
  check('persisted tree round-trips', tree !== undefined && tree.source.includes('function greet'), tree?.source?.slice(0, 40))

  const project = await index.projectMap({ search: 'greet' })
  check('project map includes identity and search', project.searchResult.length > 0, project.searchResult)

  const python = index.getSymbols('c.py')
  check('python symbols include run', python.some(s => s.name === 'run' && s.kind === 'function'), python.map(s => s.name))
  const pythonCallees = index.callees('run', 'c.py')
  check('python call resolves format import', pythonCallees.status === 'ok' && pythonCallees.internal.some(item => item.symbol.file === 'b.ts'), pythonCallees)

  const go = index.getSymbols('d.go')
  check('go symbols include main and helper', go.some(s => s.name === 'main') && go.some(s => s.name === 'helper'), go.map(s => s.name))
  const rust = index.getSymbols('e.rs')
  check('rust symbols include main', rust.some(s => s.name === 'main'), rust.map(s => s.name))
  const java = index.getSymbols('f.java')
  check('java symbols include run', java.some(s => s.name === 'run'), java.map(s => s.name))

  const flow = await index.flow('a.ts')
  check('flow returns mermaid', flow.startsWith('flowchart TD'), flow.slice(0, 80))
  check('flow renders a decision', flow.includes('{"'), flow.slice(0, 400))
  check('flow renders a call', flow.includes('call '), flow.slice(0, 400))

  const audit = index.auditConsistency({})
  check('audit is clean', audit.violations.length === 0 && audit.errors.length === 0, audit)

  if (failures.length > 0) {
    console.error(`\n${failures.length} check(s) failed: ${failures.join(', ')}`)
    process.exitCode = 1
  } else {
    console.log('\nall smoke checks passed')
  }
  index.close()
} finally {
  await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })
}
