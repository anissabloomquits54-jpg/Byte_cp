# AgentHub 需求覆盖矩阵

## 2026-06-10 移动端同步状态

| 项目 | 当前实现 | 证据 | 状态 |
| --- | --- | --- | --- |
| 移动端离线同步码 | 桌面端生成 `AGENTHUB_SYNC_V1` 快照码，手机端导入后展示电脑端会话列表、聊天消息和 artifact 数量。 | `src/pepa-ui.ts`, `src/pepa/desktop/app.js`, `mobile/android-agenthub/app/src/main/java/local/pepapico/agenthub/mobile/MainActivity.java`, `src/test-agenthub-mobile.ts` | 已覆盖 |
| 同步成功截图 | 已保存手机端导入后查看“新的 Agent 群聊”的成功截图。 | `deliverables/agenthub-doc-assets/agenthub-mobile-sync-success.jpg` | 已覆盖 |
| 实时跨端同步 | 代码保留 `AGENTHUB_SYNC_URL` 公网同步入口；当前未部署免费/公网服务器，因此交付版以离线快照为稳定演示方案。 | `scripts/build-agenthub-android-apk.ps1`, `docs/agenthub-mobile-app-guide.md` | 部署待配置 |

来源文档：`C:\Users\18850\Downloads\AgentHub-_多Agent协作平台设计.docx`

验证命令：

```powershell
npm run build
npm run test:agenthub
npm run test:agenthub:web
npm run test:agenthub:docs
npm run agenthub:demo
npm run agenthub:verify
npm run agenthub:web
```

## 功能覆盖

| 需求 | 当前实现 | 证据 | 状态 |
| --- | --- | --- | --- |
| IM 聊天式交互 | 三栏 Web 工作台：会话/联系人、聊天流、产物检查器 | `src/agenthub/web/index.html`, `src/agenthub/web/app.js` | 已覆盖 |
| 对话列表：新建、置顶、归档、搜索、最近活跃排序 | JSON store 提供 pin/archive/search；Web 端提供操作入口 | `src/agenthub/store.ts`, `src/agenthub/web/app.js` | 已覆盖 |
| 新建对话时选择或指定 Agent | Web 端新建对话面板可勾选 Agent，单聊只取一个 Agent，群聊可多选 | `src/agenthub/web/index.html`, `src/agenthub/web/app.js` | 已覆盖 |
| 单聊模式 | 单聊 conversation 固定路由到所选 Agent | `src/agenthub/orchestrator.ts`, `src/test-agenthub.ts` | 已覆盖 |
| 多会话并行 | 会话列表 + 中部并行会话窗口展示多个活跃会话缩略窗 | `src/agenthub/web/app.js`, `src/agenthub/web/styles.css` | 已覆盖 |
| 群聊协作：@ 指定 Agent | Orchestrator 解析 `@Claude Code`、`@Codex`、`@OpenCode` 并分派 | `src/agenthub/orchestrator.ts`, `src/test-agenthub.ts` | 已覆盖 |
| 群聊协作：自动分派 | 基于关键词分派 UI、代码、部署任务 | `src/agenthub/orchestrator.ts`, `src/test-agenthub.ts` | 已覆盖 |
| 上下文连续 | 每个 conversation 持久化历史消息，运行时将历史传入 adapter context | `src/agenthub/store.ts`, `src/agenthub/orchestrator.ts` | 已覆盖 |
| 手动 pin 长期上下文 | 消息 pin 写入 `pinnedMessageIds`，Web 上方长期上下文条展示 | `src/agenthub/store.ts`, `src/agenthub/web/app.js` | 已覆盖 |
| 消息操作：回复/引用/重新生成/应用 Diff | Web 支持回复、引用、pin、重新生成；artifact inspector 支持引用选中片段回到聊天继续描述局部修改；`应用 Diff` 会调用 `/api/apply-diff`，将 diff 写入 `.agenthub/applied-diffs/` 并回写状态卡 | `src/agenthub/web/app.js`, `src/agenthub-web.ts`, `src/test-agenthub.ts`, `src/test-agenthub-web.ts` | 已覆盖 |
| 产物内联：代码、Diff、图片、网页预览、文件、文档、PPT、部署状态 | 三个内置 adapter 生成 code、diff、image、web-preview、file、document、ppt、deployment、status artifact | `src/agenthub/adapters.ts`, `src/test-agenthub.ts` | 已覆盖 |
| 产物预览与编辑 | 检查器支持 iframe、图片、文档渲染、PPT 浏览、代码和 diff 本地编辑、保存本地版本、版本历史、恢复历史版本、复制、全屏、引用选中和一键应用 Diff 记录 | `src/agenthub/web/app.js`, `src/agenthub/web/styles.css`, `src/agenthub-web.ts` | 已覆盖 |
| 主 Agent 协调器 | 群聊下聚合 agent 回复并生成 Orchestrator summary；多 diff 时生成冲突状态卡 | `src/agenthub/orchestrator.ts` | 已覆盖 |
| 并行调度、失败降级、冲突处理 | `Promise.all` 并行运行；adapter 捕获失败返回 status artifact；多 diff 触发冲突 artifact | `src/agenthub/orchestrator.ts`, `src/agenthub/adapters.ts` | 已覆盖 |
| 至少接入 2 个主流 Agent 平台 | 内置 Claude Code、Codex、OpenCode 三个平台 adapter；默认 scripted 保证 Demo 稳定，也可通过环境变量切到真实 CLI/进程命令 | `src/agenthub/adapters.ts`, `src/test-agenthub.ts`, `docs/agenthub-technical-design.md` | 已覆盖 |
| 统一适配器层 | `AgentHubAdapter` 抽象统一 contact、run input、artifact result；`ProcessAgentHubAdapter` 用 stdin/stdout 桥接外部平台差异 | `src/agenthub/types.ts`, `src/agenthub/adapters.ts` | 已覆盖 |
| 用户自建 Agent | Web/API 创建 custom Agent，设置 System Prompt、工具集、能力标签；重启后可由 contact 恢复 adapter | `src/agenthub-web.ts`, `src/agenthub/adapters.ts`, `src/agenthub/web/app.js` | 已覆盖 |
| Agent 联系人 | 左侧联系人列表展示头像、名称、平台、能力标签 | `src/agenthub/web/app.js` | 已覆盖 |
| 部署发布 | 聊天中部署按钮/API 触发 OpenCode，返回 deployment/file artifact；`/agenthub-preview` 提供本地预览页，`/api/static-site.zip` 提供静态站点包，`/api/container-recipe.Dockerfile` 提供容器化 recipe，`/api/source-package.zip` 提供源码包下载 | `src/agenthub-web.ts`, `src/agenthub/adapters.ts`, `src/test-agenthub-web.ts` | 已覆盖 |
| Web 端 | `npm run agenthub:web` 提供完整 IM Demo | `src/agenthub-web.ts` | 已覆盖 |
| 桌面端 | Pepa Code Shell Electron 端具备本地文件访问、附件、Agent runtime、进程/窗口管理基础，并提供 `AgentHub` 菜单入口，可启动/复用本地 AgentHub Web server、打开桌面窗口并发送系统通知 | `src/pepa-ui.ts`, `src/pepa/desktop/*`, `src/test-agenthub-desktop.ts`, `src/terminal-window.ts` | 已覆盖 |
| 移动端轻量体验 | Android 端提供原生登录/同步页和参考微信的会话首页：多行方框展示多条 Agent 对话，右上角 `+` 新建群聊/单聊；点进会话后加载 AgentHub 工作台，保留聊天、产物预览、移动审批确认、Diff 应用和部署确认 | `mobile/android-agenthub/app/src/main/java/local/pepapico/agenthub/mobile/MainActivity.java`, `src/agenthub-web.ts`, `src/agenthub/web/app.js`, `src/test-agenthub-mobile.ts`, `src/test-agenthub-web.ts` | 已覆盖 |

## 评分维度覆盖

| 维度 | 权重 | 证据 |
| --- | --- | --- |
| AI 协作能力 | 30% | `docs/agenthub-ai-collaboration-record.md` 记录协作过程，`docs/agenthub-ai-collaboration-spec.md` 沉淀 Spec / Skill / Rules / 验收清单 |
| 功能完整度 | 25% | `npm run agenthub:verify` 串联 build、核心验收、Web smoke、Demo 和前端语法检查；`.github/workflows/agenthub-verify.yml` 在 GitHub push/PR 中自动运行同一验收链路 |
| 生成效果质量 | 20% | AgentHub Web 三栏 IM、并行窗口、artifact inspector、响应式布局 |
| 代码理解度 | 15% | `docs/agenthub-technical-design.md` 解释架构选型与核心逻辑 |
| 创新与产品感 | 10% | Orchestrator 群聊、产物卡片、对话内部署、长上下文 pin、并行会话小窗 |

## 交付物状态

| 交付物 | 仓库内证据 | 状态 |
| --- | --- | --- |
| 产品设计文档 | `docs/agenthub-product-design.md` | 已准备，可复制到飞书 |
| 技术文档 | `docs/agenthub-technical-design.md` | 已准备，可复制到飞书 |
| 飞书提交整合稿 | `docs/agenthub-feishu-copy.md` | 已准备，可直接作为飞书文档初稿 |
| 可运行 Demo 仓库 | 当前仓库 + `npm run agenthub:web` + `.github/workflows/agenthub-verify.yml` | 已准备；外部 GitHub URL 需发布仓库并确认 CI 通过后填写 |
| AI 协作开发记录 | `docs/agenthub-ai-collaboration-record.md` | 已准备，可复制到飞书 |
| AI 协作规范 | `docs/agenthub-ai-collaboration-spec.md` | 已准备，明确 Spec / Skill / Rules / 审核清单 |
| 提交总览 | `docs/agenthub-submission-overview.md` | 已准备，汇总运行、文档、验收和外部提交动作 |
| 最终审计报告 | `docs/agenthub-final-audit.md` | 已准备，逐项标注仓库内已证明和外部待提交内容 |
| 3-10 分钟 Demo 视频 | `docs/agenthub-demo-script.md` | 已准备脚本；视频录制需要外部完成 |
## 移动端 APK 补充审计

| 要求 | 当前实现 | 证据 | 状态 |
| --- | --- | --- | --- |
| Android 安装包 | 原生 Android 客户端，打开后直接进入登录/同步页；公网同步服务地址通过 `AGENTHUB_SYNC_URL` 在构建时内置，用户不需要填写模拟器地址或电脑局域网 IP。 | `mobile/android-agenthub`, `deliverables/AgentHub-Mobile-release.apk`, `scripts/build-agenthub-android-apk.ps1` | 已覆盖 |
| 移动端功能覆盖 | APK 提供账号登录页，输入账号后通过 `/api/mobile/login` 同步电脑端用户资料和会话摘要；首页使用微信式会话列表和右上角 `+` 新建聊天；会话详情加载完整 AgentHub 工作台，覆盖 IM 聊天、Agent picker、artifact inspector、移动审批队列、Diff 应用确认、部署确认和发布包下载；WebView 文件下载会调起系统浏览器处理。 | `src/agenthub-web.ts`, `mobile/android-agenthub/app/src/main/java/local/pepapico/agenthub/mobile/MainActivity.java`, `src/test-agenthub:mobile` | 已覆盖 |
| 异地联网同步 | 手机端和电脑端连接同一个 AgentHub 公网同步服务；移动端通过 `/api/mobile/login` 和 `/api/mobile/home` 同步用户资料、Agent 联系人和会话摘要，工作方式参考微信手机端/电脑端。实际跨地域使用前，需要先部署公网 HTTPS 同步服务并通过 `AGENTHUB_SYNC_URL` 内置到 APK。 | `src/agenthub-web.ts`, `mobile/android-agenthub/app/src/main/java/local/pepapico/agenthub/mobile/MainActivity.java`, `scripts/build-agenthub-android-apk.ps1` | 代码已覆盖；部署待配置 |
| 移动端验收 | 一键验收包含 `npm run test:agenthub:mobile`；APK 构建命令为 `npm run mobile:android:apk`。 | `package.json`, `src/test-agenthub-mobile.ts` | 已覆盖 |

移动端交付物：`AgentHub-Mobile-release.apk`。
## 2026-06-10 移动端同步补充说明

当前移动端交付版支持“离线同步码”作为稳定演示路径：桌面端生成 `AGENTHUB_SYNC_V1` 快照，手机端通过 Import Sync Code 导入后展示同步时刻的会话列表、聊天消息和 artifact 数量。该方式不是实时同步；同步后电脑端新增消息，需要重新生成并导入同步码。若要做到微信式实时同步，需要部署公网 HTTPS AgentHub 服务，并在 APK 构建时配置 `AGENTHUB_SYNC_URL`。
