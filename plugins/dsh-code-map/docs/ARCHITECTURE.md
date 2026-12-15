# Code map：机制分析与 DSH 重构设计

本文记录 `D:\browser_download\o143code` 中 `code-map` 子系统与 `code` agent 的机制分析，以及在本工作区把它重构为 DSH 插件的设计、映射、取舍与验证结果。

## 1. 结论

原项目是一个「SQLite + tree-sitter 的代码图缓存 + 薄工具层」系统：约 2 万行实现、15 个模型工具、20 个服务方法。它真正不可替换的部分只有五件事：

1. **位置无关的稳定符号 ID**（由文件、种类、名字、父符号、签名决定）；
2. **符号表 + 有向边表**的数据模型，边带 `kind`、`scope`、`condition`；
3. **两阶段解析**：先落符号，再按「同文件 → carrier → import 作用域 → 全库唯一」解析跨文件边，多候选不猜；
4. **三层失效指纹**（源码 hash、解析器指纹、schema 版本）与可重建的缓存语义；
5. **结构优先的 agent 纪律**：先看符号/调用图，再读文件。

本重构保留这五点，把交付形态改为 DSH 插件包：一个 Host 插件注册 5 个模型工具，一个 bundle patch 声明「Code agent」预设。`code_map` 提供 19 个操作，索引改为 Node 内置 `node:sqlite`、可增量重建、单次查询有预算并在后台续建。派生分析（指标、角色、控制流、领域/分层、runbook、测试生成）与变更影响、目标图均由独立工具提供。

## 2. 原项目机制解剖

### 2.1 数据模型

- `Symbol`：`id`（`sym_<md5:16>`，带 `#n` 冲突后缀）、`name`、`kind`（module/function/method/field/class/interface/variable/constant）、`file`、`range`（0 基行列）、`detail`（签名/修饰符）、`parent`、`package`（外部符号）。
- `CallEdge`：`id`（`source>target#kind:line`，按调用点区分）、`sourceId`、`targetId`、`kind`（calls/extends/implements/instantiates/decorates/type_of/overrides 等）、`line`（1 基）、`scopeId`、`condition`（包围分支文本）。
- `TreeNode`：原项目把 web-tree-sitter 的 `Node` 抽象成可序列化接口，树以 gzip JSON 存库，用于一致性重推与节点级 diff。

### 2.2 索引流水线

1. **发现**：按扩展名 glob 扫描，遵循 `.gitignore` 与 watch scope；排除生成数据文件（≥20KB、带生成标记、平均行长 >1KB 或单行 >50KB）。
2. **准备**（并发 4）：`stat` → 读文件 → md5 内容 hash → `parseCached`（LRU 树缓存 + `tree.edit` 增量解析）→ 抽符号 → 序列化树 → 计算解析器指纹。
3. **落库**（每 50 文件一个事务）：比较 `tree_hash` 与 `parser_fingerprint`；未变化只更新 stat，否则 upsert 文件、替换符号（id 差分写入）。
4. **跨文件边重算**（四阶段）：先抽符号并采集「被删 id」，再写符号，再用 import 作用域解析器重算边，最后定向修复引用了被删 id 的调用方文件。
5. **派生索引**：分层（`layers.json`）、领域（`domain-index.json.gz`），按仓库修订哈希失效。
6. **查询门控**：`ensureIndexed`（单文件）或 `ensureWorkspaceFresh`（全库增量 + 派生刷新）。

### 2.3 解析与名称解析

- **符号 ID**：`md5(fileId|kind|name|parentId|signature)[:16]`；同文件重复声明按遍历顺序加 `#2`、`#3`。正文编辑不改 ID，因此调用边不必全量重算。
- **调用点**：递归 AST，取 `function`/`name` 字段或成员表达式的属性名；`this`/`super` 收窄到当前类；具名载体 `A.foo` 收窄到 A 的成员。
- **跨文件**：`resolveTargets` 合并同文件与 import 限定候选。import 源解析为已索引文件（相对路径、扩展名补全、`index` 补全、tsconfig `paths`）。全局兜底只在**恰好一个**候选时连边，多个候选记录歧义、不连边。
- **外部边**：解析失败时，用调用对象首段查 import 表得到包名，否则记为 `<global>`；只对声明过的包建 lib 符号。
- **条件标签**：从调用节点向上收集 `if/for/while/switch/ternary` 头文本，`else` 分支记为 `else !(cond)`。

### 2.4 增量与一致性

- 文件监视事件 → 全量或增量；`mtime+size` 快路、内容 hash 慢路、解析器指纹失效重建。
- 空扫描保护：发现 0 文件且库内非空时不删除任何东西。
- 一致性审计：磁盘缺失、孤儿符号、悬空边、未用库、树与符号不一致；先修复再复检，残差写入报告。
- 解析必须在写事务之外完成，避免 SQLite 忙等冻结事件循环。

### 2.5 查询与工具层

- 服务 20 个方法，只有 10 个被工具消费。
- `code` 工具四个操作：`getSymbols`（JSON）、`callees`（内部/外部分段 + 条件）、`trace`（多源 BFS，默认深度 10，目标候选上限 50 并给截断提示）、`flow`（SCM 查询 + 控制流抽取 → Mermaid，条件菱形、函数子图、调用边）。
- 其余 14 个工具：调用方、指标、角色、控制流、变更影响、领域流程、项目快照、分层/领域摘要、runbook、测试指南、项目发现、文件列表、测试生成、LSP。

### 2.6 code agent

- agent = prompt + 权限规则集 + 模型参数；工具可见性由「权限允许 ∩ 工具 scope ∩ 注册表存在」决定，不存在静态工具白名单。
- `code` 的 prompt 定义七阶段流程：需求澄清 → 方案规划 → 执行计划 → 审核 → 实施 → 复审 → 归档；明确要求「codemap 优先于文本搜索」，仅当索引缺失/过期、动态派发、纯文本匹配时回退 grep/read。
- 只读/读写模式由会话决定；审查交给独立的 reviewer 子代理。

## 3. DSH 重构设计

### 3.1 交付形态

```
plugins/dsh-code-map/
  package.json          # bundle 清单，dsh.bundle.patch
  cordis.patch.yml      # Host 行 code-map + 预设行 preset-code
  index.js              # Host 插件入口（function plugin：name/inject/apply）
  src/
    languages.js        # 语言注册表：扩展名、wasm、节点类型集合
    treesitter.js       # vendored web-tree-sitter 运行时与 grammar 加载
    tree-serial.js      # 语法树序列化/反序列化（gzip），提供 TreeNode 门面
    extract.js          # AST → 符号 / 原始调用点 / import / 继承
    ast-analysis.js     # 声明定位、指标/角色事实的薄封装
    control-flow.js     # 语言无关的控制流遍历（块/边/调用/诊断）
    control-flow-spec.js# 各语法的节点角色描述（控制流扩展点）
    nouns.js            # 标识符/注释/字符串 → 名词索引
    resolver.js         # 跨文件边解析
    package-resolver.js # 声明包与版本解析（npm/python/go/cargo/maven/gradle）
    node-diff.js        # 符号级 AST diff
    store.js            # node:sqlite schema、差分写入、查询
    service.js          # WorkspaceCodeMap：发现、增量、预算、后台、查询、审计
    domains.js          # 分层/领域聚类
    project-info.js     # 项目发现、runbook、测试指南、项目快照
    goal-graph.js       # 目标图：校验、闭合检查、AST 校验、存储
    flow.js             # Mermaid 流程图
    ignore.js           # .gitignore 子集
    tool.js             # code_map 工具（19 个操作）
    project-tool.js     # project_map 工具（7 个视图）
    change-tool.js      # change_effect 工具（git + 调用方）
    testgen-tool.js     # generate_tests 工具（控制流报告 → 测试骨架）
    graph-tool.js       # goal_graph 工具
  vendor/               # web-tree-sitter + 14 个 grammar wasm
  locale/en.json, zh.json
  docs/DETAIL.md, ARCHITECTURE.md
  icon.svg
  test/                 # node --test
  scripts/              # smoke + CLI
```

选择独立 bundle 而不是 monorepo 包：安装即用、不进入仓库构建链、依赖全为内置模块或随包资产（无 `pnpm install` 需要）。

### 3.2 数据模型

沿用 `Symbol`/`CallEdge` 语义，但简化存储：外部符号放在同一张 `symbols` 表，`package` 非空即外部；`file` 对外部符号为 NULL。`calls` 表保存已解析边；`raw_calls`、`imports`、`heritage` 保存解析输入，便于任何一次增量后重算。

```sql
files(path PK, hash, language, mtime_ms, size, parse_ok, error, indexed_at)
symbols(id PK, file, name, kind, start_line, start_col, end_line, end_col, detail, parent_id, package)
raw_calls(id, file, source_id, name, carrier, line, condition)
imports(file, local, source)
heritage(file, source_id, name, kind, line)
trees(file PK, format, data BLOB)          -- gzip 序列化语法树
nouns(file, noun, count)                   -- 名词倒排
calls(id PK, file, source_id, target_id, kind, line, condition)
meta(key, value)
```

与原文的差异：

- 恢复语法树持久化（原文同样存树）：树为一致性审计的真值源，可从树重推符号并修复符号表；`persistTrees: false` 可关闭。
- 不建 lib 表；外部符号直接带 `package`。
- 不做 `tree_hash` 三层指纹；用 `mtime+size` 快路 + 内容 hash 慢路 + schema 版本。语法包变化时用 `schema_version` 或删除状态目录重建。

### 3.3 索引流水线

1. `discoverFiles()`：递归读取目录，应用内置忽略目录、`.gitignore` 栈、`excludes`、深度与文件数上限；排序保证确定性。
2. `runIndex({budgetMs, focusFiles})`：可把请求文件提到队首；对每个文件先 `stat` 快路，变化才读内容并比较 hash；跳过生成数据与超大文件；内容 hash 相同只更新 stat，不同则整棵解析（不做 tree edit 增量，原因见第 4 节 tree-cache 行）；解析后抽取事实、序列化并 gzip 压缩语法树；结果每 50 个文件一个事务写入。
3. 删除：发现集合之外的旧文件删除；发现 0 文件且库内非空时保护现有索引；发现数触达 `maxFiles` 时置 `discoveryTruncated`，由工具结果报告，不静默截断。
4. 落库与解析边：同一事务内按符号 id 差分写入（只删除消失的符号、其余原地 upsert），避免 `calls` 的 `ON DELETE CASCADE` 清掉其他文件指向该文件的入边；外部符号同样 upsert。解析边时，符号集合未变的文件只重算自身出边（`replaceCallsForFiles`），出现新增/删除符号、删除文件或强制刷新时全量重算，因为跨文件解析结果可能变化。
5. 预算与后台：工具调用传 `queryBudgetMs`（默认 2.5s）并要求当前文件优先；返回 `truncated` 后由插件调度后台切片（3s/片，`unref` 定时器）直到完成。
6. 并发去重：同一工作区共享一个 `ensureIndexed` in-flight promise。

### 3.4 抽取

`extract.js` 用语言注册表提供的节点类型集合做一次通用遍历：

- 容器：class/interface 符号 + 成员方法、字段、继承名。
- 函数/方法：符号、父容器、签名 detail（修饰符 + 参数 + 返回类型；非 TS 语言回退到参数文本）。
- 变量/常量：只取模块级声明；函数体内部局部变量跳过，函数值声明（`const f = () => {}`）由函数符号承担，避免重复与噪声。
- 调用：语言级 `callTypes`（TS/JS `call_expression`、Python `call`、Go/Rust `call_expression`、Java `method_invocation`/`object_creation_expression`）；callee 支持 identifier、member/attribute/selector/field 表达式与 `this`/`self`/`super`。测试/fixture 树默认只抽符号、不抽调用边（`indexTestCalls: false`），避免 `expect`/`toBe` 类调用淹没图与磁盘。
- 条件：从调用节点向上收集分支头文本，`else` 记否定。
- import：TS/JS、Python、Go、Rust、Java 各一套提取器。
- 继承：TS `class_heritage`、Python `superclasses`、Java `superclass`/`interfaces`。

单文件上限 5000 符号、20000 调用点；超出截断，避免生成文件拖垮进程。

### 3.5 名称解析

`resolver.js` 的优先顺序与原文一致：

1. 同文件精确名（大小写不敏感）；无精确命中时调用方可用子串查询（工具层 `findSymbols`）。
2. carrier 收窄：`this`/`super` → 源符号的父类；具名 carrier → 同名 class/interface 的成员（同文件或经 import 到达的文件）。
3. import 作用域：本地名匹配 import 绑定，解析源为已索引文件（相对路径、`@/` 别名、Python 相对导入、扩展名/index 补全），在目标文件内找精确名。
4. 全库兜底：排除同文件后恰好一个候选才连边；多个候选记录歧义并放弃。
5. 仍无结果且不是 `this`/`super`：只有调用对象首段能映射到**非本地包导入**时才建外部符号；裸调用与本地调用的未解析结果直接丢弃，不再归入 `<global>`（原项目会记 `<global>`，在 `map.get()` 这类普通方法调用上产生误导性外部条目）。

边 id 为 `source>target#kind:line`，同一对符号在不同行、不同分支或不同 kind 的边各自保留；同一调用点重复抽取时原位覆盖。

### 3.6 查询

- `getSymbols(file)`：按声明顺序返回符号。
- `callees(name, file, carrier, edgeKinds)`：精确名 → 子串回退 → carrier 过滤；0 个为 not_found，多个为 ambiguous；唯一时读取出边，分内部/外部，`edgeKinds` 只过滤内部。
- `trace(source, target, file, carrier, maxDepth=10, edgeKinds)`：多源 BFS，只走内部边，目标名全库查询上限 50，超出给 `truncatedTargets` 提示。
- `callers(name, file, carrier, {offset, limit})`：反向边 + 分页，返回 total 与继续提示。
- `metrics(file)`：从持久化树逐函数计算行数、参数数、圈复杂度（1 + 分支 + `&&`/`||`）、嵌套深度。
- `controlFlow(name, file, carrier)`：从持久化树构建 entry/exit；if/循环/switch（match/when/case）分支块与边；`break`/`continue` 解析到最近的循环 join/header，`return`/`throw` 到 exit；try/catch 的 handler 分支；调用点（去重，含条件与参数数）、返回/抛出、常量条件/解析错误/不可达/无 body 诊断。遍历器不认识语言 id，只消费 `control-flow-spec.js` 的节点角色描述；新增语言只需加一份描述数据。
- `roles({file, depth})`：角色（class/interface/function/method）、职责（publicApi/entry/副作用/决策/返回/抛出）、成员数、交互边、入口点；旁路文件在 skipped 中报告。
- `flow(path, {format, direction})` 与 `flowDomain(keyword, {direction})`：直接解析源码的 Mermaid；域模式按调用图连通分量生成多个子流程。
- `neighbors(name, file, carrier)`：项目内出边；`nouns(file)` / `findFilesByNouns(nouns)`：名词倒排；`chunk(file)`：符号级源码分块；`tour`/`summary`/`stats`/`context`/`find`/`impact` 对应原服务同名视图。
- `auditConsistency({file?, repair?})`：磁盘缺失、孤儿符号、悬空边，以及**从持久化树重推符号并比对符号表**（tree_symbol_mismatch）；修复时从树重建符号与调用事实并重解析边。
- 领域/分层派生索引：内存缓存按索引计数失效；同时把 `domain-index.json.gz` 与 `layers.json`（schemaVersion 2、scanHash）原子写入 `stateDir/derived/<workspace>/`，供检查与调试。

### 3.7 工具与预设

为控制 schema 成本，15 个原工具收敛为 5 个模型工具：

- `code_map`（19 操作）：`getSymbols`、`callees`、`trace`、`flow`、`callers`、`metrics`、`control_flow`、`roles`、`flow_domain`、`find`、`context`、`impact`、`stats`、`summary`、`tour`、`chunk`、`neighbors`、`nouns`、`files_by_nouns`。
- `project_map`（7 视图）：`map`、`layers`、`domain`、`list_files`、`runbook`、`testing_guide`、`projects`。
- `change_effect`：`git status` + 受影响调用方。
- `generate_tests`：从控制流报告生成测试骨架（分支边、循环进入/跳过、抛出路径、边界比较）。
- `goal_graph`：`write`、`read`、`check`、`plan`、`graph`、`verify`；另有浏览器半边 `client/index.js` 把 `goal_graph` 结果内联画成目标图。

工具注册在 Host 作用域，所有预设可见；工具描述本身承担使用时机说明，不额外注册系统提示段（DSH 不建议为新工具加 guidance）。

预设「Code agent」：persona + 指令文件 + 时间 + shell/文件/搜索/jobs/todo/ask-user + skill + goal + plan-mode + compaction + subagent/workflow + web + present。persona 保留原 `code.txt` 的「需求澄清 → 方案规划 → 执行计划 → 审核 → 实施」骨架，并做 DSH 化映射：

- 需求澄清 → 用户确认 + 可观测 `AC-n`；
- 方案规划 → 用 `goal_graph write` 写目标图：角色/职责、交互、交互数据结构、文件载体、方法、输入输出、文件依赖、有序任务；`goal_graph check` 做闭合校验；
- 执行计划 → 按文件依赖偏序，用 `todo_write` 跟踪；
- 审核 → 三方对齐检查 + `subagent` 独立复审（替代具名 `plan_reviewer`/`code_task_reviewer`）；
- 实施 → `code_map` 结构探索（callees/callers/control_flow/metrics/roles）+ read/edit；
- 完成 → `goal_graph verify` 对 AST 符号校验目标图 + `project_map runbook/testing_guide` 给出的项目测试命令。

## 4. 原文件 → 新模块映射

| 原文件（`packages/o143code/src/code-map/`） | 新位置 | 状态 |
| --- | --- | --- |
| `types.ts` | `src/store.js`、`src/extract.js`（JSDoc 类型） | 语义保留，存储简化 |
| `parser.ts` | `src/treesitter.js`、`src/languages.js` | 移植初始化与 grammar 加载；去掉树缓存与增量 edit |
| `tree-cache.ts` | — | 未移植：web-tree-sitter 0.26.9 的 `tree.edit` 增量解析在「大段替换 + 编辑点之前存在非 ASCII 文本」时会产生节点位置漂移（偏移量字节恒等校验仍通过），实测复现；移植版改为内容 hash 相同即跳过、不同则整棵重解析（约 1ms/文件），以正确性换少量性能 |
| `tree-serial.ts` | `src/tree-serial.js` | 移植序列化/反序列化；gzip 存储、TreeNode 门面 |
| `mapper.ts` | `src/extract.js` | 符号/调用/import/继承抽取；多语言 callee 扩展 |
| `cfg.ts`、`call-graph.ts`、`data-flow.ts` | `src/control-flow.js` + `src/control-flow-spec.js` | 语言无关的块/边轮廓、调用点、指标与诊断；污点/def-use 仅保留接口位 |
| `cross-file.ts` | `src/resolver.js` | 名称解析与外部符号；四阶段重算简化为增量/全量两挡 |
| `cache.ts`、`db-store.ts` | `src/store.js` | node:sqlite；表结构与差分写入简化 |
| `scan.ts` | `src/service.js` | 发现/增量/预算/focus；去掉 watcher 与后台重索引队列 |
| `sync.ts`、`lazy-index.ts`、`watcher-bridge.ts` | `src/service.js` | 统一为 `ensureIndexed` + 后台切片 |
| `consistency.ts` | `src/service.js` + `src/tool.js` | 磁盘缺失/孤儿符号/悬空边 + 从持久化树重推符号并修复 |
| `flowchart.ts`、`ast-flow.ts`、`scm/*` | `src/flow.js` + `src/ast-analysis.js` | AST 遍历生成 Mermaid；控制流/指标/诊断移植 |
| `roles.ts`、`derive-facts.ts` | `src/service.js` + `src/ast-analysis.js` | 角色、职责、交互、入口点；导出检测改用源码行 |
| `layer.ts`、`domain-index.ts` | `src/domains.js` | 路径启发式分层/领域、依赖、入口、子模块、覆盖率 |
| `project-info/*`、`package-resolver/*`（版本校验部分除外） | `src/project-info.js` | 项目发现、runbook、测试指南、项目快照 |
| `assess-edit.ts`、`node-diff.ts` | `src/change-tool.js` + `src/node-diff.js` | 变更文件符号级 diff + 调用方影响；不做任意子树 diff |
| `noun-extract.ts` | `src/nouns.js` | 标识符/注释/字符串名词索引 + `nouns`/`files_by_nouns` |
| `package-resolver/*` | `src/package-resolver.js` | npm/Python/Go/Cargo/Maven/Gradle 声明与版本解析 |
| `generate-tests`（tool/） | `src/testgen-tool.js` | 从 `control_flow` 报告生成测试骨架 |
| `tool.ts`（`code`） | `src/tool.js`（`code_map`） | 四操作 + callers/metrics/control_flow/roles/flow_domain |
| `plugins/tools/tool-code-map.ts`（15 工具） | `src/*-tool.js` | 收敛为 5 个工具，覆盖 15 项能力 |
| `agent/prompt/code.txt`、`spec_write`/`plan_write`/`plan_verify` | `cordis.patch.yml`、`src/goal-graph.js` | 目标图取代 spec/plan graph；`goal_graph verify` 取代 `plan_verify`；人设直接写在 bundle patch 的 persona 里 |
| `agent/agent.ts`（`code` 定义、权限） | `cordis.patch.yml` 预设 | DSH 用预设组合与沙箱/审批表达权限 |

## 5. 有意的差异

1. **工具分组**：15 项能力收敛为 5 个模型工具（`code_map`、`project_map`、`change_effect`、`generate_tests`、`goal_graph`），能力不缺失，只合并 schema 以控制上下文成本。
2. **目标图取代 spec/plan graph**：原文用 `spec_write`/`plan_write`/`plan_check`/`plan_verify` 管理图；这里用 `goal_graph` 一份 JSON 图，操作 `write`/`read`/`check`/`plan`/`graph`/`verify`。图把需求落成目标态：角色→载体（class/interface/function/method）、交互→方法（连同输入/输出承载交互数据结构）、文件→`create`/`modify`/`delete` + 依赖、任务→文件/方法/AC。`plan` 按依赖排序（删除最后、反向依赖）；`graph` 渲染目标图（Mermaid 文本，或由 `graph-svg.js` 生成不依赖浏览器的 SVG 文件；角色→文件→方法→交互 + 依赖，建/改/删配色）；`verify` 对 AST 符号与索引校验文件已建/已改/已删、载体 kind、方法归属、交互调用路径；非源码文件按磁盘存在性校验，删除目标须同时从磁盘与索引消失。`write` 同时记录每个文件当时是否已在磁盘上存在（`baseline.files`），因此 `verify` 能识别「标成 create 但本来就有」这类错误。差异是图结构更聚焦，没有原图的 C1–C10 闭包体系。工具描述内嵌完整最小示例；写入失败逐条报 JSON 路径与期望形状，并归一常见字段名误写（真实会话中模型曾连续 7 次猜错 carrier/implements/fileIds 字段）。
3. **增量重算**：符号按 id 差分写入，内容变化（符号集合不变）只重算该文件的出边，入边因符号未被删除而保留；新增/删除符号或删除文件时全量重算。比原文四阶段定向修复简单，且在符号集合变化时没有旧边残留。
4. **预算与后台**：原文按全库/单文件门控；这里增加前台查询预算、focus 优先与后台切片，换取大仓库下的可用性；`fs/observed` 驱动去抖增量重索引。预算只覆盖解析循环，跨文件解析仍同步执行（见 §8）。
5. **控制流**：语言无关的 AST 语句级遍历 + 每语法的节点角色描述；覆盖 if/循环/switch 系列/break/continue/try-catch、调用点去重、返回/抛出、常量条件/解析错误/不可达/无 body 诊断与指标；未移植污点与 def-use 数据流。
6. **flow/flow_domain**：原文 SCM 查询 + 控制流派生；这里直接 AST 遍历，输出 subgraph + 分支/循环/调用/终止节点，域模式按调用图连通分量分组。没有原文的副作用/警告节点。
7. **外部包**：命名包导入建包外部边，版本以 `package@version` 标注；无法归属的裸调用恢复原版的 `<global>` 归因。仅当工作区存在可识别清单（package.json/pyproject/go.mod/Cargo.toml/pom/gradle）时才按 `declared()` 过滤；无清单时保留全部外部边（与原版「无 resolver 即保留」一致）。
8. **符号范围**：只索引模块级变量/常量，函数内局部变量跳过；函数值声明只保留函数符号。原文索引全部局部变量，在大型仓库中产生大量噪声。
9. **测试调用边**：测试/fixture 路径默认跳过调用边提取（`indexTestCalls: false`），保留其符号；需要测试调用图时把该配置设为 `true`。
10. **领域摘要**：原文 `get_domain_summary` 可调用 LLM 生成自然语言摘要；本移植只给确定性的文件/符号/入口/依赖/子模块事实。
11. **AST 树**：持久化、树-符号一致性修复、符号级 diff 均已具备。不做 tree edit 增量解析：web-tree-sitter 0.26.9 在「大段替换 + 编辑点前置非 ASCII」时节点位置漂移（偏移量字节恒等校验仍通过，原版同一 `computeEdit` 亦复现），故改为内容 hash 相同即跳过、不同则整棵重解析。解析器指纹（grammar wasm + 树格式）已加入：变化时丢表重建。`calls` 表带 `ON DELETE CASCADE` 外键，删符号自动清边。
12. **语言覆盖**：13 种语言（TS/TSX/JS、Python、Go、Rust、Java、Kotlin、C、C++、Ruby、PHP、Bash、PowerShell），与原文 `LANGUAGE_EXTENSIONS` 对齐；多语言 callee/carrier 提取是通用启发式。
13. **agent**：原文用权限规则集动态过滤工具；DSH 预设按「挂哪些工具插件」表达，人设与工具集在预设中固定。

## 6. 未移植能力与扩展点

1. **污点/def-use 数据流**：`ast-analysis.js` 已提供 CFG 轮廓；可在此基础上做 may/must 数据流。
2. **任意子树级 AST diff**：当前 `node-diff.js` 做符号级对齐（added/removed/modified/moved/renamed）；原文还能对任意子树做节点级 diff。
3. **tree edit 增量解析**：因 web-tree-sitter 0.26.9 位置漂移而放弃；若上游修复，可重新引入 `computeEdit` + 增量 parse 并加位置校验回退。
4. **retrieval/rank/summary 的检索排序**：原文 `retrieval.ts`/`rank.ts` 是服务内部（无工具消费者）；`summary`/`tour` 已提供，检索打分未移植。
5. **LSP 工具**：原文实验性 `lsp` 工具未移植；DSH 有独立 `lsp` 工具。
6. **C1–C10 图闭包**：目标图目前检查角色载体、交互方法、AC 覆盖、依赖无环；可扩展更细的图规则。
7. **SCM 流程节点**：原文 flowchart 有副作用/警告节点与 SCM 配置驱动的形状；当前 AST 流程只有分支/循环/调用/终止。

## 7. 验证记录

在 Windows、Node v26.4.0 下：

- `node --test --test-isolation=none "test/*.test.mjs"`：**71 项全部通过**（抽取、13 种语言解析、ignore、索引、增量、删除、歧义、trace、审计修复、树序列化/树-符号修复、派生缓存落盘、目标图三态校验、变更类型与执行计划、Mermaid 与 SVG 可视化、客户端内联视图、tsconfig 路径别名、项目/分层/领域、runbook、测试生成、包解析、符号 diff、fs 观察增量、flow、工具渲染、插件装配、配置错误）。
- `node scripts/smoke.mjs`：多语言夹具，符号、跨文件 callee、条件、trace、callers、metrics、control_flow、roles、持久化树、project map、flow 全部通过。
- `node scripts/codemap-cli.mjs` 在真实包（`packages/lsp`，57 个文件）上：索引、metrics、control_flow、roles、project map、flow_domain、树一致性审计全部通过；外部包归因（`<global>`、`@deepseek-ai/schemastery`、`node:buffer`）与接口成员（types.ts 18 个 method/field）正常；二次索引 `parsed=0, unchanged=57`（增量与 `pending_resolution` 收口正确）。
- 安装后由新会话中的子代理实际调用：`code_map metrics`、`control_flow`、`nouns`、`files_by_nouns`、`neighbors`、`project_map layers`、`change_effect`、`goal_graph write/check/verify` 全部通过；`goal_graph` 的浏览器半边在运行中的 Web 客户端注册为 `code-map-goal-graph`，占用 `tool.call.toolview` 的 `goal_graph` 键（`Slots.listSubTree` 实测 active），结果事件携带 `presentationMeta.graph`。

## 7.1 偏差审计轮（三份子审计 + 修复）

对本移植与原版做了三份只读偏差审计（索引管线、查询/工具、code agent），逐项核对行为差异。已修复的正确性问题：

- **解析失败不再清空索引**：解析/编辑异常时保留该文件旧行并记错误（原版语义），而非写空行；grammar 加载失败不再永久缓存（清除后重试）。
- **崩溃自愈**：`pending_resolution` 元数据确保「写符号后、解析边前」崩溃的下一轮强制全量重解析；解析器指纹变化丢表重建。
- **审计修复事务**：`removeFileRows` 无事务内部版避免嵌套事务回滚；`repaired` 仅在 COMMIT 成功后置位。
- **外键完整性**：`calls` 表 `ON DELETE CASCADE`；外部符号先于边插入。
- **调用图质量**：继承边对全部解析候选出边；类内裸调用优先同类成员；`new X()` 标记为 `instantiates`；接口成员（`method_signature`/`property_signature`）入库；tsconfig `paths` 别名解析；外部边恢复 `<global>` 并按清单存在性过滤。
- **callers**：按来源符号去重；`carrier` 无 `file` 时返回 `usage_error`；三态分页 note；静态图提示。
- **roles**：`depth` 实现逐层 BFS；作用域必须 file/files/domain（目录前缀展开）；入口点判据对齐（exported ∪ 顶层无调用者）。
- **change_effect**：changeType 六类优先级（deleted_ref>symbol_removed>symbol_renamed>symbol_added>import_ref>caller）；被删文件自身入列；符号 diff 基于原文文本；追加一致性审计。
- **metrics/control_flow**：`switch_case` 粒度计入圈复杂度；调用点补 `args`；Go/Rust 参数类型补全；decisions 仅计 if/switch/ternary。
- **其他**：DB 文件名改 128 位摘要；`vendor/bin/obj/logs/tmp` 等加入忽略集；`maxFiles` 截断显式报告；包解析器每次重解析重建（清单编辑即生效）。

**审计中推翻的误报**：索引管线审计称「存储树 `node.text` 用字节偏移切 JS 字符串」是 P0 bug。实测 `Node.startIndex/endIndex` 是**字符偏移**（`// → ×\nfunction greet` 中 `greet` 的 startIndex=16=字符位，而非 19=字节位），字符串切片本就正确；按该建议改成 Buffer 字节切片反而引入错误（`greet`→`on gr`），已回滚。此为审计误报，非代码缺陷。

**未采纳的审计建议**：跨进程写锁（DSH 单 profile 单实例，SQLite WAL + `busy_timeout` 已够，文件锁收益低复杂度高）；`tree edit` 增量解析（见 §5.11，上游漂移未修复）；nouns 分词/停用词全量表对齐（收益低，现有切词满足 `files_by_nouns`）。

## 7.2 正确性修复轮（调用图与可见性）

复核调用图在增量路径上的行为后修复：

- **增量丢边（P0）**：原实现 `DELETE FROM symbols WHERE file = ?` 再重插，`calls` 的外键级联会删掉其他文件指向该文件的入边，而截断的增量 pass 只重建被重解析文件的出边，边永久丢失且后续 pass 不再触发解析。现改为按 id 差分写入：只删除真正消失的符号，其余 `ON CONFLICT(id) DO UPDATE` 原地更新；外部符号同样 upsert。符号集合不变时只重算该文件出边，新增/删除符号、删除文件或强制刷新时全量重算。回归测试见 `test/incremental-edges.test.mjs`（入边保留、外部边保留、新增符号触发全量重解）。
- **静默截断（P0）**：`maxFiles` 触达时 `discoveryTruncated` 进入 `ensureIndexed()` 返回值、`stats()` 与每个工具结果的 Index note；`metrics`/`control_flow` 对未索引文件报 `not indexed` 而非「no stored tree」。
- **配置失效（P1）**：`queryBudgetMs` 加入配置校验并真正透传；`stateDir` 现在校验绝对路径（此前只校验非空字符串）。
- **模型可见文案（P1）**：修正 `operation`/`file_path`/`symbol_name`/`roles` 的陈旧描述；`flow` 增加工作区包含校验，与 README 的边界声明一致。
- **死代码（P2）**：删除未使用的 `src/prompts.js`，人设只保留在 `cordis.patch.yml` 一处。
- **测试生成（P2）**：`generate_tests` 不再自行遍历分支，改为消费 `control_flow` 的块/边报告：每条分支边与循环进入/跳过各一例，抛出点各一例，`boundary` 追加比较边界与空/零输入；报告同时新增 `parameters`，供骨架与 `control_flow` 文本输出使用。回归测试见 `test/testgen.test.mjs`（含生成代码的语法树校验）。
- **控制流（P0）**：`findDeclaration` 改为“起点一致的最深非叶节点”，首声明不再命中根节点（metrics/roles/testgen 同步受益）；控制流遍历器改为语言无关，节点角色全部由 `control-flow-spec.js` 描述（if/循环/switch 系列/terminator/try/arm 容器/else 等），新增语言只加一份描述；switch/match/when/case 臂与其内部 return/throw 进入图；`break`/`continue` 连到最近循环的 join/header；调用点单遍收集并去重；无 body 声明返回 `unavailable`；文本输出标注截断；指标按分支结果计数（switch 臂只计一次）。回归测试见 `test/control-flow.test.mjs`（12 种语言夹具、首声明、break/continue、调用去重、try/catch、截断、子串匹配、switch 测试生成）。

## 8. 风险与后续

- **索引规模**：持久化语法树使状态库显著变大（DSH 仓库约 515MB）；可用 `persistTrees: false`、`excludes`、`maxFiles` 控制。下一步可加按目录/包分区索引与 brotli 压缩。
- **解析准确性**：多语言 callee 提取是通用启发式；Java/Kotlin 等语言的复杂表达式可能漏边。建议以真实仓库的查询结果做回归夹具。
- **沙箱**：插件直接读文件系统，不经过 DSH 沙箱策略；只读工作区、只写状态目录，但应在文档与权限评估中明确。
- **解析边同步执行**：`node:sqlite` 的 `DatabaseSync` 让跨文件解析占用主事件循环，预算无法中断它；大仓库首轮索引或全量重解会让会话停顿数秒。彻底解决需 worker thread 或异步 SQLite。
- **安装验证**：插件包已在本仓库通过单元与 CLI 验证；在具体 profile 中的安装、工具可见性与预设可用性需在安装后用 `cordis_inspect_query`（Tool/Config）复核。
