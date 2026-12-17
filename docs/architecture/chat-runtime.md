# 试聊运行时对标 SillyTavern 1.18.0

> 实现库：`src/lib/chatRuntime/`  
> 目标：角色试聊在世界书触发/注入与正则管线上尽量与 **SillyTavern 1.18.0** 一致，便于验卡。

## 已对齐（本波）

| 能力 | 行为摘要 |
|---|---|
| Scan depth | 扫最近 N 条；`0` 时 selective 不扫历史，constant 仍可激活 |
| Keys | 明文子串（默认不区分大小写）；`/pattern/flags` 正则 key |
| Constant / Selective | constant 必评估；selective 需 key 命中 |
| Probability | `prob` + `useProbability` |
| Order | 激活后按 `order` 升序插入（小数更靠前/离结尾更远） |
| Secondary + selectiveLogic | `AND_ANY(0)` / `NOT_ALL(1)` / `NOT_ANY(2)` / `AND_ALL(3)` |
| @D 注入 | `position===4` 按 `depth`（0=栈底）与 `role` 插入 |
| 非 @D 槽位 | 0/1 角色定义前后；2/3 示例前后；5/6 作者注前后 |
| 递归/组 | 轻量：一轮 content 回扫；同 group 按 weight/override 择一 |
| 正则 | placement 用户/AI/世界书；markdownOnly / promptOnly；min/maxDepth |
| 宏 | `{{char}}` / `{{user}}`（常见大小写） |

## 已知差异（相对 ST 1.18.0 全文）

- **非** Prompt Manager 逐块等价；续写 system 指令为构建器实用增强。
- **向量世界书**按 selective 降级处理。
- 无全局 World Info 选择器、无 outlet、无自动化 ID / STScript。
- 扫描缓冲：`budgetTokens`（tiktoken 截断近端）；旧名 `budgetChars` 视为 token 数兼容
- 卡字段 `personality` / `scenario` / `mes_example` 仅在 state 有值时注入。
- 斜杠命令 placement、推理块完整链路未做。

## 助手核对试聊证据

助手使用试聊只读桥返回的选中消息或默认范围。诊断最多分析末 20 条，返回实际条数和省略条数。仅当消息 ID 对应的文本中存在引用的连续原句时，才标记证据匹配。未匹配的判断标为待核对，证据匹配也不代表判断正确。诊断本身不写卡。

## 上下文预算（与助手共用）

试聊发送与世界书扫描缓冲、小说 RAG / prior 拼装统一走 `assistant/contextManager`（tiktoken `cl100k_base`）：

- 总窗 **200k**；回复预留取 `max(chatMaxTokens, 8k)`
- **≥60%** 启动压缩；**≥80%** 激进压缩
- Token 指示与 Prompt 调试区显示真实 tok 与压缩档位
- **禁止**再用字符数粗估 token / 字符盲切当 token 预算

## 使用

试聊配置抽屉可调 **扫描深度**、**用户名**。调试模式可查看组装后的 messages 与激活条目。  
单测：`node --test tests/chatRuntime.test.mjs`；上下文：`tests/contextManager.test.mjs`

## 作品试玩与复测

手动推演在本地逐轮录入玩家输入与角色回复，可撤回、重置、临时覆盖变量，查看实际消息、估算用量、条目激活与条件说明。断言检查需出现或禁止出现的原文、指定条目是否激活。未设置断言时待人工判断。临时推演不计自动试玩完成。需要语义判断时可把最近六轮摘要预填给助手。

本地试聊与作品推演使用世界书初值加开场覆盖值。`workConditions.mjs` 读取历史助手回复中的 JSONPatch，支持扁平路径的 add、insert、replace、remove、delta，再应用临时覆盖值。地点读取「地点」或「世界.地点」，阶段读取「关系阶段」。事件按传入历史内最后出现的开始或结束原文判断，不受世界书扫描深度截断。未满足条件时只移除唯一匹配且完整的已落实段落，定位失败提示核对并保留原文。此后仍走常规世界书触发和预算规则。外部客户端能读取条件正文，自定义条件的运行行为取决于客户端。

`workLab.mjs` 从每个非空开场派生自由互动，加入通用或对应开场的设计用例。先本地模拟首轮，显示触发、跳过原因与上下文用量。自动试玩读取卡内世界书、对应初值、正则、试聊预设、用户名与扫描深度。自由试聊的临时复测配置、聚焦角色和历史不会带入。概率条目可能重新抽取。

确认发送前显示模型、预计请求次数和首轮输入量。每项独立运行 1 至 5 轮，每批最多 40 次生成，每次请求最多 600 个输出 token。使用用户配置的模型接口，可能计费。由任务中心取消，未完成的批次保留已完成轮次，不计作完成。报告含实际展示文本、玩家输入、命中条目、模型、用量估算和逐轮字面检查。没有断言时待人工判断。报告优先显示未通过字面检查的轮次，自动展开对应回复，原始运行顺序仍保存在本机。可对照上一批同一用例、重选匹配项复测或把证据放入助手输入框。回复不会自动写回角色卡。

## 试聊记录与选段（§6.3.6–§6.3.7 · D15）

与 **助手会话分离**；完整契约见 [`core-design-philosophy.md`](./core-design-philosophy.md) **§6.3.7**。

| 项 | 契约 |
|----|------|
| **持久化** | 主开场沿用 `st_v3_chat_playground_session:{draftId}`，备选开场使用 `st_v3_chat_playground_session:opening:{编码后的卡 ID}:{开场键}`；`messages[]` + `selection.messageIds`；**不上云** |
| **选段** | **弹窗**；一行一段、单行 preview（≤120 字）；多选后写入 `selection`；跨 Tab 保留 |
| **默认 analyze** | 无选段 → 最近 **16** 条；有选段 → 仅 `messageIds` |
| **重置试聊** | confirm → 清空 messages + selection + 持久化 |
| **fixes** | §6.3.7 允许/禁止表；apply 前校验 |
| **Episode** | IDB 只引用 `messageIds`；正文在 session |

备选键由文本和初值生成，重复项附加位置。重排唯一开场保留记录，改写后新开会话。切换开场独立载入历史、选段与聚焦人物。重置仅影响当前会话，删除卡片时清理该卡全部开场。

实现：`playgroundBoot.mjs` + 选段弹窗（与 D12 共用）。

## 试聊归档 Story（§6.3.8–§6.3.8.1 · D12）

Episode Promote **只写 Story**（章草稿 / plotLedger），不写卡。完整契约见 [`core-design-philosophy.md`](./core-design-philosophy.md) **§6.3.8**；Story 字段见 [`story-studio.md`](./story-studio.md) **「试聊归档写入」**。

| 项 | 契约 |
|----|------|
| **Episode IDB** | `chatEpisodeV1:card:{draftId}`；只存 `messageIds[]` 元数据 |
| **Promotion L0** | `promotionLogV1:card:{draftId}`；`kind: story_from_chat` |
| **MVU 快照** | Promote 时刻 `getMvuSnapshot()` → ledger `mvuSnapshot`；不回写卡 |
| **verbatim** | `formatChatTranscriptVerbatim`；格式见 §6.3.8.1 |
| **键名** | `draftId` = Story IDB 中的 `cardId`（同指） |

实现：`episodeStore.mjs` + `transcriptFormat.mjs` + Promote 弹窗（与 D15 共用选段）。

## 群像试聊（§5.3 · D2）

设计契约见 [`core-design-philosophy.md`](./core-design-philosophy.md) **§5.3**。

| 项 | Phase 1 目标 |
|----|----------------|
| **Continue** | 场景契约续写；非 `Continue as {charName}` |
| **焦点 NPC** | 配置抽屉可选；仅软提示 Continue/regenerate |
| **`{{char}}`** | 仍 = 场景标识；system 补充勿当唯一角色 |
| **多说话人** | `build.mjs` 前缀检测含 worldbook person 名 |
| **MVU** | cast 平等；Promote 快照 = 全 cast |

Continue 与焦点 NPC 按 §5.3 接在 `chatRuntime/prompt/build.mjs` 与 `playgroundBoot.mjs`。

## 成人情境复测

在试聊配置中显式选用当前面板的成人配置，并输入人物、关系对象、地点、开场和阶段。只把满足条件的配置编译为本次提示里的体系总纲；普通世界书仍按原触发规则处理。切卡清除复测条件。未启用复测时完全使用卡内世界书。此项用于对照本地试聊，不能替代外部酒馆验证。
