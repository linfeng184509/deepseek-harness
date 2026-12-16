/**
 * Bundle the Formily preview client into the module-loader handoff format the
 * DSH Web page expects. React and React DOM stay external because the page
 * provides the same instances to every client plugin.
 */

import { build } from 'esbuild'
import { readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'

const root = path.resolve(import.meta.dirname, '..')
const result = await build({
  absWorkingDir: root,
  entryPoints: ['src/client.jsx'],
  bundle: true,
  write: false,
  format: 'cjs',
  platform: 'browser',
  target: ['es2020'],
  jsx: 'transform',
  jsxFactory: 'React.createElement',
  jsxFragment: 'React.Fragment',
  external: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime'],
  legalComments: 'none',
  logLevel: 'info',
})
if (result.outputFiles.length !== 1) throw new Error('expected one client bundle output')
const code = result.outputFiles[0].text.replace(/\/\/# sourceMappingURL=.*$/gm, '').trimEnd()
const indented = code.split('\n').map(line => (line === '' ? '' : `    ${line}`)).join('\n')
const wrapper = [
  'window.__ModuleLoader__.load({',
  "  id: '@local/formily-studio',",
  '  factory(require) {',
  '    var module = { exports: {} }',
  '    var exports = module.exports',
  "    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })",
  indented,
  '    return module.exports',
  '  },',
  '})',
  '',
].join('\n')
await writeFile(path.join(root, 'client.js'), wrapper, 'utf8')
const source = await readFile(path.join(root, 'client.js'), 'utf8')
if (!source.includes("id: '@local/formily-studio'")) throw new Error('client bundle is missing its loader id')
console.log(`wrote client.js (${Buffer.byteLength(source)} bytes)`)
