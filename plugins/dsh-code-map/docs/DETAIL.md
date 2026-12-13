# Code map

本插件把 o143code 的 `code-map` 机制移植到 DeepSeek Harness：用 tree-sitter 解析工作区源码，持久化语法树，建立「文件 → 符号 → 调用边」的增量索引，并提供结构分析工具、项目/领域视图、变更影响、测试骨架，以及一个以目标图驱动的「Code agent」预设。

## 工具

### `code_map`

| 操作 | 返回 |
| --- | --- |
| `getSymbols` | 文件内符号的 JSON（范围 0 基）。 |
| `callees` | 项目内调用者（带 `[kind]` 与分支条件）与外部包调用两段文本。 |
| `trace` | `"source -> target"` 的最短内部调用路径、跳数与边。 |
| `flow` | 文件或目录的 Mermaid 流程图。 |
| `callers` | 入边调用方，支持 `offset`/`limit` 分页。 |
| `metrics` | 行数、参数数、圈复杂度、嵌套深度。 |
| `control_flow` | 语句级控制流报告：if/循环/switch（match/when/case）块、break/continue 目标、try/catch、调用点、返回、抛出、常量条件/解析错误诊断。 |
| `roles` | 角色、职责、交互、入口点。 |
| `flow_domain` | 业务域关键字 → 调用图连通分量的 Mermaid 子流程。 |
| `find` | 名字子串查找符号（可限定文件/carrier）。 |
| `context` | 行所在符号与上下文源码行。 |
| `impact` | 有界深度的调用方/被调用方。 |
| `stats` | 索引计数与最近索引时间。 |
| `summary` | 出度最高符号与核心文件。 |
| `tour` | 入口点阅读路线。 |
| `chunk` | 符号级源码分块。 |
| `neighbors` | 项目内出边。 |
| `nouns` | 文件名词索引。 |
| `files_by_nouns` | 按名词排序文件。 |

查询前会刷新索引。单次调用只使用较短的解析预算（默认 2.5 秒），当前文件优先；剩余在后台继续。

### `project_map`

`map`（项目身份/树/文件/模块/领域/搜索）、`layers`（分层/领域地图与覆盖率）、`domain`（单域详情）、`list_files`（按层/域列文件）、`runbook`（安装/构建/运行/测试/入口，支持 npm/pnpm/yarn/bun、Cargo、Go、pip/poetry/uv、Maven、Gradle）、`testing_guide`、`projects`（嵌套项目）。全部确定性计算。

### `change_effect`

`git status` → 与 `HEAD` 的符号级 diff（added/removed/modified/moved/renamed）→ 调用这些声明的受影响文件。

### `generate_tests`

从与 `code_map operation=control_flow` 相同的控制流报告生成测试骨架：每条分支边、循环进入/跳过、抛出路径各一例，`boundary` 再补比较边界与空/零输入。支持 TypeScript/JavaScript（vitest/jest）、Python（pytest）、Go、Rust；断言需补全并运行。

### `change_effect`

`git status` → 与 `HEAD` 的符号级 diff（added/removed/modified/moved/renamed）→ 调用这些声明的受影响文件。

### `goal_graph`

- `write`：需求、验收标准、角色、交互、文件（含 `create`/`modify`/`delete`）、方法、依赖、有序任务。工具描述内嵌一个完整的最小合法图示例；字段名以示例为准。
- `read`：读取图与依赖顺序。
- `check`：角色载体、交互方法、AC 覆盖、建/删文件有任务、交互数据落到方法输入/输出、依赖无环。
- `plan`：按依赖排序的执行计划；删除排在最后并按反向依赖顺序。
- `graph`：渲染目标图。`format=mermaid|svg|both`（默认 `both`）；`svg` 写出可打开的矢量图并返回路径，`path` 可指定工作区内输出路径。角色 → 载体文件 → 方法 → 交互 + 文件依赖，建/改/删配色。结果同时把图写入 `presentationMeta.graph`，由客户端视图 `client/index.js` 直接内联绘制；`verify` 在卡片上显示 verdict。
- `verify`：对 AST 符号校验，每个检查解析为 ok / not_started（目标符号尚未声明）/ mismatch（代码与图矛盾）。文件须已索引（`delete` 除外）、角色载体须是 class/interface、方法须在其载体下存在、删除目标须已消失、共享交互的角色之间须有调用路径；仅全部 ok 才 verified。

写入被拒绝时不存储任何内容，错误逐条给出 JSON 路径、期望形状与收到的值（例如 `roles[0].carrier must be {"fileId": ..., "symbol": ...}`）；常见字段名误写（`carrier.file`、`interaction`、`task.files`）会被自动归一为规范字段。

## 客户端内联卡片

`client/index.js` 是本 bundle 的浏览器半边（`dsh.client.platform = web`，`exports["./client"]`）：它注册 `tool.call.toolview` 的 `goal_graph` 视图，从工具结果的 `presentationMeta.graph` 读取规范化目标图，用与宿主 `graph-svg.js` 同构的紧凑布局画出四列（角色/文件/方法/交互）、依赖边和建/改/删配色，并用主题变量着色。没有 Mermaid 运行时依赖，也不读取文件路径；结果没有 `presentationMeta` 时回退到文本。

## AST 树与一致性

每个已索引文件保存 gzip 压缩的序列化语法树。审计会从树重推符号并与符号表比对，发现漂移（`tree_symbol_mismatch`）后从树修复符号与调用事实。内容 hash 相同的文件跳过重解析，不同的整棵重解析（不做 tree edit 增量，原因见 ARCHITECTURE §5.11）。`persistTrees: false` 只关闭持久化。领域/分层派生索引写入 `stateDir/derived/<workspace>/`。

## Code agent 预设

标准编码工具集（文件、搜索、shell、计划模式、todo、技能、子代理、压缩、web、present）加一段人设，按原 code agent 的核心闭环工作：

1. **需求澄清**：原话照录为图需求，澄清结论单独成条；写可观测的 `AC-n`。
2. **目标图**：用 `goal_graph write` 写角色/交互/文件载体（含 `create`/`modify`/`delete`）/方法/依赖/任务，`check` 做闭合校验。
3. **独立计划复审 → 批准**：`goal_graph plan` 得依赖排序执行计划（删除最后、反向依赖）；先派子代理复审「需求→方案→图→计划」并中继其结论，再经 `exit_plan_mode` 批准；批准后改图须重新批准。
4. **执行计划**：按计划的依赖偏序，`todo_write` 跟踪，保持一项进行中。
5. **实施**：`code_map` 结构探索（callees/callers/control_flow/metrics/roles）+ read/edit；先读后改、最小改动。
6. **完成**：`goal_graph verify` 全 ok（区分 not_started/mismatch；建/改/删与交互调用路径一并校验）+ 项目测试通过；重大改动交只读子代理复审，verdict 含 severity 与 blocking，代码变更使旧 verdict 作废，阻塞项清零才算完成。
7. **汇报**：`goal_graph graph` 渲染 Mermaid 目标图（角色→文件→方法→交互，建/改/删配色）随验证结果一起给出。

工作空间边界：只在会话工作区内读写/执行，不用路径穿越/符号链接/shell 技巧绕过。

## 配置

`indexBudgetMs`、`queryBudgetMs`、`maxFiles`、`maxFileBytes`、`maxDirectoryDepth`、`stateDir`、`excludes`、`useGitignore`、`indexTestCalls`、`persistTrees`、`watchFs`，见 [README](../README.zh.md#配置)。

## 限制

- 索引 13 种语言：TypeScript/TSX/JavaScript、Python、Go、Rust、Java、Kotlin、C、C++、Ruby、PHP、Bash、PowerShell；其它语言跳过并报告。
- 跨文件解析依赖同文件、carrier、import 作用域与全库唯一名；同名多候选时不连边。动态派发、反射、字符串键访问不解析。
- 只索引模块级变量/常量；函数内局部变量不入符号表。命名包导入建包外部边（`package@version`），无法归属的裸调用记为 `<global>`；仅当工作区有可识别清单时才按声明过滤。
- 支持 `.o143code/domains.json` 覆盖领域/系统目录；`watchFs` 开启时，DSH 的 `fs/observed` 会触发去抖的增量重索引。
- 测试/fixture 默认只索引符号、跳过调用边（`indexTestCalls: false`）。
- 控制流是语句级块/边轮廓：覆盖 if、循环、switch/match/when/case、break/continue 目标与 try/catch；不含表达式级分支（三元/`&&`/`||`）、switch fallthrough 与完整污点/def-use 数据流。无 body 的声明返回 unavailable。领域摘要不调用 LLM。
- 持久化语法树使状态库变大（DSH 仓库约 515MB），可用 `persistTrees: false` 或 `excludes` 收窄。
- 索引直接读文件系统，不经过 DSH 文件服务；只读工作区、只写状态目录。
