# AI 助手

### 作品设计与写作偏好

作品设计提供构思、人物、世界书、矛盾、变量、文风、局部修改等任务入口。审查请求要求标出原文证据、保留项、修改范围及复测输入。单条制作任务按关联目标限定位置，影响列表仅供核对。手动推演可单独发起语义审查。以上入口只预填输入框，用户发送后才发起模型请求，卡面改动沿用原有预览确认流程。日常创作摘要跳过仅验收的记录。

制卡对话与生成请求读取已保存的作品设计。按本轮提到的人物、标题与变量优先取材，跳过有失效引用等问题的记录，单行最多 500 字符，设计摘要合计最多 2600 字符，仍受上下文预算约束。整卡审查追加设计问题与试玩建议。位置栏使用当前所选开场的消息数和选段数。

本机样稿可记录原稿、认可的改稿与保留理由。作者主动选用后，将对照片段或提炼偏好的请求放入助手输入框，核对后发送。不会自动读取全部样稿或改变通用偏好。试玩失败证据沿用相同的人工发送流程。

> SoT：本文 + `src/lib/assistant/*`。字段写入规则见 [`../domains/st-card-fields.md`](../domains/st-card-fields.md)。设计哲学见 [`core-design-philosophy.md`](./core-design-philosophy.md) **§6.5、§6.3.6–§6.3.8.1**。

## 位置

右栏 `AssistantPanel.astro`（DOM/样式壳）+ `src/lib/assistant/panelBoot.mjs`（ReAct 循环、工具执行、会话）；与卡/世界书/MVU/小说/导出共用状态。

## 设计哲学：多人卡原生（须遵守）

SoT 论述见 [`core-design-philosophy.md`](./core-design-philosophy.md) **§2.1**；写卡指南 **§2.0**。助手与 AI 引擎须默认：

| 原则 | 助手行为 |
|------|----------|
| 卡 = 场景 + 卡司 + 世界 | 建卡引导（`assistantBuildGuide`）优先 worldbook 承载 NPC，charDesc 写局面/规则 |
| 无「卡即唯一扮演者」 | **禁止**建议把多 NPC 小传 merge 进 `charDesc`；人物长文用 `generate_worldbook_entry` / `expand_worldbook_entry` / `rewrite_worldbook_entry`，短结构仍可用 `create/update_worldbook_entry` |
| Promote 边界 | `sync_novel_entities` / Story→卡 只写 worldbook；不改 charName/charDesc（除非用户明确改角色设定） |
| 单人 = 退化 | 卡司 N=1 时描述可略详，仍推荐世界书存详情 |
| **卡进度** | 「缺什么 / 下一步」读 **§6.1 `cardProgress`**；**metric 只叙述数量，不要求达标人数** |

`{{characterFieldHint}}` / `{{buildGuide}}` / 进度相关注入须与上表一致。

## 作者层与成人向

- `assistantAuthorLicense`（提示词配置 → AI 助手）只在 `AdultMode` / `NtlMode` 开启时注入长文生成调用的 system；ReAct 主循环只保留作者身份，不整段搬 `wave_plan` / `content` 等角色扮演预设结构。
- 成人提示按字段过滤：`charDesc` / `creatorNotes` 只带 `gate`；开场白带 `gate + ntl + canon + vessel`；人物 / NSFW 世界书才用完整成人 hints。字段/条目自身边界优先，避免“AdultMode 必须写满”与 `charDesc` 契约冲突。
- 写长文、开场白时可在 user 任务后加短 assistant prefill；JSON / 工具调用不加，避免破坏 ReAct 解析。

## 世界书意图合同与拆条

- `generate/rewrite/expand_worldbook_entry` 支持 `brief`：goal、target、must、mustNot、sourceQuotes、split；旧 `instruction` 继续兼容。
- 单条长度与拆条规则集中在 `src/lib/assistant/intentBrief.mjs`：人物 AdultMode 开时固定「人物基础 + 人物成人向」；世界设定/地点/势力/事件按子主题拆；人物基础目标 1800 字、成人向目标 1600 字；其他条目目标：世界 1400、地点/势力 1600、事件 1800、物品/能力 1200、常数 1200、其他 1600。长度只作 `target` 软提示，超出不硬拒绝。
- 人物在 AdultMode 开启时走两次短请求：先写「人物基础」，再用基础内容写「人物成人向」，合并后统一校验/应用，避免一次长响应触发 524。其他类型仍走一次拆条请求。
- `fetchAIContent` 默认 `stream:true`，解析 OpenAI SSE 后增量拼接；400/415/422 或空流回退一次非流式。524 是 Cloudflare 源站超时，流式降低概率但不保证（首 token 仍可能超过约 100 秒）。
- 生成器返回 `entries[]`；工具层先做确定性 `intentCheck`。硬失败不写入，返回 `needsReview + draftId`；软警告写入并回传 warnings。
- `preview:true` 只生成草稿；`apply_worldbook_draft` 整组应用，人物基础/成人向必须同组；`discard_worldbook_draft` 丢弃。草稿按卡 ID 校验，TTL 30 分钟。
- 短条目、改标题/触发词/策略直接 `create/update_worldbook_entry`；长条目才走生成器。`LONG_PROSE_CHARS=120` 仍作为直写红线。

## 全局助手（§6.5 · 须遵守）

**不绑定侧栏 view**；**不**按 view 切 persona 或硬过滤工具。

| 机制 | 说明 |
|------|------|
| 工具 | 全量 `ASSISTANT_TOOLS` + `risk.mjs` |
| **`{{locationBlock}}`** | 侧栏 view、当前卡、可选 Story novel、试聊条数/选段数；**不**默认灌 transcript |
| 倾向 | 意图对应当前页 → 优先相关工具；跨模块允许 |
| 防改错 | **target 不清 → 只读定位 + 问用户**；Story 页改卡 **不要求**强制口播提醒 |
| 试聊 Tab | **游玩**；改卡只在 **助手 Tab**（含试聊回流 §6.3.6） |

右栏助手每轮对话的首条 system 消息以 Lyra 预设的 `Core` 原文开头，空一行接当前生效的 `assistantSystem`。默认模板和自定义模板共用此前缀；模板开头已有完整原文时只保留一份。工具占位符说明本轮协议，目录索引和建卡引导按需填入，随后追加当前位置、位置规则、意图说明及当轮补充。

**location 规则**（`promptCanon.assistantLocationRules`，D13）：当前页优先；跨模块允许；target 不清先问；Story 页改卡不强制口播。

**试聊回流**：§6.3.6–§6.3.7；fixes 允许/禁止表；apply 前 executor 校验。

**试聊归档 Story**：§6.3.8–§6.3.8.1 `promote_chat_episode`；写 Story 章草稿（`sourceMeta`）/ `plotLedger`（`LEDGER_STATUSES` + 可选 `mvuSnapshot`）；append **D16** Promotion L0；与回流 **分线**（不写卡）；共用选段弹窗。Story 字段见 [`story-studio.md`](./story-studio.md)。

**Story↔卡 / 工坊→Story 桥**（§6.2.2）：`promote_story_graph_to_card`、`seed_story_graph_from_card`、`seed_story_from_novel_entities` — 均 confirm + L0 + `sourceRef`。

**Promotion 历史**（§3.8.1）：`list_promotions` 只读；**不提供**回滚。

## 试聊 vs 试聊回流

| | 试聊 Tab | 试聊回流（助手） |
|---|----------|------------------|
| 作用 | RP 验卡 | 读 transcript → 诊断 → **用户择 fixes** → 改卡 |
| 存储 | `st_v3_chat_playground_session:{draftId}` **仅本地** | session + `get_chat_feedback` / `analyze_chat_feedback` |
| 选段 | **弹窗**（一行一段，单行预览）；结果跨 Tab 保留 | analyze 传 `messageIds` |
| 应用 | — | 对话指定编号 → `apply_chat_feedback_fixes`（分项 confirm） |
| 禁止 | — | 本局剧情/MVU 终值进卡；与 Story 归档（D12）分线 |

用户也可 **不用回流**，直接口述让助手改卡。

## 单卡助手流水线

1. 每张卡只有一条连续助手对话；完整历史与记忆保存在本机 IndexedDB，切卡时切到对应档案。编辑器仍是主工作区，右栏助手提供读写辅助。
2. 模型请求由 `turnGateway.mjs` 统一送模：使用模型上下文窗口预算、完整用户轮次和原生工具结果组；提供者拒绝原生工具协议时才回退文本协议。仅对实际纳入摘要的完整帧建立压缩检查点，记录精确来源 ID 与 archive 序号。
   - 原生模式下，流式和非流式响应均可同时包含正文和 `tool_calls`。仅执行通过校验的原生调用，正文中的 JSON 不触发工具。说明文字与调用保存在同一条助手记录中，按调用 ID 配对结果后回传，送模预览与历史压缩输入也保留说明。聊天区沿用工具卡和最终答复，不把中间说明单独显示为答复。
3. 卡面字段、问候语和世界书写入均先生成局部差异预览；差异稿保存在本机助手档案，预览不会写入正式卡面。应用时按稳定 targetRef、当前卡及目标前置值再次校验，并以草稿和回执原子提交。撤销仅在受影响目标仍等于本次应用值时恢复。
4. 其他非只读助手工具须经用户明确确认；全局自动应用设置不覆盖此确认门槛。请求、草稿、建议、拒绝和撤销结果不会作为已确认决定写入长期记忆。记忆只接收明确的接受语句或已应用/验证工具结果；忘记/修正同时使引用该来源的摘要失效。
5. 云端仍使用既有近期 assistant bundle 形状，但仅上传白名单会话正文和未引用已忘记来源的摘要；助手草稿、工具结果、上下文快照、本地记忆、证据与 RAG 注入标记不上传。云端水合只可初始化空本地档案，不覆盖本机全历史。
6. 分页读取的记录按归档版本及内容基线判断是否更改；历史读取和合并本身不产生写入。遇到跨标签页版本冲突时保留较新归档行并提示刷新，不反复重试同一陈旧版本。
7. **单轮步数上限**（`MAX_REACT_STEPS=20`）：最后一轮仅允许自然语言收尾；到顶仍未收尾时提示可回复「继续」。

**对话契约**：像现代智能体——能直接答就直接答；工具按需调用。气泡展示人读文案；送模保留该步原文（`modelContent`）。等待模型时对话区显示「正在…」提示条（`assistant-msg--pending`）。工具执行中用工具卡上的「执行中」，不用这条提示代替。

**标题状态**（`#assistantStatusTip`，不是 `appFeedback` 通道）：只写「正在思考…」与「等待确认大改…」。进行中绿点表示忙碌；闲置隐藏文案，只留绿点就绪。回合 `finally` 在仍等待确认时不得清掉标题文案。思考中的步骤文案进对话提示条；工具是否在执行看工具卡。

**操作反馈**走 `appFeedback`，点击时一次，不常驻标题栏：

| 情况 | 通道 |
|------|------|
| 小说检索桥接未就绪、RAG 已关闭、无 RAG 预览数据、请输入内容、该消息无可用检索文本、未填 AI 接口 | 警告 toast |
| RAG 预览失败等错误 | notification |
| 会话已清空 | 成功 toast |
| 切卡 | 信息 toast |
| 「已停止」 | 只在对话气泡，不写标题 |
| ReAct 运行失败 | 对话保留「错误：…」气泡，另加一条 notification；不再 toast 同一句 |

试聊未填角色描述：点「开始试聊」时警告 toast，禁止 `alert`。工具卡风险标、token 计数、工具返回里的「桥接未就绪」留在原处，不改成 toast。

常驻说明用公共类：标题下导语 `.ui-panel-lead`，空态 `.ui-empty-tip`，快捷键 `.ui-hint`，刻度/读数 `.ui-meta`。

**重试**

- 可重试错误（新消息 `retryable`，或旧会话 `error` 且正文为半角「错误:」/ 全角「错误：」，含 Failed to fetch）：重试图标只挂在会话最后一条。前面的失败红条不提供重试，否则会按最后一条用户输入重跑，把后面已经继续的对话一起改掉。助手回复不提供复制。
- 撤销失败、应用失败：没有重试。请求没到达时确认卡还在，再点「应用」；业务失败则本轮已结束，下一句用户消息再继续。
- 重试重发会话里已有的最后一条用户输入，不读输入框，不再追加相同用户消息。`busy` 或任务中心占用 `card.assistant.react` 时不能再开一轮。该用户消息之后没有工具轨迹：删掉可重试错误后从 step 0 重跑。已有工具轨迹：保留轨迹，从工具结果续接（`startStep >= 1`），避免把已改过的卡再写一遍。检查点之前的工具不计入步数。
- `uiMessagesToModelHistory` 跳过 `role === 'assistant' && error`。工具错误（`role === 'tool'`）仍送模。
- 消息操作按钮由 Vue 组件渲染，图标不写进消息正文的 `innerHTML`。错误正文继续转义。用户气泡仍只有 RAG 图标。

## 跨轮创作任务

1. **安排任务**。每张卡在右栏显示最近一次创作任务。常见的多开场、配置与状态栏任务由 `taskPlan.mjs` 识别，例如三个开场依次对应主开场、备选 0 和备选 1。明确要求追加时从备选末尾开始。模型可用 `plan_card_work` 补充最多 40 个步骤。安排步骤不授予写入权限。开关、变量、排版分开确认。

   **应用后续执行**。助手在最后一份计划草稿生成后记录下一次模型调用的步号 `reviewStep`，审稿时释放任务占用。作者可在任务栏选择「本次仅应用」。单项或整组写入成功、归档完成、提交操作释放后，只有当前卡、当前任务、最近一条有效用户要求仍一致且本轮待审稿均已处理，才可自动续接。复用原消息、工具回执、已完成步骤和剩余步数，不插入虚构的用户消息。按原要求补充漏项或总结，后续写入仍需确认。自动续接会调用当前配置的模型，可能计费。对同一轮已应用的角色字段与开场，自动续接时拦截重复生成。

   主动暂停、单份试写、修订、冲突、放弃、撤销、请求失败和旧记录均不主动发起续接。刷新只恢复任务和回执，不自行发送。中断后从任务区继续，已完成的旧任务有「继续本任务」入口。

2. **继续与恢复**。作者可让助手先出一份、在当前步骤结束后暂停、优先处理某步、跳过或恢复。直接取消进行中的请求仍走任务中心。模型需要追问、遇到错误或耗尽步数时保留待办，继续时保留已完成结果。检查点压缩早期对话，当前任务要求、选定方案与草稿摘要在独立的上下文预算内送入模型。工具超出本轮提供范围时至多重发一次补齐定义的请求，原提议不执行。
3. **草稿和版本**。`taskDrafts.mjs` 按依赖顺序将当前任务的待审差异投影到副本。人物、世界书和开场生成可参考同任务前稿。正式卡面、提议、作者约束与待审稿分别标明。限定改句须唯一命中，旧版本只读，恢复旧版会新建版本。任务最多锁定 10 段各 300 字的原句，检查覆盖涉及的原文和上一个待审版本。锁定只约束当前助手任务。
4. **提交与撤销**。单项应用和勾选多份使用原有卡片事务。一次整组最多 40 项。按生成依赖顺序核对落盘值、内存和缓存，逆序撤销。已有手改或缺少前置备选时阻止提交。改句只在旧依赖链仍成立时更新后续备选的顺序快照。组内共用回执，重载按回执还原。撤销同步撤回相应的已应用记忆。放弃、历史版本和未应用草稿不作为已确认事实。
5. **检查和试聊**。`review_card` 在本地检查卡面和当前稿，指出空项、重复、可能的提前知情、变量覆盖和人物选择问题，按开场列出试聊建议。语义判断仍需试聊核实。助手诊断只取试聊桥返回范围内的末 20 条，每条至多 320 tokens。只有消息 ID 与原文片段均匹配才标记为已匹配。修复沿用原有工具校验与预览，不自动回填剧情。
6. **本机存储**。最近的任务快照附在用户记录 `workPlan`，工具记录以 `workId` 关联，另存版本与组回执标识。恢复时合并最近会话页与该任务最近 200 条工具记录。修正或忘记来源会排除对应的要求和决定。跨卡偏好默认空，只有作者主动保存才写入本浏览器的 `stcb.assistant.authorPreferences`，上限 1200 字，清空保存即关闭。偏好会随助手请求发送给模型，切卡及切换同一浏览器内的账号仍有效。以上本机字段均不加入云端助手投影。

## 消息渲染与状态

- 权威消息在 `src/lib/store/assistantMessageStore.mjs`：`order` + `byId`，`panelBoot` 只通过 append / replace / remove / insert actions 写入；旧会话加载时补稳定 id。
- `assistantMessageViewsStore` 保存可渲染快照，`AssistantStage` 用 `message.id` 作为 key；`assistantViewModel.mjs` 的 `createAssistantMessageCache()` 按消息对象复用 Markdown 结果，只重建变化的消息。
- `assistantStore` 只保存输入、状态、弹窗等 UI；`assistantStageStore` 保存 pending / pendingHint / autoApply。输入和状态更新不会触发消息区重建。
- token 统计从 `renderMessages` 解耦并防抖，`countTokens` 带 LRU 缓存；会话变化按捕获的 card key 防抖写 localStorage，切卡前 flush 旧 key，`pagehide` flush。
- 助手回复按 **markdown** 渲染（`assistant/markdownRender.mjs`，marked 18 + 安全壳）：标题 / 列表 / 引用 / 表格 / 代码块 / 行内码 / 链接；换行保留（`breaks`）
- **安全**：原始 HTML 一律转义为文本（`<script>` / `onerror=` 不可执行）；链接仅放行 `http/https/mailto`，其余 scheme 降级纯文本；图片不加载，降级为链接文本
- 用户消息 / 工具卡 / 错误提示保持纯文本（Vue 文本插值 / 转义后 `v-html`）

## 模块

| 文件 | 职责 |
|---|---|
| `tools.mjs` | 工具注册表 |
| `risk.mjs` | none / auto / confirm |
| `reactParse.mjs` | 解析 Thought/Action |
| `executor.mjs` | barrel：`createToolExecutor` |
| `executorResolve.mjs` | `normalizeTarget` / `resolveWorldbookIndex` |
| `executorHelpers.mjs` / `executorExecute.mjs` | 搜索/lint helpers + 工具执行 |
| `characterFields.mjs` | 字段归一 |
| `session.mjs` | 会话与快照栈（按卡隔离 + 旧全局会话迁移） |
| `ragInject.mjs` | 小说 RAG 注入 |
| `turnContext.mjs`、`toolResultBudget.mjs` | 整轮历史、回执配对、分项预算和检查点 |
| `toolSelection.mjs`、`catalogSearch.mjs` | 按任务装配工具，过滤分组、排序及分页 |
| `contextManager.mjs` | 分块编码、截断与试聊预算 |
| `tokenEstimate.mjs` | Token 展示文案（计数委托 contextManager） |
| `toolTraceSummary.mjs` | 轨迹摘要 |
| `markdownRender.mjs` | 回复 markdown 渲染（安全壳） |

## 会话存储（按卡）

- 助手完整档案：本机 IndexedDB，按 `draftId` 分隔；首次迁移读取旧 localStorage 会话。历史分页、记忆与应用回执均留本机。
- 试聊（D15）：`st_v3_chat_playground_session:{draftId}` — **仅 localStorage，不上云**。
- 切卡（`card-draft-changed`）重载对应会话；任务进行中对切卡已硬禁（Action Engine），监听再做 `busy` 兜底。
- 云 bundle `assistant` 是兼容的近期安全投影，不包含本机全历史、草稿、工具执行详情、上下文快照或记忆。云端水合仅在本地档案为空时 seed。详见 [`../systems/cloud-sync.md`](../systems/cloud-sync.md)。

## 上下文预算

- 编码：`js-tiktoken`（OpenAI `cl100k_base`，浏览器/Node 可用）
- 右栏制卡助手使用当前模型的窗口。优先使用「AI 配置 → API 配置」按接口和模型保存的手动值，其次读取模型元数据，缺失时按 32,768 tokens 估算。输入预算为窗口的 95% 向下取整后扣除回复预留。回复预留为窗口的 1/8，限制在 1,024 至 8,192 之间。上下文弹窗显示系统提示、工具定义、对话与引用、工具结果及剩余额度，均为本地估算。
- 原生模式使用接口提供的参数定义，无需再拼接全文工具清单。历史、角色字段、开场白等常用能力常驻。根据所在页面、最近两次用户请求、引用及近期已用工具加载专项能力。可显式点名工具或输入「全部工具」。兼容模式附所选工具的文字说明。未提供的工具不能执行，写入与生成继续受确认和批次约束。
- 目录相关请求仅注入紧凑索引。`get_adult_catalog` 支持 `kinds` 分类别名、`groups` 精确分组、`query` 中文分词和多关键词、`id/ids`、`withSummary`、`limit`、`offset`。多关键词按 ID、标题、分组和摘要的匹配度排序。指定分组会排除无分组条目。每页默认 20 项，上限 50，下一页使用 `nextOffset`。旧的未分页结果按原查询重新过滤，仅读取存档中已有的条目。
- 每轮完成的工具结果共享扣除系统、工具定义和必要消息后的可用空间，通常最多分配 60%，正文合计目标上限 8,000 tokens。单条上限 3,500，短结果余量转给后续结果。保留最小回执、成功或失败、调用 ID 和原始结果引用。同轮已展示的目录条目按分类和 ID 去重，可补充摘要。原始本地档案不裁剪。
- 本地超限时先重算精简预算。接口明确返回上下文超限时，若能缩短，只重发一次更小的模型请求。不得重跑工具循环，阻止同一用户轮次内再次提交相同的已成功写操作。无法容纳必要内容时报告输入开销和预算，不截断用户原始指令。
- 检查点只覆盖已结束的完整用户轮次，保留当前轮与配对结果。达到输入预算的 80% 或历史达到 40 条且存在可压缩的旧轮次时生成摘要，失败不写检查点。预算不足优先舍弃最早的完整轮次，本地历史保留。
- 试聊继续走 `prepareChatCompletionMessages` 和 `contextManager.mjs` 的 `CONTEXT_BUDGET`，与右栏助手的窗口独立。
- **全项目约定**：凡「送模上下文预算 / 截断 / token 指示」一律走 `contextManager`（tiktoken）；禁止 `length/2`、`chars×2`、固定字符盲切冒充 token。字数 UI（如拆章 `charLimit`）仍可按字符，但不得当作 token 预算。

## 世界书工具（V2）

- 助手侧 JSON：**`comment`（标题）+ 可选 `type`**（与 `worldbookRegistry.OUTLINE_TYPES` / 引擎骨架一致）；`get_worldbook_list` / `get_worldbook_entry` / create·update 返回值均为该形态（含 `kind` 供调试）。
- 落盘经 `fromAiJsonEntry`：`type` → `outline_*` + `owner: user`；无 `type` → `kind: user`。禁止用 `comment` 合并键 upsert 多条。
- 分类与侧栏 family 以 `entryFamily(entry)` 为准；详见 [`../domains/st-card-fields.md`](../domains/st-card-fields.md)。

## 写入规则（摘要）

- 自动：单字段微调、单条世界书增改（`update_worldbook_entry` 支持 `indices` 多索引批量，>1 条升 confirm）  
- 确认：删除、整段覆盖、批量、整卡生成、小说全量合并、多卡删切、**成人/NTL 配置写入**（`set_adult_config` / `set_novel_adult_mode` / `set_novel_ntl_mode`）、**设置小说原文**（`set_novel_source`）等  
- **撤销覆盖**：快照含 角色 / 世界书 / MVU 设计 / 小说桶 / **成人配置（nsfw）** / **引擎选项（skeletonCount / tagContextChars）**；`undo_last_bundle` 可整体回滚  
- **不做**：头像、代导出文件、读写 API Key  
- 改卡后本地 `saveCurrentDraft` 会触发 `card-local-saved`；已登录时提示用户到卡管理「同步上云」（不自动推云）

## 小说 RAG（默认关闭）

- `state.rag.enabled` **默认 `false`**：新桶/无显式配置一律不注入；已在 AI 配置显式开启的卡保留开启
- 注入仅在 `ragOpt.enabled === true` 时执行；RAG 预览按钮同开关
- 详见 [`novel-analysis.md`](./novel-analysis.md)

工具全表以代码 `tools.mjs` 为准；产品摘要见 README。

## 长文生成

角色长文、开场白、世界书正文、小说人物档案、小说世界书，每次只调用一个生成工具写一篇。助手把这次要写的内容放进 `instruction`（已确认的设定、要写什么、不要写什么、和已有人物/物品/地点的关系）。工具再调一次模型，并带上世界与限定（世界观预设始终在内；框架、口味、姿势语言、情趣话风、NTL、成人 Canon 按开关）和已有关联索引（人物 / 地点 / 物品 / 势力 / 事件 / 规则各一行，本次任务点到的条目附截断正文）。

| 工具 | 提示词 | 篇幅 |
|------|--------|------|
| `expand_character_field` | `assistantCharField` | 按这个字段该说的话说完 |
| `rewrite_greeting` / `expand_greeting` | `assistantGreeting` | 只写用户指定的这一场；正文不含 `<initvar>` |
| `generate_worldbook_entry` | `wbSingle` | 短事实就短。输出必须带 `type`，人物为 `person`，标题用人名。人物条在 NSFW 开启时，同一条档案后另写「情欲」 |
| `expand_worldbook_entry` / `rewrite_worldbook_entry` | `wbRewrite` | 按本次任务补全。人物条同样在同一条里写「情欲」 |
| `novel_expand_character` / `novel_rewrite_character` | `novelCharExpand` | 附录 1 字段写满，关系点名已有条目 |
| `novel_expand_worldbook` | `novelWbExpand` | 至少 200 字 |

`update_character_fields` 只接受角色名、世界书名和标签。场景契约、作者注释、开场白、世界书长正文如果被塞进写入工具，调用时就改成对应的生成工具：`expand_character_field`、`rewrite_greeting`、`generate_worldbook_entry` 或 `rewrite_worldbook_entry`。同一调用里的短字段先写入。确认卡上的工具是生成工具，`instruction` 是已确认设定的方向，不是把草稿原样存成正文。`instruction` 过短时仍拒绝。若守卫仍拦住，错误回到规划让模型重选工具，不显示「应用失败」，也不结束本轮。`generate_character_draft` 与 `generate_worldbook_skeleton` 不再作为助手的长文入口。世界书单条生成/重写与面板共用 `worldbookShared` 的上下文拼装。引擎面板的分阶段生成不走这条改道。生成结果若未点名已有人物或物品，工具返回 `linkWarning`，不阻断写入。

`rewrite_greeting` / `expand_greeting` 的 `alternate` 小于当前备选条数时改这一条；等于当前条数时追加一条再生成。跳号拒绝，错误写明当前条数和下一号，这一轮结束，确认卡不留下。`update_alternate_greeting` 只改已有条目，不能追加。

开场初始值走 `set_greeting_init`，`target` 与 `rewrite_greeting` / `expand_greeting` 相同（`main`、`{ alternate: n }` 或序号）。`overrides` 只写和世界书 `[initvar]` 保底不同的路径和值；`clear: true` 从空表开始，值为 `null` 删掉一条。没有保底时拒绝，提示先生成变量。`rewrite_greeting` 写完正文后清掉这一条的旧初始值，返回 `initCleared`；`expand_greeting`、`update_alternate_greeting`、`update_character_fields` 保留。`get_character_fields` 带回 `greetingInitMain` 与 `greetingInitAlts`。

## 状态栏

助手不自己拼设计 JSON。状态栏只有这五件工具，都走面板已有的生成和写入：

| 工具 | 做什么 |
|------|--------|
| `get_statusbar` | 读主角勾选、每个人名和是否勾选、模块、额外要求、排版说明、是否已有排版、变量的路径/类型/默认值/说明。不含对局运行值 |
| `set_statusbar` | 不调模型。`selectedNames` 是勾选全集，名字必须是当前人物条目，名单外的人变为不勾。可同时改主角、模块、额外要求和排版说明。小改，自动应用 |
| `generate_statusbar_variables` | 与面板「生成」同一条路。不改已有排版 HTML |
| `edit_statusbar_variables` | 按路径整批 `set` / `add` / `remove`。不调模型，不重新生成排版。同一批路径重复、改路径名、新增缺 type/default、删不存在的路径，整批不写 |
| `generate_statusbar_layout` | `revise: false` 重新生成，`revise: true` 修改。与面板两个按钮同一条路 |

旧的 `get_mvu_state`、`infer_mvu_variables`、`upsert_mvu_design`、`upsert_mvu_variables`、`clear_mvu`、`patch_mvu_node` 不再出现在工具列表里。若仍被调用，返回失败并指出改用哪一个新工具，不写入。`draft_nsfw_statusbar` 仍是小说只读草案，不写这屏。这五件也不进试聊回流允许列表。

助手这一轮已经占着 `card.assistant.react`。生成和排版从助手进来时不再另开 `card.statusbar.generate` / `card.statusbar.layout`，停止会取消这次请求。门槛没过（没勾人、没开模块、没有变量、没有排版说明、还没有排版）时错误回到规划，同一轮里可以先 `set_statusbar` 再生成。请求没到达仍把确认卡打开，不自动再提交。

## 相关

- 卡侧桥接：[`card-builder.md`](./card-builder.md)
- 小说桥接：[`novel-workshop.md`](./novel-workshop.md)
- 试聊 runtime：[`chat-runtime.md`](./chat-runtime.md)
