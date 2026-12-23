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

### `tree_sitter_dev`（方案、监控、验证）

| 操作 | 作用 |
| --- | --- |
| `plan_draft` | 根据需求关键词返回候选文件、符号、端点、组件和空方案骨架 |
| `plan_validate` | 校验方案结构、文件状态、AC 覆盖、任务依赖、查询能否编译；记录基线 |
| `status` | 对比基线与当前代码：任务进度、AC 状态、计划文件/符号状态、语法错误、漂移 |
| `verify` | 执行 AC 检查、文件实现检查、语法检查和方案完整性检查；汇总调用方提供的测试证据 |

### `tree_sitter_edit`（只预览，不写文件）

| 操作 | 作用 |
| --- | --- |
| `rewrite` | 用 pattern 或 SCM 查询生成捕获替换，返回 diff 和重解析结果 |
| `rename` | 单文件语法级名称重命名预览 |

编辑工具不直接写文件；请用标准编辑工具应用 diff。

## 四步闭环

1. **了解现有项目**：`tree_sitter` 的 `project`、`outline`、`search`、`context`、`impact`。支持 Vue SFC、Markdown 代码块、HTML script/style 的多语言注入。
2. **制定方案**：用 `plan_draft` 收集候选事实，把方案写到 `.tree-sitter/plan.json`，再运行 `plan_validate`。
3. **监控执行**：实现过程中调用 `status`；`fs/observed` 会使文件缓存失效。
4. **验证**：运行测试后调用 `verify`，把测试命令与退出码作为 `evidence` 传入。

方案文件示例：

```json
{
  "requirement": "Add a greeting function and keep the app syntax clean",
  "acceptance": [
    {
      "id": "AC-1",
      "text": "src/new.ts exists with function greet",
      "checks": [
        { "type": "file", "file": "src/new.ts" },
        { "type": "symbol", "file": "src/new.ts", "name": "greet", "kind": "function" }
      ]
    },
    {
      "id": "AC-2",
      "text": "tests pass",
      "checks": [{ "type": "test", "command": "npm test" }]
    }
  ],
  "files": [{ "path": "src/new.ts", "change": "create" }],
  "tasks": [
    { "id": "T1", "title": "Create greet", "files": ["src/new.ts"], "acs": ["AC-1"], "dependsOn": [] },
    { "id": "T2", "title": "Run tests", "files": ["src/new.ts"], "acs": ["AC-2"], "dependsOn": ["T1"] }
  ]
}
```

检查类型：`file`、`symbol`、`annotation`、`component`、`query`、`syntax`、`test`。`test` 检查不会执行命令，只接受调用方传入的 `{ "acId": "AC-2", "command": "npm test", "exitCode": 0 }` 证据。

## Web 面板

侧边栏会出现 **Tree-sitter 工作台** 入口。面板每 3 秒读取只读状态路由 `/tree-sitter/state`，展示：

- 项目画像：文件/语言分布、符号数、端点、Vue/TSX 组件、BPMN 流程、文档和语法错误；
- 当前方案：需求、任务进度、验收标准状态、计划文件状态、语法诊断和漂移；
- 基线验证时间与方案变更警告。

面板使用 DSH 主题变量，不修改工作区文件。Host 端按 `cwd` 校验工作区，并缓存项目画像 4 秒。

## 主动通知

插件监听 `fs/observed`。当工作区文件变化时，会对已跟踪的 Agent 做防抖（默认 800ms）方案检查；如果出现新的语法错误、AC 失败/阻塞、基线符号被删除、计划中的修改文件缺失或方案在验证后被修改，会通过 `agent.inject()` 注入一条有界提示。提示只在新问题集合出现时发送，避免重复。

默认不唤醒空闲 Agent；把 `wake` 设为 `true` 时改用 `agent.followup()` 唤醒它。`notify: false` 可关闭主动通知。

## 增量解析

文件内容变化时，插件用 `tree.edit` 修改旧树的副本，再用旧树做增量解析；随后逐个命名节点校验索引和行列位置。校验失败（例如大段替换且编辑点前存在非 ASCII 时出现位置漂移）会自动回退为整棵重解析，保证结果正确。`incremental: false` 可关闭增量路径。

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
- 路径限制在会话工作区内，不加载工作区提供的 wasm。
- 解析是语法级：没有类型解析、完整调用图或编译器级引用；`impact` 和 `rename` 是语法级结果，需要人工复核。
- `verify` 不执行测试命令；运行时验证必须提供测试证据。
- Web 面板和主动通知都是只读的；主动通知依赖 Agent 已通过工具调用或 `agent/created` 被跟踪。
- 增量解析会校验位置，校验失败自动回退全量解析；不会用错误的位置结果换取速度。
- 语法包许可证见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 和 `vendor/LICENSES/`。

## 开发

```sh
npm test
npm run smoke
```
