/**
 * Workspace persistence for process documents. All files live in one directory
 * inside the Session working directory (`bpmn/` by default), so a requirement
 * set is versionable together with the project it describes.
 */

import { promises as fs } from 'node:fs'
import path from 'node:path'

function resolveDir(cwd, configured) {
  const root = path.resolve(cwd)
  const dir = path.resolve(root, configured && configured.length > 0 ? configured : 'bpmn')
  const relative = path.relative(root, dir)
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`bpmn directory must stay inside the working directory: ${dir}`)
  }
  return dir
}

/**
 * Resolve the artifact directory for one Session.
 * @param cwd - Session working directory.
 * @param configured - configured relative directory (`bpmn` by default).
 * @returns the absolute artifact directory.
 */
export function processDir(cwd, configured) {
  return resolveDir(cwd, configured)
}

function namedFile(dir, id, suffix) {
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id)) throw new Error(`invalid process id: ${id}`)
  return path.join(dir, `${id}${suffix}`)
}

function fileFor(dir, id, extension) {
  return namedFile(dir, id, `.${extension}`)
}

/**
 * Read one process document.
 * @param dir - artifact directory.
 * @param id - process id.
 * @returns the parsed JSON value, or undefined when no document exists.
 */
export async function readProcess(dir, id) {
  const file = fileFor(dir, id, 'json')
  let raw
  try {
    raw = await fs.readFile(file, 'utf8')
  } catch (error) {
    if (error && error.code === 'ENOENT') return undefined
    throw error
  }
  try {
    return JSON.parse(raw)
  } catch {
    throw new Error(`process document ${file} is not valid JSON; repair it or delete it`)
  }
}

/**
 * Write the JSON, BPMN, Markdown, Word, ER diagram, and data dictionary artifacts for one process.
 * @param dir - artifact directory.
 * @param model - normalized process document.
 * @param xml - BPMN 2.0 XML text.
 * @param markdown - requirement document text.
 * @param docx - Word document bytes.
 * @param erSvg - ER relationship diagram SVG text.
 * @param dictionaryCsv - data dictionary CSV text.
 * @returns absolute paths of the written files.
 */
export async function writeArtifacts(dir, model, xml, markdown, docx, erSvg, dictionaryCsv) {
  await fs.mkdir(dir, { recursive: true })
  const jsonFile = fileFor(dir, model.id, 'json')
  const xmlFile = fileFor(dir, model.id, 'bpmn')
  const mdFile = fileFor(dir, model.id, 'md')
  const docxFile = fileFor(dir, model.id, 'docx')
  const erFile = namedFile(dir, model.id, '-er.svg')
  const dictionaryFile = namedFile(dir, model.id, '-data-dictionary.csv')
  const json = `${JSON.stringify(model, null, 2)}\n`
  await fs.writeFile(jsonFile, json, 'utf8')
  await fs.writeFile(xmlFile, xml, 'utf8')
  await fs.writeFile(mdFile, markdown, 'utf8')
  if (docx !== undefined) await fs.writeFile(docxFile, docx)
  if (erSvg !== undefined) await fs.writeFile(erFile, erSvg, 'utf8')
  if (dictionaryCsv !== undefined) await fs.writeFile(dictionaryFile, dictionaryCsv, 'utf8')
  return {
    json: jsonFile,
    bpmn: xmlFile,
    markdown: mdFile,
    ...(docx === undefined ? {} : { docx: docxFile }),
    ...(erSvg === undefined ? {} : { er: erFile }),
    ...(dictionaryCsv === undefined ? {} : { dictionary: dictionaryFile }),
  }
}

/**
 * List the process documents in one directory.
 * @param dir - artifact directory.
 * @returns one summary per `.json` document, newest first.
 */
export async function listProcesses(dir) {
  let entries
  try {
    entries = await fs.readdir(dir, { withFileTypes: true })
  } catch (error) {
    if (error && error.code === 'ENOENT') return []
    throw error
  }
  const summaries = []
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue
    const id = entry.name.slice(0, -'.json'.length)
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/.test(id)) continue
    try {
      const raw = JSON.parse(await fs.readFile(path.join(dir, entry.name), 'utf8'))
      summaries.push({
        id,
        name: typeof raw.name === 'string' ? raw.name : id,
        updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
        nodes: Array.isArray(raw.nodes) ? raw.nodes.length : 0,
        flows: Array.isArray(raw.flows) ? raw.flows.length : 0,
      })
    } catch {
      // A malformed document is reported by readProcess when opened; the list
      // keeps the other processes readable.
    }
  }
  return summaries.sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
}
