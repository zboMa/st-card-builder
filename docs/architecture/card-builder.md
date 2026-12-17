# 卡侧（Card Builder）

> SoT：本文 + `src/lib/card-builder/*`。字段见 [`../domains/st-card-fields.md`](../domains/st-card-fields.md)。

## Boot

`initCardBuilder()`（`browserApp.mjs` + `fieldValidation.mjs` / `bootAiConfig.mjs`）由 `index.astro` 调用，是卡侧**唯一**启动入口；并挂载主站 Action Engine。

`st-idb-ready`：`hydrateDraftsStore` →（登录时）`ensureCardCloudIndex` → 同步 `loadDraftIntoState` 占住当前卡后再异步灌 bundle；索引 pending 或「已有卡但无 draftId」时不隐式建卡。该事件只发一次，可能早于 boot 监听；`__stIdbReady__` 或 `__idbReady__` 已在时立刻走同一条恢复，用 `st_v3_builder_current_id` 重新选中上次的卡。详见 [`../systems/cloud-sync.md`](../systems/cloud-sync.md)「卡索引就绪门闩」。

切卡 / 删卡 / 复制 / 新建 / 导入 / 切版本在重任务进行中 **硬禁**（含 `__assistantCardApi__`）。详见 [`action-engine.md`](./action-engine.md)。

## 结构

| 路径 | 职责 |
|---|---|
| `browserApp.mjs` | boot 入口 |
| `fieldValidation.mjs` | 字段字典与 JSON 校验 |
| `bootAiConfig.mjs` | AI 配置持久化与 `window.__*` 桥。助手窗口手动值按接口和模型保存在本地配置的 `modelWindowOverrides`，清空恢复自动识别，范围 4,096 至 2,000,000 tokens。详见[助手预算](./assistant.md#上下文预算) |
| `state.mjs` | 状态工厂、`buildCardJSONFromDraft`、标签/WB 工具 |
| `stateMachine.mjs` | 草稿 CRUD + debounce（落盘经 `draftsStore` → IndexedDB） |
| `../draftsStore.mjs` | 卡草稿 IDB 唯一权威（内存缓存） |
| `shared/context.mjs` | `$`、save、callAI、runTracked、确认框 |
| `panels/cardManager.mjs` | 卡列表 boot（`registerCardManager`） |
| `panels/cardManagerShared.mjs` | 共享 state/工具、筛选、封面缩略图 |
| `panels/cardManagerRender.mjs` | 列表渲染、导出检查角标、版本/更多菜单 |
| `panels/cardManagerCrud.mjs` | 草稿 CRUD、加载/保存 |
| `panels/cardManagerPublishShare.mjs` | 增版/切版、发布、分享 |
| `panels/cardManagerCloud.mjs` | 云端上传/拉取/删除 |
| `panels/cardManagerExport.mjs` | JSON/PNG 导出 |
| `panels/cardManagerBind.mjs` | 事件绑定、`__assistantCardApi__` |
| `panels/character.mjs` | 角色设定逻辑 API（字段/标签/版本/头像；**不含** NSFW 配置 UI） |
| `panels/characterViewModel.mjs` | 角色设定纯函数视图快照（字段/token/版本/头像/生成弹窗） |
| `panels/characterBridge.mjs` | `__characterPanelApi__` + 标签/头像/JSON 预览旧桥 |
| `panels/characterAvatar.mjs` | 头像主图、画廊 manifest、缩略图 objectURL、上传/选主图/删除 |
| `components/character/*.vue` | 角色设定 Vue 视图（面板/标签/版本/头像/生成弹窗） |
| `store/characterStore.mjs` | 角色设定瞬时 UI 状态（版本基线/token tick/头像/生成弹窗） |
| `regexPanelBoot.mjs` | 正则逻辑 API（选择/新增/删除/移动/启停/测试/自动保存；无 DOM） |
| `panels/regexViewModel.mjs` | 正则纯函数视图快照（列表/自动徽标/placement/编辑器） |
| `store/regexStore.mjs` | 正则瞬时 UI 状态（选中项/编辑草稿/提示/测试弹窗） |
| `components/regex/*.vue` | 正则 Vue 视图（列表/编辑器/测试弹窗） |
| `tavernPanelBoot.mjs` | 酒馆脚本逻辑 API（选择/新增/删除/移动/启停/自动保存；无 DOM） |
| `panels/tavernViewModel.mjs` | 酒馆脚本纯函数视图快照（列表/徽标/编辑器） |
| `store/tavernScriptsStore.mjs` | 酒馆脚本瞬时 UI 状态（选中项/编辑器草稿/提示） |
| `components/tavernScripts/*.vue` | 酒馆脚本 Vue 视图（列表/编辑器） |
| `panels/worldbook.mjs` | 世界书 boot（`registerWorldbook`） |
| `panels/worldbookBridge.mjs` | 世界书 Vue 桥：CRUD/搜索/AI/`__assistantWbAi__` |
| `panels/worldbookViewModel.mjs` | 世界书纯函数快照（行/搜索/编辑/整理预览） |
| `store/worldbookStore.mjs` | 世界书瞬时 UI 状态（搜索/筛选/弹窗/状态） |
| `components/worldbook/WorldbookPanel.vue` | 世界书面板 Vue 视图（列表/搜索/编辑/AI 弹窗） |
| `panels/worldbookShared.mjs` | AI/旧渲染共享逻辑；`renderEntriesList` 可切换为快照发布 |
| `panels/worldbookBind.mjs` | 旧 DOM 绑定（已不再由 boot 调用，保留兼容） |
| `panels/greeting.mjs` | 开场白 boot（`registerGreeting`） |
| `panels/greetingBridge.mjs` | 开场白 Vue 桥：字段/排序/变量起点/AI/旧 window API |
| `panels/greetingViewModel.mjs` | 开场白纯函数快照（开场/token/变量起点提示） |
| `store/greetingStore.mjs` | 开场白瞬时 UI 状态与发布快照 |
| `components/greeting/*.vue` | 开场白 Vue 视图（主开场/备选行） |
| `panels/statusBar.mjs` | 状态栏 boot（`registerStatusBar`） |
| `statusBar/panelBoot.mjs` | 状态栏 Vue 桥：设计/生成/预览/提示词/样例楼层；无 DOM |
| `panels/statusBarViewModel.mjs` | 状态栏纯函数快照（预设/模块/人物/步骤/变量树） |
| `store/statusBarStore.mjs` | 状态栏瞬时 UI 状态与发布快照 |
| `components/statusBar/*.vue` | 状态栏 Vue 视图（四步/预览/变量树/注入脚本） |
| `panels/mvu.mjs` | MVU 变量卡 boot（`registerMvu`） |
| `mvu/variableCardPanel.mjs` | MVU 设计与生成桥：同步/注入/单条变量/推断/导出；无 DOM |
| `mvu/variableCardViewModel.mjs` | MVU 纯函数视图（变量分组/结果清单/节点画布） |
| `store/mvuStore.mjs` | MVU 瞬时 UI 状态与图布局快照 |
| `components/mvu/*.vue` | MVU Vue 视图（变量卡/节点画布/推断/变量预览） |
| `panels/aiEngine.mjs` | AI 引擎 boot（`registerAiEngine`） |
| `panels/aiEngineShared.mjs` | 预设/世界观/持久化 helpers |
| `panels/aiEnginePanel.mjs` | 三阶段生成、Tag、模型拉取 |
| `panels/aiEngineBind.mjs` | 事件绑定 |
| `panels/export.mjs` | JSON/PNG 导入导出 |
| `panels/adultConfig.mjs` | 成人配置 boot（`registerAdultConfig`） |
| `panels/adultConfigShared.mjs` | 口味/表达/世界观 helpers |
| `panels/adultConfigPanel.mjs` | NSFW/NTL/恶堕生成与目录逻辑（Vue 化后不再写 DOM） |
| `panels/adultConfigState.mjs` | 覆盖旧 DOM 方法：state 读写 / 同步 |
| `panels/adultConfigBridge.mjs` | `__adultConfigApi__` + `__getNsfwConfig__` 等旧桥 |
| `panels/adultViewModel.mjs` | 纯函数视图快照（列表/框架/目标/添加目录） |
| `components/adultConfig/*.vue` | 世界与限定 Vue 视图 |

- 状态栏自定义排版的内联 `<script>` 由 `statusBarBuild.mjs` 统一 Base64 占位，并在 `#zb-status-root` 之后由 loader 解码执行；预览/注入不依赖脚本内 HTML 实体转义。

## UI

- 角色卡管理、列表底栏：遵循 [`../ui/design-system.md`](../ui/design-system.md)（`btn-inline`、封面叠字、角标）
- 视图 id 示例：`card-manager`、`character`、`greetings`、`worldbook`、`adult-config`

## 作品设计

入口为角色卡管理下方的 `#work-design`，由 `WorkDesign.vue` 读取当前卡的 store。现有字段面板仍可独立使用。

1. 在概览记录一句话构思、玩家目标、可重复互动、矛盾和创作要求。人物来自已有世界书人物条目，另有固定的玩家身份。
2. 在人物行为、单向关系、秘密与认知、玩法与事件、开场情境中填写触发条件、表现和后果。两个人互相的态度分两条记录。秘密按参与者记录各自知情程度。可关联开场、世界书条目、变量路径，附一条试玩输入及需出现、应避免的原文。
3. `workDesign.mjs` 检查引用、关系两端及必要条件。影响列表分开显示直接关联和文本提及。缺失的关联需要作者重新指定。交给助手时只预填输入，修改卡面继续走助手草稿流程。
4. 先保存，再进入试玩与复测、分支与合并或样稿与偏好。切卡会在当前页内存按卡暂存设计表单，刷新或关闭前须手动保存。保存时对照打开时的设计，防止覆盖后来改动。空白旧卡无需迁移。
5. 概览复用 `buildExportChecklist`。试玩完成和导出检查无阻断项时分别记录指纹。仅修改设计笔记不影响两项检查，调整试玩输入、字面要求或条目断言会使试玩记录过期。正文变更需重新验证。已试玩只表示所选用例完成，判断效果还要看报告。

### 设计落实与世界书规划

- 每项可选「仅作参考」「仅验收」「落实到正文」。参考内容可供创作助手取材。仅验收内容不进日常创作摘要。保存设计不会自动改世界书。填写试玩输入后可在对应开场派生用例。
- 旧卡可从可编辑条目建立人物关联或规则笔记。只取已有名称、职责与触发词，关系、动机和秘密需核对原文。人物支持目标、顾虑、经历、主动行为、说话习惯、代表对白和情境输入。概览可并排比较对白。
- `workProduction.mjs` 对照设计、上次落实版本与现有正文。选择已有普通条目或新建常驻条目，原片段唯一可定位时预览局部替换，否则预览追加。作者可修改完整预览或认可现有正文。带生效条件的片段须完整独占一段。确认时校验来源与目标、保存本机快照并再次校验。系统条目回所属面板维护。解绑、换目标或删设计保留旧正文及其已写入的条件。
- 世界书规划检查启用的可编辑条目，提示空文、去空白后全文重复、超过 900 字的常驻条目、单字触发词及三个以上条目共用的词。秘密名称出现在开场只提示核对。缺词检查共用 `entryChecks.mjs`，跳过常驻、停用和向量策略。

### 手动状态栏

在状态栏展开「手动设计变量与排版」，支持逐条编辑、人物模板和按行录入 `路径=初值`。支持数值、文本、布尔、枚举、字符串列表、键值对象，校验路径冲突、初值、上下限和更新规则。用法提示供作者核对引用。写入前展示范围并保存本机快照，调用现有 MVU 注入流程。选择基础排版才替换原布局。隐藏仅影响基础排版，变量仍会进入模型上下文。开场覆盖值优先于世界书保底值。变量与开场共用初值序列化，带前导零的编号及看似布尔值的文本保留字符串类型。

### 分支与恢复

`workHistory.mjs` 将当前草稿保存为本机命名快照，后续编辑仍在当前草稿上进行。来源可选独立快照或已有卡版本。逐项展示两侧内容，主开场和备选开场分别连同对应初值一起恢复。世界书仅在本机快照两边均有唯一条目 ID 时允许逐条增删改和单独排序。历史 ST 版本和不可靠的 ID 走整本比较。旧版本没有设计笔记和面板配置，不用空值覆盖它们。

勾选后预览合并结果的引用问题。确认后核对卡 ID 与双方内容指纹，先写入合并前快照，成功后再次校验再写入所选字段。不改版本号、头像、发布记录和试聊会话。分支不会自动跟踪后续编辑。存储范围见[云同步](../systems/cloud-sync.md)。

## 导出边界

导出 ST 卡 **不含** 作品设计笔记、样稿、分支、试玩报告、小说工坊 IDB / RAG / story studio 工作稿。

## 本地草稿保存触发矩阵

> 落盘目标：IndexedDB `cardDraftsV1`（唯一权威；内存缓存同步读写；无 localStorage）；核心 API：`stateMachine.saveDraft()` / `draftsStore`。  
> **内容未变**时不刷新 `updatedAt`、不写盘（`draftContentEqual`，见 `state.mjs`）。  
> 真实落盘时写入 `contentRev`（正文 CRC，见 `sync/contentRev.mjs`），云 dirty 主判据。

### 底层入口

| 入口 | 防抖 | sync DOM 文本 | 最终调用 |
|---|---|---|---|
| `ctx.save()` | 500ms | 否 | `saveDebounced` → `saveDraft` |
| `saveCurrentDraft()` | 否 | 是 | `saveDraft` |
| `debouncedUpdateAndSave()` | 500ms | 是 + 预览 | `saveCurrentDraft` |
| `flushSave()` / `flushUpdateAndSave()` | 否（清 timer） | flush 路径会 sync | `saveDraft` |

### 用户交互（制卡）

| 区域 | 触发 |
|---|---|
| 角色设定 | 文本 `input` / 版本 `change` → `debouncedUpdateAndSave`；标签 → `saveCurrentDraft`；头像 → `saveDraft` |
| 世界书 | 增删改 / AI 应用 / 类型修改 / 上移下移 → `ctx.save()`；删条目 → `ctx.flushSave()`；行显示正文 token，列表顺序只改数组顺序，`order` 数值不再手改 |
| 开场白 | 主开场/备选/变量起点 `input` → `ctx.save()`；token 快照 200ms 防抖 |
| 状态栏 | 勾选/预设/模块/额外要求/排版说明 → `ctx.save()`；样例楼层仅内存 |
| MVU 变量卡 | 设计/图布局/单条变量 → ctx.save()；推断候选仅内存 |
| 成人配置 | 开关/表单 → `ctx.save()` |
| AI 引擎 / MVU | 脚本与生成 → `ctx.save()` / `triggerGlobalUpdate` |
| 导入导出 | `applyJSONFromEditor`、头像导入 → `saveCurrentDraft`；导出当前卡前 → `saveCurrentDraft` |
| 卡管理 | 新建 → `saveCurrentDraft`；增版/切版前 → `saveCurrentDraft` |

### 非点击但仍会落盘

| 触发 | 原因 |
|---|---|
| `pagehide` / `visibilitychange`（hidden） | 冲掉 debounce，防关页丢编辑（`cardManagerBind.mjs`） |
| 导入 / AI 写回 / 助手 API | 代码写入 state 后需持久化 |
| 导出 / 发布 / 增版前 save | 保证读到最新 DOM/ state |

### 不经 `saveDraft` 的例外

- `cloudStoreShared.writeDrafts`：云端水合写入 drafts map（同步子系统）
- 其余 drafts 变更应经 `stateMachine.saveDraft` / `writeDraftsMap` / `patchDraftRecord` / `renameDraft` 等 API

### 小说工坊

独立链：`novel/stateMachine` → IndexedDB `novelWorkshopV3:card:*`；`ctx.save()` 防抖；同样 `pagehide` flush。  
**不**写入制卡 drafts；上云随卡包手动同步。

## 相关

- NSFW 入口：[`../domains/nsfw-ntl.md`](../domains/nsfw-ntl.md)
- 助手：[`assistant.md`](./assistant.md)。字段、开场及世界书的助手预览可传入同任务的卡面副本 `projectedState`。应用与撤销只针对当前实际卡片，按差异及持久化回执校验。
