---
description: "从 o143code code-map 子系统移植到 DeepSeek Harness 的 tree-sitter 代码地图、目标图、项目地图与 Code agent 预设。"
---

# dsh-code-map

[English](README.md) | 中文

这是一个 DeepSeek Harness 插件包：用 tree-sitter 索引会话工作区并持久化语法树，提供结构分析工具和一个由目标图驱动的「Code agent」预设。它重构自 [o143code](https://github.com/linfeng184509/opencode-1.4.3-x) 的 `code-map` 子系统和 `code` agent，并按 DSH 的工具、预设与沙箱模型重新实现。

## 提供什么

### `code_map`

一个只读工具，底层是每工作区一份 SQLite 索引与持久化语法树：

| 操作 | 结果 |
| --- | --- |
| `getSymbols` | 文件内声明（JSON；范围 0 基）。 |
| `callees` | 符号的项目内/外部调用，带分支条件。 |
| `trace` | 两个符号之间的最短内部调用路径。 |
| `flow` | 文件或目录的 Mermaid 流程图。 |
| `callers` | 入边调用方，支持 offset/limit 分页。 |
| `metrics` | 行数、参数数、圈复杂度、嵌套深度。 |
| `control_flow` | 语句级控制流报告：if/循环/switch（match/when/case）块、break/continue 目标、try/catch、调用点、返回、抛出与诊断。 |
| `roles` | 角色、职责、交互、入口点。 |
| `flow_domain` | 业务域关键字 → 调用图连通分量的 Mermaid 子流程。 |
| `find` | 按名字子串与可选文件/carrier 查找符号。 |
| `context` | 某行所在符号及上下文源码行。 |
| `impact` | 以符号为中心、有界深度的调用方与被调用方。 |
| `stats` | 索引计数与最近索引时间。 |
| `summary` | 出度最高的符号及其声明文件。 |
| `tour` | 从入口点沿调用边生成的有界阅读路线。 |
| `chunk` | 单文件基于符号的源码分块。 |
| `neighbors` | 符号的项目内出边。 |
| `nouns` | 单文件名词索引。 |
| `files_by_nouns` | 按查询名词给文件排序。 |

### `project_map`

项目快照、分层/领域地图、单域详情、文件列表、runbook、测试指南、嵌套项目（`map`、`layers`、`domain`、`list_files`、`runbook`、`testing_guide`、`projects`）。runbook 识别 npm/pnpm/yarn/bun、Cargo、Go、Python（pip/poetry/uv）、Maven、Gradle。全部确定性计算，不调用语言模型。

### `change_effect`

运行 `git status`，对每个变更文件与 `HEAD` 做符号级 diff（added/removed/modified/moved/renamed），并列出索引中调用这些变更声明的文件。

### `generate_tests`

从与 `code_map operation=control_flow` 相同的控制流报告生成测试骨架：每条分支边、循环进入/跳过、抛出路径各一例，`boundary` 再补比较边界与空/零输入。支持 TypeScript/JavaScript（vitest 或 jest）、Python（pytest）、Go、Rust。骨架可编译但默认以 TODO 失败，断言需要补全并运行。

### `goal_graph`

把需求转成可实施的目标图，并用代码校验：

- `write`：需求、验收标准、角色、交互、文件（含建/改/删）、方法、依赖、有序任务。
- `read`：读取已存图与依赖顺序。
- `check`：闭合性（角色有载体、交互有方法、AC 全覆盖、建/删文件有任务、依赖无环）。
- `plan`：按依赖排序的执行计划；删除排在最后并按反向依赖顺序。
- `graph`：渲染目标图。`format=mermaid|svg|both`（默认 `both`）：`mermaid` 返回流程图文本；`svg` 写出可直接打开的 SVG 图并返回路径；`both` 两者都给。`path` 可指定工作区内的输出路径（默认写到 code-map 状态目录）。配色：建=绿、改=琥珀、删=红。**对话内联渲染**：结果同时携带 `presentationMeta.graph`，客户端的 `goal_graph` 卡片会直接画出目标图（无需 Mermaid 运行时、无需打开文件）；`verify` 结果还会在卡片上显示 verified / mismatch / not_started。
- `verify`：索引 + AST 校验，每个检查解析为 ok / not_started（目标符号尚未声明）/ mismatch（代码与图矛盾，如方法在不同载体下）。源码文件须已索引（`delete` 除外），非源码文件按磁盘存在性校验；角色载体可以是 class/interface/function/method，方法须在其载体下存在，删除目标须已从磁盘与索引消失，共享交互的角色之间须有调用路径。`write` 记录每个文件写入时是否已在磁盘上存在，故 `create` 标在已有文件上会判 mismatch。仅全部 ok 才 verified；verified 图 + 通过测试才是完成证据。

**Code agent** 预设在此之上实现原 code agent 的闭环：需求澄清 → 写目标图并 check → 独立计划复审 → 计划模式呈现 → `goal_graph plan` → 按依赖顺序实现图节点 → `goal_graph verify` → 项目测试 → 独立复审 → `goal_graph graph` 可视化汇报。完成证据 = 目标图 verified + 测试通过。

### AST 树

每个已索引文件保存 gzip 压缩的序列化语法树。树是一致性审计的真值源：从树重新推导符号并与符号表比对，发现漂移后可从树修复。内容 hash 相同的文件跳过重解析，不同的整棵重解析（不做 tree edit 增量，原因见 ARCHITECTURE §5.11）；`persistTrees: false` 只关闭持久化。

领域/分层派生索引写在数据库旁（`derived/<workspace>/domain-index.json.gz` 与 `layers.json`）。

## 安装

本插件是仓库内的本地包。可在 **插件 → 添加插件** 中选择该目录，或使用 `plugin_manager`：

```text
action: install_bundle
target: D:\browser_download\dsh\deepseek-harness\plugins\dsh-code-map
```

安装后会启用 Host 行 `code-map`，并新增「Code agent」预设。已有会话保留其插件版本，请新建会话后使用新预设。本地链接包只加载一次：修改插件 JavaScript 后需重启 DSH，Host 才会加载新的模块代。

## 使用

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

渲染结果中的行号从 1 开始；`getSymbols` 返回的 JSON 里 `Symbol.range` 从 0 开始（与 tree-sitter 一致）。外部调用目标带 `package`，项目内目标不带。

预设方面，在会话预设列表中选择「Code agent」即可。

## 配置

| 字段 | 默认值 | 含义 |
| --- | --- | --- |
| `indexBudgetMs` | `15000` | 单次完整索引的时间预算。 |
| `queryBudgetMs` | `2500` | 工具调用前台等待预算，其余后台继续。 |
| `maxFiles` | `8000` | 发现文件数上限。 |
| `maxFileBytes` | `300000` | 超过该大小的文件跳过并报告。 |
| `maxDirectoryDepth` | `16` | 发现深度上限。 |
| `stateDir` | `$DSH_HOME/code-map` | 每工作区数据库、目标图与派生缓存目录。 |
| `excludes` | `[]` | 额外跳过的工作区相对目录（`.gitignore` 仍生效）。 |
| `useGitignore` | `true` | 发现时遵循 `.gitignore`。 |
| `indexTestCalls` | `false` | 是否抽取测试/fixture 目录内的调用边。 |
| `persistTrees` | `true` | 保存 gzip 压缩语法树，用于校验与一致性修复。 |
| `watchFs` | `true` | DSH 通过 `fs/observed` 观察到写入后增量重建索引。 |

## 支持语言

TypeScript、TSX、JavaScript/JSX、Python、Go、Rust、Java、Kotlin、C、C++、Ruby、PHP、Bash、PowerShell。语法包以 wasm 形式随包提供（见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)）；其它语言会被跳过并报告。

## 安全与限制

- 索引直接读取工作区源码，不经过 DSH 文件服务，因此不继承其策略；它只读会话工作区内的文件，只写自己的状态目录。
- `flow`、`flow_domain` 直接解析源码；`generate_tests` 读取索引中的控制流报告，其余操作走索引。`flow` 拒绝会话工作区之外的路径。
- 发现会在 `maxFiles` 处停止；工具结果会报告该截断，超出上限的文件在调整上限或 `excludes` 前不会被索引。
- 索引假定工作区在本地：`change_effect` 在工作区根目录运行 `git`，因此不支持远端（SSH）工作区。
- 解析边在宿主进程内同步执行：大仓库首轮索引或全量重解可能阻塞会话数秒；普通编辑只重解被编辑的文件。
- 外部包符号只 upsert、不做回收，表会随工作区内不同 `package.symbol` 组合增长。
- 跨文件解析顺序为：同文件 → carrier → import 作用域 → 全库唯一；同名多候选时不连边。
- import 表覆盖 TypeScript/JavaScript、Python、Go、Rust、Java、Kotlin、PHP；继承边覆盖 TS/JS、Python、Java、Kotlin、Ruby、PHP、C++。Ruby 的 `require`、C/C++ 的 `#include` 以及 Bash/PowerShell 的 `source` 不进入 import 作用域。
- 只索引模块级变量/常量；函数内局部变量不进入符号表。
- 命名包导入建包外部边（版本以 `package@version` 标注）；无法归属的裸调用记为 `<global>`。仅当工作区有可识别清单（package.json/pyproject/go.mod/Cargo.toml/pom/gradle）时才按声明过滤；无清单时保留全部外部边。
- 测试/fixture 的调用边默认跳过（`indexTestCalls: false`），但保留其符号。
- 控制流是语句级块/边轮廓：覆盖 if、循环、switch/match/when 分支与 try/catch，不包含表达式级分支（三元、`&&`、`||`）与 switch fallthrough，也不包含原实现的完整污点/def-use 数据流。无 body 的声明返回 `unavailable`，而不是伪造空图。
- 领域/分层分类是确定性的路径启发式；原 `get_domain_summary` 会调用 LLM，本移植不调用。
- 持久化语法树与调用图会让状态库明显变大；大仓库可用 `excludes` 收窄范围。

## 开发

```sh
npm test            # node --test，单进程
node scripts/smoke.mjs
node scripts/codemap-cli.mjs <dir> stats
```

机制分析、原项目映射与验证记录见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。
