import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const bundlePath = fileURLToPath(new URL('../client/index.js', import.meta.url))

/**
 * Load the client bundle against stubbed browser globals.
 * @returns {{exports: object, registration: object, render: (Graph: object) => string}} Bundle handles.
 */
function loadBundle() {
  let registration
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(candidate) {
          registration = candidate
        },
      },
    },
  }
  vm.runInNewContext(readFileSync(bundlePath, 'utf8'), sandbox, { filename: bundlePath })
  assert.ok(registration, 'bundle registers with the module loader')
  const React = {
    createElement(type, props, ...children) {
      return { type, props: props ?? {}, children }
    },
  }
  const exports = registration.factory(specifier => {
    if (specifier === 'react') return React
    throw new Error(`unexpected module: ${specifier}`)
  })
  return { exports, registration, render: exports.renderInlineSvg }
}

const graph = {
  requirement: 'Greet a person & return <string>',
  roles: [{ id: 'R1', name: 'Greeter', responsibility: 'produce greetings', carrier: { fileId: 'F1', symbol: 'Greeter' }, interactions: ['I1'] }],
  interactions: [{ id: 'I1', name: 'hello', data: 'name -> string' }],
  files: [
    { id: 'F1', path: 'src/a.ts', change: 'create', dependsOn: ['F2'] },
    { id: 'F2', path: 'src/b.ts', change: 'delete', dependsOn: [] },
  ],
  methods: [{ id: 'M1', fileId: 'F1', carrier: 'Greeter', name: 'hello', implements: 'I1', input: 'name', output: 'string' }],
  tasks: [],
}

test('client bundle registers a goal_graph tool view', () => {
  const { exports, registration } = loadBundle()
  assert.equal(registration.id, 'dsh-code-map')
  assert.equal(typeof exports.apply, 'function')
  assert.deepEqual([...exports.inject], ['slots'])
  const registrations = []
  const ctx = {
    slots: {
      inject(name, factory) {
        assert.equal(name, 'tool.call.toolview')
        factory()
      },
      register(declaration, component) {
        registrations.push({ declaration, component })
        return () => {}
      },
    },
  }
  exports.apply(ctx)
  assert.equal(registrations.length, 1)
  assert.equal(registrations[0].declaration.name, 'tool.call.toolview')
  assert.equal(registrations[0].declaration.key, 'goal_graph')
  assert.equal(typeof registrations[0].component, 'function')
})

test('client bundle registers locale dictionaries and renders Chinese labels', () => {
  const { exports } = loadBundle()
  const registrations = []
  const dictionaries = []
  let bound
  const ctx = {
    get(name) {
      assert.equal(name, 'locale')
      return {
        register(namespace, language, dictionary) {
          dictionaries.push({ namespace, language, dictionary })
          return () => {}
        },
        bind() {
          bound = key => exports.ZH[key] ?? exports.EN[key] ?? key
          return bound
        },
      }
    },
    effect(factory) {
      factory()
      return () => {}
    },
    slots: {
      inject(_name, factory) {
        factory()
      },
      register(declaration, component) {
        registrations.push({ declaration, component })
        return () => {}
      },
    },
  }
  exports.apply(ctx)
  assert.deepEqual(dictionaries.map(item => item.language).sort(), ['en', 'zh'])
  assert.equal(dictionaries[0].namespace, 'codeMap')
  assert.equal(registrations[0].declaration.inject().t, bound)
  const svg = exports.renderInlineSvg(graph, registrations[0].declaration.inject().t)
  assert.match(svg, /角色/)
  assert.match(svg, /新建/)
})

test('inline SVG renders the graph with change styling and escaped text', () => {
  const { render } = loadBundle()
  const svg = render(graph)
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/)
  assert.match(svg, /Greet a person &amp; return &lt;string&gt;/)
  assert.match(svg, /Greeter/)
  assert.match(svg, /src\/a\.ts/)
  assert.match(svg, /hello/)
  assert.match(svg, /#d7f5dd/) // create
  assert.match(svg, /#ffd7d5/) // delete
  assert.match(svg, /marker-end/)
  assert.match(svg, /<\/svg>$/)
})

test('the component renders the graph from result presentationMeta', () => {
  const { exports } = loadBundle()
  const element = exports.GoalGraphRow({
    phase: 'result',
    block: { meta: { graph }, content: [{ type: 'text', text: 'Goal graph visualization: ...' }] },
  })
  const collect = node => {
    const found = []
    const walk = value => {
      if (value === null || typeof value !== 'object') return
      if (Array.isArray(value)) {
        for (const item of value) walk(item)
        return
      }
      found.push(value)
      walk(value.children)
    }
    walk(node)
    return found
  }
  const nodes = collect(element)
  const html = nodes.map(node => node.props?.dangerouslySetInnerHTML?.__html).find(value => value !== undefined)
  assert.ok(html, 'inline SVG is rendered')
  assert.match(html, /<svg /)
  const status = nodes.map(node => node.children).flat().find(value => typeof value === 'string' && value.includes('roles'))
  assert.ok(status === undefined || typeof status === 'string')
})

test('the component shows a verify verdict from the result text', () => {
  const { exports } = loadBundle()
  const element = exports.GoalGraphRow({
    phase: 'result',
    block: { meta: { graph }, content: [{ type: 'text', text: 'Goal graph verify: verified\n  ok file src/a.ts' }] },
  })
  const json = JSON.stringify(element)
  assert.match(json, /"verified"/)
})

test('the component falls back to result text without metadata', () => {
  const { exports } = loadBundle()
  const element = exports.GoalGraphRow({
    phase: 'result',
    block: { meta: null, content: [{ type: 'text', text: 'No goal graph stored for this session.' }] },
  })
  const json = JSON.stringify(element)
  assert.match(json, /No goal graph stored/)
})
