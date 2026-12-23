import { allDocs } from './document.js'
import { findSymbols } from './outline.js'
import { walkNamed } from './util.js'

function findComponent(doc, name) {
  let found = false
  for (const target of allDocs(doc)) {
    walkNamed(target.tree.rootNode, node => {
      if (found) return
      if (!['tag_name', 'identifier', 'type_identifier', 'jsx_identifier', 'property_identifier'].includes(node.type)) return
      if (node.text === name) found = true
    })
    if (found) break
  }
  return found
}

function findCarrier(doc, carrier) {
  if (carrier.kind === 'component') return findComponent(doc, carrier.name)
  if (carrier.kind === 'file' || carrier.kind === 'module') return true
  return findSymbols(doc, carrier.name, carrier.kind).length > 0
}

function findMethod(doc, method) {
  return findSymbols(doc, method.name).some(item => item.kind === 'method' || item.kind === 'function')
}

/** Check that goal-graph carriers and methods exist in the current AST. */
export async function evaluatePlanModel(analyzer, plan) {
  const carriers = []
  const methods = []
  for (const file of Array.isArray(plan.files) ? plan.files : []) {
    if (file === null || typeof file !== 'object' || typeof file.path !== 'string') continue
    let rel
    try {
      rel = analyzer.resolveInput(file.path).rel
    } catch {
      continue
    }
    let doc
    try {
      if (await analyzer.isFile(rel)) doc = await analyzer.getDocument(rel)
    } catch {
      doc = undefined
    }
    for (const carrier of Array.isArray(file.carriers) ? file.carriers : []) {
      if (carrier === null || typeof carrier !== 'object' || typeof carrier.name !== 'string') continue
      carriers.push({
        file: rel,
        role: carrier.role,
        kind: carrier.kind,
        name: carrier.name,
        found: doc !== undefined && findCarrier(doc, carrier),
      })
    }
    for (const method of Array.isArray(file.methods) ? file.methods : []) {
      if (method === null || typeof method !== 'object' || typeof method.name !== 'string') continue
      methods.push({
        file: rel,
        interaction: method.interaction,
        carrier: method.carrier,
        name: method.name,
        found: doc !== undefined && findMethod(doc, method),
      })
    }
  }
  return {
    carriers,
    methods,
    missingCarriers: carriers.filter(item => !item.found),
    missingMethods: methods.filter(item => !item.found),
  }
}
