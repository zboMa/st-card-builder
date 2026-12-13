# AGENTS.md — ST Card Builder

Agent / 贡献者契约。**详细规则只维护在 `docs/` 真相源（SoT）**；改行为须同 PR 更新对应 SoT。

## 文档入口（必读）

→ **[`docs/README.md`](docs/README.md)**（索引 + SoT 表）

凡新增、改写或审校本项目的成人正文、口味、姿势、话术、NTL、恶堕、纯爱，或修改生成这些内容的提示词、世界书和模板，动手前必须阅读[成人正文写作标准及定稿示例](docs/guides/catalog-quality-standards.md#成人正文写作标准)。此项同样适用于局部改句和已有内容的优化。

| 主题 | SoT |
|---|---|
| UI | [`docs/ui/design-system.md`](docs/ui/design-system.md) + `src/styles/ui-patterns.css` |
| 认证 | [`docs/systems/auth.md`](docs/systems/auth.md) |
| 同步 / Couch | [`docs/systems/cloud-sync.md`](docs/systems/cloud-sync.md) |
| NSFW / NTL | [`docs/domains/nsfw-ntl.md`](docs/domains/nsfw-ntl.md)（数量以 `src/lib/adult/**` 为准） |
| ST 字段 | [`docs/domains/st-card-fields.md`](docs/domains/st-card-fields.md) |
| 架构总览 | [`docs/architecture/overview.md`](docs/architecture/overview.md) |
| Story 千章规模 | [`docs/architecture/story-scale.md`](docs/architecture/story-scale.md) |
| 核心设计思想 | [`docs/architecture/core-design-philosophy.md`](docs/architecture/core-design-philosophy.md) |
| Vue 迁移规范 | [`docs/architecture/vue-migration.md`](docs/architecture/vue-migration.md) |
| 部署 | [`docs/ops/production.md`](docs/ops/production.md) |

## Quick commands

```bash
npm run dev              # Astro → http://127.0.0.1:18826/
npm run build            # → dist/ + dist-card / dist-card-admin
npm test                 # tests/**/*.test.mjs
npm --prefix server test # server/tests
npm run server:dev       # API :8787
npm run couch            # 本地 CouchDB
```

提交前：`npm test` 然后 `npm run build`（涉及 API 时再跑 `npm --prefix server test`）。无 lint/typecheck/pre-commit。

## 硬约束（不可违反）

0. **先方案、后确认、再执行**：任何 edit/有副作用命令前须先给完整方案；须用户当条 **`确认` / `确定` / `执行`**（等同义）且**上一则助手回复必须是该方案**；对方案有讨论或未出方案时**严禁动手**。仅只读无需确认。细则见 `.cursor/rules/confirm-before-code.mdc`。
1. **UI**：行内操作用 `.btn-inline`；复用 `ui-patterns.css`；禁止另起一套 tip/搜索/大按钮。**操作结果反馈**统一 `ctx.appFeedback` / `appFeedback`（toast + notification），见 [`docs/ui/design-system.md`](docs/ui/design-system.md)「操作反馈路由」。
2. **作者注释字段** = `creatorNotes`（勿用 `postHistoryInstructions` 当独立字段）。
3. **NSFW/NTL UI 入口** = 侧栏「成人配置」`AdultConfigPanel`（不是 CharacterPanel；小说原始资料无此 UI）。
4. **浏览器云端** = `PUBLIC_API_URL` + `/api/data/*`；Couch 仅服务端 `COUCHDB_URL`，禁止把 `127.0.0.1` 发给前端。
5. **JS**：源码一律 `.mjs` + ESM；Astro 无 SSR；测试直跑 Node，无 DOM。
6. **`SecurityCordon`** 是故意软锁，勿随意删除。
7. **写操作 / 重任务互斥** = Action Engine（`src/lib/actionEngine` + [`docs/architecture/action-engine.md`](docs/architecture/action-engine.md)）；新写入口必须 `register`；禁止面板私自 `disabled` 当门禁真相源；进行中任务对切卡/删卡等 **硬禁**（取消只走任务中心）。

## 架构一句话

Astro 5 静态 SPA；三栏布局；状态靠 `window.__get*__` / CustomEvent；卡侧 `initCardBuilder()`、小说 `initNovelWorkshop()`、管理端独立 `/admin`；可选云端 = Express + Couch（REST `/api/data`，浏览器不直连 Couch）。模块地图见 [`docs/architecture/overview.md`](docs/architecture/overview.md)。

## 关键目录（速查）

| Path | Purpose |
|---|---|
| `src/lib/card-builder/` | 制卡 boot + panels |
| `src/lib/novel/` | 小说工坊 |
| `src/lib/storyStudio/` | 小说创作 |
| `src/lib/assistant/` | 右栏助手 |
| `src/lib/sync/` | 云同步客户端 |
| `src/lib/adult/` | NSFW/NTL 目录与拼装 |
| `src/lib/admin/` | 管理端客户端 |
| `server/src/` | API：auth / sync / share / admin / couch |
| `src/styles/tokens.css` / `ui-patterns.css` | 设计 token + 共享控件 |
| `deploy/` | systemd / compose / nginx 示例 |

## Quirks

- GSAP 经 CDN 全局注入；G6 仅客户端图谱。
- AI 密钥在 localStorage；上云须口令加密（账户页「云同步」区块）。
- `pagehide` / `visibilitychange` 会 flush 卡与小说工坊 debounce 存盘——改保存逻辑要小心。
- 卡云状态以 `contentRev` / `syncedContentRev`（+ `bundleTouch`）为准；旧卡回退 `localSyncedAt` vs `updatedAt`（列表渲染勿伪造 `updatedAt`）。
- **有** CI（`.github/workflows/deploy.yml`）与 Docker Compose（Couch）；细节见 ops 文档。
