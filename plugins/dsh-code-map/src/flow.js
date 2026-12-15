/**
 * Mermaid flowchart generation for the `flow` operation.
 *
 * The original system rendered flowcharts from SCM queries and a separate
 * control-flow extractor. This port walks the syntax tree directly: every
 * function becomes a subgraph, branches become decisions, loops become
 * hexagons, and calls become labelled nodes that point at known targets.
 *
 * The output is a bounded, readable overview, not an exhaustive CFG.
 */

import { readFile, readdir, stat } from 'node:fs/promises'
import { relative } from 'node:path'
import { languageForPath } from './languages.js'
import { parseSource } from './treesitter.js'
import { extractFileFacts } from './extract.js'

const MAX_FUNCTIONS_PER_FILE = 40
const MAX_NODES_PER_FUNCTION = 80
const MAX_DIRECTORY_FILES = 200
const MAX_TEXT = 60
const BRANCH_LABELS = new Set(['yes', 'no', 'case', 'body'])

const BRANCH_TYPES = new Map([
  ['if_statement', 'if'],
  ['if_expression', 'if'],
  ['ternary_expression', 'if'],
  ['conditional_expression', 'if'],
  ['switch_statement', 'switch'],
  ['switch_expression', 'switch'],
  ['match_expression', 'switch'],
  ['for_statement', 'loop'],
  ['for_in_statement', 'loop'],
  ['for_expression', 'loop'],
  ['while_statement', 'loop'],
  ['while_expression', 'loop'],
  ['do_statement', 'loop'],
  ['loop_expression', 'loop'],
])

const TERMINATOR_TYPES = new Set([
  'return_statement',
  'return_expression',
  'throw_statement',
  'raise_statement',
  'break_statement',
  'continue_statement',
  'break_expression',
])

/**
 * Escape text for a Mermaid node label.
 * @param {unknown} text Raw text.
 * @returns {string} Escaped single-line label.
 */
export function escapeLabel(text) {
  return String(text)
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, MAX_TEXT)
    .replace(/"/g, '&quot;')
    .replace(/\|/g, '&#124;')
    .replace(/[\[\]]/g, '')
}

/**
 * Sanitize a Mermaid node id.
 * @param {string} value Raw id.
 * @returns {string} Identifier-safe id.
 */
export function mermaidId(value) {
  return value.replace(/[^A-Za-z0-9_]/g, '_')
}

/** @param {any} node tree-sitter node. */
function children(node) {
  const out = []
  for (let index = 0; index < node.childCount; index++) {
    const child = node.child(index)
    if (child !== null) out.push(child)
  }
  return out
}

/** @param {any} node tree-sitter node. */
function namedChildren(node) {
  return children(node).filter(child => child.isNamed)
}

/** @param {string} text Condition text. */
function stripParens(text) {
  const trimmed = text.trim()
  if (trimmed.startsWith('(') && trimmed.endsWith(')')) return trimmed.slice(1, -1).trim()
  return trimmed
}

/** @param {any} node tree-sitter node. */
function conditionText(node) {
  const condition = node.childForFieldName('condition')
  if (condition !== null) return condition.text
  const right = node.childForFieldName('right')
  if (right !== null) return right.text
  const value = node.childForFieldName('value')
  if (value !== null) return value.text
  const subject = node.childForFieldName('subject')
  if (subject !== null) return subject.text
  return undefined
}

/** @param {any} node tree-sitter node. */
function bodyStatements(node) {
  const body = node.childForFieldName('body') ?? node.childForFieldName('consequence')
  if (body === null) return []
  if (['statement_block', 'block', 'compound_statement', 'declaration_list'].includes(body.type)) return namedChildren(body)
  return [body]
}

/** @param {any} branch Branch node. */
function branchBody(branch) {
  const inner = branch.childForFieldName('body') ?? branch.namedChild(0)
  if (inner === null) return []
  if (['statement_block', 'block', 'compound_statement'].includes(inner.type)) return namedChildren(inner)
  return [inner]
}

/** @param {any} node tree-sitter node. @param {'then'|'else'} which Branch side. */
function branchStatements(node, which) {
  if (which === 'then') {
    const consequence = node.childForFieldName('consequence')
    if (consequence === null) return []
    if (['statement_block', 'block', 'compound_statement'].includes(consequence.type)) return namedChildren(consequence)
    return [consequence]
  }
  const alternative = node.childForFieldName('alternative')
  if (alternative === null) return []
  if (alternative.type === 'else_clause') return branchBody(alternative)
  if (['statement_block', 'block', 'compound_statement'].includes(alternative.type)) return namedChildren(alternative)
  return [alternative]
}

/** @param {any} node tree-sitter node. */
function calleeName(node) {
  const callee = node.childForFieldName('function') ?? node.childForFieldName('name')
  if (callee !== null) {
    const text = callee.text
    const last = text.split('(')[0].split('.').pop()
    return last ?? text
  }
  for (const child of children(node)) {
    if (child.type === 'identifier') return child.text
  }
  return undefined
}

/**
 * Render one statement list into a flowchart fragment.
 * @param {object} context Rendering context.
 * @param {any[]} statements Statements to render.
 * @param {number} depth Recursion depth.
 * @returns {void}
 */
function renderStatements(context, statements, depth) {
  if (depth > 6) return
  for (const statement of statements) {
    if (context.nodeCount >= MAX_NODES_PER_FUNCTION) {
      context.emit('… (truncated)', 'box')
      return
    }
    const branch = BRANCH_TYPES.get(statement.type)
    if (branch === 'if') {
      const condition = conditionText(statement)
      const decision = context.emit(condition === undefined ? 'if' : `if (${escapeLabel(stripParens(condition))})`, 'diamond')
      const thenStatements = branchStatements(statement, 'then')
      if (thenStatements.length > 0) {
        context.enterBranch(decision, 'yes')
        renderStatements(context, thenStatements, depth + 1)
        context.leaveBranch()
      }
      const elseStatements = branchStatements(statement, 'else')
      if (elseStatements.length > 0) {
        context.enterBranch(decision, 'no')
        renderStatements(context, elseStatements, depth + 1)
        context.leaveBranch()
      }
      context.last = decision
      continue
    }
    if (branch === 'loop') {
      const condition = conditionText(statement)
      const loop = context.emit(condition === undefined ? statement.type.replace(/_/g, ' ') : `loop ${escapeLabel(stripParens(condition))}`, 'hex')
      const body = bodyStatements(statement)
      context.enterBranch(loop, 'body')
      renderStatements(context, body, depth + 1)
      const tail = context.last
      context.leaveBranch()
      if (tail !== '' && tail !== loop) context.links.push({ from: tail, to: loop, label: 'repeat' })
      context.last = loop
      continue
    }
    if (branch === 'switch') {
      const condition = conditionText(statement)
      const decision = context.emit(condition === undefined ? 'switch' : `switch (${escapeLabel(stripParens(condition))})`, 'diamond')
      for (const child of namedChildren(statement)) {
        if (!['switch_case', 'case_clause', 'match_arm', 'switch_rule'].includes(child.type)) continue
        const body = namedChildren(child).filter(node => !['switch_label', 'case', 'default'].includes(node.type))
        context.enterBranch(decision, 'case')
        renderStatements(context, body, depth + 1)
        context.leaveBranch()
      }
      context.last = decision
      continue
    }
    if (TERMINATOR_TYPES.has(statement.type)) {
      const call = findCall(statement)
      if (call !== undefined) {
        const name = calleeName(call)
        if (name !== undefined && name !== '') {
          const node = context.emit(`call ${escapeLabel(name)}()`, 'terminal')
          context.callNodes.push({ node, name, line: call.startPosition.row + 1 })
          context.last = ''
          continue
        }
      }
      const text = statement.text.split('\n')[0].replace(/\s+/g, ' ').slice(0, 48)
      context.emit(text, 'terminal')
      context.last = ''
      continue
    }
    const call = findCall(statement)
    if (call !== undefined) {
      const name = calleeName(call)
      if (name !== undefined && name !== '') {
        const node = context.emit(`call ${escapeLabel(name)}()`, 'box')
        context.callNodes.push({ node, name, line: call.startPosition.row + 1 })
        continue
      }
    }
    if (statement.type.endsWith('_statement') || statement.type.endsWith('_declaration') || statement.type.endsWith('_expression')) {
      const text = escapeLabel(statement.text.split('\n')[0])
      if (text !== '') context.emit(text, 'box')
    }
  }
}

/** @param {any} node tree-sitter node. */
function findCall(node) {
  if (['call_expression', 'call', 'method_invocation', 'new_expression', 'object_creation_expression'].includes(node.type)) return node
  for (const child of namedChildren(node)) {
    const found = findCall(child)
    if (found !== undefined) return found
  }
  return undefined
}

/**
 * Render one file's functions as a Mermaid flowchart.
 * @param {string} filePath Workspace-relative path.
 * @param {string} source File contents.
 * @param {{direction?: string}} [options] Rendering options.
 * @returns {Promise<{mermaid: string, skipped?: string}>} Rendered diagram and an optional skip note.
 */
export async function flowFile(filePath, source, options = {}) {
  const language = languageForPath(filePath)
  if (language === undefined) return { mermaid: '', skipped: `No parser available for ${filePath}` }
  const direction = options.direction ?? 'TD'
  const lines = [`flowchart ${direction}`]
  let tree
  try {
    tree = await parseSource(language, source)
  } catch (error) {
    return { mermaid: '', skipped: `Parse failed for ${filePath}: ${String(error)}` }
  }
  const facts = extractFileFacts(tree.rootNode, { filePath, language })
  const functions = facts.symbols
    .filter(symbol => symbol.kind === 'function' || symbol.kind === 'method')
    .slice(0, MAX_FUNCTIONS_PER_FILE)
  if (functions.length === 0) {
    lines.push(`  empty["(no functions/methods found)"]`)
    tree.delete()
    return { mermaid: lines.join('\n') }
  }
  const symbolById = new Map(facts.symbols.map(symbol => [symbol.id, symbol]))
  const callLines = []
  let branchCount = 0

  for (const symbol of functions) {
    const node = findDeclarationNode(tree.rootNode, symbol)
    if (node === undefined) continue
    const prefix = mermaidId(symbol.id)
    const subgraphLines = []
    const links = []
    const callNodes = []
    const context = {
      links,
      callNodes,
      last: '',
      stack: [],
      nodeCount: 0,
      enterBranch(from, label) {
        context.stack.push({ from, label })
        context.last = ''
      },
      leaveBranch() {
        context.stack.pop()
        context.last = ''
      },
      emit(text, shape) {
        context.nodeCount++
        const id = `${prefix}_n${context.nodeCount}`
        const label = escapeLabel(text)
        const rendered = shape === 'diamond'
          ? `{"${label}"}`
          : shape === 'hex'
            ? `{{"${label}"}}`
            : shape === 'terminal'
              ? `(["${label}"])`
              : `["${label}"]`
        subgraphLines.push(`    ${id}${rendered}`)
        const branchContext = context.stack[context.stack.length - 1]
        const from = branchContext === undefined ? context.last : branchContext.from
        const edgeLabel = branchContext === undefined ? undefined : branchContext.label
        if (from !== '' && from !== undefined) {
          links.push({ from, to: id, label: edgeLabel })
          if (BRANCH_LABELS.has(edgeLabel)) branchCount++
        }
        context.last = id
        return id
      },
    }
    subgraphLines.push(`    ${prefix}_entry(["${escapeLabel(symbol.name)}<br/>L${symbol.range.start.line + 1}"])`)
    context.last = `${prefix}_entry`
    context.nodeCount++
    renderStatements(context, bodyStatements(node), 0)
    lines.push(`  subgraph ${prefix}["${escapeLabel(`${symbol.name} L${symbol.range.start.line + 1}`)}"]`)
    lines.push(...subgraphLines)
    for (const link of links) {
      const label = link.label === undefined ? '' : `|${link.label}|`
      lines.push(`    ${link.from} -->${label} ${link.to}`)
    }
    lines.push('  end')
    for (const callNode of callNodes) {
      const targetCall = facts.calls.find(call => call.name === callNode.name && call.line === callNode.line)
      if (targetCall === undefined) continue
      const targetSymbol = symbolById.get(targetCall.scopeId)
      if (targetSymbol === undefined || targetSymbol.id === symbol.id) continue
      if (!functions.some(candidate => candidate.id === targetSymbol.id)) continue
      callLines.push(`  ${callNode.node} -.-> ${mermaidId(targetSymbol.id)}_entry`)
    }
  }

  lines.push(...callLines)
  lines.splice(1, 0,
    `%% ${filePath}`,
    `%% symbols: ${facts.symbols.length}, calls: ${facts.calls.length}, functions: ${functions.length}, branches: ${branchCount}`,
  )
  if (functions.length === MAX_FUNCTIONS_PER_FILE) {
    lines.push(`  note["(function limit reached: ${MAX_FUNCTIONS_PER_FILE})"]`)
  }
  tree.delete()
  return { mermaid: lines.join('\n') }
}

/**
 * Find the declaration node for one extracted symbol.
 * @param {any} root Root node.
 * @param {object} symbol Extracted symbol.
 * @returns {any | undefined} Declaration node.
 */
function findDeclarationNode(root, symbol) {
  let found
  const visit = node => {
    if (found !== undefined) return
    const start = node.startPosition
    if (start.row > symbol.range.start.line) return
    if (start.row === symbol.range.start.line && start.column === symbol.range.start.col) {
      found = node
      return
    }
    for (const child of namedChildren(node)) visit(child)
  }
  visit(root)
  return found
}

/**
 * Render several workspace-relative files as one Mermaid diagram.
 * @param {string[]} files Workspace-relative paths.
 * @param {string} workspaceRoot Absolute workspace root.
 * @param {{direction?: string}} [options] Rendering options.
 * @returns {Promise<string>} Mermaid diagram.
 */
export async function flowFiles(files, workspaceRoot, options = {}) {
  const fragments = []
  const skipped = []
  for (const rel of files) {
    const absolute = `${workspaceRoot.replace(/\\/g, '/')}/${rel}`
    const source = await readFile(absolute, 'utf8').catch(() => undefined)
    if (source === undefined) {
      skipped.push(rel)
      continue
    }
    const result = await flowFile(rel, source, { direction: options.direction })
    if (result.mermaid === '') {
      skipped.push(rel)
      continue
    }
    for (const line of result.mermaid.split('\n')) {
      if (line.startsWith('%%') || line.startsWith('flowchart')) continue
      fragments.push(line)
    }
  }
  const header = [`flowchart ${options.direction ?? 'TD'}`]
  if (skipped.length > 0) header.push(`  %% skipped ${skipped.length} file(s)`)
  if (fragments.length === 0) return `${header.join('\n')}\n  empty["(no functions/methods found)"]`
  return [...header, ...fragments].join('\n')
}

/**
 * Render a directory or file argument as one Mermaid diagram.
 * @param {string} absolutePath Absolute file or directory path.
 * @param {string} workspaceRoot Absolute workspace directory.
 * @param {{direction?: string, maxFiles?: number}} options Rendering options.
 * @returns {Promise<string>} Mermaid diagram text.
 */
export async function flowPath(absolutePath, workspaceRoot, options = {}) {
  const info = await stat(absolutePath).catch(() => undefined)
  if (info === undefined) return `Path not found: ${absolutePath}`
  if (info.isFile()) {
    const rel = relative(workspaceRoot, absolutePath).replace(/\\/g, '/')
    const source = await readFile(absolutePath, 'utf8')
    const result = await flowFile(rel, source, { direction: options.direction })
    return result.skipped ?? result.mermaid
  }
  const files = []
  const maxFiles = options.maxFiles ?? MAX_DIRECTORY_FILES
  let truncated = false
  const walk = async directory => {
    if (files.length >= maxFiles) {
      truncated = true
      return
    }
    let entries
    try {
      entries = await readdir(directory, { withFileTypes: true })
    } catch {
      return
    }
    entries.sort((left, right) => left.name.localeCompare(right.name))
    for (const entry of entries) {
      if (files.length >= maxFiles) {
        truncated = true
        return
      }
      if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === 'dist' || entry.name === 'build') continue
      if (entry.isSymbolicLink()) continue
      const full = `${directory}/${entry.name}`
      if (entry.isDirectory()) await walk(full)
      else if (languageForPath(entry.name) !== undefined) files.push(full)
    }
  }
  await walk(absolutePath)
  const fragments = []
  const skipped = []
  const blocks = []
  for (const file of files.slice(0, maxFiles)) {
    const rel = relative(workspaceRoot, file).replace(/\\/g, '/')
    const source = await readFile(file, 'utf8').catch(() => undefined)
    if (source === undefined) continue
    const result = await flowFile(rel, source, { direction: options.direction })
    if (result.mermaid === '') {
      skipped.push(rel)
      continue
    }
    for (const line of result.mermaid.split('\n')) {
      if (line.startsWith('%%') || line.startsWith('flowchart')) continue
      fragments.push(line)
    }
    blocks.push(rel)
  }
  const header = [`flowchart ${options.direction ?? 'TD'}`]
  if (truncated) header.push(`  %% truncated at ${maxFiles} file(s); narrow the path or split the diagram`)
  if (skipped.length > 0) header.push(`  %% skipped ${skipped.length} file(s): ${skipped.slice(0, 8).join(', ')}`)
  if (blocks.length === 0) return [...header, '  empty["(no functions/methods found)"]'].join('\n')
  return [...header, ...fragments].join('\n')
}
