# 架构总览

> SoT：壳层启动、布局、状态桥、模块地图。UI 细节见 [`../ui/design-system.md`](../ui/design-system.md)；同步见 [`../systems/cloud-sync.md`](../systems/cloud-sync.md)。

## 开发启动

开发服务默认使用 `127.0.0.1:18826`。Vite 预构建 Vue 岛与主程序共享的依赖，无需等待整页模块扫描结束。Windows 下 `scripts/devVite.mjs` 为预构建中的依赖包相对脚本路径提供 Node 解析，避免 esbuild 读取磁盘根目录失败。应用源码、资源和包名仍由原解析链处理。

使用本机 API 时先运行 `npm run server:dev`，再启动 `npm run dev`。代理目标在启动时决定。显式指定的 `DEV_API_PROXY` 优先。Windows 识别到本机 8787 的健康接口属于本项目时使用回环地址，否则查询 WSL 地址。没有 WSL 时回退回环地址。其他系统默认使用回环地址。开发代理不改变生产环境配置。

## 运行形态

- **Astro 5** 静态站：`src/pages/index.astro`（主站）、`src/pages/admin.astro`（管理端）
- 无 SSR；`dist/` → 打包为 `dist-card/` / `dist-card-admin/`
- 主站所有业务视图常驻 DOM，靠 `location.hash` ↔ `data-view` 切换
- 三栏：`AppSidebar` | 主区 | `AssistantPanel`；壳层样式见 `src/styles/layout-chrome.css` + `src/lib/layout/chromeBoot.mjs`；`html/body` `overflow: hidden`，仅内层滚动

## 启动路径

| 入口 | 启动 | 说明 |
|---|---|---|
| 主站卡侧 | `src/lib/card-builder/browserApp.mjs` → `initCardBuilder()` | `index.astro` 调用；卡侧唯一 boot |
| AI 配置 | `AIPanel.astro` → `aiConfig/panelBoot.mjs`（生图：`aiConfig/imageConfig.mjs`） | 侧栏「配置」 |
| 状态栏 | `browserApp.mjs` → `registerStatusBar` → `statusBar/panelBoot.mjs`；`StatusBarPanel.vue` | 设计/预览/注入 |
| MVU 变量卡 | `browserApp.mjs` → `registerMvu` → `mvu/variableCardPanel.mjs`；`VariableCardPanel.vue` | 节点/变量/推断 |
| 试聊 | `ChatPlayground.astro` → `chatRuntime/playgroundBoot.mjs` | 助手内嵌 |
| 动效 | `GsapAnimations.astro` → `layout/gsapAnimationsBoot.mjs` | 面板入场 / 视图切换 |
| 小说工坊 | `NovelWorkshopApp` → `initNovelWorkshop()` | `src/lib/novel/browserApp.mjs` |
| 小说创作 | `StoryStudioApp` → storyStudio boot | `src/lib/storyStudio/` |
| 管理端 | `src/lib/admin/browserApp.mjs` → `adminBoot.mjs` | 独立页 `/admin` |
| API | `server/src/index.mjs` | Express + Couch；systemd 部署 |

## 状态与持久化

- **无** Redux/Pinia：`window.__get*__` / `__set*__` + `CustomEvent`
- 常用事件：`card-builder-data-changed`、`card-draft-changed`、`nsfw-config-changed`、`app-view-changed`
- localStorage：草稿、AI 配置、提示词覆写、助手会话、**试聊 transcript**（`st_v3_chat_playground_session:*`，**不上云**）
- IndexedDB：`st-card-builder`（小说桶、头像 blob）；云端经 `/api/data` REST（可选登录）

## 模块地图（摘要）

```
src/lib/
├── card-builder/     制卡：state / stateMachine / panels / initCardBuilder
├── worldbook/        世界书 V2：registry / entryBridge / UI 标签；草稿 truth 为 id+kind+owner+ownerSlot+displayName
├── novel/            小说工坊：分析管道、实体、RAG、面板
├── storyStudio/      小说创作：图谱/大纲/写作/分享
├── assistant/        右栏助手：tools / risk / react / executor* / contextManager / session
├── sync/             云端 REST 客户端、outbox、密钥加密
├── adult/            NSFW/NTL/载体/恶堕目录与拼装（数量以代码为准）
├── admin/            管理端：adminShared / adminViews / adminBoot
├── statusBar.mjs     barrel：statusBarCatalog + statusBarBuild
├── statusBar/        状态栏面板 boot（`panelBoot.mjs`）
├── layout/           壳层 chrome + GSAP boot
├── aiConfig/         AI 配置面板 boot + AiEngineModal boot
├── chatRuntime/      试聊与 ST 运行时对齐（含 `playgroundBoot.mjs`；D15/D12 待：`episodeStore`）
├── promotionLog.mjs  （D16 待建）跨层 Promote L0 append-only
├── mvu/              MVU 设计/变量节点桥与视图（`variableCardPanel.mjs` + `variableCardViewModel.mjs`）
├── aiTaskCenter.mjs  全局 AI 任务队列
├── actionEngine/     全站操作注册 / 策略互斥 / apply
└── promptCanon.mjs / promptStore.mjs

server/src/
├── auth/             Discord + 邮箱 + Session
├── sync/             旧 /api/sync（410）
├── data/             /api/data/* 产品化存取
├── share/            卡/小说分享
├── admin/            /api/admin/*
└── couch.mjs         用户库、注册表、email-auth
```

子系统深读：

- **核心设计思想**（制卡 / 工坊 / 试聊 / 创作如何融合；已决契约在 §6）→ [`core-design-philosophy.md`](./core-design-philosophy.md)
- 操作引擎 → [`action-engine.md`](./action-engine.md)
- 卡侧 → [`card-builder.md`](./card-builder.md)
- 小说工坊 → [`novel-workshop.md`](./novel-workshop.md)、[`novel-analysis.md`](./novel-analysis.md)
- 助手 → [`assistant.md`](./assistant.md)
- 小说创作 → [`story-studio.md`](./story-studio.md)
- 试聊 → [`chat-runtime.md`](./chat-runtime.md)

## 硬约束（全局）

1. 作者注释字段是 **`creatorNotes`**（不是 ST `postHistoryInstructions`）→ [`../domains/st-card-fields.md`](../domains/st-card-fields.md)
2. NSFW/NTL UI 入口是 **AdultConfigPanel（侧栏成人配置）**，不是 CharacterPanel → [`../domains/nsfw-ntl.md`](../domains/nsfw-ntl.md)
3. 行内操作按钮用 **`btn-inline`** → [`../ui/design-system.md`](../ui/design-system.md)
4. 浏览器云端地址走 **`PUBLIC_API_URL` + `/api/data`**；Couch 仅服务端 `COUCHDB_URL`，勿把 `127.0.0.1` 发给前端 → [`../systems/cloud-sync.md`](../systems/cloud-sync.md)
5. **写操作门禁**走 Action Engine（`src/lib/actionEngine`）：禁止面板私自 `disabled` 当互斥真相源；重任务进行中对切卡/删卡等 **硬禁** → [`action-engine.md`](./action-engine.md)

## 验证

```bash
npm test && npm --prefix server test && npm run build
```
