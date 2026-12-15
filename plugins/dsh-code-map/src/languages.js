/**
 * Language registry for the code map.
 *
 * Each entry binds a language id, the file extensions it owns, the vendored
 * tree-sitter grammar asset, and the extraction facts the generic mapper needs
 * that cannot be derived from tree-sitter node names alone.
 */

/**
 * @typedef {object} LanguageSpec
 * @property {string} id Stable language id stored with every indexed file.
 * @property {readonly string[]} extensions Lowercase extensions including the dot.
 * @property {string} asset Grammar file name under `vendor/parsers`.
 * @property {readonly string[]} functionTypes Node types that declare a callable.
 * @property {readonly string[]} containerTypes Node types that declare a type/container.
 * @property {readonly string[]} interfaceTypes Node types that declare an interface-like type.
 * @property {readonly string[]} fieldTypes Node types that declare container fields.
 * @property {readonly string[]} variableTypes Node types that declare variables.
 * @property {readonly string[]} callTypes Node types that represent a call.
 */

/** @type {readonly LanguageSpec[]} */
export const LANGUAGES = Object.freeze([
  {
    id: 'typescript',
    extensions: ['.ts', '.mts', '.cts'],
    asset: 'tree-sitter-typescript.wasm',
    functionTypes: ['function_declaration', 'function_expression', 'generator_function_declaration', 'method_definition', 'arrow_function', 'method_signature'],
    containerTypes: ['class_declaration', 'abstract_class_declaration', 'class'],
    interfaceTypes: ['interface_declaration', 'type_alias_declaration', 'enum_declaration'],
    fieldTypes: ['public_field_definition', 'property_definition', 'field_definition', 'property_signature'],
    variableTypes: ['variable_declarator'],
    callTypes: ['call_expression', 'new_expression'],
  },
  {
    id: 'tsx',
    extensions: ['.tsx'],
    asset: 'tree-sitter-tsx.wasm',
    functionTypes: ['function_declaration', 'function_expression', 'generator_function_declaration', 'method_definition', 'arrow_function', 'method_signature'],
    containerTypes: ['class_declaration', 'abstract_class_declaration', 'class'],
    interfaceTypes: ['interface_declaration', 'type_alias_declaration', 'enum_declaration'],
    fieldTypes: ['public_field_definition', 'property_definition', 'field_definition', 'property_signature'],
    variableTypes: ['variable_declarator'],
    callTypes: ['call_expression', 'new_expression'],
  },
  {
    id: 'javascript',
    extensions: ['.js', '.jsx', '.mjs', '.cjs'],
    asset: 'tree-sitter-javascript.wasm',
    functionTypes: ['function_declaration', 'function_expression', 'generator_function_declaration', 'method_definition', 'arrow_function'],
    containerTypes: ['class_declaration', 'class'],
    interfaceTypes: [],
    fieldTypes: ['field_definition'],
    variableTypes: ['variable_declarator'],
    callTypes: ['call_expression', 'new_expression'],
  },
  {
    id: 'python',
    extensions: ['.py', '.pyi'],
    asset: 'tree-sitter-python.wasm',
    functionTypes: ['function_definition'],
    containerTypes: ['class_definition'],
    interfaceTypes: [],
    fieldTypes: ['assignment', 'expression_statement'],
    variableTypes: ['assignment'],
    callTypes: ['call'],
  },
  {
    id: 'go',
    extensions: ['.go'],
    asset: 'tree-sitter-go.wasm',
    functionTypes: ['function_declaration', 'method_declaration'],
    containerTypes: ['type_declaration'],
    interfaceTypes: ['type_spec'],
    fieldTypes: ['field_declaration'],
    variableTypes: ['short_var_declaration', 'var_spec', 'var_declaration'],
    callTypes: ['call_expression'],
  },
  {
    id: 'rust',
    extensions: ['.rs'],
    asset: 'tree-sitter-rust.wasm',
    functionTypes: ['function_item'],
    containerTypes: ['struct_item', 'impl_item', 'enum_item'],
    interfaceTypes: ['trait_item'],
    fieldTypes: ['field_declaration'],
    variableTypes: ['let_declaration'],
    callTypes: ['call_expression', 'macro_invocation'],
  },
  {
    id: 'java',
    extensions: ['.java'],
    asset: 'tree-sitter-java.wasm',
    functionTypes: ['method_declaration', 'constructor_declaration'],
    containerTypes: ['class_declaration', 'record_declaration'],
    interfaceTypes: ['interface_declaration', 'enum_declaration'],
    fieldTypes: ['field_declaration'],
    variableTypes: ['variable_declarator'],
    callTypes: ['method_invocation', 'object_creation_expression'],
  },
  {
    id: 'bash',
    extensions: ['.bash', '.sh', '.zsh'],
    asset: 'tree-sitter-bash.wasm',
    functionTypes: ['function_definition'],
    containerTypes: [],
    interfaceTypes: [],
    fieldTypes: [],
    variableTypes: ['variable_assignment'],
    callTypes: ['command'],
  },
  {
    id: 'powershell',
    extensions: ['.powershell', '.ps1', '.psm1', '.psd1'],
    asset: 'tree-sitter-powershell.wasm',
    functionTypes: ['function_statement'],
    containerTypes: [],
    interfaceTypes: [],
    fieldTypes: [],
    variableTypes: ['assignment_expression'],
    callTypes: ['command'],
  },
  {
    id: 'kotlin',
    extensions: ['.kt', '.kts'],
    asset: 'tree-sitter-kotlin.wasm',
    functionTypes: ['function_declaration'],
    containerTypes: ['class_declaration', 'object_declaration', 'companion_object'],
    interfaceTypes: ['interface_declaration'],
    fieldTypes: ['property_declaration'],
    variableTypes: ['property_declaration', 'variable_declaration'],
    callTypes: ['call_expression'],
  },
  {
    id: 'c',
    extensions: ['.c'],
    asset: 'tree-sitter-c.wasm',
    functionTypes: ['function_definition'],
    containerTypes: ['struct_specifier', 'union_specifier', 'enum_specifier', 'type_definition'],
    interfaceTypes: [],
    fieldTypes: ['field_declaration'],
    variableTypes: ['declaration'],
    callTypes: ['call_expression'],
  },
  {
    id: 'cpp',
    extensions: ['.cc', '.cpp', '.hpp', '.cxx', '.hh', '.h'],
    asset: 'tree-sitter-cpp.wasm',
    functionTypes: ['function_definition'],
    containerTypes: ['class_specifier', 'struct_specifier', 'namespace_definition', 'enum_specifier', 'template_declaration'],
    interfaceTypes: [],
    fieldTypes: ['field_declaration'],
    variableTypes: ['declaration'],
    callTypes: ['call_expression', 'new_expression'],
  },
  {
    id: 'ruby',
    extensions: ['.rb', '.rake'],
    asset: 'tree-sitter-ruby.wasm',
    functionTypes: ['method', 'singleton_method'],
    containerTypes: ['class', 'module'],
    interfaceTypes: [],
    fieldTypes: [],
    variableTypes: ['assignment'],
    callTypes: ['call', 'method_call'],
  },
  {
    id: 'php',
    extensions: ['.php', '.phtml'],
    asset: 'tree-sitter-php.wasm',
    functionTypes: ['function_definition', 'method_declaration'],
    containerTypes: ['class_declaration', 'trait_declaration'],
    interfaceTypes: ['interface_declaration'],
    fieldTypes: ['property_declaration'],
    variableTypes: ['variable_assignment'],
    callTypes: ['function_call_expression', 'member_call_expression', 'scoped_call_expression', 'object_creation_expression'],
  },
])

/** Extension-to-language lookup for every supported source file. */
export const LANGUAGE_BY_EXTENSION = new Map(
  LANGUAGES.flatMap(language => language.extensions.map(extension => [extension, language])),
)

/** Extensions that the indexer accepts, in registry order. */
export const SOURCE_EXTENSIONS = Object.freeze([...LANGUAGE_BY_EXTENSION.keys()])

/**
 * Resolve the language for a path.
 * @param {string} filePath Path or bare extension.
 * @returns {LanguageSpec | undefined} The owning language, if any.
 */
export function languageForPath(filePath) {
  const lower = filePath.toLowerCase()
  const dot = lower.lastIndexOf('.')
  if (dot < 0) return undefined
  return LANGUAGE_BY_EXTENSION.get(lower.slice(dot))
}
