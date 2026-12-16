/**
 * Read and write Formily studio documents in the workspace. Each form owns
 * `<id>.json`, `<id>.schema.json`, and `<id>.tsx` in the configured directory.
 */

import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { emptyModel, isFormId, normalizeModel } from './model.js'
import { toReactCode } from './codegen.js'
import { toVueCode } from './vue-codegen.js'

/** Resolve the configured artifact directory inside the workspace. */
export function formDirectory(cwd, directory) {
  if (typeof directory !== 'string' || directory.trim() === '') throw new Error('formily-studio directory must not be empty')
  if (directory.includes('..') || directory.startsWith('/') || /^[A-Za-z]:/.test(directory)) {
    throw new Error(`formily-studio directory must be relative to the workspace: ${directory}`)
  }
  return path.resolve(cwd, directory)
}

/** Return the three artifact paths for one form. */
export function formFiles(dir, id) {
  return {
    json: path.join(dir, `${id}.json`),
    schema: path.join(dir, `${id}.schema.json`),
    code: path.join(dir, `${id}.tsx`),
    vue: path.join(dir, `${id}.vue`),
  }
}

/** Read and normalize a form document, or return undefined when absent. */
export async function readForm(dir, id) {
  if (!isFormId(id)) throw new Error('form id must be an ASCII slug')
  try {
    const text = await fsp.readFile(path.join(dir, `${id}.json`), 'utf8')
    const raw = JSON.parse(text)
    return normalizeModel(raw, id)
  } catch (error) {
    if (error && typeof error === 'object' && error.code === 'ENOENT') return undefined
    throw error
  }
}

/** Write the model, standalone schema, and generated React component. */
export async function writeForm(dir, model) {
  await fsp.mkdir(dir, { recursive: true })
  const files = formFiles(dir, model.id)
  await fsp.writeFile(files.json, `${JSON.stringify(model, null, 2)}\n`, 'utf8')
  await fsp.writeFile(files.schema, `${JSON.stringify(model.schema, null, 2)}\n`, 'utf8')
  await fsp.writeFile(files.code, toReactCode(model), 'utf8')
  await fsp.writeFile(files.vue, toVueCode(model), 'utf8')
  return files
}

/** List every form document in a directory, skipping malformed files. */
export async function listForms(dir) {
  let entries
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true })
  } catch (error) {
    if (error && typeof error === 'object' && error.code === 'ENOENT') return []
    throw error
  }
  const forms = []
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.json') || entry.name.endsWith('.schema.json')) continue
    const id = entry.name.slice(0, -'.json'.length)
    if (!isFormId(id)) continue
    try {
      const raw = JSON.parse(await fsp.readFile(path.join(dir, entry.name), 'utf8'))
      forms.push(normalizeModel(raw, id))
    } catch (error) {
      void error
    }
  }
  return forms.sort((a, b) => String(b.updatedAt ?? '').localeCompare(String(a.updatedAt ?? '')))
}

/** Read one exported artifact: json, schema, or tsx. */
export async function readArtifact(dir, id, format) {
  const files = formFiles(dir, id)
  const file = format === 'tsx' ? files.code : files[format]
  if (file === undefined) throw new Error(`unsupported artifact format: ${format}`)
  return fsp.readFile(file, 'utf8')
}

/** Create a new empty model for an id that has no stored document yet. */
export function newForm(id) {
  return emptyModel(id)
}
