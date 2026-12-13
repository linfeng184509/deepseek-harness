/**
 * Package declaration and version resolution for external call targets.
 *
 * Mirrors the reference behavior: a call into an imported package becomes an
 * external edge only when the workspace declares that package; resolved
 * versions annotate the external symbol. Supports npm, Python, Go, Cargo,
 * Maven, and Gradle manifests without running a package manager.
 */

import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Read a file if it exists.
 * @param {string} path Absolute path.
 * @returns {string | undefined} Contents.
 */
function readIfPresent(path) {
  try {
    return readFileSync(path, 'utf8')
  } catch {
    return undefined
  }
}

/** @param {string} path Absolute path. */
function exists(path) {
  return existsSync(path)
}

/**
 * Normalize a package name for comparisons.
 * @param {string} pkg Raw package specifier.
 * @returns {string} Normalized name.
 */
export function normalizePackage(pkg) {
  const trimmed = pkg.trim().replace(/^['"]|['"]$/g, '')
  const withoutVersion = trimmed.split('@')[0] === '' ? `@${trimmed.split('@')[1] ?? ''}` : trimmed.split('@')[0]
  if (withoutVersion.startsWith('@')) return trimmed.split('/').slice(0, 2).join('/').toLowerCase()
  return withoutVersion.split('/')[0].toLowerCase()
}

/**
 * Build a resolver bound to one workspace.
 * @param {string} workspaceRoot Absolute workspace root.
 * @returns {{declared: (pkg: string) => boolean, version: (pkg: string) => string | undefined, normalize: (pkg: string) => string}} Resolver.
 */
export function createPackageResolver(workspaceRoot) {
  /** @type {Map<string, string>} */
  const versions = new Map()
  const readJson = path => {
    const text = readIfPresent(path)
    if (text === undefined) return undefined
    try {
      return JSON.parse(text)
    } catch {
      return undefined
    }
  }
  const addNpm = manifest => {
    if (manifest === undefined) return
    for (const section of ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']) {
      for (const [name, range] of Object.entries(manifest[section] ?? {})) {
        const normalized = normalizePackage(name)
        if (!versions.has(normalized)) versions.set(normalized, String(range).replace(/^[~^]/, ''))
        const installed = readJson(join(workspaceRoot, 'node_modules', name, 'package.json'))
        if (installed?.version !== undefined) versions.set(normalized, String(installed.version))
      }
    }
  }
  addNpm(readJson(join(workspaceRoot, 'package.json')))
  const rootText = readIfPresent(join(workspaceRoot, 'pyproject.toml'))
  if (rootText !== undefined) {
    for (const match of rootText.matchAll(/["']([A-Za-z0-9_.-]+)\s*(?:[<>=!~]=?\s*[^"']*)?["']/g)) {
      versions.set(normalizePackage(match[1]), 'declared')
    }
  }
  const requirements = readIfPresent(join(workspaceRoot, 'requirements.txt'))
  if (requirements !== undefined) {
    for (const line of requirements.split('\n')) {
      const match = line.trim().match(/^([A-Za-z0-9_.-]+)\s*(?:[<>=!~]=?\s*(.+))?$/)
      if (match === null) continue
      versions.set(normalizePackage(match[1]), match[2] ?? 'declared')
    }
  }
  const goMod = readIfPresent(join(workspaceRoot, 'go.mod'))
  if (goMod !== undefined) {
    for (const match of goMod.matchAll(/^\s*([^\s]+)\s+v([^\s]+)/gm)) {
      versions.set(match[1], match[2])
    }
  }
  const cargo = readIfPresent(join(workspaceRoot, 'Cargo.toml'))
  if (cargo !== undefined) {
    let inDependencies = false
    for (const line of cargo.split('\n')) {
      if (/^\[.*dependencies.*\]/.test(line.trim())) {
        inDependencies = true
        continue
      }
      if (/^\[/.test(line.trim())) inDependencies = false
      if (!inDependencies) continue
      const match = line.match(/^([A-Za-z0-9_-]+)\s*=\s*(?:"([^"]+)"|\{[^}]*version\s*=\s*"([^"]+)")/)
      if (match !== null) versions.set(normalizePackage(match[1]), match[3] ?? match[2])
    }
  }
  const pom = readIfPresent(join(workspaceRoot, 'pom.xml'))
  if (pom !== undefined) {
    for (const match of pom.matchAll(/<dependency>[\s\S]*?<artifactId>([^<]+)<\/artifactId>[\s\S]*?<version>([^<]+)<\/version>/g)) {
      versions.set(normalizePackage(match[1]), match[2])
    }
  }
  for (const gradleName of ['build.gradle', 'build.gradle.kts']) {
    const gradle = readIfPresent(join(workspaceRoot, gradleName))
    if (gradle === undefined) continue
    for (const match of gradle.matchAll(/['"]([A-Za-z0-9_.-]+):([A-Za-z0-9_.-]+):([^'"]+)['"]/g)) {
      versions.set(normalizePackage(match[2]), match[3])
    }
  }
  return {
    declared: pkg => versions.has(normalizePackage(pkg)),
    version: pkg => versions.get(normalizePackage(pkg)),
    normalize: normalizePackage,
    // False when no recognized manifest exists; the resolver then keeps every
    // external call instead of dropping all of them (reference parity).
    hasManifest: MANIFEST_FILES.some(name => exists(join(workspaceRoot, name))),
  }
}

/** Manifest files whose presence marks a dependency-declaring workspace. */
const MANIFEST_FILES = [
  'package.json',
  'pyproject.toml',
  'requirements.txt',
  'go.mod',
  'Cargo.toml',
  'pom.xml',
  'build.gradle',
  'build.gradle.kts',
]

/**
 * Whether a package is declared by the workspace.
 * @param {string} workspaceRoot Absolute workspace root.
 * @param {string} pkg Package name.
 * @returns {boolean} Declared.
 */
export function isDeclared(workspaceRoot, pkg) {
  return createPackageResolver(workspaceRoot).declared(pkg)
}
