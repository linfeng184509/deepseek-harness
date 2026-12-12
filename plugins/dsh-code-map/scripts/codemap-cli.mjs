#!/usr/bin/env node
/**
 * Standalone code-map CLI for local inspection and debugging.
 *
 * Usage:
 *   node scripts/codemap-cli.mjs <workspaceDir> stats
 *   node scripts/codemap-cli.mjs <workspaceDir> symbols <file>
 *   node scripts/codemap-cli.mjs <workspaceDir> callees <file> <symbol> [carrier]
 *   node scripts/codemap-cli.mjs <workspaceDir> trace <file> "source -> target"
 *   node scripts/codemap-cli.mjs <workspaceDir> flow <file-or-dir>
 */

import { resolve } from 'node:path'
import { WorkspaceCodeMap } from '../src/service.js'

const [workspaceArg, command, ...rest] = process.argv.slice(2)
if (workspaceArg === undefined || command === undefined) {
  console.error('usage: codemap-cli.mjs <workspaceDir> <stats|symbols|callees|trace|flow> [args]')
  process.exit(2)
}

const workspace = resolve(workspaceArg)
const index = new WorkspaceCodeMap(workspace, { indexBudgetMs: 120_000, maxFiles: 20_000 })
try {
  if (command === 'stats') {
    console.log(JSON.stringify(await index.ensureIndexed(), null, 2))
  } else {
    await index.ensureIndexed()
    switch (command) {
      case 'symbols':
        console.log(JSON.stringify(index.getSymbols(rest[0] ?? ''), null, 2))
        break
      case 'callees':
        console.log(JSON.stringify(index.callees(rest[1] ?? '', rest[0] ?? '', rest[2]), null, 2))
        break
      case 'trace': {
        const parts = (rest[1] ?? '').split('->').map(part => part.trim())
        console.log(JSON.stringify(index.trace(parts[0], parts[1], rest[0] ?? ''), null, 2))
        break
      }
      case 'flow':
        console.log(await index.flow(rest[0] ?? '', { format: 'md' }))
        break
      default:
        console.error(`unknown command: ${command}`)
        process.exitCode = 2
    }
  }
} finally {
  index.close()
}
