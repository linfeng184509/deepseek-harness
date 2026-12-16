/**
 * Copy the MIT-licensed element-formily-designer browser build into this
 * plugin and patch its mount call so the DSH panel can mount, reload, and
 * serialize the designer through a stable global.
 *
 * Usage: node scripts/prepare-designer-assets.mjs <path-to-element-formily-designer>
 */

import { cp, mkdir, readFile, readdir, rename, rm, writeFile } from 'node:fs/promises'
import path from 'node:path'

const sourceRoot = process.argv[2]
if (sourceRoot === undefined || sourceRoot === '') {
  throw new Error('usage: node scripts/prepare-designer-assets.mjs <path-to-element-formily-designer>')
}
const root = path.resolve(import.meta.dirname, '..')
const outputRoot = path.join(root, 'designer')
const html = await readFile(path.join(sourceRoot, 'docs', 'index.html'), 'utf8')
const scriptMatch = html.match(/src="\.\/(assets\/index-[^"]+\.js)"/)
const styleMatch = html.match(/href="\.\/(assets\/index-[^"]+\.css)"/)
if (scriptMatch === null || styleMatch === null) throw new Error('could not find the built designer entry in docs/index.html')

const scriptSource = path.join(sourceRoot, 'docs', scriptMatch[1])
const styleSource = path.join(sourceRoot, 'docs', styleMatch[1])
const script = await readFile(scriptSource, 'utf8')
const mountNeedle = 'vRe.mount("#app");'
if (!script.includes(mountNeedle)) throw new Error('built designer mount call not found')
if (!script.includes('nie=') || !script.includes('HCe=')) throw new Error('built designer transformer names changed')
const patched = script.replace(
  mountNeedle,
  'vRe.mount("#formily-designer-app");const __formilyDesignerContainer=document.querySelector("#formily-designer-app");const __formilyDesignerApi={app:vRe,engine:__formilyDesignerContainer._vnode.component.proxy.engine,toSchema:nie,toTree:HCe,setLanguage:lang=>_s.setDesignerLanguage(lang),getLanguage:()=>_s.getDesignerLanguage()};__formilyDesignerContainer.__FORMILY_DESIGNER__=__formilyDesignerApi;window.__FORMILY_DESIGNER__=__formilyDesignerApi;',
)
const saveNeedle = 'const P2t=n=>{localStorage.setItem("formily-schema",JSON.stringify(nie(n.getCurrentTree()))),j9e.success("Save Success")}'
if (!patched.includes(saveNeedle)) throw new Error('built designer save handler changed')
const withSaveHook = patched.replace(
  saveNeedle,
  'const P2t=n=>{const __formilySchema=JSON.stringify(nie(n.getCurrentTree()));localStorage.setItem("formily-schema",__formilySchema),window.__FORMILY_DESIGNER_SAVE__&&window.__FORMILY_DESIGNER_SAVE__(__formilySchema),j9e.success("Save Success")}',
).replace('cdn:"/public/js"', 'cdn:"/formily-studio/designer/js"')
const withWorkerPaths = withSaveHook.replaceAll('"/assets/', '"/formily-studio/designer/assets/')
const previewNeedle = 'const e=di(d_())'
if (!withWorkerPaths.includes(previewNeedle)) throw new Error('built designer preview createForm call changed')
const withInitialValues = withWorkerPaths.replace(
  previewNeedle,
  'const e=di(d_({initialValues:n.tree?.props?.initialValues||{}}))',
)
const previewScopeNeedle = 'x(yon,{schema:r},null)'
if (!withInitialValues.includes(previewScopeNeedle)) throw new Error('built designer preview SchemaField call changed')
const withApiScope = withInitialValues.replace(
  previewScopeNeedle,
  'x(yon,{schema:r,scope:{$api:(...args)=>window.__FORMILY_DESIGNER__?.request?.(...args)}},null)',
)

await rm(outputRoot, { recursive: true, force: true })
await mkdir(outputRoot, { recursive: true })
await cp(path.join(sourceRoot, 'docs', 'assets'), path.join(outputRoot, 'assets'), { recursive: true })
await writeFile(path.join(outputRoot, 'assets', path.basename(scriptSource)), withApiScope, 'utf8')
await rename(path.join(outputRoot, 'assets', path.basename(scriptSource)), path.join(outputRoot, 'assets', 'designer.js'))
await rename(path.join(outputRoot, 'assets', path.basename(styleSource)), path.join(outputRoot, 'assets', 'designer.css'))
const stylePath = path.join(outputRoot, 'assets', 'designer.css')
const styleText = await readFile(stylePath, 'utf8')
await writeFile(stylePath, styleText.replaceAll('url(/assets/', 'url(/formily-studio/designer/assets/'), 'utf8')
const assetsDir = path.join(outputRoot, 'assets')
const entryBase = path.basename(scriptSource)
for (const file of await readdir(assetsDir)) {
  if (!file.endsWith('.js') || file === 'designer.js') continue
  const filePath = path.join(assetsDir, file)
  const text = await readFile(filePath, 'utf8')
  if (!text.includes(entryBase)) continue
  await writeFile(filePath, text.replaceAll(entryBase, 'designer.js'), 'utf8')
}
await cp(path.join(sourceRoot, 'docs', 'monacoeditorwork'), path.join(outputRoot, 'monacoeditorwork'), { recursive: true })
await cp(path.join(sourceRoot, 'docs', 'js'), path.join(outputRoot, 'js'), { recursive: true })
await cp(path.join(sourceRoot, 'LICENSE'), path.join(outputRoot, 'LICENSE.element-formily-designer'))
const files = await readdir(path.join(outputRoot, 'assets'))
console.log(`designer assets ready: ${files.join(', ')}`)
