# dsh-tree-sitter

一个独立的 DeepSeek Harness 插件：用 tree-sitter 的 CST、Query、Injection、错误恢复和语法包能力，把「了解现有项目 → 制定方案 → 监控执行 → 验证需求与实现」做成可追踪的开发闭环。

它不依赖其它代码索引插件，自带 web-tree-sitter 运行时、语法 wasm、查询引擎和轻量项目画像。

## 提供的工具

### `tree_sitter`（只读）

| 操作 | 作用 |
| --- | --- |
| `languages` | 可用语言与能力 |
| `patterns` | 内置及工作区查询模式 |
| `project` | 项目画像：语言分布、组件、端点、BPMN、文档、符号、导入、语法错误 |
| `outline` | 单文件结构大纲，包含注入语言 |
| `node` | 指定 1 基行列的节点、祖先和子节点 |
| `search` | 用 pattern 或 SCM 查询搜索文件/目录 |
| `context` | 给定位置的预算内结构上下文 |
| `impact` | 给定文件/符号的导入方与标识符候选 |
| `check` | 语法诊断 + 规则诊断；可用 `text` 校验未写入内容 |
| `cache` | 查看、刷新或清空持久化 AST 分析缓存（`cache_action=status|refresh|clear`） |

### `tree_sitter_dev`（方案、监控、验证）

| 操作 | 作用 |
| --- | --- |
| `plan_draft` | 根据需求关键词返回候选文件、符号、载体、方法、数据结构、端点、组件和空目标图骨架 |
| `plan_validate` | 校验目标图结构、角色/交互/文件映射、文件状态、AC 覆盖、任务依赖、执行顺序、查询能否编译；记录基线 |
| `review` | 对齐审核：需求上下文、验收标准、角色、交互、数据结构、文件载体/方法映射、文件依赖、执行计划 |
| `execution` | 按文件依赖对目标图中的文件做拓扑排序，生成执行计划 |
| `graph` | 输出目标图的 Mermaid 可视化 |
| `status` | 对比基线与当前代码：任务进度、AC 状态、计划文件/符号状态、语法错误、漂移 |
| `verify` | 执行 AC 检查、文件实现检查、目标图角色载体/方法存在性检查、语法检查和方案完整性检查；汇总调用方提供的测试证据 |

### `tree_sitter_edit`（只预览，不写文件）

| 操作 | 作用 |
| --- | --- |
| `rewrite` | 用 pattern 或 SCM 查询生成捕获替换，返回 diff 和重解析结果 |
| `rename` | 单文件语法级名称重命名预览 |

编辑工具不直接写文件；请用标准编辑工具应用 diff。

## 目标图闭环（核心理论）

1. **缓存 AST 分析结果**：每个文件的 AST 派生事实（符号、导入、端点、组件、BPMN、文档、语法错误）按内容 hash 持久化到 `$DSH_HOME/tree-sitter/<workspace>/analysis-cache.json`。
2. **源码与缓存同步**：`fs/observed` 使内存树缓存失效；`project`/`cache refresh` 对比内容 hash 只重分析变化的文件；`tree.edit` 增量解析带位置校验和全量回退。
3. **通过缓存了解项目**：`project` 从缓存汇总项目画像，不重复解析未变化文件。
4. **需求 → 逻辑规划 → 文件规划 → 目标图**：
   - 需求澄清：`requirement`、`context[]`、`clarifications[]`；
   - 逻辑规划：`roles[]`（职责、参与的交互）、`interactions[]`（from/to、交互数据结构）、`dataStructures[]`；
   - 文件规划：`files[].carriers[]`（角色 → 文件内载体）、`files[].methods[]`（交互 → 载体方法、输入/输出数据结构）、`files[].dependsOn[]`（文件依赖）；
   - 每个文件标注 `create` / `modify` / `delete`。
5. **执行计划**：`tree_sitter_dev execution` 按文件依赖拓扑排序生成文件操作顺序；`plan_validate` 也会校验执行顺序。
6. **执行目标图**：Agent 按 `execution` 顺序用标准编辑工具修改源码；插件负责基线、监控和提示。
7. **AST 验证**：`verify` 用 AST 检查 AC、文件变更、角色载体和方法是否存在、语法是否干净，并汇总测试证据。
8. **可视化**：Web 面板用 SVG 画角色/交互目标图，并列出角色、数据结构、文件载体、方法和执行顺序；`tree_sitter_dev graph` 输出 Mermaid。

目标图示例：

```json
{
  "requirement": "Show follow-ups for a customer",
  "context": [{ "source": "workspace", "text": "Customer detail page and CustomersController exist." }],
  "clarifications": [{ "question": "Which endpoint?", "answer": "GET /customers/{id}/follow-ups" }],
  "roles": [
    { "id": "role-ui", "name": "Customer UI", "responsibility": "Display follow-ups", "interactions": ["int-list"] },
    { "id": "role-api", "name": "Customer API", "responsibility": "Serve follow-ups", "interactions": ["int-list"] }
  ],
  "dataStructures": [
    { "id": "ds-id", "name": "CustomerId", "fields": [{ "name": "value", "type": "string" }] },
    { "id": "ds-followups", "name": "FollowUpList", "fields": [{ "name": "items", "type": "FollowUp[]" }] }
  ],
  "interactions": [
    { "id": "int-list", "name": "list follow-ups", "from": "role-ui", "to": "role-api", "dataStructures": ["ds-id", "ds-followups"] }
  ],
  "files": [
    {
      "path": "src/CustomersController.java",
      "change": "modify",
      "dependsOn": [],
      "carriers": [{ "id": "carrier-api", "role": "role-api", "kind": "class", "name": "CustomersController" }],
      "methods": [{ "id": "method-list", "interaction": "int-list", "carrier": "carrier-api", "name": "listFollowUps", "inputs": ["ds-id"], "outputs": ["ds-followups"] }]
    },
    {
      "path": "src/App.vue",
      "change": "modify",
      "dependsOn": ["src/CustomersController.java"],
      "carriers": [{ "id": "carrier-ui", "role": "role-ui", "kind": "component", "name": "AppShell" }],
      "methods": []
    }
  ],
  "execution": [
    { "order": 1, "file": "src/CustomersController.java", "action": "modify" },
    { "order": 2, "file": "src/App.vue", "action": "modify" }
  ],
  "acceptance": [
    { "id": "AC-1", "text": "API carrier exists", "checks": [{ "type": "symbol", "file": "src/CustomersController.java", "name": "CustomersController", "kind": "class" }] },
    { "id": "AC-2", "text": "UI carrier exists", "checks": [{ "type": "component", "file": "src/App.vue", "name": "AppShell" }] }
  ],
  "tasks": [
    { "id": "T1", "title": "API", "files": ["src/CustomersController.java"], "acs": ["AC-1"], "dependsOn": [] },
    { "id": "T2", "title": "UI", "files": ["src/App.vue"], "acs": ["AC-2"], "dependsOn": ["T1"] }
  ]
}
```

`plan_validate` 会输出对齐审核（角色是否有载体、交互是否有方法、交互数据结构是否映射到方法输入/输出、文件依赖是否成环、执行顺序是否满足依赖）。`review` 只审核不写基线；`execution` 生成排序；`graph` 输出 Mermaid。简单计划（不含角色/交互/文件映射）仍可兼容，审核中会标为 `skipped`。

检查类型：`file`、`symbol`、`annotation`、`component`、`query`、`syntax`、`test`。`test` 检查不会执行命令，只接受调用方传入的 `{ "acId": "AC-2", "command": "npm test", "exitCode": 0 }` 证据。

## Web 面板

侧边栏会出现 **Tree-sitter 工作台** 入口。面板每 3 秒读取只读状态路由 `/tree-sitter/state`，展示：

- 项目画像：文件/语言分布、符号数、端点、Vue/TSX 组件、BPMN 流程、文档和语法错误；
- 当前目标图：角色/交互 SVG 图、角色职责、交互数据结构、文件载体/方法映射、执行顺序；
- 当前方案：需求、任务进度、验收标准状态、计划文件状态、语法诊断和漂移；
- 基线验证时间与方案变更警告。

面板使用 DSH 主题变量，不修改工作区文件。Host 端按 `cwd` 校验工作区，并缓存项目画像 4 秒。

## 主动通知

插件监听 `fs/observed`。当工作区文件变化时，会对已跟踪的 Agent 做防抖（默认 800ms）方案检查；如果出现新的语法错误、AC 失败/阻塞、基线符号被删除、计划中的修改文件缺失或方案在验证后被修改，会通过 `agent.inject()` 注入一条有界提示。提示只在新问题集合出现时发送，避免重复。

默认不唤醒空闲 Agent；把 `wake` 设为 `true` 时改用 `agent.followup()` 唤醒它。`notify: false` 可关闭主动通知。

## 增量解析

文件内容变化时，插件用 `tree.edit` 修改旧树的副本，再用旧树做增量解析；随后逐个命名节点校验索引和行列位置。校验失败（例如大段替换且编辑点前存在非 ASCII 时出现位置漂移）会自动回退为整棵重解析，保证结果正确。`incremental: false` 可关闭增量路径。

## AST 分析缓存

`project` 和 Web 面板共用持久化分析缓存 `$DSH_HOME/tree-sitter/<workspace>/analysis-cache.json`。缓存键是工作区相对路径，值包含源码内容 hash 和 AST 派生事实；未变化文件直接复用，变化文件重新解析并更新。语法包集合变化时解析器指纹会使缓存失效。`tree_sitter` 的 `cache` 操作可查看、刷新或清空缓存；`fs/observed` 触发的缓存失效与增量解析共同保证源码和缓存同步。

## 支持语言

TypeScript、TSX、JavaScript/JSX、Vue SFC、HTML、CSS、Markdown、XML/BPMN、Java、Python、JSON。语法包随插件提供，按需懒加载。

## 安装

本插件是本地 bundle。可在 **插件 → 添加插件** 中选择该目录，或使用 `plugin_manager`：

```text
action: install_bundle
target: D:\browser_download\test\dsh-tree-sitter
```

安装后注册三个工具：`tree_sitter`、`tree_sitter_dev`、`tree_sitter_edit`，并在 Web 侧边栏增加工作台面板。无需新增预设。

## 配置

| 字段 | 默认值 | 含义 |
| --- | --- | --- |
| `maxFiles` | `2000` | 文件发现上限 |
| `maxFileBytes` | `300000` | 超过该大小的文件跳过 |
| `queryTimeoutMs` | `2000` | 单次查询时间预算 |
| `matchLimit` | `200` | 查询匹配上限 |
| `searchLimit` | `100` | 搜索结果上限 |
| `cacheSize` | `80` | 文档树缓存条目数 |
| `incremental` | `true` | 启用 `tree.edit` 增量解析（带位置校验和回退） |
| `notify` | `true` | 文件变化时主动检查活动方案并注入提示 |
| `wake` | `false` | 通知时唤醒空闲 Agent（`agent.followup`） |
| `notifyDebounceMs` | `800` | 主动通知防抖间隔 |
| `excludes` | 常见构建/依赖目录 | 额外跳过的目录名 |
| `stateDir` | `$DSH_HOME/tree-sitter` | 方案基线状态目录（绝对路径） |

工作区可在 `.tree-sitter/patterns/*.json` 和 `.tree-sitter/rules/*.json` 中提供自定义查询/规则包。

## 安全与限制

- 只读工具读取工作区文件；编辑工具只返回 diff，不直接写源码。
- 方案文件由模型/用户写入工作区，插件只读取和校验；基线快照写入插件状态目录。
- AST 分析缓存和基线都写入 `$DSH_HOME/tree-sitter/`，不写入源码目录。
- 路径限制在会话工作区内，不加载工作区提供的 wasm。
- 解析是语法级：没有类型解析、完整调用图或编译器级引用；`impact` 和 `rename` 是语法级结果，需要人工复核。
- `verify` 不执行测试命令；运行时验证必须提供测试证据。
- 目标图验证检查角色载体、方法、文件变更和 AC；交互数据结构的输入/输出映射在目标图审核中检查，代码级类型一致性仍由编译器/类型检查器保证。
- Web 面板和主动通知都是只读的；主动通知依赖 Agent 已通过工具调用或 `agent/created` 被跟踪。
- 增量解析会校验位置，校验失败自动回退全量解析；不会用错误的位置结果换取速度。
- 语法包许可证见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 和 `vendor/LICENSES/`。

## 开发

```sh
npm test
npm run smoke
```
