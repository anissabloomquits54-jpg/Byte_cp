# AgentHub 技术文档

## 架构概览

```text
AgentHub Web UI
        |
AgentHub HTTP API
        |
AgentHubJsonStore ---- AgentHubOrchestrator
        |                     |
 JSON state              AgentHubAdapter[]
                              |
          Claude Code / Codex / OpenCode / Custom Agent
```

AgentHub 是叠加在现有 PepaPico/ByteOS 底座上的产品层。它不替换原有 `src/os`、`src/worktree`、`src/provider`，而是用更贴近课题的 IM 产品形态展示多 Agent 协作。

## 核心模块

- `src/agenthub/types.ts`：定义 Agent、Conversation、Message、Artifact、Adapter、RunResult 等契约。
- `src/agenthub/store.ts`：JSON 状态仓库，负责 contacts、conversations、messages 的持久化和 pin/archive/search。
- `src/agenthub/adapters.ts`：统一 adapter 层，内置 Claude Code、Codex、OpenCode scripted adapter，支持 custom adapter，并提供可选的外部进程 adapter。
- `src/agenthub/orchestrator.ts`：群聊调度核心，负责 mention 解析、关键词自动分派、并行执行、聚合总结、冲突 artifact。
- `src/agenthub-web.ts`：本地 HTTP server，提供静态 Web UI 和 JSON API。
- `src/agenthub/web/*`：无构建依赖的浏览器端 Demo，包含移动审批队列、聊天流和 artifact inspector。
- `src/pepa-ui.ts`：Electron 桌面端主进程，提供 AgentHub 本地 server 启动、桌面窗口打开和系统通知。
- `src/pepa/desktop/*`：桌面端菜单、preload 安全桥与 AgentHub 入口。
- `src/test-agenthub.ts`：需求级验收脚本。
- `src/test-agenthub-desktop.ts`：桌面端 AgentHub 入口验收脚本。
- `.github/workflows/agenthub-verify.yml`：GitHub Actions 自动验收入口，push、PR 和手动触发时运行 `npm run agenthub:verify`。

## 数据模型

- `AgentHubContact`：Agent 联系人，包含平台、名称、头像、能力标签、System Prompt、工具集。
- `AgentHubConversation`：会话，包含模式、Agent 列表、置顶、归档、pin 消息和 artifact version 信息。
- `AgentHubMessage`：消息，包含角色、发送者、正文、mentions、quote、artifacts。
- `AgentHubArtifact`：产物卡片，包含类型、标题、摘要、内容、URL、文件名、状态和动作集合；当前覆盖代码、Diff、图片、网页预览、文件、文档、PPT、部署状态。

## API

- `GET /api/state`：读取完整状态。
- `POST /api/conversations`：创建单聊或群聊，可指定 Agent 列表。
- `POST /api/agents`：创建用户自建 Agent。
- `POST /api/messages`：发送消息并触发 Orchestrator。
- `POST /api/messages/:id/pin`：pin 或取消 pin 消息。
- `POST /api/messages/:id/regenerate`：基于原消息重新生成。
- `POST /api/conversations/:id/pin`：置顶会话。
- `POST /api/conversations/:id/archive`：归档会话。
- `POST /api/apply-diff`：一键应用 Diff 的安全实现，将 diff 内容写入 `.agenthub/applied-diffs/`，并向聊天流追加 `Diff 应用记录` 状态卡。
- `POST /api/deploy`：在当前会话中追加 OpenCode 部署任务。
- `GET /agenthub-preview`：返回本地静态部署预览页，可被 artifact iframe 或外部浏览器打开。
- `GET /api/source-package.zip`：动态生成源码 zip，包含 AgentHub Demo、验收脚本、GitHub Actions workflow 和交付文档。
- `GET /api/static-site.zip`：动态生成可独立托管的静态站点包，包含 `index.html` 和部署说明。
- `GET /api/container-recipe.Dockerfile`：返回容器化部署 recipe，给出 nginx 静态站点镜像构建方式。

## 调度逻辑

单聊模式：固定路由到 conversation 的第一个 Agent。

群聊模式：

1. 优先解析显式 `@Claude Code`、`@Codex`、`@OpenCode` 或 `@agent-id`。
2. 无 mention 时按关键词自动分派，例如 UI/IM/preview 到 Claude Code，code/diff/test 到 Codex，deploy/workflow/url 到 OpenCode。
3. 多 Agent 使用 `Promise.all` 并行运行。
4. Agent 失败由 adapter 捕获并返回失败状态 artifact。
5. 多个 Diff artifact 会生成冲突处理 status artifact，提醒用户先预览再应用。

Diff 应用采用安全记录模式：Demo 不直接修改任意用户源码文件，而是通过 `/api/apply-diff` 持久化 diff 内容，并在聊天中生成可追溯状态卡。这样既能展示“一键应用”闭环，也避免比赛现场误改工作区。

移动端轻量体验由响应式布局和 `approvalQueue` 共同支撑。Web 端从当前会话 artifact 派生待确认项：Diff 进入 `批准 / 驳回` 队列，批准后调用 `/api/apply-diff`；待部署 artifact 可批准触发 `/api/deploy`。在小屏下，审批卡片和按钮改为单列布局，保留查看对话、审批确认和产物预览三件核心动作。

## 与原项目底座的关系

原项目已经具备：

- `ByteOS`：Provider、AgentRuntime、ModelRouter、PermissionGuard、SignalBus 的统一门面。
- `WorkTreeServerKernel`：任务树、工作区、授权、Portal、KnowledgeGraph 状态。
- `Pepa Code Shell`：Electron 桌面端、本地文件访问、附件、配置和用户授权。

AgentHub 默认使用 scripted adapter 保证比赛现场 Demo 稳定性；同时 `ProcessAgentHubAdapter` 已提供真实外部命令桥接能力。Web 服务启动时会读取以下环境变量：

- `AGENTHUB_CLAUDE_CODE_COMMAND`
- `AGENTHUB_CODEX_COMMAND`
- `AGENTHUB_OPENCODE_COMMAND`
- `AGENTHUB_AGENT_TIMEOUT_MS`

配置后，AgentHub 会把用户消息、会话、历史消息和联系人信息序列化为 JSON 写入对应命令的 stdin。外部命令可以返回纯文本，也可以返回 `{ "text": "...", "artifacts": [] }` 形式的 JSON。命令失败时会回落到 scripted adapter，避免 Demo 中断。

桌面端通过 `pepa:agenthub` IPC 暴露 AgentHub 启动能力。用户点击 Pepa Code Shell 顶部 `AgentHub` 按钮后，主进程会启动或复用本地 `src/agenthub-web.ts` server，等待 `/api/state` 就绪，再打开独立 Electron 窗口并发送系统通知。这让桌面端覆盖本地文件访问、进程管理和系统通知三类 P2 证据，而不是只停留在 Web Demo。

## 验收策略

`npm run test:agenthub` 用断言覆盖核心课题项：

- 至少三个主流 Agent adapter。
- 显式 @mention 群聊分派。
- 自动关键词分派。
- 单聊固定路由。
- code/web-preview/diff/status/deployment/file 产物卡。
- image/document/ppt 富媒体产物卡和 Web inspector 预览。
- 自建 Agent 走统一 adapter。
- 外部进程 adapter 可通过 stdin/stdout 桥接真实命令。
- 失败 adapter 会被降级成 failed status artifact，并由 Orchestrator summary 汇报。
- 双 Diff adapter 会触发 `代码冲突处理` status artifact。
- 产物本地版本保存、版本历史展示和历史版本恢复。
- 选中产物内容后引用回聊天，支持对话式局部修改。
- 部署闭环覆盖预览 URL、静态站点包、容器化 recipe 和源码包下载。
- pin、archive、search、历史持久化。
- `/api/apply-diff` 写入本地 diff 记录，并在聊天流追加 `Diff 应用记录`。
- 移动审批队列覆盖 Diff 应用和部署确认，移动端断点下保持单列按钮布局。

`npm run test:agenthub:desktop` 覆盖桌面端 AgentHub 入口：

- Electron 主进程提供 `pepa:agenthub` IPC。
- 桌面端可启动 `src/agenthub-web.ts` 并等待 readiness。
- preload 暴露安全桥 `desktop.agentHub`。
- 桌面菜单渲染 `AgentHub` 按钮并调用桥接。
- 桌面入口包含系统通知和窗口打开证据。

## Web Smoke

`npm run test:agenthub:web` starts an isolated local AgentHub Web server with `AGENTHUB_STATE_PATH`, then verifies the HTML, CSS, API, custom Agent creation, group chat dispatch, apply-diff API, deployment trigger, deploy preview route, source zip download, and the required artifact types. This gives the Web deliverable a repeatable check in addition to the pure orchestrator/store acceptance test.

GitHub Actions 使用 `.github/workflows/agenthub-verify.yml` 在仓库 push、PR 和手动触发时运行 `npm ci` 与 `npm run agenthub:verify`，保证提交到 GitHub 后仍能复现本地验收结果。
## Android 移动端 APK

AgentHub 现在提供 Android release APK：`deliverables/AgentHub-Mobile-release.apk`。移动端工程位于 `mobile/android-agenthub`，构建命令为 `npm run mobile:android:apk`。客户端采用云同步模型：公网同步服务地址通过 `AGENTHUB_SYNC_URL` 在 APK 构建时内置，用户打开 App 后不需要填写模拟器地址或电脑局域网 IP，只需要联网并登录同一账号即可同步。实际跨地域使用前，需要先部署 AgentHub Web/API 到公网 HTTPS 地址，并用该地址重新构建 APK；未设置时构建脚本使用示例占位地址。

移动端现在采用“原生首页 + Web 聊天详情”的结构。原生层提供账号登录/同步页，用户输入账号后调用 `/api/mobile/login`，后端从 `.pepapico/authorization.json` 和 `.pepapico/workspace.json` 同步电脑端用户资料、项目名、授权信息、Agent 联系人与会话摘要。登录后首页参考微信聊天主界面，用多行会话方框展示多条 Agent 对话，右上角 `+` 可新建 Agent 群聊或单聊；点击会话后加载同一套 AgentHub 响应式 Web 工作台，并通过 `?conversation=<id>` 定位到所选会话。因此移动端覆盖 IM 聊天、Agent picker、artifact inspector、移动审批队列、Diff 应用确认、部署确认和发布包下载。Android WebView 遇到源码 zip、静态站点 zip、Dockerfile recipe 等下载时会调起系统浏览器处理，避免移动端下载无响应。自动化证据为 `src/test-agenthub-mobile.ts` 与 `src/test-agenthub-web.ts`，并已纳入 `npm run agenthub:verify`。
