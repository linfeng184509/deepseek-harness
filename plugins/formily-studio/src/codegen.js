/**
 * Generate a ready-to-adapt React component for a Formily studio form. The
 * designer uses Element Plus components; the generated file targets the
 * standard `@formily/antd` component set.
 */

import { isPlainObject, usedComponents } from './model.js'

const COMPONENT_BASES = {
  Input: 'Input',
  'Input.TextArea': 'Input',
  Password: 'Password',
  InputNumber: 'NumberPicker',
  NumberPicker: 'NumberPicker',
  Select: 'Select',
  'Radio.Group': 'Radio',
  Checkbox: 'Checkbox',
  'Checkbox.Group': 'Checkbox',
  Switch: 'Switch',
  DatePicker: 'DatePicker',
  TimePicker: 'TimePicker',
  TreeSelect: 'TreeSelect',
  Cascader: 'Cascader',
  Transfer: 'Transfer',
  Upload: 'Upload',
  Form: 'Form',
  Space: 'Space',
  FormGrid: 'FormGrid',
  'FormGrid.GridColumn': 'FormGrid',
  FormLayout: 'FormLayout',
  FormTab: 'FormTab',
  'FormTab.TabPane': 'FormTab',
  FormCollapse: 'FormCollapse',
  'FormCollapse.Item': 'FormCollapse',
  ArrayCards: 'ArrayCards',
  'ArrayCards.Index': 'ArrayCards',
  'ArrayCards.Addition': 'ArrayCards',
  'ArrayCards.Remove': 'ArrayCards',
  'ArrayCards.MoveDown': 'ArrayCards',
  'ArrayCards.MoveUp': 'ArrayCards',
  ArrayTable: 'ArrayTable',
  'ArrayTable.Column': 'ArrayTable',
  'ArrayTable.SortHandle': 'ArrayTable',
  'ArrayTable.Index': 'ArrayTable',
  'ArrayTable.Addition': 'ArrayTable',
  'ArrayTable.Remove': 'ArrayTable',
  'ArrayTable.MoveDown': 'ArrayTable',
  'ArrayTable.MoveUp': 'ArrayTable',
  ArrayItems: 'ArrayItems',
  'ArrayItems.Item': 'ArrayItems',
  'ArrayItems.Addition': 'ArrayItems',
  'ArrayItems.Remove': 'ArrayItems',
  'ArrayItems.MoveDown': 'ArrayItems',
  'ArrayItems.MoveUp': 'ArrayItems',
  'ArrayItems.SortHandle': 'ArrayItems',
  'ArrayItems.Index': 'ArrayItems',
  'ArrayItems.Copy': 'ArrayItems',
}

const ANTD_COMPONENT_BASES = {
  Card: 'Card',
  Rate: 'Rate',
  Slider: 'Slider',
}

const REACT_IMPORT_PATHS = {
  Form: 'form',
  FormItem: 'form-item',
  Submit: 'submit',
  Input: 'input',
  Password: 'password',
  NumberPicker: 'number-picker',
  Select: 'select',
  Radio: 'radio',
  Checkbox: 'checkbox',
  Switch: 'switch',
  DatePicker: 'date-picker',
  TimePicker: 'time-picker',
  Upload: 'upload',
  Transfer: 'transfer',
  TreeSelect: 'tree-select',
  Cascader: 'cascader',
  ArrayCards: 'array-cards',
  ArrayItems: 'array-items',
  ArrayTable: 'array-table',
  FormGrid: 'form-grid',
  FormLayout: 'form-layout',
  FormTab: 'form-tab',
  FormCollapse: 'form-collapse',
  Space: 'space',
}

function toAntdSchema(value) {
  if (Array.isArray(value)) return value.map(toAntdSchema)
  if (!isPlainObject(value)) return value
  const result = {}
  for (const [key, child] of Object.entries(value)) {
    result[key] = key === 'x-component' && child === 'InputNumber' ? 'NumberPicker' : toAntdSchema(child)
  }
  return result
}

function functionName(id) {
  const words = String(id)
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map(word => word[0].toUpperCase() + word.slice(1))
  const name = words.join('')
  return `${/^[0-9]/.test(name) ? 'Form' : ''}${name || 'Formily'}Form`
}

export const EFFECT_HOOK_LINES = [
  '    const {',
  '      onFormInit, onFormMount, onFormUnmount, onFormValuesChange, onFormInitialValuesChange,',
  '      onFormInputChange, onFormSubmit, onFormReset, onFormSubmitStart, onFormSubmitEnd,',
  '      onFormSubmitSuccess, onFormSubmitFailed, onFormSubmitValidateStart,',
  '      onFormSubmitValidateSuccess, onFormSubmitValidateFailed, onFormSubmitValidateEnd,',
  '      onFormValidateStart, onFormValidateSuccess, onFormValidateFailed, onFormValidateEnd,',
  '      onFormGraphChange, onFormLoading, onFormReact,',
  '      onFieldMount, onFieldUnmount, onFieldValueChange, onFieldInitialValueChange,',
  '      onFieldInputValueChange, onFieldValidateStart, onFieldValidateEnd, onFieldValidating,',
  '      onFieldValidateFailed, onFieldValidateSuccess, onFieldSubmit, onFieldSubmitStart,',
  '      onFieldSubmitEnd, onFieldSubmitValidateStart, onFieldSubmitValidateEnd,',
  '      onFieldSubmitSuccess, onFieldSubmitFailed, onFieldSubmitValidateSuccess,',
  '      onFieldSubmitValidateFailed, onFieldReset, onFieldLoading, onFieldInit, onFieldReact,',
  '      onFieldChange,',
  '    } = FormilyCore',
]

export function apiHelperLines(api) {
  const baseUrl = typeof api.baseUrl === 'string' ? api.baseUrl : ''
  const headers = isPlainObject(api.headers) ? api.headers : {}
  return [
    'type ApiRequestOptions = {',
    '  method?: string',
    '  path?: string',
    '  params?: Record<string, string | number | boolean | null | undefined>',
    '  query?: Record<string, string | number | boolean | null | undefined>',
    '  headers?: Record<string, string>',
    '  body?: unknown',
    '}',
    '',
    `const apiConfig = { baseUrl: ${JSON.stringify(baseUrl)}, headers: ${JSON.stringify(headers)} }`,
    '',
    'const apiRequest = async (options: ApiRequestOptions = {}) => {',
    "  let path = typeof options.path === 'string' ? options.path : ''",
    '  for (const [key, value] of Object.entries(options.params || {})) {',
    '    if (value !== undefined && value !== null) path = path.split(`{${key}}`).join(encodeURIComponent(String(value)))',
    '  }',
    '  const base = apiConfig.baseUrl || window.location.origin',
    "  const absoluteBase = /^https?:\\/\\//.test(base) ? base : new URL(base, window.location.origin).toString()",
    '  const url = new URL(path, absoluteBase)',
    "  const method = typeof options.method === 'string' ? options.method.toUpperCase() : 'GET'",
    '  const response = await axios.request({',
    '    url: url.toString(),',
    '    method,',
    '    headers: { ...(apiConfig.headers || {}), ...(options.headers || {}) },',
    '    params: options.query,',
    '    data: options.body,',
    '  })',
    '  return response.data',
    '}',
    '',
  ]
}

export function apiWrapperLines(api) {
  const baseUrl = typeof api.baseUrl === 'string' ? api.baseUrl : ''
  const headers = isPlainObject(api.headers) ? api.headers : {}
  return [
    `const apiConfig = { baseUrl: ${JSON.stringify(baseUrl)}, headers: ${JSON.stringify(headers)} }`,
    '',
    'const apiRequest = (options: ApiRequestOptions = {}) =>',
    '  httpRequest({ ...options, baseUrl: apiConfig.baseUrl, headers: { ...apiConfig.headers, ...(options.headers ?? {}) } })',
    '',
  ]
}

/** Render the model's schema and initial values as a Formily React component. */
export function toReactCode(model, options = {}) {
  const schema = isPlainObject(model.schema) ? model.schema : { type: 'object', properties: {} }
  const codeSchema = toAntdSchema(schema)
  const used = usedComponents(schema)
  const imports = new Set(['Form', 'FormItem', 'Submit'])
  const antdImports = new Set()
  let hasText = false
  const unsupported = []
  for (const component of used) {
    const base = COMPONENT_BASES[component]
    if (base !== undefined) {
      imports.add(base)
      continue
    }
    const antdBase = ANTD_COMPONENT_BASES[component]
    if (antdBase !== undefined) {
      antdImports.add(antdBase)
      continue
    }
    if (component === 'Text') {
      hasText = true
      continue
    }
    unsupported.push(component)
  }
  const importList = [...imports].sort()
  const antdImportList = [...antdImports].sort()
  const initialValues = isPlainObject(model.initialValues) ? model.initialValues : {}
  const formProps = {
    labelCol: 6,
    wrapperCol: 14,
    ...(isPlainObject(model.formProps) ? model.formProps : {}),
  }
  const hasInitialValues = Object.keys(initialValues).length > 0
  const effects = typeof model.effects === 'string' ? model.effects.trim() : ''
  const hasCustomComponents = options.customComponents === true
  const hasStore = options.store === true
  const useSharedHttp = options.http === true
  const hasEffects = effects !== '' || hasStore
  const api = isPlainObject(model.api) ? model.api : {}
  const submitApi = isPlainObject(api.submit) ? api.submit : null
  const hasApi = (typeof api.baseUrl === 'string' && api.baseUrl.trim() !== '')
    || submitApi !== null
    || (Array.isArray(api.endpoints) && api.endpoints.length > 0)
    || JSON.stringify(codeSchema).includes('$api')
  const lines = [
    '/**',
    ` * Generated by Formily studio for ${String(model.name ?? model.id)}.`,
    ' * Dependencies: @formily/core, @formily/react, @formily/antd, antd, axios.',
    ' */',
    "import React from 'react'",
    "import { createForm } from '@formily/core'",
    ...(hasEffects ? ["import * as FormilyCore from '@formily/core'"] : []),
    "import { createSchemaField } from '@formily/react'",
    ...importList.map(name => `import { ${name} } from '@formily/antd/esm/${REACT_IMPORT_PATHS[name] ?? name}'`),
    ...(antdImportList.length === 0
      ? []
      : [`import { ${antdImportList.map(name => `${name} as Antd${name}`).join(', ')} } from 'antd'`]),
    ...(hasCustomComponents ? ["import { customComponents } from '../components'"] : []),
    ...(hasStore ? ["import { useAppStore } from '../store/app'"] : []),
    ...(hasApi && useSharedHttp ? ["import { apiRequest as httpRequest } from '../services/http'", "import type { ApiRequestOptions } from '../services/http'"] : []),
    ...(hasApi && !useSharedHttp ? ["import axios from 'axios'"] : []),
    '',
    `const schema = ${JSON.stringify(codeSchema, null, 2)}`,
    '',
    ...(hasText
      ? ['const Text = ({ children, value }: { children?: React.ReactNode; value?: React.ReactNode }) => <span>{children ?? value}</span>', '']
      : []),
    ...(hasApi ? (useSharedHttp ? apiWrapperLines(api) : apiHelperLines(api)) : []),
    'const form = createForm({',
    '  validateFirst: true,',
    ...(hasInitialValues ? [`  initialValues: ${JSON.stringify(initialValues, null, 2).replace(/\n/g, '\n  ')},`] : []),
    ...(hasEffects ? [
      '  effects(form) {',
      ...EFFECT_HOOK_LINES,
      ...(hasStore ? [
        '    onFormValuesChange((form) => {',
        `      useAppStore.getState().setFormValues(${JSON.stringify(String(model.id))}, { ...form.values })`,
        '    })',
      ] : []),
      ...effects.split('\n').map(line => `    ${line}`),
      '  },',
    ] : []),
    '})',
    '',
    `const formProps = ${JSON.stringify(formProps, null, 2)}`,
    '',
    'const SchemaField = createSchemaField({',
    '  components: {',
    ...importList.map(name => `    ${name},`),
    ...antdImportList.map(name => `    ${name}: Antd${name},`),
    ...(hasText ? ['    Text,'] : []),
    ...(hasCustomComponents ? ['    ...customComponents,'] : []),
    '  },',
    '})',
    '',
  ]
  if (unsupported.length > 0) {
    lines.push(`// Register these components in createSchemaField before using them: ${unsupported.join(', ')}.`)
    lines.push('')
  }
  const formId = JSON.stringify(String(model.id))
  if (hasStore && submitApi !== null) {
    lines.push(
      'const onAutoSubmit = async (values: any) => {',
      '  const store = useAppStore.getState()',
      `  store.setSubmitting(${formId}, true)`,
      '  try {',
      '    const result = await apiRequest({',
      `      method: ${JSON.stringify(String(submitApi.method ?? 'POST'))},`,
      `      path: ${JSON.stringify(String(submitApi.path ?? ''))},`,
      '      body: values,',
      ...(isPlainObject(submitApi.headers) ? [`      headers: ${JSON.stringify(submitApi.headers)},`] : []),
      '    })',
      `    store.setSubmission(${formId}, { ok: true, value: result })`,
      '    return result',
      '  } catch (error) {',
      `    store.setSubmission(${formId}, { ok: false, error: error instanceof Error ? error.message : String(error) })`,
      '    throw error',
      '  } finally {',
      `    store.setSubmitting(${formId}, false)`,
      '  }',
      '}',
      '',
    )
  } else if (hasStore) {
    lines.push(
      'const onAutoSubmit = (values: any) => {',
      `  useAppStore.getState().setSubmission(${formId}, { ok: true, value: values })`,
      '  console.log(values)',
      '}',
      '',
    )
  } else if (submitApi !== null) {
    lines.push(
      'const onAutoSubmit = (values: any) => apiRequest({',
      `  method: ${JSON.stringify(String(submitApi.method ?? 'POST'))},`,
      `  path: ${JSON.stringify(String(submitApi.path ?? ''))},`,
      '  body: values,',
      ...(isPlainObject(submitApi.headers) ? [`  headers: ${JSON.stringify(submitApi.headers)},`] : []),
      '})',
      '',
    )
  } else {
    lines.push('const onAutoSubmit = (values: any) => console.log(values)', '')
  }
  lines.push(
    `export default function ${functionName(model.id)}() {`,
    '  return (',
    '    <Form',
    '      {...formProps}',
    '      form={form}',
    '      onAutoSubmit={onAutoSubmit}',
    '    >',
    `      <SchemaField schema={schema}${hasApi ? ' scope={{ $api: apiRequest }}' : ''} />`,
    '      <Submit>Submit</Submit>',
    '    </Form>',
    '  )',
    '}',
    '',
  )
  return lines.join('\n')
}
