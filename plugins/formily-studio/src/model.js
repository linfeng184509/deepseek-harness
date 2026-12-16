/**
 * Form model operations shared by the Formily studio tools: normalizing a
 * stored document, applying incremental field edits, and checking the schema
 * against the components the DSH preview can render.
 */

const ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/
const PATH_SEGMENT_RE = /^[A-Za-z_$][A-Za-z0-9_$]*$/

export const FIELD_TYPES = ['string', 'number', 'boolean', 'array', 'object', 'void']

export const COMPONENTS = [
  'Input',
  'Input.TextArea',
  'Password',
  'InputNumber',
  'Rate',
  'Slider',
  'Select',
  'TreeSelect',
  'Cascader',
  'Transfer',
  'Radio.Group',
  'Radio',
  'Checkbox',
  'Checkbox.Group',
  'Switch',
  'DatePicker',
  'TimePicker',
  'Upload',
  'ObjectContainer',
  'Card',
  'Space',
  'FormGrid',
  'FormGrid.GridColumn',
  'FormLayout',
  'FormTab',
  'FormTab.TabPane',
  'FormCollapse',
  'FormCollapse.Item',
  'ArrayCards',
  'ArrayCards.Index',
  'ArrayCards.Addition',
  'ArrayCards.Remove',
  'ArrayCards.MoveDown',
  'ArrayCards.MoveUp',
  'ArrayTable',
  'ArrayTable.Column',
  'ArrayTable.SortHandle',
  'ArrayTable.Index',
  'ArrayTable.Addition',
  'ArrayTable.Remove',
  'ArrayTable.MoveDown',
  'ArrayTable.MoveUp',
  'ArrayItems',
  'ArrayItems.Item',
  'ArrayItems.Addition',
  'ArrayItems.Remove',
  'ArrayItems.MoveDown',
  'ArrayItems.MoveUp',
  'ArrayItems.SortHandle',
  'ArrayItems.Index',
  'ArrayItems.Copy',
  'Text',
  'Form',
]

const DEFAULT_COMPONENTS = {
  string: 'Input',
  number: 'InputNumber',
  boolean: 'Switch',
  array: 'Select',
  object: undefined,
}

const STRING_COMPONENTS = new Set(['Input', 'Input.TextArea', 'Password', 'DatePicker', 'TimePicker', 'Text'])
const BOOLEAN_COMPONENTS = new Set(['Switch', 'Checkbox'])
const OPTION_COMPONENTS = new Set(['Select', 'Radio.Group', 'Checkbox.Group'])
const NUMBER_COMPONENTS = new Set(['InputNumber', 'Rate', 'Slider'])
const ARRAY_COMPONENTS = new Set(['Upload', 'Transfer', 'ArrayCards', 'ArrayTable', 'ArrayItems'])
const VOID_COMPONENTS = new Set([
  'Card',
  'Space',
  'FormGrid',
  'FormGrid.GridColumn',
  'FormLayout',
  'FormTab',
  'FormTab.TabPane',
  'FormCollapse',
  'FormCollapse.Item',
])

function migrateSchema(value) {
  if (Array.isArray(value)) return value.map(migrateSchema)
  if (!isPlainObject(value)) return value
  const result = {}
  for (const [key, child] of Object.entries(value)) {
    if (key === 'x-component' && child === 'NumberPicker') result[key] = 'InputNumber'
    else result[key] = migrateSchema(child)
  }
  return result
}

const SEVERITY_ORDER = { error: 0, warning: 1, info: 2 }

/** Return whether a value is a non-array JSON object. */
export function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

/** Return whether a string is a valid form document id. */
export function isFormId(value) {
  return typeof value === 'string' && ID_RE.test(value)
}

/** Return a new empty Formily object schema. */
export function emptySchema() {
  return { type: 'object', properties: {} }
}

/** Return a new form document with no fields. */
export function emptyModel(id) {
  return {
    id,
    name: id,
    description: '',
    schema: emptySchema(),
    formProps: {},
    initialValues: {},
    effects: '',
    api: {},
    updatedAt: new Date().toISOString(),
  }
}

/**
 * Convert a stored document into the in-memory form model, preserving an
 * invalid schema so validation can report it instead of hiding it.
 */
export function normalizeModel(raw, id) {
  const value = isPlainObject(raw) ? raw : {}
  return {
    id: isFormId(value.id) ? value.id : id,
    name: typeof value.name === 'string' && value.name.trim() !== '' ? value.name : id,
    description: typeof value.description === 'string' ? value.description : '',
    schema: isPlainObject(value.schema) ? migrateSchema(value.schema) : emptySchema(),
    formProps: isPlainObject(value.formProps) ? value.formProps : {},
    initialValues: isPlainObject(value.initialValues) ? value.initialValues : {},
    effects: typeof value.effects === 'string' ? value.effects : '',
    api: isPlainObject(value.api) ? value.api : {},
    ...(typeof value.updatedAt === 'string' ? { updatedAt: value.updatedAt } : {}),
  }
}

function humanize(name) {
  return String(name)
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/\b\w/g, letter => letter.toUpperCase())
}

function parsePath(value) {
  const path = String(value ?? '').trim()
  if (path === '') throw new Error('field name is required')
  const segments = path.split('.')
  if (segments.length > 8) throw new Error(`field path is too deep: ${path}`)
  for (const segment of segments) {
    if (!PATH_SEGMENT_RE.test(segment)) {
      throw new Error(`field path segments must be ASCII identifiers: ${path}`)
    }
  }
  return segments
}

function objectAt(root, segments) {
  let current = root
  for (const segment of segments) {
    if (!isPlainObject(current.properties)) current.properties = {}
    let child = current.properties[segment]
    if (child === undefined) {
      child = {
        type: 'object',
        title: humanize(segment),
        'x-decorator': 'FormItem',
        properties: {},
      }
      current.properties[segment] = child
    }
    if (!isPlainObject(child)) throw new Error(`parent field is not an object: ${segment}`)
    if (child.type !== undefined && child.type !== 'object' && child.type !== 'void') {
      throw new Error(`parent field is not an object: ${segment}`)
    }
    if (!isPlainObject(child.properties)) child.properties = {}
    current = child
  }
  return current
}

function findParent(root, segments) {
  const parent = objectAt(root, segments.slice(0, -1))
  return { parent, key: segments[segments.length - 1] }
}

function normalizeEnum(values) {
  if (!Array.isArray(values)) throw new Error('enum must be an array')
  return values.map(item => {
    if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean') {
      return { label: String(item), value: item }
    }
    if (!isPlainObject(item) || item.value === undefined) {
      throw new Error('enum entries must be primitives or { label, value } objects with a value')
    }
    return {
      label: item.label === undefined ? String(item.value) : String(item.label),
      value: item.value,
      ...(item.disabled === true ? { disabled: true } : {}),
    }
  })
}

function assertValidator(value) {
  if (value === null) return
  if (typeof value === 'string' || Array.isArray(value) || isPlainObject(value)) return
  throw new Error('rules must be a validator string, object, array, or null')
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value))
}

function upsertField(model, op) {
  const segments = parsePath(op.name)
  const { parent, key } = findParent(model.schema, segments)
  const existing = isPlainObject(parent.properties[key]) ? parent.properties[key] : undefined
  const next = existing === undefined ? {} : { ...existing }
  const requestedType = op.type === undefined ? undefined : String(op.type)
  if (requestedType !== undefined && !FIELD_TYPES.includes(requestedType)) {
    throw new Error(`field type must be one of: ${FIELD_TYPES.join(', ')}`)
  }
  const type = requestedType ?? (typeof existing?.type === 'string' ? existing.type : 'string')
  next.type = type
  if (op.title !== undefined) {
    if (typeof op.title !== 'string') throw new Error('field title must be a string')
    next.title = op.title
  } else if (typeof next.title !== 'string' || next.title.trim() === '') {
    next.title = humanize(key)
  }
  if (op.description !== undefined) {
    if (typeof op.description !== 'string') throw new Error('field description must be a string')
    if (op.description === '') delete next.description
    else next.description = op.description
  }
  if (op.component !== undefined) {
    if (typeof op.component !== 'string' || op.component.trim() === '') {
      throw new Error('component must be a non-empty string')
    }
    next['x-component'] = op.component
  } else if (existing === undefined) {
    const component = DEFAULT_COMPONENTS[type]
    if (component !== undefined) next['x-component'] = component
  } else if (requestedType !== undefined && requestedType !== existing.type) {
    const component = DEFAULT_COMPONENTS[type]
    if (component === undefined) delete next['x-component']
    else next['x-component'] = component
  }
  if (type === 'array' && next['x-component'] === 'Select') {
    const props = isPlainObject(next['x-component-props']) ? next['x-component-props'] : {}
    next['x-component-props'] = { ...props, multiple: props.multiple === undefined ? true : props.multiple }
  }
  if (next['x-decorator'] === undefined) next['x-decorator'] = 'FormItem'
  if (op.required !== undefined) {
    if (typeof op.required !== 'boolean') throw new Error('required must be a boolean')
    if (op.required) next.required = true
    else delete next.required
  }
  if (op.format !== undefined) {
    if (typeof op.format !== 'string') throw new Error('format must be a string')
    if (op.format === '') delete next.format
    else next.format = op.format
  }
  if (op.enum !== undefined) {
    if (op.enum === null) delete next.enum
    else next.enum = normalizeEnum(op.enum)
  }
  if (op.props !== undefined) {
    if (op.props === null) delete next['x-component-props']
    else if (!isPlainObject(op.props)) throw new Error('props must be an object or null')
    else next['x-component-props'] = { ...(isPlainObject(next['x-component-props']) ? next['x-component-props'] : {}), ...op.props }
  }
  if (op.rules !== undefined) {
    assertValidator(op.rules)
    if (op.rules === null) delete next['x-validator']
    else next['x-validator'] = op.rules
  }
  if (op.pattern !== undefined) {
    if (op.pattern !== null && typeof op.pattern !== 'string') throw new Error('pattern must be a string or null')
    if (op.pattern === null) delete next['x-pattern']
    else next['x-pattern'] = op.pattern
  }
  if (op.default !== undefined) {
    if (op.default === null) delete next.default
    else next.default = op.default
  }
  if (op.reactions !== undefined) {
    if (op.reactions === null) delete next['x-reactions']
    else if (typeof op.reactions !== 'string' && !Array.isArray(op.reactions) && !isPlainObject(op.reactions)) {
      throw new Error('reactions must be a string, object, array, or null')
    } else next['x-reactions'] = cloneJson(op.reactions)
  }
  if (op.items !== undefined) {
    if (op.items === null) delete next.items
    else if (!isPlainObject(op.items) && !Array.isArray(op.items)) throw new Error('items must be an object, array, or null')
    else next.items = cloneJson(op.items)
  }
  if (op.extra !== undefined) {
    if (!isPlainObject(op.extra)) throw new Error('extra must be an object')
    for (const [extraKey, extraValue] of Object.entries(op.extra)) {
      if (extraValue === undefined) continue
      next[extraKey] = cloneJson(extraValue)
    }
  }
  if (op.apiOptions !== undefined) {
    if (!isPlainObject(op.apiOptions)) throw new Error('apiOptions must be an object')
    const options = op.apiOptions
    if (typeof options.path !== 'string' || options.path.trim() === '') throw new Error('apiOptions.path is required')
    const method = options.method === undefined ? 'GET' : String(options.method).toUpperCase()
    if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      throw new Error('apiOptions.method must be GET, POST, PUT, PATCH, or DELETE')
    }
    if (options.query !== undefined && !isPlainObject(options.query)) throw new Error('apiOptions.query must be an object')
    if (options.queryFields !== undefined && !isPlainObject(options.queryFields)) {
      throw new Error('apiOptions.queryFields must be an object')
    }
    if (options.params !== undefined && !isPlainObject(options.params)) throw new Error('apiOptions.params must be an object')
    if (options.pathParams !== undefined && !isPlainObject(options.pathParams)) {
      throw new Error('apiOptions.pathParams must be an object')
    }
    if (options.headers !== undefined && !isPlainObject(options.headers)) throw new Error('apiOptions.headers must be an object')
    if (options.dataPath !== undefined && typeof options.dataPath !== 'string') {
      throw new Error('apiOptions.dataPath must be a string')
    }
    const queryFields = options.queryFields ?? {}
    for (const field of Object.values(queryFields)) {
      if (typeof field !== 'string' || field.trim() === '') throw new Error('apiOptions.queryFields values must be field paths')
    }
    const pathParams = options.pathParams ?? {}
    for (const field of Object.values(pathParams)) {
      if (typeof field !== 'string' || field.trim() === '') throw new Error('apiOptions.pathParams values must be field paths')
    }
    const labelField = options.labelField === undefined ? 'label' : String(options.labelField)
    const valueField = options.valueField === undefined ? 'value' : String(options.valueField)
    const queryParts = []
    for (const [key, value] of Object.entries(options.query ?? {})) {
      queryParts.push(`${JSON.stringify(key)}: ${JSON.stringify(value)}`)
    }
    const dependencies = {}
    for (const [parameter, field] of Object.entries(queryFields)) {
      const fieldExpression = String(field).split('.').reduce(
        (expression, part) => `${expression}?.[${JSON.stringify(part)}]`,
        '$form.values',
      )
      queryParts.push(`${JSON.stringify(parameter)}: ${fieldExpression}`)
      dependencies[String(field)] = String(field)
    }
    const paramsParts = []
    for (const [parameter, value] of Object.entries(options.params ?? {})) {
      paramsParts.push(`${JSON.stringify(parameter)}: ${JSON.stringify(value)}`)
    }
    for (const [parameter, field] of Object.entries(pathParams)) {
      const fieldExpression = String(field).split('.').reduce(
        (expression, part) => `${expression}?.[${JSON.stringify(part)}]`,
        '$form.values',
      )
      paramsParts.push(`${JSON.stringify(parameter)}: ${fieldExpression}`)
      dependencies[String(field)] = String(field)
    }
    const requestParts = [
      `method: ${JSON.stringify(method)}`,
      `path: ${JSON.stringify(options.path)}`,
    ]
    if (paramsParts.length > 0) requestParts.push(`params: { ${paramsParts.join(', ')} }`)
    requestParts.push(`query: { ${queryParts.join(', ')} }`)
    if (options.headers !== undefined) requestParts.push(`headers: ${JSON.stringify(options.headers)}`)
    if (options.body !== undefined) requestParts.push(`body: ${JSON.stringify(options.body)}`)
    const rowsExpression = options.dataPath === undefined
      ? '(Array.isArray(data) ? data : (data?.data ?? data?.items ?? data?.list ?? []))'
      : `${JSON.stringify(options.dataPath)}.split('.').reduce((value, key) => value?.[key], data) ?? []`
    const mapExpression = `rows.map((item) => { if (Array.isArray(item)) return { label: String(item), value: item }; if (item !== null && typeof item === 'object') return { label: item[${JSON.stringify(labelField)}] ?? item.label ?? item.name ?? item[${JSON.stringify(valueField)}] ?? item.value ?? item.id, value: item[${JSON.stringify(valueField)}] ?? item.value ?? item.id ?? item[${JSON.stringify(labelField)}] }; return { label: String(item), value: item } })`
    const expression = `$api({ ${requestParts.join(', ')} }).then((data) => { const rows = ${rowsExpression}; $self.setDataSource(${mapExpression}) })`
    next['x-reactions'] = {
      ...(Object.keys(dependencies).length > 0 ? { dependencies } : {}),
      fulfill: { run: `{{ ${expression} }}` },
    }
  }
  parent.properties[key] = next
}

function removeField(model, op) {
  const segments = parsePath(op.name)
  const { parent, key } = findParent(model.schema, segments)
  if (!isPlainObject(parent.properties[key])) throw new Error(`field does not exist: ${segments.join('.')}`)
  delete parent.properties[key]
}

/**
 * Apply a batch of incremental operations to a form model and return the
 * updated document. The caller validates and writes it afterwards.
 */
export function applyOps(model, ops) {
  if (!Array.isArray(ops) || ops.length === 0) throw new Error('ops must be a non-empty array')
  const next = JSON.parse(JSON.stringify(model))
  for (const op of ops) {
    if (!isPlainObject(op) || typeof op.op !== 'string') throw new Error('each operation needs an op string')
    switch (op.op) {
      case 'set-form': {
        if (op.name !== undefined) {
          if (typeof op.name !== 'string' || op.name.trim() === '') throw new Error('form name must be a non-empty string')
          next.name = op.name.trim()
        }
        if (op.description !== undefined) {
          if (typeof op.description !== 'string') throw new Error('form description must be a string')
          next.description = op.description
        }
        break
      }
      case 'upsert-field':
        upsertField(next, op)
        break
      case 'remove-field':
        removeField(next, op)
        break
      case 'set-schema': {
        if (!isPlainObject(op.schema)) throw new Error('schema must be an object')
        if (op.schema.type !== 'object') throw new Error('the root schema type must be "object"')
        if (!isPlainObject(op.schema.properties)) throw new Error('the root schema must declare a properties object')
        next.schema = migrateSchema(JSON.parse(JSON.stringify(op.schema)))
        break
      }
      case 'set-initial-values': {
        if (!isPlainObject(op.values)) throw new Error('initial values must be an object')
        next.initialValues = JSON.parse(JSON.stringify(op.values))
        break
      }
      case 'set-form-props': {
        if (!isPlainObject(op.props)) throw new Error('form props must be an object')
        next.formProps = JSON.parse(JSON.stringify(op.props))
        break
      }
      case 'set-form-effects': {
        if (typeof op.code !== 'string') throw new Error('effects code must be a string')
        try {
          new Function('form', op.code)
        } catch (error) {
          throw new Error(`effects code has a syntax error: ${error instanceof Error ? error.message : String(error)}`)
        }
        next.effects = op.code
        break
      }
      case 'set-api-submit': {
        if (typeof op.path !== 'string' || op.path.trim() === '') throw new Error('submit API path is required')
        const method = op.method === undefined ? 'POST' : String(op.method).toUpperCase()
        if (!['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
          throw new Error('submit API method must be GET, POST, PUT, PATCH, or DELETE')
        }
        if (op.headers !== undefined && !isPlainObject(op.headers)) throw new Error('submit API headers must be an object')
        next.api = isPlainObject(next.api) ? { ...next.api } : {}
        next.api.submit = {
          method,
          path: op.path,
          ...(op.headers === undefined ? {} : { headers: JSON.parse(JSON.stringify(op.headers)) }),
        }
        break
      }
      default:
        throw new Error(`unknown op: ${op.op}`)
    }
  }
  next.updatedAt = new Date().toISOString()
  return next
}

function pushIssue(issues, severity, code, message, path) {
  issues.push({ severity, code, message, ...(path === undefined ? {} : { path }) })
}

function checkComponent(issues, field, path, components) {
  const component = field['x-component']
  if (component === undefined) return
  if (typeof component !== 'string') {
    pushIssue(issues, 'error', 'COMPONENT_TYPE', 'x-component must be a string.', path)
    return
  }
  components.add(component)
  if (!COMPONENTS.includes(component)) {
    pushIssue(issues, 'warning', 'COMPONENT_PREVIEW', `Component ${component} is not available in the DSH preview; register it in the frontend project with formily_project register-component.`, path)
  }
  const type = field.type
  if (STRING_COMPONENTS.has(component) && type !== undefined && type !== 'string') {
    pushIssue(issues, 'warning', 'COMPONENT_INPUT_TYPE', `${component} expects a string field, but type is ${String(type)}.`, path)
  }
  if ((NUMBER_COMPONENTS.has(component) || component === 'NumberPicker') && type !== undefined && type !== 'number') {
    pushIssue(issues, 'warning', 'COMPONENT_INPUT_TYPE', `${component} expects a number field, but type is ${String(type)}.`, path)
  }
  if (ARRAY_COMPONENTS.has(component) && type !== undefined && type !== 'array') {
    pushIssue(issues, 'warning', 'COMPONENT_INPUT_TYPE', `${component} expects an array field, but type is ${String(type)}.`, path)
  }
  if (VOID_COMPONENTS.has(component) && type !== undefined && type !== 'void') {
    pushIssue(issues, 'warning', 'COMPONENT_INPUT_TYPE', `${component} expects a void container field, but type is ${String(type)}.`, path)
  }
  if (BOOLEAN_COMPONENTS.has(component) && type !== undefined && type !== 'boolean') {
    pushIssue(issues, 'warning', 'COMPONENT_INPUT_TYPE', `${component} expects a boolean field, but type is ${String(type)}.`, path)
  }
  if (component === 'Checkbox.Group' && type !== undefined && type !== 'array') {
    pushIssue(issues, 'warning', 'COMPONENT_INPUT_TYPE', 'Checkbox.Group expects an array field.', path)
  }
  if (component === 'Select' && type === 'array' && !isPlainObject(field['x-component-props'])?.multiple) {
    pushIssue(issues, 'warning', 'SELECT_MULTIPLE', 'Select with an array field should set x-component-props.multiple to true.', path)
  }
  if (OPTION_COMPONENTS.has(component) && (!Array.isArray(field.enum) || field.enum.length === 0)) {
    const hasApiOptions = JSON.stringify(field['x-reactions'] ?? '').includes('$api')
    if (!hasApiOptions) pushIssue(issues, 'warning', 'COMPONENT_OPTIONS', `${component} needs a non-empty enum for its options.`, path)
  }
}

function validateEnum(issues, field, path) {
  if (field.enum === undefined) return
  if (!Array.isArray(field.enum)) {
    pushIssue(issues, 'error', 'ENUM_TYPE', 'enum must be an array.', path)
    return
  }
  if (field.enum.length === 0) {
    pushIssue(issues, 'warning', 'ENUM_EMPTY', 'enum is empty; the field has no selectable options.', path)
    return
  }
  for (const item of field.enum) {
    if (typeof item === 'string' || typeof item === 'number' || typeof item === 'boolean') continue
    if (!isPlainObject(item) || item.value === undefined) {
      pushIssue(issues, 'error', 'ENUM_ITEM', 'enum entries must be primitives or { label, value } objects.', path)
      break
    }
  }
}

function validateFormilyFeatures(issues, field, path, counters) {
  const reactions = field['x-reactions']
  if (reactions !== undefined && reactions !== null
    && typeof reactions !== 'string' && !Array.isArray(reactions) && !isPlainObject(reactions)) {
    pushIssue(issues, 'error', 'REACTIONS_TYPE', 'x-reactions must be a string, object, or array.', path)
  }
  for (const key of ['x-visible', 'x-disabled', 'x-read-pretty', 'x-editable', 'x-hidden']) {
    const value = field[key]
    if (value !== undefined && typeof value !== 'boolean' && typeof value !== 'string' && !isPlainObject(value)) {
      pushIssue(issues, 'warning', 'REACTIVE_PROPERTY_TYPE', `${key} must be a boolean, expression string, or object.`, path)
    }
  }
  if (field['x-display'] !== undefined && typeof field['x-display'] !== 'string') {
    pushIssue(issues, 'error', 'DISPLAY_TYPE', 'x-display must be a string.', path)
  }
  if (field['x-decorator-props'] !== undefined && !isPlainObject(field['x-decorator-props'])) {
    pushIssue(issues, 'error', 'DECORATOR_PROPS', 'x-decorator-props must be an object.', path)
  }
  if (field['x-index'] !== undefined && typeof field['x-index'] !== 'number') {
    pushIssue(issues, 'warning', 'INDEX_TYPE', 'x-index must be a number.', path)
  }
  if (field['x-effect'] !== undefined
    && typeof field['x-effect'] !== 'string' && !Array.isArray(field['x-effect']) && !isPlainObject(field['x-effect'])) {
    pushIssue(issues, 'warning', 'EFFECT_TYPE', 'x-effect must be a string, object, or array.', path)
  }
  if (field.items !== undefined) {
    if (!isPlainObject(field.items) && !Array.isArray(field.items)) {
      pushIssue(issues, 'error', 'ITEMS_TYPE', 'items must be an object or array.', path)
    } else if (Array.isArray(field.items)) {
      for (const item of field.items) validateField(issues, item, `${path}[]`, counters)
    } else {
      validateField(issues, field.items, `${path}[]`, counters)
    }
  }
}

function validateField(issues, field, path, counters) {
  if (!isPlainObject(field)) {
    pushIssue(issues, 'error', 'FIELD_SCHEMA', 'Field schema must be an object.', path)
    return
  }
  if (field.type !== undefined && !FIELD_TYPES.includes(field.type)) {
    pushIssue(issues, 'error', 'FIELD_TYPE', `Field type must be one of: ${FIELD_TYPES.join(', ')}.`, path)
  }
  checkComponent(issues, field, path, counters.components)
  if (field['x-component-props'] !== undefined && !isPlainObject(field['x-component-props'])) {
    pushIssue(issues, 'error', 'COMPONENT_PROPS', 'x-component-props must be an object.', path)
  }
  if (field['x-decorator'] !== undefined && typeof field['x-decorator'] !== 'string') {
    pushIssue(issues, 'error', 'DECORATOR_TYPE', 'x-decorator must be a string.', path)
  }
  if (field['x-pattern'] !== undefined && typeof field['x-pattern'] !== 'string') {
    pushIssue(issues, 'error', 'PATTERN_TYPE', 'x-pattern must be a string.', path)
  }
  if (field['x-validator'] !== undefined) {
    const validator = field['x-validator']
    if (validator === null || (typeof validator !== 'string' && !Array.isArray(validator) && !isPlainObject(validator))) {
      pushIssue(issues, 'error', 'VALIDATOR_TYPE', 'x-validator must be a string, object, or array.', path)
    }
  }
  if (field.required !== undefined && typeof field.required !== 'boolean') {
    pushIssue(issues, 'error', 'REQUIRED_TYPE', 'required must be a boolean.', path)
  }
  if (field.format !== undefined && typeof field.format !== 'string') {
    pushIssue(issues, 'error', 'FORMAT_TYPE', 'format must be a string.', path)
  }
  validateFormilyFeatures(issues, field, path, counters)
  validateEnum(issues, field, path)
  if (isPlainObject(field.properties)) {
    const entries = Object.entries(field.properties)
    if (entries.length === 0) pushIssue(issues, 'info', 'OBJECT_EMPTY', 'Object field has no child fields.', path)
    for (const [key, child] of entries) {
      const childPath = `${path}.${key}`
      if (!PATH_SEGMENT_RE.test(key)) {
        pushIssue(issues, 'warning', 'FIELD_NAME', 'Field name is not an ASCII identifier; use set-schema for advanced names.', childPath)
      }
      validateField(issues, child, childPath, counters)
    }
    if (Array.isArray(field.required)) {
      for (const name of field.required) {
        if (typeof name !== 'string' || !(name in field.properties)) {
          pushIssue(issues, 'warning', 'REQUIRED_MISSING', `required names a field that does not exist: ${String(name)}.`, path)
        }
      }
    }
    return
  }
  counters.fields += 1
  if (field.type === 'object') {
    pushIssue(issues, 'warning', 'OBJECT_PROPERTIES', 'Object field must declare properties.', path)
  }
  if (typeof field.title !== 'string' || field.title.trim() === '') {
    pushIssue(issues, 'warning', 'FIELD_TITLE', 'Field has no title; the preview shows the property name.', path)
  }
  if (field.type !== 'object' && (typeof field['x-component'] !== 'string' || field['x-component'] === '')) {
    pushIssue(issues, 'warning', 'FIELD_COMPONENT', 'Field has no x-component; the preview cannot render it.', path)
  }
}

/**
 * Check a form model and return findings plus field and component counts.
 * Errors prevent the schema from being treated as ready for preview.
 */
export function validateModel(model) {
  const issues = []
  const counters = { fields: 0, components: new Set() }
  if (!isPlainObject(model)) {
    pushIssue(issues, 'error', 'MODEL', 'Form model must be an object.')
  } else {
    if (typeof model.name !== 'string' || model.name.trim() === '') {
      pushIssue(issues, 'error', 'FORM_NAME', 'Form name is required.')
    }
    if (model.description !== undefined && typeof model.description !== 'string') {
      pushIssue(issues, 'error', 'FORM_DESCRIPTION', 'Form description must be a string.')
    }
    if (!isPlainObject(model.initialValues)) {
      pushIssue(issues, 'error', 'INITIAL_VALUES', 'Initial values must be an object.')
    }
    if (!isPlainObject(model.formProps)) {
      pushIssue(issues, 'error', 'FORM_PROPS', 'Form props must be an object.')
    }
    if (model.effects !== undefined && typeof model.effects !== 'string') {
      pushIssue(issues, 'error', 'FORM_EFFECTS', 'Form effects must be a string.')
    }
    if (model.api !== undefined && !isPlainObject(model.api)) {
      pushIssue(issues, 'error', 'FORM_API', 'Form API configuration must be an object.')
    } else if (isPlainObject(model.api?.submit)) {
      if (typeof model.api.submit.path !== 'string' || model.api.submit.path.trim() === '') {
        pushIssue(issues, 'error', 'FORM_API_SUBMIT', 'API submit path must be a string.')
      }
      if (typeof model.api.submit.method !== 'string') {
        pushIssue(issues, 'error', 'FORM_API_SUBMIT', 'API submit method must be a string.')
      }
    }
    if (!isPlainObject(model.schema)) {
      pushIssue(issues, 'error', 'SCHEMA', 'Formily schema must be an object.')
    } else {
      const schema = model.schema
      if (schema.type !== 'object') {
        pushIssue(issues, 'error', 'SCHEMA_TYPE', 'The root schema type must be "object".')
      }
      if (!isPlainObject(schema.properties)) {
        pushIssue(issues, 'error', 'SCHEMA_PROPERTIES', 'The root schema must declare a properties object.')
      } else {
        const entries = Object.entries(schema.properties)
        if (entries.length === 0) pushIssue(issues, 'warning', 'NO_FIELDS', 'Form has no fields yet.')
        for (const [key, field] of entries) {
          if (!PATH_SEGMENT_RE.test(key)) {
            pushIssue(issues, 'warning', 'FIELD_NAME', 'Field name is not an ASCII identifier; use set-schema for advanced names.', key)
          }
          validateField(issues, field, key, counters)
        }
        if (Array.isArray(schema.required)) {
          for (const name of schema.required) {
            if (typeof name !== 'string' || !(name in schema.properties)) {
              pushIssue(issues, 'warning', 'REQUIRED_MISSING', `required names a field that does not exist: ${String(name)}.`)
            }
          }
        }
      }
    }
  }
  issues.sort((a, b) => SEVERITY_ORDER[a.severity] - SEVERITY_ORDER[b.severity])
  const counts = { error: 0, warning: 0, info: 0 }
  for (const issue of issues) counts[issue.severity] += 1
  return {
    issues,
    valid: counts.error === 0,
    stats: {
      fields: counters.fields,
      components: counters.components.size,
      errors: counts.error,
      warnings: counts.warning,
      infos: counts.info,
    },
  }
}

/** Return the component names used by a schema, including nested fields. */
export function usedComponents(schema) {
  const used = new Set()
  const visit = node => {
    if (!isPlainObject(node)) return
    if (typeof node['x-component'] === 'string') used.add(node['x-component'])
    if (isPlainObject(node.properties)) {
      for (const child of Object.values(node.properties)) visit(child)
    }
    if (isPlainObject(node.items)) visit(node.items)
    else if (Array.isArray(node.items)) {
      for (const item of node.items) visit(item)
    }
  }
  visit(schema)
  return used
}
