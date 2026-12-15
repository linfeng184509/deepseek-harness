import assert from 'node:assert/strict'
import test from 'node:test'
import { execFileSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { WorkspaceCodeMap } from '../src/service.js'
import { createChangeEffectTool } from '../src/change-tool.js'
import { makeWorkspace } from './helpers.mjs'

const signal = new AbortController().signal

/** Whether the git CLI is available for the fixture repository. */
const hasGit = (() => {
  try {
    execFileSync('git', ['--version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
})()

/**
 * Run git in the fixture repository.
 * @param {string} root Repository root.
 * @param {...string} args Git arguments.
 * @returns {string} Standard output.
 */
function git(root, ...args) {
  return execFileSync('git', ['-c', 'core.autocrlf=false', '-c', 'user.email=test@example.com', '-c', 'user.name=test', ...args], { cwd: root, encoding: 'utf8' })
}

test('change_effect reports changed symbols and scopes git status by path', { skip: hasGit ? false : 'git is not available' }, async () => {
  const workspace = await makeWorkspace({
    'a.ts': "import { target } from './b'\nexport function caller(): number { return target() }\n",
    'b.ts': 'export function target(): number {\n  return 1\n}\n',
  })
  const index = new WorkspaceCodeMap(workspace.root, { stateDir: workspace.stateDir, indexBudgetMs: 60_000 })
  const tool = createChangeEffectTool({ ctx: { workingDirectory: { ensure: async () => workspace.root } }, indexFor: () => index })
  try {
    git(workspace.root, 'init', '-q')
    git(workspace.root, 'add', 'a.ts', 'b.ts')
    git(workspace.root, 'commit', '-q', '-m', 'init')
    await index.ensureIndexed()
    await writeFile(join(workspace.root, 'b.ts'), 'export function target(): number {\n  return 2\n}\n', 'utf8')
    await mkdir(join(workspace.root, 'new dir'), { recursive: true })
    await writeFile(join(workspace.root, 'new dir', 'c.ts'), 'export function added(): number {\n  return 3\n}\n', 'utf8')

    const output = await tool.execute({}, { agent: { id: 's' }, signal })
    assert.match(output, /Changed files: 2/)
    assert.match(output, /b\.ts/)
    assert.match(output, /new dir\/c\.ts/)

    const scoped = await tool.execute({ path: 'a.ts' }, { agent: { id: 's' }, signal })
    assert.match(scoped, /No source file changes detected/)

    await assert.rejects(() => tool.execute({ path: '../outside' }, { agent: { id: 's' }, signal }), /inside the workspace/)
  } finally {
    index.close()
    await workspace.cleanup()
  }
})

test('change_effect explains a missing git repository instead of calling it empty', { skip: hasGit ? false : 'git is not available' }, async () => {
  const workspace = await makeWorkspace({ 'a.ts': 'export const value = 1\n' })
  const index = new WorkspaceCodeMap(workspace.root, { stateDir: workspace.stateDir, indexBudgetMs: 60_000 })
  const tool = createChangeEffectTool({ ctx: { workingDirectory: { ensure: async () => workspace.root } }, indexFor: () => index })
  try {
    const output = await tool.execute({}, { agent: { id: 's' }, signal })
    assert.match(output, /not a git repository/)
  } finally {
    index.close()
    await workspace.cleanup()
  }
})

test('change_effect diffs a renamed file against its previous path', { skip: hasGit ? false : 'git is not available' }, async () => {
  const workspace = await makeWorkspace({ 'b.ts': 'export function target(): number {\n  return 1\n}\n' })
  const index = new WorkspaceCodeMap(workspace.root, { stateDir: workspace.stateDir, indexBudgetMs: 60_000 })
  const tool = createChangeEffectTool({ ctx: { workingDirectory: { ensure: async () => workspace.root } }, indexFor: () => index })
  try {
    git(workspace.root, 'init', '-q')
    git(workspace.root, 'add', 'b.ts')
    git(workspace.root, 'commit', '-q', '-m', 'init')
    git(workspace.root, 'mv', 'b.ts', 'c.ts')
    await index.ensureIndexed()
    const output = await tool.execute({}, { agent: { id: 's' }, signal })
    assert.match(output, /Changed files: 1/)
    assert.match(output, /renamed target/)
  } finally {
    index.close()
    await workspace.cleanup()
  }
})
