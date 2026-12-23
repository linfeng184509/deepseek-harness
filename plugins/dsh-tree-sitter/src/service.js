import path from 'node:path'
import { WorkspaceAnalyzer } from './workspace.js'
import { isInside, normalizeRel, relativePath } from './util.js'

const DEFAULT_EXCLUDES = [
  '.git', 'node_modules', 'dist', 'build', 'target', 'coverage',
  '.next', '.nuxt', '.cache', '.tmp', '.npm-cache', '.pnpm-store',
  '.venv', '__pycache__', '.dsh', '.tree-sitter',
]

const INTEGER_FIELDS = ['maxFiles', 'maxFileBytes', 'queryTimeoutMs', 'matchLimit', 'searchLimit', 'cacheSize', 'notifyDebounceMs']

/** Validate plugin configuration and apply defaults. */
export function resolveSettings(config = {}) {
  if (config === null || typeof config !== 'object' || Array.isArray(config)) throw new Error('tree-sitter: config must be an object')
  const settings = {
    maxFiles: 2000,
    maxFileBytes: 300000,
    queryTimeoutMs: 2000,
    matchLimit: 200,
    searchLimit: 100,
    cacheSize: 80,
    incremental: true,
    notify: true,
    wake: false,
    notifyDebounceMs: 800,
    excludes: [...DEFAULT_EXCLUDES],
    stateDir: undefined,
  }
  for (const field of INTEGER_FIELDS) {
    const value = config[field]
    if (value === undefined) continue
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) throw new Error(`tree-sitter: ${field} must be a positive integer`)
    settings[field] = value
  }
  if (config.excludes !== undefined) {
    if (!Array.isArray(config.excludes) || config.excludes.some(entry => typeof entry !== 'string')) throw new Error('tree-sitter: excludes must be an array of strings')
    settings.excludes = [...new Set([...settings.excludes, ...config.excludes])]
  }
  if (config.stateDir !== undefined) {
    if (typeof config.stateDir !== 'string' || config.stateDir === '' || !path.isAbsolute(config.stateDir)) throw new Error('tree-sitter: stateDir must be an absolute directory path')
    settings.stateDir = config.stateDir
  }
  for (const field of ['incremental', 'notify', 'wake']) {
    if (config[field] !== undefined && typeof config[field] !== 'boolean') throw new Error(`tree-sitter: ${field} must be a boolean`)
    if (config[field] !== undefined) settings[field] = config[field]
  }
  return settings
}

/** One analyzer per session workspace, plus observed-file invalidation. */
export class WorkspaceService {
  constructor(settings) {
    this.settings = settings
    this.analyzers = new Map()
  }

  analyzerFor(root) {
    const absolute = path.resolve(root ?? process.cwd())
    let analyzer = this.analyzers.get(absolute)
    if (analyzer === undefined) {
      analyzer = new WorkspaceAnalyzer(absolute, this.settings)
      this.analyzers.set(absolute, analyzer)
    }
    return analyzer
  }

  noteObserved(rawPath) {
    if (typeof rawPath !== 'string' || rawPath === '' || rawPath.includes('://')) return
    for (const [root, analyzer] of this.analyzers) {
      if (path.isAbsolute(rawPath)) {
        if (!isInside(root, rawPath)) continue
        analyzer.invalidate(relativePath(root, rawPath))
      } else {
        const rel = normalizeRel(rawPath)
        const abs = path.resolve(root, rel)
        if (isInside(root, abs)) analyzer.invalidate(rel)
      }
    }
  }

  dispose() {
    for (const analyzer of this.analyzers.values()) analyzer.dispose()
    this.analyzers.clear()
  }
}

/** Session working directory from the workingDirectory service. */
export function sessionCwd(ctx, exec) {
  const workingDirectory = ctx.get('workingDirectory')
  const session = exec?.agent?.session
  if (workingDirectory !== undefined && session !== undefined) {
    try {
      const directory = workingDirectory.get(session)
      if (typeof directory === 'string' && directory.length > 0) return directory
    } catch {
      // Fall through to process.cwd().
    }
  }
  return process.cwd()
}
