# Formily 表单插件

在 DSH 里设计、预览和维护 [Formily](https://formilyjs.org/) 表单。插件在右侧栏的 **Formily 表单** 标签中内嵌了完整的 [element-formily-designer](https://github.com/linfeng184509/element-formily-designer)，同时保留面向对话的 Formily 工具和 React 代码导出。

一个表单对应一份文档，每个表单会在工作区 `formily/` 目录下生成：

- `<id>.json`：插件继续维护的完整表单文档（Schema、表单属性、初始值）。
- `<id>.schema.json`：纯 Formily JSON Schema，可直接交给 `SchemaField`。
- `<id>.tsx`：使用 `@formily/core`、`@formily/react`、`@formily/antd` 的 React 组件。

## 完整设计器

右侧的 **Formily 表单** 标签直接嵌入 element-formily-designer，包含参考项目的完整交互：

- 组件面板：输入控件、布局组件、自增组件、展示组件。
- 拖拽画布：从组件面板拖入画布，选择、移动、嵌套、复制、删除、调整布局。
- 大纲树：查看和定位表单节点。
- 历史记录：撤销、重做。
- 属性配置：字段属性、组件属性、样式、校验、显隐、表单布局等。
- JSON Schema 编辑器：使用 Monaco Editor 直接编辑 Formily Schema。
- 预览：使用 Element Plus 运行时预览设计结果。
- 组件集合：Input、Input.TextArea、Password、InputNumber、Rate、Slider、Select、TreeSelect、Cascader、Transfer、Checkbox、Radio、DatePicker、TimePicker、Upload、Switch、ObjectContainer、Card、Space、FormGrid、FormLayout、FormTab、FormCollapse、ArrayCards、ArrayTable、Text、Form。

顶部工具栏提供：

- 表单切换：工作区存在多个表单时选择当前表单。
- 语言切换：简体中文 / English。
- **保存**、**发布**：把当前设计器的 Schema 与表单属性写回工作区文件。
- **从工作区重新加载**：重新读取当前表单，丢弃设计器里的未保存修改。
- 保存状态：保存中、已保存到工作区、保存失败。

设计器使用工作区中的当前表单初始化；切换表单会加载对应 Schema。设计器内部使用 `localStorage` 的 `formily-schema` 作为草稿缓存，工作区持久化以面板的保存/发布结果为准。

## 对话工具

- `formily_edit`：创建或更新一个表单。支持：
  - `set-form {name, description?}`
  - `upsert-field {name, title?, type?, component?, required?, description?, enum?, format?, props?, rules?, pattern?, default?, apiOptions?}`
  - `remove-field {name}`
  - `set-schema {schema}`（替换完整 Schema）
  - `set-initial-values {values}`
  - `set-form-props {props}`（表单级布局属性，如 labelCol、wrapperCol、layout）
  - `set-form-effects {code}`（写入生成的 React 组件使用的 JavaScript effects 代码）
  - `set-api-submit {method?, path, headers?}`（表单提交接口）
- `formily_inspect`：列出表单，或读取摘要、字段列表、检查项、Schema、React/Vue 生成代码、原始模型和 API 配置。
- `formily_api`：根据提供的 REST API 网站地址读取 OpenAPI/Swagger 文档（JSON、YAML 或可发现文档地址的 Swagger UI 页面），保存 API base URL 和接口摘要，并返回接口列表。
- `formily_project`：从零创建和管理 Formily 前端项目（React 或 Vue），并把工作区表单集成到项目中。

嵌套字段用点号路径维护，例如：

```json
{ "op": "upsert-field", "name": "profile.bio", "title": "Bio", "component": "Input.TextArea" }
```

`upsert-field` 的组件名可以是设计器组件、`ArrayItems`，或在前端项目中注册的第三方组件；未知组件会在设计器预览中产生警告，但仍可写入 Schema 并由生成的前端项目渲染。

模型使用工具修改表单后，设计器会自动同步：如果设计器没有未保存修改，会直接加载新 Schema；如果设计器有未保存修改，会提示“工作区已更新”，点击 **从工作区重新加载** 后再应用。工具字段类型和组件名与设计器保持一致；布局容器使用 `type: "void"`，复杂子组件（如 `FormGrid.GridColumn`、`FormTab.TabPane`、`ArrayTable.Column`）通过 `set-schema` 维护。

## 面板内容

面板只包含设计器，不提供独立的预览、Schema、React 或检查项标签。预览和 JSON Schema 编辑使用设计器自带的视图工具。模型 JSON、Schema JSON 和 React TSX 仍会生成到工作区 `formily/` 目录，可从文件面板访问。

## 字段与组件

字段类型：`string`、`number`、`boolean`、`array`、`object`、`void`。

工具字段支持：`Input`、`Input.TextArea`、`Password`、`InputNumber`、`Select`、`Radio.Group`、`Checkbox`、`Checkbox.Group`、`Switch`、`DatePicker`、`TimePicker`。设计器还支持 `Rate`、`Slider`、`TreeSelect`、`Cascader`、`Transfer`、`Upload`、`ObjectContainer`、`Card`、`Space`、`FormGrid`、`FormLayout`、`FormTab`、`FormCollapse`、`ArrayCards`、`ArrayTable`、`Text`、`Form`。设计器预览使用 Element Plus 组件；生成的 React 代码把 `InputNumber` 映射为 `@formily/antd` 的 `NumberPicker`。

`Select`、`Radio.Group`、`Checkbox.Group` 需要 `enum` 选项；工具会把字符串或数字选项规范化为 `{ label, value }`。复杂场景（自定义校验、布局、动态显隐、数组表格等）可以直接在设计器里操作，或用 `set-schema` 替换完整 Schema。

## Formily 特性

插件围绕 Formily JSON Schema 工作，设计器、模型工具和导出文件共享同一份 Schema。以下 Formily guide 特性在插件中可用：

- Schema 结构：`type`、`properties`、`items`、`required`、`enum`、`format`、`default`、`description`。
- 组件与装饰器：`x-component`、`x-decorator`、`x-component-props`、`x-decorator-props`。
- 校验：`required`、`x-validator`（`rules`）、`enum`、`format`、`x-validator` 字符串/对象/数组。
- 联动与响应器：`x-reactions`（`reactions`，支持表达式字符串、对象、数组），设计器提供 ReactionsSetter，可在预览中执行表达式。
- 字段状态：`x-visible`、`x-disabled`、`x-read-pretty`、`x-editable`、`x-content`、`x-display`、`x-pattern`、`x-hidden`、`x-index`、`x-effect`。
- 布局与数组：`type: "void"` 布局容器、`FormGrid`/`FormLayout`/`FormTab`/`FormCollapse`、`items` 数组项 Schema；设计器调色板提供 `ArrayCards`/`ArrayTable`，生成代码和 Schema 还支持 `ArrayItems`。
- 初始值：`initialValues` 通过 `set-initial-values` 维护，设计器预览和生成的 React 代码都会使用。
- 表单级属性：`labelCol`、`wrapperCol`、`layout` 等通过 `formProps` 保存；工具用 `set-form-props` 维护。
- 运行时：设计器使用内嵌的 Formily Vue 运行时；生成的 React 代码使用 `@formily/core`、`@formily/react`、`@formily/antd`，Vue 代码使用 `@formily/core`、`@formily/vue`、`@formily/element-plus`，两者都保留 Schema 中的 reactions、validation、布局和数组配置。
- Effects：`set-form-effects` 写入的代码会生成到 React 组件的 `createForm({ effects(form) { ... } })` 中，并提供 Formily 的 `onField*`/`onForm*` 钩子；设计器预览支持 `x-reactions` 表达式，任意 JS effects 在生成的 React 应用中执行。

`upsert-field` 的 `extra` 可以合并任意 Formily 字段 Schema 键，`reactions` 设置 `x-reactions`，`items` 设置数组项 Schema，`rules` 设置 `x-validator`；`set-schema` 可写入完整 Formily Schema。纯 JS 函数（如自定义 validator/reaction 函数）不能存进 JSON，请使用表达式字符串，或在生成的 React 代码中补充函数实现；表单级 effects 使用 `set-form-effects` 写入生成代码。

## REST API 集成

1. 在对话中提供 REST API 网站地址，例如 OpenAPI/Swagger 文档地址或 Swagger UI 页面。
2. 模型调用 `formily_api {form, url}` 读取文档，工具保存 `baseUrl`、`headers` 和接口摘要；返回的接口列表包含 method、path、summary、参数、请求字段和响应字段。可以用 `search` 过滤接口。
3. 模型把匹配的接口绑定到表单交互位置：
   - 选项加载：`upsert-field {..., component: "Select", apiOptions: {method: "GET", path: "/roles", valueField: "id", labelField: "name", dataPath: "data", queryFields: {country: "country"}}}`。`params` 设置静态路径参数；`pathParams` 把路径占位符映射到表单字段；`queryFields` 把查询参数映射到表单字段；动态字段变化时会重新请求。
   - 表单提交：`set-api-submit {method: "POST", path: "/users"}`。
   - 自定义调用：在 `x-reactions` 表达式中使用 `$api({ method, path, query, params, headers, body })`，并用 `$self.setDataSource(...)` 设置字段数据源。
4. 设计器预览和生成的前端代码（React/Vue）都提供 `$api`，使用保存的 `baseUrl` 和 `headers`；相对路径按 base URL 解析。设计器预览通过 Formily `x-reactions` 执行接口调用，生成的前端代码还提供表单提交调用。

运行时请求从浏览器发出，目标 REST API 需要允许设计器/前端页面的跨域访问（CORS）。`headers` 会保存在表单模型和生成的 React 代码中，请勿把长期有效的密钥提交到公共仓库。

前端网络请求统一使用 axios：设计器预览的 `$api`、生成的独立表单组件和生成的前端项目都使用 axios。Host 侧的 `formily_api` 读取 OpenAPI 文档使用 Node 的 `fetch`，这是服务端获取 API 规范，不属于前端请求层。

## baseUrl 配置

baseUrl 分为三层，按以下方式配置：

1. **表单级**（影响设计器预览和该表单的生成代码）
   - 调用 `formily_api {form, url, baseUrl?}`。
   - 优先级：工具 `baseUrl` > OpenAPI `servers[0].url` / Swagger `host + basePath` > 插件 `config.baseUrl` > API 文档 URL 的 origin。
   - 结果保存在 `formily/<id>.json` 的 `api.baseUrl`；可用 `formily_inspect {form, detail: "api"}` 查看。
2. **插件级**（作为回退和生成项目的默认值）
   - 在 profile 的 Cordis 配置中给插件加 `config.baseUrl`：

```yaml
- insert:
    - id: formily-studio
      name: '@local/formily-studio'
      config:
        directory: formily
        baseUrl: http://localhost:3000
```

   - 值可以是 `http(s)://...` 或 `/api` 这样的同源路径。
   - 用途：API 文档没有声明 server 时作为 `formily_api` 的回退；生成新前端项目时写入 `.env.example` 的 `VITE_API_BASE_URL`。
   - 修改配置后需要重新加载 profile/插件（或重启 DSH）。
3. **生成的前端项目级**
   - 复制项目的 `.env.example` 为 `.env`，修改 `VITE_API_BASE_URL`。
   - `src/services/http.ts` 的 `apiRequest` 在没有显式 `baseUrl` 时使用它；也可以在调用时用 `apiRequest({ baseUrl: '...', ... })` 覆盖。
   - 表单生成代码会把表单的 `api.baseUrl` 传给共享 `apiRequest`；只有表单级 baseUrl 为空时才回退到 `VITE_API_BASE_URL`。

设计器预览使用表单的 `api.baseUrl`；如果表单还没有 API 配置，预览使用当前页面 origin。

## Formily 前端项目

设计器负责表单本身；`formily_project` 负责表单所在的前端应用。它会生成一个独立的 Vite + TypeScript + Formily 项目，支持 React 和 Vue：

- React：React 18、antd 4、`@formily/core`、`@formily/react`、`@formily/antd` 2.3.7、`react-router-dom`、Zustand、axios；表单文件为 `src/forms/<id>.tsx`，状态存储在 `src/store/app.ts`。
- Vue：Vue 3、Element Plus、`@formily/core`、`@formily/vue`、`@formily/element-plus` 1.1.0、`vue-router`、Pinia、axios；表单文件为 `src/forms/<id>.vue`，状态存储在 `src/stores/app.ts`。
- 两种框架都生成 `src/forms/registry.ts`、侧边菜单、每个表单的路由和布局；工作区同时生成 `<id>.tsx` 和 `<id>.vue` 两种组件代码。
- 状态管理：React 使用 Zustand，Vue 使用 Pinia。Store 保存当前表单、按表单 id 索引的表单值、提交中状态和最近一次提交结果；生成的表单组件会同步值并记录提交结果，`FormPage` 会设置当前表单。
- 网络请求：`src/services/http.ts` 基于 axios 提供共享的 `http` 实例和 `apiRequest`，支持 base URL、路径参数、查询参数、请求头、JSON body、响应解析和拦截器；项目表单的 API 调用使用这个共享客户端。`VITE_API_BASE_URL` 可配置默认 base URL。
- 路由：React 使用 `react-router-dom`，Vue 使用 `vue-router`；包含每个表单的路由、空状态页和 404 页面。
- WebSocket：`src/services/websocket.ts` 提供 `WebSocketClient`，支持重连、心跳、消息解析和状态回调；React 提供 `src/hooks/useWebSocket.ts`，Vue 提供 `src/composables/useWebSocket.ts`。

使用示例：

```ts
import { apiRequest } from './services/http'
const users = await apiRequest({ method: 'GET', path: '/users', query: { page: 1 } })
```

```ts
// React
import { useWebSocket } from './hooks/useWebSocket'
const { status, lastMessage, send } = useWebSocket({ url: 'ws://localhost:8080/ws' })

// Vue
import { useWebSocket } from './composables/useWebSocket'
const { status, lastMessage, send } = useWebSocket({ url: 'ws://localhost:8080/ws' })
```

状态 Store 可通过 `useAppStore` 访问：`formValues[formId]`、`formSubmitting[formId]`、`lastSubmission[formId]` 和 `activeFormId`。React 使用 `src/store/app.ts`，Vue 使用 `src/stores/app.ts`。

独立导出的 `formily/<id>.tsx` / `<id>.vue` 如果包含 API 调用会直接导入 axios；请确保使用这些独立文件的项目安装了 `axios`。通过 `formily_project` 生成的前端项目已经包含 axios。独立表单使用 `@formily/antd/esm/*` 和 `@formily/element-plus/esm/*` 子路径导入，不强制要求 less/sass；生成的项目会在入口导入完整样式（React 使用 less，Vue 使用 sass）。
- 动作：
  - `create {directory?, name?, includeForms?, framework?}`：创建项目，默认目录 `formily-project`，`framework` 可选 `react`（默认）或 `vue`，默认把当前工作区表单集成进去。
  - `sync {directory?}`：重新生成所有工作区表单组件和注册表。
  - `add-form {form}` / `remove-form {form}`：集成或移除单个表单。
  - `register-component {name, module, exportName?}` / `remove-component {name}`：把第三方组件库的组件注册到 `src/components/index.ts`。生成的表单会展开 `customComponents`，因此 schema 中使用注册名即可渲染第三方组件；`exportName: "default"` 表示默认导出。
  - `install {packageManager?}`：安装依赖，支持 npm、pnpm、yarn。
  - `build {packageManager?}`：运行生产构建并返回错误。
  - `status {directory?}`：查看已集成表单、未集成表单、依赖安装和构建产物状态。

典型流程：`create` → `install` → `build`。设计器或模型修改表单后调用 `sync`，再重新构建。生成的表单组件会使用与设计器一致的 Schema、初始值、API 集成和 Formily 组件映射；React 项目中的 `Card`、`Rate`、`Slider`、`Text` 映射到 antd/本地组件，Vue 项目中映射到 Element Plus/本地包装组件；`ArrayCards`、`ArrayTable`、`FormGrid`、`FormLayout`、`FormTab`、`FormCollapse` 等使用对应的 `@formily/antd` 或 `@formily/element-plus` 组件。

React 项目的 `vite.config.ts` 已处理 `@formily/antd` 样式中的 `~antd` 路径和 Less 内联 JavaScript；Vue 项目依赖 `sass` 处理 `@formily/element-plus` 的 SCSS。两种项目的 Vite 配置都会忽略 `**/.*.tmpdir/**` 和 `**/*.tmp`，避免 Windows 上原子写入临时目录触发 Vite watcher EBUSY。两种项目都已验证可以安装依赖并完成生产构建。

第三方组件库：先调用 `register-component {name, module, exportName?}`，再在表单 schema 中用该 `name` 作为 `x-component`。设计器预览只内置 Element Plus 组件，对未知组件会给出警告；生成的 React/Vue 项目会通过 `src/components/index.ts` 渲染它。注册组件名应为简单标识符；子组件用 `Root.Sub` 形式引用已注册的根组件。

## 使用

当需求包含表单的前端页面或应用时，优先使用本插件：用 `formily_edit` 创建/校验表单，用 `formily_project` 创建或集成前端项目，再定制生成的页面。不要默认手写表单字段。

1. 在对话中描述表单，例如：“帮我做一个用户注册表单：姓名、邮箱、角色（管理员/成员）、订阅通知。”
2. 模型调用 `formily_edit` 创建文档和字段，再调用 `formily_inspect` 检查。
3. 打开右侧栏，在引导页点击 **Formily 表单**，直接在设计器中拖拽组件、调整属性、编辑 Schema 和预览。
4. 点击面板的 **保存** 或 **发布** 写回工作区；也可以让模型继续用 `formily_edit` 修改。
5. 把 `<id>.schema.json`、`<id>.tsx` 或 `<id>.vue` 放进前端项目。React 代码默认使用 `@formily/antd`，Vue 代码默认使用 `@formily/element-plus`。
6. 需要从零创建前端应用时，让模型调用 `formily_project`：`create` 创建项目并集成表单，`install` 安装依赖，`build` 验证构建；之后每次修改表单调用 `sync` 更新项目。

提供 REST API 地址时，模型会先调用 `formily_api` 读取接口，再把选项加载、联动查询或表单提交绑定到对应字段/表单操作上。

## 实现说明

- Host 侧工具与路由在 `index.js`，模型操作在 `src/model.js`，React/Vue 代码生成在 `src/codegen.js`/`src/vue-codegen.js`，文件读写在 `src/files.js`，REST API 解析在 `src/api.js`，前端项目脚手架与集成在 `src/project.js`。
- Client 侧源码在 `src/client.jsx`，用 `scripts/build-client.mjs` 打包为根目录 `client.js`。
- 右侧入口：优先通过 `dsh-better-sidebar` 的 `ctx.betterSidebar.registerTab` 注册到可见右侧栏；未安装该插件时，回退到 DSH 原生右侧栏标签和引导页。
- 设计器构建产物在 `designer/`，由 `scripts/prepare-designer-assets.mjs` 从 element-formily-designer 的 `docs/` 构建产物复制并改写挂载点、引擎导出、保存钩子和 Monaco/worker 路径。
- 设计器的 Monaco Editor、worker 和 JSON 格式化器全部由插件本地提供，不依赖外部 CDN。
- 设计器使用原项目的 Element Plus 主题；容器只做绝对定位填充，不会覆盖整个 DSH 页面。
- 设计器作为页面单例复用：客户端热重载时复用已挂载的容器和引擎，不会因为模块缓存而丢失 `window.__FORMILY_DESIGNER__`。
- 设计器与模型工具共享同一份工作区 Schema；工具更新后设计器按“无未保存修改则自动加载，有修改则提示重新加载”的规则同步。
- 工作区目录可用插件配置 `directory` 修改，默认是 `formily`。
- 保存路由要求当前 Web 会话已认证；静态设计器资源为匿名只读。

## 开发

```sh
cd plugins/formily-studio
npm install
npm run build:client
node scripts/prepare-designer-assets.mjs <path-to-element-formily-designer>
npm test
```

`npm test` 覆盖工具操作、文件导出、保存路由、设计器静态路由和客户端模块注册。设计器的完整交互和预览在浏览器中验证。

## 限制

- 设计器来自 element-formily-designer 的 MIT 构建产物。参考仓库的 `actions-widget` 在构建时被当作自定义元素，未渲染保存/发布/语言控件；本插件在面板工具栏提供了等价控件，并直接写回工作区。
- 设计器构建产物约 16 MB（含 Monaco、Element Plus、Vue 等），首次打开设计器时加载。
- 设计器预览使用原项目的 Element Plus 组件与主题；生成 React 代码时使用 `@formily/antd`，只覆盖基础组件，高级 Element Plus 组件保留在 Schema 中，需要对应的 Vue/Element Plus 运行时。
- 日期、时间在 Element Plus 预览和 `@formily/antd` 生成代码中的值类型不同，接入业务时按项目需要处理值格式。
- 每次保存会覆盖同名文件，请用版本管理保留历史。
