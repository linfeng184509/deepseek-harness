# Third-party notices

This bundle vendors the following third-party assets. Their license texts are
included under `vendor/LICENSES/`.

## Runtime

- **web-tree-sitter** 0.27.3 — MIT — https://github.com/tree-sitter/tree-sitter
  - `vendor/web-tree-sitter.js`
  - `vendor/web-tree-sitter.wasm`
  - `vendor/LICENSES/web-tree-sitter.LICENSE`

## Grammar wasm

- **tree-sitter-typescript** 0.23.2 — MIT — `tree-sitter-typescript.wasm`, `tree-sitter-tsx.wasm`
- **tree-sitter-javascript** 0.25.0 — MIT — `tree-sitter-javascript.wasm`
- **tree-sitter-html** 0.23.2 — MIT — `tree-sitter-html.wasm`
- **tree-sitter-css** 0.25.0 — MIT — `tree-sitter-css.wasm`
- **tree-sitter-java** 0.23.5 — MIT — `tree-sitter-java.wasm`
- **tree-sitter-python** 0.25.0 — MIT — `tree-sitter-python.wasm`
- **tree-sitter-json** 0.24.8 — MIT — `tree-sitter-json.wasm`
- **tree-sitter-vue** (from `@lumis-sh/wasm-vue` 0.26.4) — MIT — `tree-sitter-vue.wasm`
- **tree-sitter-markdown** (from `@lumis-sh/wasm-markdown` 0.26.5) — MIT — `tree-sitter-markdown.wasm`
- **tree-sitter-xml** (from `@lumis-sh/wasm-xml` 0.26.6) — MIT — `tree-sitter-xml.wasm`

## Query files

The `vendor/queries/` files are copied from the corresponding grammar packages:
`tree-sitter-javascript` (tags, locals, injections), `tree-sitter-typescript`
(tags, locals), `tree-sitter-java` (tags), `tree-sitter-python` (tags), and
`tree-sitter-html` (injections). They retain their upstream licenses.
