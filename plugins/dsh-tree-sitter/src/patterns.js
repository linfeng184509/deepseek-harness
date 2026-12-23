import { promises as fsp } from 'node:fs'
import path from 'node:path'
import { LANGUAGES } from './languages.js'

/** Built-in structural search patterns. */
export const PATTERNS = [
  {
    id: 'js/eval',
    title: 'eval() call',
    description: 'Calls to eval().',
    languages: ['typescript', 'tsx', 'javascript'],
    query: `(call_expression function: (identifier) @fn (#eq? @fn "eval")) @call`,
  },
  {
    id: 'js/console',
    title: 'console call',
    description: 'Calls to console.*.',
    languages: ['typescript', 'tsx', 'javascript'],
    query: `(call_expression function: (member_expression object: (identifier) @obj (#eq? @obj "console"))) @call`,
  },
  {
    id: 'js/debugger',
    title: 'debugger statement',
    description: 'Debugger statements.',
    languages: ['typescript', 'tsx', 'javascript'],
    query: `(debugger_statement) @debugger`,
  },
  {
    id: 'js/todo',
    title: 'TODO/FIXME comment',
    description: 'Comments containing TODO or FIXME.',
    languages: ['typescript', 'tsx', 'javascript'],
    query: `((comment) @comment (#match? @comment "\\\\b(TODO|FIXME|todo|fixme)\\\\b"))`,
  },
  {
    id: 'vue/v-html',
    title: 'v-html directive',
    description: 'v-html bindings in Vue templates.',
    languages: ['vue'],
    query: `((directive_name) @name (#eq? @name "v-html"))`,
  },
  {
    id: 'vue/v-for',
    title: 'v-for directive',
    description: 'v-for bindings in Vue templates.',
    languages: ['vue'],
    query: `((directive_name) @name (#eq? @name "v-for"))`,
  },
  {
    id: 'vue/define-props',
    title: 'defineProps call',
    description: 'defineProps() in a Vue script setup block.',
    languages: ['typescript', 'tsx', 'javascript'],
    query: `(call_expression function: (identifier) @fn (#eq? @fn "defineProps")) @call`,
  },
  {
    id: 'vue/define-emits',
    title: 'defineEmits call',
    description: 'defineEmits() in a Vue script setup block.',
    languages: ['typescript', 'tsx', 'javascript'],
    query: `(call_expression function: (identifier) @fn (#eq? @fn "defineEmits")) @call`,
  },
  {
    id: 'vue/define-expose',
    title: 'defineExpose call',
    description: 'defineExpose() in a Vue script setup block.',
    languages: ['typescript', 'tsx', 'javascript'],
    query: `(call_expression function: (identifier) @fn (#eq? @fn "defineExpose")) @call`,
  },
  {
    id: 'vue/components',
    title: 'Vue components',
    description: 'Capitalized component tags in Vue templates.',
    languages: ['vue'],
    query: `(element (start_tag (tag_name) @tag) (#match? @tag "^[A-Z]")) @element\n(element (self_closing_tag (tag_name) @tag) (#match? @tag "^[A-Z]")) @element`,
  },
  {
    id: 'jsx/components',
    title: 'JSX components',
    description: 'Capitalized JSX component elements.',
    languages: ['tsx', 'javascript'],
    query: `(jsx_opening_element name: (identifier) @tag (#match? @tag "^[A-Z]")) @element\n(jsx_self_closing_element name: (identifier) @tag (#match? @tag "^[A-Z]")) @element`,
  },
  {
    id: 'java/mappings',
    title: 'HTTP mapping annotations',
    description: 'Java @RequestMapping and HTTP method annotations.',
    languages: ['java'],
    query: `(annotation name: (identifier) @name (#match? @name "^(RequestMapping|GetMapping|PostMapping|PutMapping|DeleteMapping|PatchMapping)$")) @annotation\n(marker_annotation name: (identifier) @name (#match? @name "^(RequestMapping|GetMapping|PostMapping|PutMapping|DeleteMapping|PatchMapping)$")) @annotation`,
  },
  {
    id: 'java/autowired',
    title: '@Autowired annotation',
    description: 'Java @Autowired annotations.',
    languages: ['java'],
    query: `(annotation name: (identifier) @name (#eq? @name "Autowired")) @annotation\n(marker_annotation name: (identifier) @name (#eq? @name "Autowired")) @annotation`,
  },
  {
    id: 'java/transactional',
    title: '@Transactional annotation',
    description: 'Java @Transactional annotations.',
    languages: ['java'],
    query: `(annotation name: (identifier) @name (#eq? @name "Transactional")) @annotation\n(marker_annotation name: (identifier) @name (#eq? @name "Transactional")) @annotation`,
  },
  {
    id: 'xml/elements',
    title: 'XML elements',
    description: 'XML/BPMN elements and their tag names.',
    languages: ['xml'],
    query: `(element (STag (Name) @name)) @element\n(element (EmptyElemTag (Name) @name)) @element`,
  },
  {
    id: 'xml/ids',
    title: 'XML id attributes',
    description: 'id attributes in XML/BPMN.',
    languages: ['xml'],
    query: `(Attribute (Name) @name (AttValue) @value (#eq? @name "id")) @attr`,
  },
  {
    id: 'xml/processes',
    title: 'BPMN processes',
    description: 'BPMN process elements.',
    languages: ['xml'],
    query: `(element (STag (Name) @name) (#match? @name "(^|:)process$")) @element`,
  },
  {
    id: 'markdown/fences',
    title: 'Markdown code fences',
    description: 'Fenced code blocks with language and content.',
    languages: ['markdown'],
    query: `(fenced_code_block info_string: (info_string (language) @lang) (code_fence_content) @code) @block`,
  },
  {
    id: 'markdown/headings',
    title: 'Markdown headings',
    description: 'ATX and setext headings.',
    languages: ['markdown'],
    query: `(atx_heading) @heading\n(setext_heading) @heading`,
  },
  {
    id: 'python/eval',
    title: 'Python eval() call',
    description: 'Calls to eval().',
    languages: ['python'],
    query: `(call function: (identifier) @fn (#eq? @fn "eval")) @call`,
  },
  {
    id: 'python/todo',
    title: 'Python TODO/FIXME comment',
    description: 'Comments containing TODO or FIXME.',
    languages: ['python'],
    query: `((comment) @comment (#match? @comment "\\\\b(TODO|FIXME|todo|fixme)\\\\b"))`,
  },
]

/** Built-in diagnostic rules. A rule either references a pattern id or provides a query. */
export const RULES = [
  { id: 'eval', title: 'Avoid eval', description: 'eval executes arbitrary code.', pattern: 'js/eval', languages: ['typescript', 'tsx', 'javascript'], severity: 'warning', message: 'Avoid eval(); it executes arbitrary code.' },
  { id: 'console', title: 'Remove console calls', description: 'Console output in production code.', pattern: 'js/console', languages: ['typescript', 'tsx', 'javascript'], severity: 'info', message: 'Remove console calls from production code.' },
  { id: 'debugger', title: 'Remove debugger', description: 'Debugger statements.', pattern: 'js/debugger', languages: ['typescript', 'tsx', 'javascript'], severity: 'warning', message: 'Remove the debugger statement.' },
  { id: 'todo', title: 'Resolve TODO/FIXME', description: 'Unresolved TODO or FIXME comments.', pattern: 'js/todo', languages: ['typescript', 'tsx', 'javascript'], severity: 'info', message: 'Resolve the TODO/FIXME comment.' },
  { id: 'v-html', title: 'Avoid v-html', description: 'v-html can introduce XSS.', pattern: 'vue/v-html', languages: ['vue'], severity: 'warning', message: 'v-html can introduce XSS; prefer text interpolation.' },
  { id: 'v-for-key', title: 'v-for needs a key', description: 'v-for should provide a :key binding.', languages: ['vue'], severity: 'warning', message: 'v-for should have a :key binding.', custom: 'vue-v-for-key' },
  { id: 'autowired', title: 'Prefer constructor injection', description: 'Field injection with @Autowired.', pattern: 'java/autowired', languages: ['java'], severity: 'info', message: '@Autowired field injection; constructor injection is preferred.' },
  { id: 'py-eval', title: 'Avoid eval', description: 'Python eval executes arbitrary code.', pattern: 'python/eval', languages: ['python'], severity: 'warning', message: 'Avoid eval(); it executes arbitrary code.' },
  { id: 'py-todo', title: 'Resolve TODO/FIXME', description: 'Unresolved TODO or FIXME comments.', pattern: 'python/todo', languages: ['python'], severity: 'info', message: 'Resolve the TODO/FIXME comment.' },
]

function normalizePattern(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  if (typeof value.id !== 'string' || typeof value.query !== 'string' || !Array.isArray(value.languages)) return undefined
  if (value.languages.some(language => LANGUAGES[language] === undefined)) return undefined
  return {
    id: value.id,
    title: typeof value.title === 'string' ? value.title : value.id,
    description: typeof value.description === 'string' ? value.description : '',
    languages: value.languages,
    query: value.query,
    workspace: true,
  }
}

function normalizeRule(value) {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return undefined
  if (typeof value.id !== 'string' || typeof value.message !== 'string' || !Array.isArray(value.languages)) return undefined
  if (value.languages.some(language => LANGUAGES[language] === undefined)) return undefined
  if (typeof value.query !== 'string' && typeof value.pattern !== 'string') return undefined
  const severity = ['error', 'warning', 'info'].includes(value.severity) ? value.severity : 'warning'
  return {
    id: value.id,
    title: typeof value.title === 'string' ? value.title : value.id,
    description: typeof value.description === 'string' ? value.description : '',
    languages: value.languages,
    query: value.query,
    pattern: value.pattern,
    severity,
    message: value.message,
    workspace: true,
  }
}

async function loadPackDirectory(root, directory, normalize) {
  const packDir = path.join(root, '.tree-sitter', directory)
  let entries
  try {
    entries = await fsp.readdir(packDir, { withFileTypes: true })
  } catch (error) {
    if (error && error.code === 'ENOENT') return []
    return []
  }
  const packs = []
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue
    try {
      const raw = JSON.parse(await fsp.readFile(path.join(packDir, entry.name), 'utf8'))
      const normalized = normalize(raw)
      if (normalized !== undefined) packs.push(normalized)
    } catch {
      // Invalid workspace packs are ignored; built-ins remain available.
    }
  }
  return packs
}

/** Built-in plus workspace patterns. */
export async function getPatterns(analyzer) {
  const extra = analyzer === undefined ? [] : await loadPackDirectory(analyzer.root, 'patterns', normalizePattern)
  return [...PATTERNS, ...extra]
}

/** Built-in plus workspace rules. */
export async function getRules(analyzer) {
  const extra = analyzer === undefined ? [] : await loadPackDirectory(analyzer.root, 'rules', normalizeRule)
  return [...RULES, ...extra]
}

/** Resolve a rule to its query text. */
export function resolveRuleQuery(rule, patterns) {
  if (typeof rule.query === 'string') return rule.query
  if (typeof rule.pattern !== 'string') return undefined
  return patterns.find(pattern => pattern.id === rule.pattern)?.query
}

/** Compact list of patterns for the tool. */
export function formatPatterns(patterns) {
  return patterns.map(pattern => `- ${pattern.id}: ${pattern.title} [${pattern.languages.join(', ')}]${pattern.workspace ? ' (workspace)' : ''}\n  ${pattern.description}`).join('\n')
}
