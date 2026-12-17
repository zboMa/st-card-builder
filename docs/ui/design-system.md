# 全站视觉 · 夜庭 Nocturne Atelier

### 作品设计面板

概览折叠展示设计落实状态和世界书检查。正文对照保留当前正文、整理片段、上次落实版本和可编辑的最终全文。条件编辑、手动推演、状态栏变量编辑均使用共享表单控件，按容器宽度换列，预览与确认分开。手动推演标明不调用模型，交给助手时仅预填。

制卡侧栏保留一个入口。一级导航复用 `.ui-tabs`，分为创作设计、试玩与复测、分支与合并、样稿与偏好。创作设计下的六个视角使用文字导航，并以下划线及 `aria-pressed` 指示当前项。卡名与保存操作放在面板标题行。编辑区按条件、行动和后果排列，宽度不足时按相同顺序纵向阅读。

表单使用明确的输入类型和共享主题色。动态下拉菜单使用 `.cs-native-skip`，交给 Vue 或试聊模块维护选项。分支和样稿按容器宽度切换为双栏或单栏对照。试玩报告优先展示字面检查未通过的轮次，其他回复可按需展开。行内操作沿用 `.btn-inline`，结果走 `appFeedback`。

助手任务栏按已完成和已应用的步骤显示进度，跳过项不进分母，待审稿单独计数。最新一批稿件可自动续接时显示「应用并继续」，展开任务可选「本次仅应用」。已有任务也可以从任务区手动恢复。

消息区按制卡目标命名草稿。新增直接展示新稿。修改可切换新稿、原文与逐行差异，删除和清空需明确提示。长文本在消息内展开，应用成功后折叠为摘要，点击标题重新查看。单目标只放一个定位按钮，分组撤销标明影响份数。连续读取记录和压缩摘要折叠展示，用户消息仅在有检索内容时显示检索入口。输入与操作栏共用焦点边框。追加长稿前根据原有阅读位置决定是否跟随，回看历史时保留当前位置。试聊开场与配置入口共用标题行，单开场隐藏选择器。试聊组件在全局样式块开头导入 `chat-playground.css`，避免后置导入被 PostCSS 忽略。

### 作用范围与体系更新预览

「世界与限定」的场景预览、条目编辑和试聊配置的情境复测共用 `details.adult-scope`。五个通用条件取自 `selectionScope.mjs` 的 `scopeFields`，标签放在 `input.ui-input[type="text"]` 上方。`.adult-scope__fields` 按容器宽度排版，默认五列，宽度降至 48、31、16 rem 时依次切换为三列、两列、单列。两列时「关系阶段」独占最后一行。条目专属字段另起一组，按可用宽度换行。

场景预览用 `.ui-status-tip` 标明「适用」或「未满足」，并显示未满足的条件。没有可预览条目时用 `.ui-hint` 提示。体系更新预览在总纲操作下方、场景预览之前展开，重写档案的选项旁标明覆盖风险。

> SoT：本文 + `src/styles/ui-patterns.css` + `src/styles/tokens.css`。索引见 [`../README.md`](../README.md)。

SillyTavern 卡片构建器壳层设计 token。状态栏面板用壳层 token 与 `.ui-step-pill`；`src/lib/statusBarThemes/` 不再进入面板。

**壳层换肤**：11 套主题（含亮色「暖纸」「手账」；翠竹、鲜果已移除）。**实施 SoT 见 [`theme-scenes-v3-final.md`](./theme-scenes-v3-final.md)** 与 `src/lib/theme/`。`html[data-app-theme]` + `html[data-app-scene]` + 分级 `data-scene-tier`；侧栏「外观」→ 主题馆 Modal；持久化 `st_v3_app_theme` / `st_v3_scene_fx`。未保存过主题时默认是暖纸；已经选过的主题保持原选择。夜庭仍在主题馆里。

**所有 UI 变更须遵循本文档。** 新增控件优先复用 `ui-patterns.css` 共享类，禁止在局部再发明一套 tip / 搜索 / 行内按钮。

---

## 审美方向

- **基调**：略抬亮深靛底 + 双层雾紫光晕（透气、不赛博）
- **Accent**：`--color-accent` 雾紫玫瑰（低 chroma · OKLCH 310°）
- **材质**：侧栏 / 主面板 / 右栏助手统一轻磨砂玻璃（高透明 + 内高光边）
- **动效**：克制；粒子与任务徽章脉冲在 `prefers-reduced-motion: reduce` 下关闭
- **视图切换**：`GsapAnimations.astro` 仅对首屏视图播放入场；切换 `app-view-changed` 时立刻 `ensurePanelsInteractive`，清除 `opacity` / `clip-path` 残留，**面板须立即可点**
- **数据同步**：正则/酒馆面板写回默认 `silent`；MVU 预览扩展未变时不写，避免刷新循环

---

## 交互设计原则（设计师视角）

1. **一眼一层**：同一视区只有一个主任务；状态反馈贴在对象上（卡片角标），不抢工具条/筛选区。
2. **就地操作**：能点对象本身完成的事，不另开图标（例：点名称重命名）。
3. **密度一致**：卡片底栏所有操作同一行、同一高度；图标操作用 `btn-icon--sm`，文字操作用 `btn-inline`。
4. **控件同源**：搜索、空态、tip、角标全站同一套视觉，禁止「这一页一个样子」。
5. **错误可点**：检查/告警用紧凑角标 + 数字；详情进弹窗，不用全宽横条挡筛选。
6. **主栏无死区**：主内容区面板默认 **全宽铺满**（`width: 100%; max-width: none`）。禁止给整页面板设 `max-width: 960px` 之类留下右侧空白。长文可读宽度只约束正文列（如阅读区 `.ss-read-page`、写作 textarea）。

---

## 文本分层（强制）

| 层级 | 用途 | 类名 | 规格 |
|------|------|------|------|
| 标题 | 面板 h2 / 卡片名 | 原生 h2 / 覆盖层标题 | 面板标题用 `panel-header`；卡片名加粗、可截断 |
| 正文 | 表单内容、列表正文 | 默认 text | `--color-text` / `--color-text-secondary` |
| 面板导语 | 标题下一段说明 | `.ui-panel-lead` | ≈0.78rem muted；**一块即可**，勿堆第二段正文 |
| 行内 tip | 跟在 label 后 | `.ui-hint.ui-hint--inline` | ≈0.66rem；**同行**，不换行成第二段 |
| 强调 tip | 规则/禁忌说明 | `.adult-pref-tip` 或 `.ui-pref-tip` | 左色条 + 柔底 |
| 状态 tip | **仅 inline 白名单**（见下） | 绑控件/弹窗进度，非操作结果 |
| 元信息 | 更新时间、发布态 | 覆盖层 / `.ui-meta` | ≈0.7rem muted |

**禁止**：用正文字号写 tip；把 tip 单独撑成整行横条挡交互；在 label 下一行再放一段可缩短的 tip（能放同行就放同行）。

---

## 标准控件模式

### 搜索

列表筛选统一使用 **世界书同源** 搜索条：

```html
<div class="ui-search-bar wb-search-bar">
  <span class="ui-search-icon wb-search-icon" aria-hidden="true">🔍</span>
  <input class="ui-search-input wb-search-input" type="search" … />
  <button type="button" class="ui-search-clear wb-search-clear" hidden>✕</button>
</div>
```

- `.ui-search-*` 与 `.wb-search-*` 为同一视觉（双类名兼容旧面板）。
- 作用域芯片（标题/触发词…）仅世界书需要时使用 `.wb-search-scope`。
- **例外**：后台 admin 工具条极窄搜可保留 plain input，并在 PR 注明。

### 空态

居中 + tip 视觉，禁止左上角灰正文：

- `.ui-empty-tip`（或既有 `.wb-entries-empty` / `.card-manager-empty` / `.ss-empty--panel`）
- 虚线边 + accent 柔底 + 居中文案

### Label + tip

```html
<div class="char-tags-label-row"><!-- 或 .ui-label-row -->
  <label>…</label>
  <span class="ui-hint ui-hint--inline">…</span>
</div>
```

### 行内跳转 / 补齐

跟在说明文字后，用链接按钮（如 `.ai-engine-link-btn`），**不单开一行**。

### 按钮层级

| 层级 | 类 | 场景 |
|------|-----|------|
| L1 主 CTA | `.btn-primary` | 发送、开始、保存全部 |
| L2 面板工具 | `.btn-panel-tool` / `.btn-ai-engine` / `.btn-fetch` | 顶栏次要入口 |
| L3 行内文字 | `.btn-inline`（含发布/分享/增版） | 与图标同排的文字操作 |
| L4 元数据 | `.btn-meta` | 版本 bump、极次要 |
| 图标 | `.btn-icon` / `.btn-icon--sm` | 复制、导出、删除 |

同一区域 **仅一个** `.btn-primary`。  
卡片底栏 **禁止** 再用大块 `.btn` / `.btn-sm` 做发布/分享。

`.adult-btn-compact` 作为 `.btn-inline` 的别名保留，旧面板可渐进替换。单独的 `.btn-inline`（不带 `.btn` / `.btn-primary` / `.btn-text`）用强调色浅底、字色和边，避免掉回浏览器默认按钮。

### 封面卡信息叠放

预览卡（角色卡管理）：

1. 名称 + 元信息叠在封面**下沿**（渐变遮罩），不单独占一块正文区。
2. 角标（检查 / 当前 / 版本）在封面**右上**，同一尺寸体系。
3. 底栏仅操作：左图标组（复制 / 删除）、右「云快捷（按状态）+ 更多」⋯，**一行**；更多菜单挂 `document.body` + `position: fixed`，避免卡片 `overflow: hidden` 裁切。云快捷仅额外入口，⋯ 内云菜单项不变。
4. 点名称 → 重命名；点封面其余区域 → 打开；不设独立重命名图标。
5. 标签筛选浮层：竖排可滚动列表，挂 body（高 z-index），避免被卡片网格盖住。
6. 操作反馈：**统一走 `appFeedback`**（SoT：`src/lib/ui/appMessage.mjs`）；禁止新增 `#*Tip` / 面板底栏写操作结果。普通成功/短警告 → **message toast**；失败/需阅读/长文/进行中（非 AI 任务）→ **notification**；**禁止** `alert` / `confirm` / `prompt`（角色卡管理走自定义对话框）。管理端原因用页内对话框，不用 `confirm`。

管理端是全视口：顶栏和左菜单留在视口里，只滚右侧内容。禁止把 `html` / `body` 改成整页滚动。列表是带标签的查询、一个主按钮「查询」、表格和「共 N 条」。查询用普通 input，但必须走壳层字段（表面、边、圆角、焦点环），`search` / `email` 与 `text` 同一套。主按钮跟标题或查询放在一起，不甩到宽屏另一头。行内操作用 `.btn-inline`。列表空行用 `.admin-empty`（虚线居中的 `.ui-empty-tip` 不放进表格）。没有权限的按钮不出现。

#### 操作反馈路由（强制）

| 通道 | API | 何时用 |
|------|-----|--------|
| Toast | `ctx.showAppMessage` / `appFeedback({ channel:'toast' })` | 短句成功、轻量 warn |
| Notification | `ctx.showAppNotification` / `appFeedback({ channel:'notify' })` | `level:'error'`、`important:true`、长文案、账户登录失败、进行中（导入/同步等） |
| 任务中心 | `ctx.runTracked` / `__aiTaskCenter__` | 可取消 AI/长任务；**开始时** `notifyAiTaskStarted`（已实现于 `aiTaskCenter.run`）+ 列表进度。列表一行是当前步骤摘要（阶段、对象、结果）。点标题看每步输入和输出；单侧过长会截断，更早步骤只留摘要 |
| Inline 白名单 | `FEEDBACK_INLINE_IDS` | 仅上下文态：`syncStatusLine`、`vcStatus` 基线、弹窗内 `aiStatus`/`imgGenStatus`/`auditStatus` 等。助手标题 `#assistantStatusTip` **不是**反馈通道：只在进行中显示「正在思考…」「等待确认大改…」，闲置隐藏，绿点表示就绪/忙碌 |

**调用约定**

- 制卡/小说：`ctx.appFeedback({ message, level, channel?, title? })` 或 `ctx.feedbackFromKind(text, 'ok'|'warn'|'err')`。
- 无 ctx（boot 脚本）：`appFeedback(null, opts)`。
- **`channel:'auto'`（默认）**：error/important → notify；正文 >120 字或含换行 → notify；否则 toast。
- 同一操作 **禁止** toast + notification + inline 三响；进行中 **不要** 再写「正在…」内联 tip（AI 任务靠 notify + 任务中心）。
- **前置门控（未配 AI、小说管线未就绪等）**：进页 **不** disabled / title / 横幅 / notify；按钮保持可点，仅在用户点击时由 Action Engine `engineTryAllowed` 等 **toast 一次**。
- **云账户探测**：无本地登录标记时不请求 `/api/auth/status`；曾登录且探测失败时再 notify + 账户区 inline 文案。

实现与样式：`#appToastHost` / `#appNotifyHost`（`index.astro` 全局 CSS）。

小说管理无封面时：标题可点重命名；操作行规则与上相同。

### 状态角标（检查）

- 贴在对象上（当前卡右上，位于「当前」左侧）。
- 尺寸对齐其它角标；错误视觉（危/警色）+ 图标 + 数字。
- 点击打开详情弹窗；全宽横条不得挡筛选/下拉。

---

## Token 文件

| 文件 | 说明 |
|------|------|
| `src/styles/tokens.css` | 入口：`tokens-base.css` + `tokens-themes.css` + `theme/scenes.css` |
| `src/styles/tokens-base.css` | 间距、圆角、字体、动效 |
| `src/styles/tokens-themes.css` | 11 套 `[data-app-theme]` 语义色（暖纸、手账为亮色） |
| `src/styles/theme/scenes/*.css` | `[data-app-scene]` 装饰层。暖纸无场景层；手账为点阵纸 |
| `src/styles/ui-patterns.css` | 共享 UI 类（chip、工具条、按钮层级、搜索、空态、文本分层） |
| `src/styles/layout-chrome.css` | 壳层布局、三栏、移动端抽屉、`.panel` / `.btn` 基线（从 Layout 外提） |

由 `Layout.astro` 全局 `@import`（含 `layout-chrome.css`）。

| Token | 用途 |
|-------|------|
| `--color-paper` | 页面底色 |
| `--color-surface` / `--color-glass` | 侧栏、面板背景 |
| `--color-surface-inset` | 嵌套分区 |
| `--color-accent` | 主按钮、选中态 |
| `--color-chip-bg` / `--color-chip-border` | 标签 pill |
| `--color-msg-user-bg` / `--color-msg-char-bg` | 试聊气泡 |
| `--color-success-soft` / `--color-warning-soft` | 语义色浅底 |
| `--color-text` / `--color-text-muted` | 正文 / 次要 |
| `--color-border-subtle` | 分割线、输入框边 |
| `--radius-sm` / `--radius-md` / `--radius-lg` | 10 / 14 / 20px |
| `--space-*` | 4pt 间距 |
| `--font-sans` / `--font-mono` | sans / 等宽 |

---

## 共享 UI 类（ui-patterns.css）

| 类名 | 用途 |
|------|------|
| `.panel-header` | 面板标题行 + 右侧徽章 |
| `.form-section` | inset 嵌套表单块 |
| `.ui-panel-lead` | 面板导语（标题下） |
| `.ui-label-row` | label + 行内 tip |
| `.ui-search-bar` (+ `.wb-search-bar`) | 标准搜索条 |
| `.ui-empty-tip` | 居中空态 tip |
| `.ui-pref-tip` / `.adult-pref-tip` | 强调 tip |
| `.ui-chip` / `.char-tag-chip` | 可移除标签 |
| `.chip-list` | 标签列表 |
| `.toolbar-row` | 输入 + 小按钮横排 |
| `.btn-primary` / `.btn-ghost` / `.btn-toolbar` | 主/次/工具条 |
| `.btn-panel-tool` / `.btn-ai-engine` / `.btn-meta` | L3–L4 |
| `.btn-inline` / `.adult-btn-compact` | 行内紧凑文字按钮 |
| `.btn-icon` / `.btn-icon--sm` | 图标按钮 |
| `.ui-hint` / `.ui-hint--inline` / `.ui-status-tip` | 说明 / 行内 / 状态 |
| `.ui-tabs` / `.ui-slider` / `.ui-pill-btn` | Tab / 滑条 / pill |
| `.btn-danger` / `.btn-text` / `.btn-warning` | 危险填充 / 文字按钮 / 警告 |
| `.ui-icon-btn` | 方图标按钮；`.entry-icon-btn`、`.novel-icon-btn` 同色 |
| `.ui-segmented` | 分段切换；`.assistant-mode-switch` 用同一套表面 |
| `.ui-menu` | 菜单面；`.card-more-popover`、`.card-version-popover` 同色 |
| `.ui-timeline` | 版本/事件流；版本浮层条目带圆点 |
| `.ui-tag` | 标签；`.wb-scope-tag`、`.ui-chip`、`.card-manager-tag-chip` 同色 |

---

## 通用控件

页面不另装组件库。类名就是控件。颜色只读主题变量（`--color-surface*`、`--color-accent*`、`--color-danger*`、`--color-scrim`、`--color-border`、`--color-on-accent`）。浅底危险/警告用 `--color-danger-soft` / `--color-warning-soft` 配 `--color-danger` / `--color-warning`。实心危险钮、失败计数用 `--color-on-danger-fill`；实心警告钮用 `--color-on-warning`。封面深色遮罩上的字只用 `--color-on-media`（不跟主题翻转）。两种尺寸：行内、封面、工具条用紧凑；表单和对话框用壳层字段（padding 10px）。不另做大号按钮。一个区域仍然只有一个 `.btn-primary`。

旧类名是别名，已有 HTML 直接吃到新颜色。

| 控件 | 类 | 用法 |
|------|----|------|
| 按钮 | `.btn-primary` / `.btn-ghost` / `.btn-text` / `.btn-danger` / `.btn-warning` / `.btn-inline` | 悬停用 `--color-accent-soft-hover`。危险填色配 `--color-on-danger-fill`；警告填色配 `--color-on-warning` |
| 图标按钮 | `.btn-icon`、`.ui-icon-btn`、`.entry-icon-btn`、`.novel-icon-btn` | 方或圆。危险态 `.is-danger`：常显浅底，悬停填危险色、字用 `--color-on-danger-fill` |
| 输入 | `input` / `textarea` / `number` | 壳层字段。错误态靠边框危险色 |
| 搜索 | `.ui-search-bar`（`.wb-search-bar` 同控件） | 底 `--color-surface-input`，带清除 |
| 下拉 | 壳层 `select`，可搜索走 `chromeBoot` | 面板 `--color-surface-elevated` |
| 勾选 / 开关 | `checkbox` / `radio` | `accent-color: var(--color-accent)` |
| 滑条 | `.ui-slider` | 轨道 `--color-slider-track` |
| 上传 | `.avatar-upload`、`.novel-dropzone` | 按钮或拖放区 |
| 标签 | `.ui-chip`、`.ui-tag`、`.wb-scope-tag` | 只读 / 可勾 / 可关。选中 `--color-accent-soft` |
| 徽标 | `.novel-sync-badge` 等 | 成功 / 警告 / 默认走语义浅底 |
| 空态 | `.ui-empty-tip` | 面板空。管理端表格用 `.admin-empty` |
| 菜单 | `.ui-menu`、`.card-more-popover`、`.card-version-popover` | 一项一悬停，悬停 `--color-accent-soft` |
| 时间线 | `.ui-timeline`、版本浮层条目 | 圆点 + 行，不是另一套菜单皮 |
| 树 | 管理端菜单表 | 缩进行，仍是表 |
| 折叠 | 世界书条目展开 | 行内图标按钮 |
| 表格 + 分页 | 管理端列表 | 结构不动，颜色走变量 |
| 分段 | `.assistant-mode-switch` | 轨道 `--color-surface-inset`，选中 `--color-accent-soft` |
| 步骤 | `.ui-step-pill` | 状态栏四步 |
| 提示 | `.ui-pref-tip` | 不另做横幅体系 |
| 对话框 | `.ui-modal-dialog`、`.wb-modal-dialog`、`.novel-modal-dialog`、`.code-window` | 面 `--color-surface` / `--color-surface-elevated`，遮罩 `--color-scrim` |
| 抽屉 | 移动侧栏、助手栏 | 已有 |
| 反馈 | `appFeedback` | toast / notification / 任务中心。不另做第三套 |

不做日期、时间、日历、级联、穿梭、提及、评分、取色、引导、锚点、回到顶部、水印、二维码、悬浮按钮。产品没有这些交互。

状态栏右侧「时辰 / 天象」预览是导出皮，不跟着应用主题改色。壳上的按钮和表单仍走上面这套。

---

## 组件约定

1. **新样式**优先用 `var(--*)` 与 ui-patterns 类，避免散落 hex。
2. **侧栏**：线性 SVG 图标，不用 emoji 作结构导航。
3. **面板标题**：纯文字 h2 + `panel-header`。
4. **状态栏**：四步同屏，竖线用 `var(--color-accent)`，序号复用 `.ui-step-pill`。顶栏只有查看提示词和样例楼层。变量、排版的生成按钮在各自标题行右侧，用 `.btn-inline`。右侧「预览 / 变量 / 注入脚本」复用 `.assistant-mode-switch`。
5. **AI 助手任务区**。消息上方使用收起的原生 details，摘要展示任务完成数、待审份数和检查项。展开区独立滚动，最高取 42vh 与 360px 的较小值。用 `.btn-inline` 提供分步操作、版本对比、改句、锁定和多选应用。原始预览保留在消息流中，整组应用后的撤销按钮标明整组份数。检查与偏好在无任务时也可从这里访问。
   输入区仍以同一个 `.btn-icon--primary` 发送或停止，Enter 发送。
6. **角色卡 / 小说管理**：底栏图标 + `btn-inline` 发布簇同行；点名重命名；检查用角标。
7. **小说创作（story-studio）**：五视图面板全宽铺满主栏；**操作在面板右上角**；空态用居中 tip；阅读正文列可限宽。图谱用 G6（同小说分析）；大纲标题点击编辑；写作主 CTA「写作」统一模式配置 + 流式正文 + 步骤/任务中心进度；同质操作不并排堆按钮；写作/阅读章导航在正文下方共用 `.ss-read-nav`；写作目录左侧滑出；阅读模式用 `.ss-mode-menu`；配置/向导弹窗用 `.ss-studio-modal`（主题 token）；反馈用 message toast。
8. **移动壳（≤900px）**：底栏 `.app-mobile-modbar`（上一个 · 当前模块名 · 下一个）；点模块名打开侧栏抽屉；自定义 select 搜索框不默认 focus（避免弹键盘）。

---

## 相关文件

- `src/layouts/Layout.astro` — 壳层 HTML + `@import` tokens/ui-patterns/layout-chrome
- `src/lib/layout/chromeBoot.mjs` — 可搜索下拉 portal（从 Layout 外提）
- `src/components/AppSidebar.astro` — 导航
- `src/components/CardManagerPanel.astro` — 角色卡网格
- `src/components/CharacterPanel.astro` — 标签区 form-section + chip
- `src/components/WorldbookPanel.astro` — 搜索控件源模式
- `src/components/AssistantPanel.astro` — 底栏按钮层级（壳 + 样式；逻辑见 `panelBoot.mjs`）
- `src/components/novel/NovelWorkshopStyles.astro` — 小说工坊
- `tests/designTokens.test.mjs` — token / 共享类契约
