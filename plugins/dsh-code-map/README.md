---
description: "Tree-sitter code map, goal graph, project map, and Code agent preset for the DeepSeek Harness, ported from the o143code code-map subsystem."
---

# dsh-code-map

English | [中文](README.zh.md)

A DeepSeek Harness bundle that indexes the session workspace with tree-sitter, persists the syntax trees, and exposes structural tools plus a goal-graph-driven "Code agent" preset. It is a port of the `code-map` subsystem and `code` agent from [o143code](https://github.com/linfeng184509/opencode-1.4.3-x), adapted to DSH's tool, preset, and sandbox model.

## What it provides

### `code_map`

One read-only tool over a per-workspace SQLite index and its persisted trees:

| Operation | Result |
| --- | --- |
| `getSymbols` | Declarations in one file (JSON; zero-based ranges). |
| `callees` | Project and external calls of one symbol, with branch conditions. |
| `trace` | Shortest internal call path between two symbols. |
| `flow` | Mermaid flowchart for a file or directory. |
| `callers` | Incoming calls with offset/limit pagination. |
| `metrics` | Line count, parameters, cyclomatic complexity, nesting depth. |
| `control_flow` | Statement-level control-flow report: if/loop/switch (match/when/case) blocks, break/continue targets, try/catch, calls, returns, throws, diagnostics. |
| `roles` | Roles, responsibilities, interactions, entry points. |
| `flow_domain` | Business-domain keyword to call-graph components rendered as Mermaid. |
| `find` | Symbols by name substring and optional file/carrier. |
| `context` | The symbol at a line plus surrounding source lines. |
| `impact` | Callers and callees around a symbol to a bounded depth. |
| `stats` | Index counters and last-indexed time. |
| `summary` | Top-called symbols and the files that declare them. |
| `tour` | A bounded reading tour from entry points through call edges. |
| `chunk` | Symbol-based source chunks of one file. |
| `neighbors` | Outgoing project edges of one symbol. |
| `nouns` | Per-file noun index. |
| `files_by_nouns` | Rank files by query nouns. |

### `project_map`

Project snapshot, layer/domain map, domain detail, file listing, runbook, testing guide, and nested projects (`map`, `layers`, `domain`, `list_files`, `runbook`, `testing_guide`, `projects`). The runbook detects npm/pnpm/yarn/bun, Cargo, Go, Python (pip, poetry, uv), Maven, and Gradle. Deterministic; no language model.

### `change_effect`

Runs `git status`, diffs each changed file's symbols against `HEAD` (added, removed, modified, moved, renamed), and lists the indexed symbols that call into the changed declarations.

### `generate_tests`

Builds a test skeleton from the same control-flow report as `code_map operation=control_flow`: one case per branch edge, loop entry and skip, throw path, and optional boundary comparisons (plus empty/zero inputs). Supports TypeScript/JavaScript (vitest or jest), Python (pytest), Go, and Rust. The skeleton compiles but fails with a TODO until the assertions are filled in and run.

### `goal_graph`

Turns the requirement into an implementable target graph and verifies it against the code:

- `write`: requirement, acceptance criteria, roles, interactions, files (with create/modify/delete), methods, dependencies, and ordered tasks.
- `read`: the stored graph and dependency order.
- `check`: closure (role carriers, interaction methods, AC coverage, a scheduled task for every created or deleted file, acyclic dependencies).
- `plan`: dependency-ordered execution plan; deletions are deferred to the end in reverse dependency order.
- `graph`: render the target graph. `format=mermaid|svg|both` (default `both`): `mermaid` returns flowchart text; `svg` writes an openable SVG diagram and returns its path; `both` returns both. `path` sets a workspace output path (defaults to the code-map state directory). Styling: create green, modify amber, delete red. **Inline rendering**: results also carry `presentationMeta.graph`, and the client `goal_graph` card draws the graph itself (no Mermaid runtime, no file to open); a `verify` result shows verified / mismatch / not_started on the card.
- `verify`: index and AST check; each check resolves to ok, not_started (the target symbol is not declared yet), or mismatch (the code contradicts the graph, e.g. a method under a different carrier). Source files must be indexed unless marked for deletion; non-source files are checked on disk. Role carriers must be class, interface, function, or method declarations, methods must exist under their carrier, deletion targets must be gone from disk and the index, and roles sharing an interaction must be connected by a call path. `write` records whether each file already existed on disk, so `create` on a pre-existing file is a mismatch. Only a fully ok graph verifies.

The **Code agent** preset implements the reference agent's loop on top of it: clarify the requirement, write and check the goal graph, get an independent plan review, present it through plan mode, build the execution plan, implement the graph's nodes in dependency order, verify the graph, run project tests, request an independent review, and report the graph visually. Completion evidence is a verified graph plus passing tests.

### AST trees and incremental parsing

Each indexed file stores a gzip-compressed serialized tree. The tree is the authority for the consistency audit: symbols are re-derived from it and compared with the symbol table, so drift can be detected and repaired from the tree. Files whose content hash is unchanged skip reparsing; changed files are reparsed in full (`persistTrees: false` disables storage only).

Derived domain and layer indexes are written beside the workspace database (`derived/<workspace>/domain-index.json.gz` and `layers.json`).

## Install

The bundle is a local package in this repository. Install it from **Plugins → Add plugin** with the directory path, or with the `plugin_manager` tool:

```text
action: install_bundle
target: D:\browser_download\dsh\deepseek-harness\plugins\dsh-code-map
```

Installing activates the Host row `code-map` and adds the **Code agent** preset. Existing sessions keep their plugin revision; open a new session to use the new preset. A local link is loaded once: after changing the plugin's JavaScript, restart DSH so the Host loads a fresh module generation.

## Use

```text
code_map operation=getSymbols file_path=packages/core/tools/src/schema.ts
code_map operation=callees file_path=packages/lsp/lsp/src/index.ts symbol_name=registerProvider
code_map operation=trace file_path=apps/cli/src/bin.ts symbol_name="main -> run"
code_map operation=callers file_path=packages/lsp/lsp/src/index.ts symbol_name=query
code_map operation=metrics file_path=packages/core/tools/src/schema.ts
code_map operation=control_flow file_path=packages/lsp/lsp/src/index.ts symbol_name=query carrier=Lsp
code_map operation=roles file_path=packages/lsp/lsp/src/index.ts
code_map operation=flow file_path=packages/core/tools/src/flowchart.ts format=md
project_map operation=runbook
generate_tests file_path=packages/lsp/lsp/src/index.ts symbol_name=finalExtension
```

Lines in rendered output are one-based; `Symbol.range` in `getSymbols` JSON is zero-based, matching tree-sitter. External callees have a `package`; project callees do not.

For the preset, select **Code agent** in the session preset roster.

## Configuration

| Field | Default | Meaning |
| --- | --- | --- |
| `indexBudgetMs` | `15000` | Time budget for a full index pass. |
| `queryBudgetMs` | `2500` | Foreground budget before a tool call answers; the rest continues in the background. |
| `maxFiles` | `8000` | Discovery cap. |
| `maxFileBytes` | `300000` | Files above this size are skipped and reported. |
| `maxDirectoryDepth` | `16` | Discovery depth cap. |
| `stateDir` | `$DSH_HOME/code-map` | Directory for per-workspace databases, goal graphs, and derived caches. |
| `excludes` | `[]` | Workspace-relative directories to skip, in addition to `.gitignore`. |
| `useGitignore` | `true` | Honor `.gitignore` files during discovery. |
| `indexTestCalls` | `false` | Extract call edges inside test/fixture trees. |
| `persistTrees` | `true` | Store gzip-compressed syntax trees for verification and consistency repair. |
| `watchFs` | `true` | Reindex files after DSH observes a write through `fs/observed`. |

## Supported languages

TypeScript, TSX, JavaScript/JSX, Python, Go, Rust, Java, Kotlin, C, C++, Ruby, PHP, Bash, and PowerShell. Grammars are vendored as wasm (see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)); other languages are skipped and reported.

## Security and limits

- The index reads source files directly from the workspace; it does not use the DSH filesystem service and therefore does not inherit its policy. It only reads files inside the session workspace and writes only to its own state directory.
- `flow` and `flow_domain` parse source directly; `generate_tests` reads the indexed control-flow report and other operations use the index. `flow` rejects paths outside the session workspace.
- Discovery stops at `maxFiles`; the tool reports the truncation in its result and files past the cap stay unindexed until the cap or `excludes` change.
- Indexing assumes a local workspace. `change_effect` runs `git` at the workspace root, so remote (SSH) workspaces are not supported.
- Resolution runs synchronously in the host process. A large first index or a full re-resolve can block the session for seconds; ordinary edits re-resolve only the edited files.
- External package symbols are upserted and never garbage-collected, so that table grows with the number of distinct `package.symbol` pairs in the workspace.
- Cross-file resolution uses same-file, carrier, import-scope, then unique-global matching; ambiguous names produce no edge.
- Import bindings are extracted for TypeScript/JavaScript, Python, Go, Rust, Java, Kotlin, and PHP; heritage edges are extracted for TS/JS, Python, Java, Kotlin, Ruby, PHP, and C++. Ruby `require`, C/C++ `#include`, and Bash/PowerShell `source` are not import-scope bindings.
- Only module-level variables and constants enter the symbol table; locals are skipped because they dominate large repositories without helping navigation.
- Named-package imports become package external edges (resolved versions annotate the symbol as `package@version`); unattributable bare calls are recorded as `<global>`. Edges are filtered by declaration only when the workspace has a recognized manifest (package.json/pyproject/go.mod/Cargo.toml/pom/gradle); without one, all external edges are kept.
- Test/fixture call edges are skipped by default (`indexTestCalls: false`) because they dominate volume; their symbols remain indexed.
- Control flow is a statement-level block/edge outline: it covers ifs, loops, switch/match/when arms, and try/catch, but not expression-level branches (ternary, `&&`, `||`) or switch fallthrough, and it does not include the reference implementation's full taint/def-use data flow. A declaration without a body reports `unavailable` instead of an empty graph.
- Domain/layer classification is a deterministic path heuristic; `get_domain_summary` in the reference used an LLM, this port does not.
- Persisted trees and the call graph make the state database much larger than symbols alone; narrow discovery with `excludes` on very large repositories.

## Development

```sh
npm test            # node --test, single process
node scripts/smoke.mjs
node scripts/codemap-cli.mjs <dir> stats
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for the mechanism analysis, the mapping from o143code, and verification records.
