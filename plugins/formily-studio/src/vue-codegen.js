import { isPlainObject, usedComponents } from './model.js'
import { apiHelperLines, apiWrapperLines, EFFECT_HOOK_LINES } from './codegen.js'

const VUE_COMPONENT_BASES = {
  Input: 'Input',
  'Input.TextArea': 'Input',
  Password: 'Password',
  InputNumber: 'InputNumber',
  NumberPicker: 'InputNumber',
  Select: 'Select',
  Radio: 'Radio',
  'Radio.Group': 'Radio',
  Checkbox: 'Checkbox',
  'Checkbox.Group': 'Checkbox',
  Switch: 'Switch',
  DatePicker: 'DatePicker',
  TimePicker: 'TimePicker',
  Upload: 'Upload',
  Transfer: 'Transfer',
  Cascader: 'Cascader',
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
  FormGrid: 'FormGrid',
  'FormGrid.GridColumn': 'FormGrid',
  FormLayout: 'FormLayout',
  FormTab: 'FormTab',
  'FormTab.TabPane': 'FormTab',
  FormCollapse: 'FormCollapse',
  'FormCollapse.Item': 'FormCollapse',
  Space: 'Space',
  Form: 'Form',
}

const VUE_LOCAL_COMPONENTS = {
  Card: 'CardField',
  Rate: 'RateField',
  Slider: 'SliderField',
  Text: 'TextField',
  TreeSelect: 'TreeSelectField',
}

const VUE_IMPORT_PATHS = {
  Form: 'form',
  FormItem: 'form-item',
  Submit: 'submit',
  Input: 'input',
  Password: 'password',
  InputNumber: 'input-number',
  Select: 'select',
  Radio: 'radio',
  Checkbox: 'checkbox',
  Switch: 'switch',
  DatePicker: 'date-picker',
  TimePicker: 'time-picker',
  Upload: 'upload',
  Transfer: 'transfer',
  Cascader: 'cascader',
  ArrayCards: 'array-cards',
  ArrayItems: 'array-items',
  ArrayTable: 'array-table',
  FormGrid: 'form-grid',
  FormLayout: 'form-layout',
  FormTab: 'form-tab',
  FormCollapse: 'form-collapse',
  Space: 'space',
  PreviewText: 'preview-text',
}

function toVueSchema(value) {
  if (Array.isArray(value)) return value.map(toVueSchema)
  if (!isPlainObject(value)) return value
  const result = {}
  for (const [key, child] of Object.entries(value)) {
    if (key === 'x-component' && child === 'NumberPicker') result[key] = 'InputNumber'
    else result[key] = toVueSchema(child)
  }
  return result
}

/** Render the model as a Formily Vue single-file component using Element Plus. */
export function toVueCode(model, options = {}) {
  const schema = isPlainObject(model.schema) ? model.schema : { type: 'object', properties: {} }
  const codeSchema = toVueSchema(schema)
  const used = usedComponents(schema)
  const imports = new Set(['Form', 'FormItem', 'Submit'])
  const local = new Map()
  const unsupported = []
  for (const component of used) {
    const base = VUE_COMPONENT_BASES[component]
    if (base !== undefined) {
      imports.add(base)
      continue
    }
    const localField = VUE_LOCAL_COMPONENTS[component]
    if (localField !== undefined) {
      local.set(component, localField)
      continue
    }
    unsupported.push(component)
  }
  const needsModelField = [...local.values()].some(name => ['RateField', 'SliderField', 'TreeSelectField'].includes(name))
  const needsCard = [...local.values()].includes('CardField')
  const needsText = [...local.values()].includes('TextField')
  if (needsModelField) imports.add('PreviewText')
  const importList = [...imports].sort()
  const initialValues = isPlainObject(model.initialValues) ? model.initialValues : {}
  const formProps = {
    labelCol: 6,
    wrapperCol: 14,
    ...(isPlainObject(model.formProps) ? model.formProps : {}),
  }
  const hasInitialValues = Object.keys(initialValues).length > 0
  const effects = typeof model.effects === 'string' ? model.effects.trim() : ''
  const api = isPlainObject(model.api) ? model.api : {}
  const submitApi = isPlainObject(api.submit) ? api.submit : null
  const hasApi = (typeof api.baseUrl === 'string' && api.baseUrl.trim() !== '')
    || submitApi !== null
    || (Array.isArray(api.endpoints) && api.endpoints.length > 0)
    || JSON.stringify(codeSchema).includes('$api')
  const hasCustomComponents = options.customComponents === true
  const hasStore = options.store === true
  const hasEffects = effects !== '' || hasStore
  const useSharedHttp = options.http === true
  const vueImports = ['createSchemaField']
  if (needsModelField) vueImports.push('connect', 'mapReadPretty')
  const localElImports = []
  if (needsCard) localElImports.push('ElCard')
  if (needsModelField) {
    if ([...local.values()].includes('RateField')) localElImports.push('ElRate')
    if ([...local.values()].includes('SliderField')) localElImports.push('ElSlider')
    if ([...local.values()].includes('TreeSelectField')) localElImports.push('ElTreeSelect')
  }
  const lines = [
    '<template>',
    '  <Form',
    '    :form="form"',
    '    v-bind="formProps"',
    '    :on-auto-submit="onAutoSubmit"',
    '  >',
    `    <SchemaField :schema="schema"${hasApi ? ' :scope="scope"' : ''} />`,
    '    <Submit>Submit</Submit>',
    '  </Form>',
    '</template>',
    '',
    '<script setup lang="ts">',
    "import { createForm } from '@formily/core'",
    ...(hasEffects ? ["import * as FormilyCore from '@formily/core'"] : []),
    `import { ${vueImports.join(', ')} } from '@formily/vue'`,
    ...(needsModelField || needsCard || needsText ? ["import { defineComponent, h } from 'vue'"] : []),
    ...importList.map(name => `import { ${name} } from '@formily/element-plus/esm/${VUE_IMPORT_PATHS[name] ?? name}'`),
    ...(localElImports.length === 0 ? [] : [`import { ${localElImports.join(', ')} } from 'element-plus'`]),
    ...(hasCustomComponents ? ["import { customComponents } from '../components'"] : []),
    ...(hasStore ? ["import { useAppStore } from '../stores/app'"] : []),
    ...(hasApi && useSharedHttp ? ["import { apiRequest as httpRequest } from '../services/http'", "import type { ApiRequestOptions } from '../services/http'"] : []),
    ...(hasApi && !useSharedHttp ? ["import axios from 'axios'"] : []),
    '',
    ...(unsupported.length === 0 ? [] : [`// Register these components in src/components/index.ts: ${unsupported.join(', ')}`]),
    `const schema = ${JSON.stringify(codeSchema, null, 2)}`,
    '',
  ]
  if (needsModelField) {
    lines.push(
      'function modelField(component: any, name: string) {',
      '  return defineComponent({',
      '    name,',
      '    props: { value: { default: undefined } },',
      "    emits: ['change'],",
      '    setup(props, { emit, attrs, slots }) {',
      '      return () => h(component, {',
      '        ...attrs,',
      '        modelValue: props.value,',
      "        'onUpdate:modelValue': (value: unknown) => emit('change', value),",
      '      }, slots)',
      '    },',
      '  })',
      '}',
      '',
    )
  }
  if (needsCard) {
    lines.push(
      'const CardField = defineComponent({',
      "  name: 'ElCardField',",
      '  props: { title: { type: String, default: undefined } },',
      '  setup(props, { attrs, slots }) {',
      '    return () => h(ElCard, { ...attrs, title: props.title }, slots)',
      '  },',
      '})',
      '',
    )
  }
  if (needsText) {
    lines.push(
      'const TextField = defineComponent({',
      "  name: 'ElTextField',",
      '  props: { value: { default: undefined } },',
      '  setup(props, { slots }) {',
      "    return () => h('span', slots.default ? slots.default() : String(props.value ?? ''))",
      '  },',
      '})',
      '',
    )
  }
  for (const [schemaName, fieldName] of local) {
    if (fieldName === 'RateField' || fieldName === 'SliderField' || fieldName === 'TreeSelectField') {
      const elementName = fieldName === 'RateField' ? 'ElRate' : fieldName === 'SliderField' ? 'ElSlider' : 'ElTreeSelect'
      lines.push(`const ${fieldName} = connect(modelField(${elementName}, '${fieldName}'), mapReadPretty(PreviewText.Input))`)
      lines.push('')
    }
  }
  if (hasApi) lines.push(...(useSharedHttp ? apiWrapperLines(api) : apiHelperLines(api)))
  if (hasStore) lines.push('const store = useAppStore()', '')
  lines.push(
    'const form = createForm({',
    '  validateFirst: true,',
    ...(hasInitialValues ? [`  initialValues: ${JSON.stringify(initialValues, null, 2).replace(/\n/g, '\n  ')},`] : []),
    ...(hasEffects ? [
      '  effects(form) {',
      ...EFFECT_HOOK_LINES,
      ...(hasStore ? [
        '    onFormValuesChange((form) => {',
        `      store.setFormValues(${JSON.stringify(String(model.id))}, { ...form.values })`,
        '    })',
      ] : []),
      ...effects.split('\n').map(line => `    ${line}`),
      '  },',
    ] : []),
    '})',
    '',
    `const formProps = ${JSON.stringify(formProps, null, 2)}`,
    '',
    ...(hasApi ? ['const scope = { $api: apiRequest }', ''] : []),
    ...(hasStore && submitApi !== null ? [
      'const onAutoSubmit = async (values: any) => {',
      `  store.setSubmitting(${JSON.stringify(String(model.id))}, true)`,
      '  try {',
      '    const result = await apiRequest({',
      `      method: ${JSON.stringify(String(submitApi.method ?? 'POST'))},`,
      `      path: ${JSON.stringify(String(submitApi.path ?? ''))},`,
      '      body: values,',
      ...(isPlainObject(submitApi.headers) ? [`      headers: ${JSON.stringify(submitApi.headers)},`] : []),
      '    })',
      `    store.setSubmission(${JSON.stringify(String(model.id))}, { ok: true, value: result })`,
      '    return result',
      '  } catch (error) {',
      `    store.setSubmission(${JSON.stringify(String(model.id))}, { ok: false, error: error instanceof Error ? error.message : String(error) })`,
      '    throw error',
      '  } finally {',
      `    store.setSubmitting(${JSON.stringify(String(model.id))}, false)`,
      '  }',
      '}',
    ] : []),
    ...(hasStore && submitApi === null ? [
      'const onAutoSubmit = (values: any) => {',
      `  store.setSubmission(${JSON.stringify(String(model.id))}, { ok: true, value: values })`,
      '  console.log(values)',
      '}',
    ] : []),
    ...(!hasStore && submitApi !== null ? [
      'const onAutoSubmit = (values: any) => apiRequest({',
      `  method: ${JSON.stringify(String(submitApi.method ?? 'POST'))},`,
      `  path: ${JSON.stringify(String(submitApi.path ?? ''))},`,
      '  body: values,',
      ...(isPlainObject(submitApi.headers) ? [`  headers: ${JSON.stringify(submitApi.headers)},`] : []),
      '})',
    ] : []),
    ...(!hasStore && submitApi === null ? ['const onAutoSubmit = (values: any) => console.log(values)'] : []),
    '',
    'const SchemaField = createSchemaField({',
    '  components: {',
    ...importList.map(name => `    ${name},`),
    ...[...local.entries()].map(([schemaName, fieldName]) => `    ${schemaName}: ${fieldName},`),
    ...(hasCustomComponents ? ['    ...customComponents,'] : []),
    '  },',
    '})',
    '</script>',
    '',
  )
  return lines.join('\n')
}
