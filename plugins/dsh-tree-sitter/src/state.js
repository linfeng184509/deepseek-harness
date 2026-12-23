import os from 'node:os'
import path from 'node:path'
import { hashText, normalizeRel, readJson, writeJsonAtomic } from './util.js'

/** Root directory for derived plugin state. */
export function resolveStateRoot(settings) {
  if (typeof settings.stateDir === 'string' && settings.stateDir !== '') return path.resolve(settings.stateDir)
  const home = typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME.trim() !== ''
    ? process.env.DSH_HOME.trim()
    : path.join(os.homedir(), '.dsh')
  return path.join(home, 'tree-sitter')
}

/** Stable workspace key for the state directory. */
export function workspaceKey(root) {
  const normalized = process.platform === 'win32' ? root.toLowerCase() : root
  return hashText(normalized).slice(0, 16)
}

/** State file for one workspace. */
export function baselineFile(analyzer) {
  return path.join(analyzer.stateRoot, workspaceKey(analyzer.root), 'baselines.json')
}

/** Read all baselines for a workspace. */
export async function readBaselines(analyzer) {
  const data = await readJson(baselineFile(analyzer))
  if (data === null || typeof data !== 'object' || data.plans === null || typeof data.plans !== 'object') {
    return { version: 1, plans: {} }
  }
  return { version: 1, plans: data.plans }
}

/** Read one baseline. */
export async function getBaseline(analyzer, planRel) {
  const data = await readBaselines(analyzer)
  return data.plans[normalizeRel(planRel)]
}

/** Save one baseline. */
export async function saveBaseline(analyzer, planRel, baseline) {
  const data = await readBaselines(analyzer)
  data.plans[normalizeRel(planRel)] = baseline
  await writeJsonAtomic(baselineFile(analyzer), data)
}
