import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import React from 'react'
import { renderToString } from 'react-dom/server'

const loaded = []
globalThis.window = {
  innerWidth: 1200,
  __ModuleLoader__: {
    load(definition) {
      loaded.push(definition)
    },
  },
}

await import('../client.js')

assert.equal(loaded.length, 1)
const definition = loaded[0]
assert.equal(definition.id, '@local/formily-studio')
const nodeRequire = createRequire(import.meta.url)
const plugin = definition.factory(name => nodeRequire(name))
assert.deepEqual(plugin.inject, ['slots'])
assert.equal(typeof plugin.apply, 'function')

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
const t = locale.bind('formilyStudio')

function makeContext({ withBetterSidebar }) {
  const registrations = []
  const definitions = []
  const betterTabs = []
  const scopes = []
  const cleanups = []
  const ctx = {
    get(name) {
      if (name === 'locale') return locale
      if (name === 'betterSidebar') return withBetterSidebar ? ctx.betterSidebar : undefined
      return undefined
    },
    effect(callback) {
      const dispose = callback()
      cleanups.push(dispose)
      return dispose
    },
    inject(dependencies, callback) {
      if (dependencies.includes('sidebarRightTabs')) callback(ctx)
      if (withBetterSidebar && dependencies.includes('betterSidebar')) callback(ctx)
      return () => {}
    },
    slots: {
      inject(name, callback) {
        scopes.push(name)
        assert.equal(name, 'sidebar.right.pane.tab')
        return callback()
      },
      register(options, component) {
        registrations.push({ options, component })
        return () => {}
      },
    },
    sidebarRightTabs: {
      register(tab) {
        definitions.push(tab)
        return () => {}
      },
    },
    betterSidebar: {
      registerTab(tab) {
        betterTabs.push(tab)
        return () => {}
      },
    },
  }
  return { ctx, registrations, definitions, betterTabs, scopes, cleanups }
}

// With dsh-better-sidebar present, register the right-side page through its
// public service and skip the native right-Sidebar fallback.
const better = makeContext({ withBetterSidebar: true })
plugin.apply(better.ctx)
assert.deepEqual(better.scopes, [])
assert.equal(better.registrations.length, 0)
assert.equal(better.definitions.length, 0)
assert.equal(better.betterTabs.length, 1)
const betterTab = better.betterTabs[0]
assert.equal(betterTab.id, '@local/formily-studio')
assert.equal(betterTab.title(), 'Formily 表单')
assert.ok(betterTab.description().length > 0)
assert.equal(typeof betterTab.icon, 'function')
assert.ok(betterTab.icon(16))
assert.equal(betterTab.single, true)
assert.equal(typeof betterTab.component, 'function')
const betterHtml = renderToString(betterTab.component({ scope: { sessionId: 's1', cwd: '' } }))
assert.ok(betterHtml.includes('role="status"') && betterHtml.includes('正在读取表单'))

// Without dsh-better-sidebar, fall back to the native right Sidebar tab type.
const native = makeContext({ withBetterSidebar: false })
plugin.apply(native.ctx)
assert.deepEqual(native.scopes, ['sidebar.right.pane.tab'])
assert.equal(native.registrations.length, 1)
assert.equal(native.definitions.length, 1)
assert.equal(native.betterTabs.length, 0)
const registration = native.registrations[0]
assert.equal(registration.options.name, 'sidebar.right.pane.tab')
assert.equal(registration.options.key, '@local/formily-studio')
assert.equal(registration.options.locale, 'formilyStudio')
assert.equal(native.definitions[0].id, '@local/formily-studio')
assert.equal(native.definitions[0].kind, 'formily-studio')
assert.equal(native.definitions[0].title(), 'Formily 表单')
assert.equal(native.definitions[0].guide.length, 1)
assert.equal(native.definitions[0].guide[0].title(), 'Formily 表单')
assert.equal(typeof native.definitions[0].guide[0].icon, 'function')

const zh = dictionaries.get('formilyStudio:zh')
const en = dictionaries.get('formilyStudio:en')
assert.ok(zh && en)
assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort())
assert.equal(zh.panel, 'Formily 表单')
assert.equal(en.panel, 'Formily forms')

const source = await readFile(new URL('../client.js', import.meta.url), 'utf8')
const used = new Set([...source.matchAll(/\bt\("([A-Za-z][A-Za-z0-9]*)"\)/g)].map(match => match[1]))
const missing = [...used].filter(key => zh[key] === undefined || en[key] === undefined)
assert.deepEqual(missing, [], `missing dictionary keys: ${missing.join(', ')}`)

const frozen = registration.options.inject()
assert.equal(t('saveDesigner'), '保存')
assert.equal(typeof frozen.designer.attach, 'function')
assert.equal(typeof frozen.designer.saveToWorkspace, 'function')
assert.equal(typeof frozen.designer.setView, 'function')

const nativeHtml = renderToString(React.createElement(registration.component, { t, designer: frozen.designer }))
assert.ok(nativeHtml.includes('role="status"') && nativeHtml.includes('正在读取表单'))

console.log(`client smoke ok: ${used.size} copy keys, better-sidebar and native right-tab registrations`)
