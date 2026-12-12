/**
 * Project discovery, runbook, and testing guide facts.
 *
 * Reads manifests and entry-point conventions from the filesystem. Build-tool
 * coverage mirrors the reference implementation's npm/pnpm/yarn/bun, Cargo,
 * Go, Python, Maven, and Gradle detection without running any command.
 */

import { readdir, readFile, stat } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'

const PROJECT_MARKERS = [
  'package.json',
  'Cargo.toml',
  'go.mod',
  'pyproject.toml',
  'requirements.txt',
  'setup.py',
  'build.gradle',
  'build.gradle.kts',
  'pom.xml',
]

const IGNORED = new Set(['node_modules', '.git', '.hg', 'dist', 'build', 'out', 'target', 'coverage', '.venv', 'venv', '__pycache__', '.dsh'])

/**
 * Read a file when it exists.
 * @param {string} path Absolute path.
 * @returns {Promise<string | undefined>} Contents.
 */
async function readOptional(path) {
  try {
    return await readFile(path, 'utf8')
  } catch {
    return undefined
  }
}

/**
 * Read and parse a JSON file.
 * @param {string} path Absolute path.
 * @returns {Promise<object | undefined>} Parsed value.
 */
async function readJson(path) {
  const text = await readOptional(path)
  if (text === undefined) return undefined
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/**
 * Detect the package manager for a Node project.
 * @param {string} dir Absolute project directory.
 * @returns {Promise<string>} Package manager name.
 */
async function nodePackageManager(dir) {
  if (await exists(join(dir, 'pnpm-lock.yaml'))) return 'pnpm'
  if (await exists(join(dir, 'bun.lock')) || await exists(join(dir, 'bun.lockb'))) return 'bun'
  if (await exists(join(dir, 'yarn.lock'))) return 'yarn'
  if (await exists(join(dir, 'package-lock.json'))) return 'npm'
  return 'npm'
}

/**
 * Whether a path exists.
 * @param {string} path Absolute path.
 * @returns {Promise<boolean>} Existence.
 */
async function exists(path) {
  try {
    await stat(path)
    return true
  } catch {
    return false
  }
}

/**
 * Find conventional entry files.
 * @param {string} dir Absolute project directory.
 * @param {object} manifest Parsed package.json, when present.
 * @returns {Promise<{path: string, type: string}[]>} Entry points.
 */
async function entryPointsFor(dir, manifest) {
  const out = []
  const candidates = []
  if (typeof manifest?.main === 'string') candidates.push({ path: manifest.main, type: 'main' })
  if (typeof manifest?.bin === 'string') candidates.push({ path: manifest.bin, type: 'bin' })
  else if (manifest?.bin !== undefined && typeof manifest.bin === 'object') {
    for (const value of Object.values(manifest.bin)) if (typeof value === 'string') candidates.push({ path: value, type: 'bin' })
  }
  for (const candidate of ['src/index.ts', 'src/index.js', 'src/main.ts', 'src/main.js', 'src/app.ts', 'src/server.ts', 'index.ts', 'index.js', 'main.py', 'app.py', 'manage.py', 'src/main.rs', 'src/lib.rs', 'main.go', 'cmd/main.go', 'cmd/server/main.go']) {
    candidates.push({ path: candidate, type: 'convention' })
  }
  for (const candidate of candidates) {
    if (await exists(join(dir, candidate.path))) out.push(candidate)
  }
  return out.slice(0, 8)
}

/**
 * Detect the project language.
 * @param {string} dir Absolute directory.
 * @returns {Promise<string>} Language name.
 */
async function languageFor(dir) {
  if (await exists(join(dir, 'package.json'))) return 'typescript'
  if (await exists(join(dir, 'Cargo.toml'))) return 'rust'
  if (await exists(join(dir, 'go.mod'))) return 'go'
  if (await exists(join(dir, 'pyproject.toml')) || await exists(join(dir, 'setup.py')) || await exists(join(dir, 'requirements.txt'))) return 'python'
  if (await exists(join(dir, 'pom.xml'))) return 'java'
  if (await exists(join(dir, 'build.gradle')) || await exists(join(dir, 'build.gradle.kts'))) return 'java'
  return 'unknown'
}

/**
 * Build the runbook for one project directory.
 * @param {string} dir Absolute project directory.
 * @returns {Promise<object>} Runbook.
 */
export async function projectInfoFor(dir) {
  const manifest = await readJson(join(dir, 'package.json'))
  const language = await languageFor(dir)
  const scripts = manifest?.scripts !== undefined && typeof manifest.scripts === 'object' ? manifest.scripts : {}
  const hasScript = name => typeof scripts[name] === 'string'
  const isMaven = language === 'java' ? await exists(join(dir, 'pom.xml')) : false
  const pyproject = (await readOptional(join(dir, 'pyproject.toml'))) ?? ''
  const pythonManager = await exists(join(dir, 'poetry.lock')) || /\[tool\.poetry\]/.test(pyproject)
    ? 'poetry'
    : await exists(join(dir, 'uv.lock'))
      ? 'uv'
      : 'pip'
  let packageManager = language
  let installCommand = ''
  const buildCommands = []
  const runCommands = []
  let testCommands = []
  let testFramework
  if (language === 'typescript') {
    packageManager = await nodePackageManager(dir)
    const run = name => packageManager === 'npm' ? `npm run ${name}` : `${packageManager} ${name}`
    installCommand = `${packageManager} install`
    if (hasScript('build')) buildCommands.push(run('build'))
    if (hasScript('start')) runCommands.push(run('start'))
    else if (hasScript('dev')) runCommands.push(run('dev'))
    if (hasScript('test')) testCommands.push(run('test'))
    testFramework = manifest?.devDependencies?.vitest !== undefined || manifest?.dependencies?.vitest !== undefined
      ? 'vitest'
      : manifest?.devDependencies?.jest !== undefined || manifest?.dependencies?.jest !== undefined
        ? 'jest'
        : undefined
  } else if (language === 'rust') {
    packageManager = 'cargo'
    installCommand = 'cargo fetch'
    buildCommands.push('cargo build')
    runCommands.push('cargo run')
    testCommands.push('cargo test')
    testFramework = 'cargo test'
  } else if (language === 'go') {
    packageManager = 'go'
    installCommand = 'go mod download'
    buildCommands.push('go build ./...')
    runCommands.push('go run .')
    testCommands.push('go test ./...')
    testFramework = 'go test'
  } else if (language === 'python') {
    packageManager = pythonManager
    installCommand = pythonManager === 'poetry'
      ? 'poetry install'
      : pythonManager === 'uv'
        ? 'uv sync'
        : await exists(join(dir, 'requirements.txt'))
          ? 'python -m pip install -r requirements.txt'
          : 'python -m pip install -e .'
    buildCommands.push(pythonManager === 'poetry' ? 'poetry build' : 'python -m build')
    testCommands.push(pythonManager === 'poetry' ? 'poetry run pytest' : 'python -m pytest')
    testFramework = 'pytest'
  } else if (language === 'java') {
    packageManager = isMaven ? 'maven' : 'gradle'
    installCommand = isMaven ? 'mvn install' : './gradlew build'
    buildCommands.push(isMaven ? 'mvn package' : './gradlew build')
    runCommands.push(isMaven ? 'mvn spring-boot:run' : './gradlew bootRun')
    testCommands.push(isMaven ? 'mvn test' : './gradlew test')
    testFramework = isMaven ? 'junit' : 'junit'
  } else {
    installCommand = ''
  }
  const testDirectories = []
  for (const candidate of ['tests', 'test', '__tests__', 'e2e', 'spec']) {
    if (await exists(join(dir, candidate))) testDirectories.push(candidate)
  }
  return {
    dir: '.',
    name: typeof manifest?.name === 'string' ? manifest.name : dir.split(/[\\/]/).pop(),
    language,
    packageManager,
    installCommand,
    entryPoints: await entryPointsFor(dir, manifest),
    scripts,
    buildCommands: [...new Set(buildCommands)],
    runCommands: [...new Set(runCommands)],
    testCommands: [...new Set(testCommands)],
    testFramework,
    organization: { directories: testDirectories, frameworks: testFramework === undefined ? [] : [testFramework] },
  }
}

/**
 * Recursively discover project directories.
 * @param {string} root Absolute workspace root.
 * @param {{maxDepth?: number}} [options] Discovery options.
 * @returns {Promise<string[]>} Absolute project directories, root first when it is a project.
 */
export async function discoverProjectDirs(root, options = {}) {
  const maxDepth = options.maxDepth ?? 4
  const out = []
  const walk = async (dir, depth) => {
    if (depth > maxDepth) return
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    const isProject = entries.some(entry => PROJECT_MARKERS.includes(entry.name))
    if (isProject) out.push(dir)
    if (isProject && dir !== root) return
    for (const entry of entries) {
      if (!entry.isDirectory() || IGNORED.has(entry.name) || entry.name.startsWith('.')) continue
      await walk(join(dir, entry.name), depth + 1)
    }
  }
  await walk(root, 0)
  return out
}

/**
 * Build the runbook for the workspace and its nested projects.
 * @param {string} root Absolute workspace root.
 * @returns {Promise<object>} Root runbook with a `projects` list.
 */
export async function runbookFor(root) {
  const dirs = await discoverProjectDirs(root)
  if (dirs.length === 0) {
    const info = await projectInfoFor(root)
    return { ...info, projects: [{ dir: '.', runbook: info }] }
  }
  const projects = []
  for (const dir of dirs) {
    const info = await projectInfoFor(dir)
    projects.push({ dir: relative(root, dir).replaceAll(sep, '/') || '.', runbook: info })
  }
  return { ...projects[0].runbook, projects }
}

/**
 * Build the testing guide for the workspace and its nested projects.
 * @param {string} root Absolute workspace root.
 * @returns {Promise<object>} Testing guide with a `projects` list.
 */
export async function testingGuideFor(root) {
  const runbook = await runbookFor(root)
  const guide = {
    testCommands: runbook.testCommands,
    scripts: runbook.scripts,
    testFramework: runbook.testFramework,
    organization: { directories: [], frameworks: runbook.testFramework === undefined ? [] : [runbook.testFramework] },
  }
  return { ...guide, projects: runbook.projects.map(project => ({ dir: project.dir, testingGuide: project.runbook.testCommands })) }
}

/**
 * Build a compact project map.
 * @param {string} root Absolute workspace root.
 * @param {{maxFiles?: number}} [options] Options.
 * @returns {Promise<object>} Project map.
 */
export async function projectMapFor(root, options = {}) {
  const runbook = await runbookFor(root)
  const manifest = await readJson(join(root, 'package.json'))
  const files = []
  const walk = async (dir, depth) => {
    if (depth > 6 || files.length >= (options.maxFiles ?? 4000)) return
    const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
    for (const entry of entries) {
      if (files.length >= (options.maxFiles ?? 4000)) return
      if (entry.name.startsWith('.') || IGNORED.has(entry.name)) continue
      const absolute = join(dir, entry.name)
      if (entry.isDirectory()) {
        await walk(absolute, depth + 1)
        continue
      }
      files.push(relative(root, absolute).replaceAll(sep, '/'))
    }
  }
  await walk(root, 0)
  return {
    identity: {
      name: typeof manifest?.name === 'string' ? manifest.name : (runbook.name ?? 'workspace'),
      version: typeof manifest?.version === 'string' ? manifest.version : undefined,
      language: runbook.language,
      packageManager: runbook.packageManager,
    },
    root,
    tree: files.slice(0, 400),
    files: { total: files.length, source: files.filter(file => /\.(ts|tsx|js|jsx|py|go|rs|java)$/.test(file)).length },
    modules: (runbook.projects ?? []).map(project => project.dir),
    runbook: { install: runbook.installCommand, build: runbook.buildCommands, run: runbook.runCommands, test: runbook.testCommands },
    entryPoints: runbook.entryPoints,
  }
}

/**
 * Resolve a directory argument against a workspace root.
 * @param {string} root Absolute workspace root.
 * @param {string} [input] Relative directory.
 * @returns {string} Absolute path.
 */
export function resolveDir(root, input) {
  return input === undefined || input === '.' ? resolve(root) : resolve(root, input)
}
