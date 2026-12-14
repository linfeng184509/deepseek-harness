import assert from 'node:assert/strict'

const loaded = []
globalThis.window = {
  __ModuleLoader__: {
    load(definition) {
      loaded.push(definition)
    },
  },
}

const React = {
  createElement(type, props, ...children) {
    return { type, props: props ?? {}, children }
  },
  useState(initial) {
    return [typeof initial === 'function' ? initial() : initial, () => {}]
  },
  useEffect() {},
}

await import('../client.js')

assert.equal(loaded.length, 1)
const definition = loaded[0]
assert.equal(definition.id, '@local/bpmn-studio')
const plugin = definition.factory(name => {
  assert.equal(name, 'react')
  return React
})
assert.deepEqual(plugin.inject, ['slots'])

const registrations = []
const dictionaries = new Map()
const locale = {
  register(ns, localeId, dict) {
    dictionaries.set(`${ns}:${localeId}`, dict)
    return () => {}
  },
  bind(ns) {
    return key => dictionaries.get(`${ns}:zh`)?.[key] ?? dictionaries.get(`${ns}:en`)?.[key] ?? key
  },
}
const cleanups = []
const ctx = {
  get(name) {
    return name === 'locale' ? locale : undefined
  },
  effect(callback) {
    const dispose = callback()
    cleanups.push(dispose)
    return dispose
  },
  slots: {
    inject(name, callback) {
      assert.equal(name, 'main')
      return callback()
    },
    register(options, component) {
      registrations.push({ options, component })
      return () => {}
    },
  },
}
// The panel and the sidebar entry inject different scopes; route them in order.
const injectScopes = []
ctx.slots.inject = (name, callback) => {
  injectScopes.push(name)
  assert.ok(name === 'main' || name === 'sidebar.panellist', `unexpected slot ${name}`)
  return callback()
}

plugin.apply(ctx)

assert.deepEqual(injectScopes, ['main', 'sidebar.panellist'])
assert.equal(registrations.length, 2)
const main = registrations.find(entry => entry.options.name === 'main')
const panel = registrations.find(entry => entry.options.name === 'sidebar.panellist')
assert.equal(main.options.key, 'bpmn-studio')
assert.equal(panel.options.id, 'bpmn-studio')
assert.equal(panel.options.order, 30)
assert.equal(typeof panel.component, 'function')
assert.equal(typeof main.component, 'function')
assert.equal(panel.options.label(), 'BPMN 流程')

const zh = dictionaries.get('bpmnStudio:zh')
const en = dictionaries.get('bpmnStudio:en')
assert.ok(zh && en)
assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())
assert.equal(zh.panel, 'BPMN 流程')
assert.equal(en.panel, 'BPMN studio')

const source = await import('node:fs').then(fs => fs.readFileSync(new URL('../client.js', import.meta.url), 'utf8'))
const used = new Set([...source.matchAll(/\bt\('([A-Za-z][A-Za-z0-9]*)'\)/g)].map(match => match[1]))
const missing = [...used].filter(key => zh[key] === undefined || en[key] === undefined)
assert.deepEqual(missing, [], `missing dictionary keys: ${missing.join(', ')}`)

// The injected face must carry the translate function the panel reads.
const frozen = main.options.inject()
assert.equal(typeof frozen.t, 'function')
assert.equal(frozen.t('refresh'), '刷新')

console.log(`client smoke ok: ${used.size} copy keys, ${registrations.length} slot registrations`)
