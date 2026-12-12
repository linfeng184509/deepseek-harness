/**
 * Shared fixture helpers for the code-map tests.
 */

import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

/** @type {Record<string, string>} */
export const SAMPLE_FILES = {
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

export class Other {
  hello(name: string): string {
    return name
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

/**
 * Create a temporary workspace containing the sample files.
 * @param {Record<string, string>} [files] Files to write.
 * @returns {Promise<{root: string, stateDir: string, cleanup: () => Promise<void>}>} Workspace paths.
 */
export async function makeWorkspace(files = SAMPLE_FILES) {
  const root = await mkdtemp(join(tmpdir(), 'dsh-code-map-test-'))
  for (const [name, content] of Object.entries(files)) {
    const target = join(root, name)
    await mkdir(dirname(target), { recursive: true })
    await writeFile(target, content, 'utf8')
  }
  const stateDir = join(root, '.state')
  await mkdir(stateDir, { recursive: true })
  const cleanup = async () => {
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 })
  }
  return { root, stateDir, cleanup }
}
