# AgentHub 飞书提交整合稿

## 项目简介

AgentHub 是一个 IM-first 多 Agent 协作平台 Demo。用户像使用飞书/微信一样创建单聊或群聊，把 Claude Code、Codex、OpenCode 和自建 Agent 当作联系人，通过发送消息、`@` 指定或 Orchestrator 自动分派来完成网页、代码、文档、PPT、部署等任务。

## 运行方式

```powershell
npm install
npm run agenthub:verify
npm run agenthub:web
```

打开 `http://127.0.0.1:4317`。如果端口被占用，运行 `npm run agenthub:web -- 4318`。

## 产品亮点

1. IM 核心体验：左侧会话与联系人，中间聊天流，右侧产物预览。
2. 单聊/群聊并行：可创建多个对话，并在中部并行窗口切换。
3. Orchestrator 调度：显式 `@Claude Code @Codex @OpenCode` 或关键词自动分派。
4. 自建 Agent：通过名称、System Prompt、工具集和能力标签接入统一 adapter。
5. 产物内联：代码、Diff、图片、网页预览、文件、文档、PPT、部署状态都在聊天流中展示。
6. 产物操作：支持预览、复制、全屏、本地编辑、版本保存、一键应用 Diff 记录、引用选中片段继续修改。
7. 部署闭环：聊天内触发部署，返回预览 URL、静态站点包、容器化 recipe 与源码包下载。
8. 桌面入口：Pepa Code Shell 顶部 `AgentHub` 按钮可启动本地 AgentHub server，打开桌面窗口并发送系统通知。
9. 移动审批：小屏下保留会话、聊天、产物预览和审批队列，可批准/驳回 Diff 应用或部署动作。

## 技术架构

```text
AgentHub Web UI
        |
AgentHub HTTP API
        |
AgentHubJsonStore ---- AgentHubOrchestrator
        |                     |
 JSON state              AgentHubAdapter[]
                              |
          Claude Code / Codex / OpenCode / Custom / Process Adapter
```

AgentHub 叠加在 PepaPico/ByteOS 底座上，不替换原有 Provider、Agent Runtime、WorkTree、PermissionGuard、Desktop 等能力。默认 scripted adapter 保证演示稳定，同时提供 `ProcessAgentHubAdapter`，可以通过环境变量接真实 CLI/进程命令。

## 验收证据

```powershell
npm run agenthub:verify
```

该命令串联：

- `npm run build`
- `npm run test:agenthub`
- `npm run test:agenthub:web`
- `npm run test:agenthub:desktop`
- `npm run test:agenthub:docs`
- `npm run test:agenthub:release`
- `npm run agenthub:demo`
- `node --check src/agenthub/web/app.js`

GitHub 仓库内已准备 `.github/workflows/agenthub-verify.yml`，发布后可用 GitHub Actions 自动运行同一套验收命令，作为可运行 Demo 仓库的持续验证证据。

## 仓库文档

- `docs/agenthub-requirements-coverage.md`：需求覆盖矩阵。
- `docs/agenthub-product-design.md`：产品设计文档。
- `docs/agenthub-technical-design.md`：技术文档。
- `docs/agenthub-ai-collaboration-record.md`：AI 协作开发记录。
- `docs/agenthub-ai-collaboration-spec.md`：AI 协作 Spec / Skill / Rules。
- `docs/agenthub-demo-script.md`：Demo 视频脚本。
- `docs/agenthub-submission-overview.md`：提交总览。

## 外部提交占位

- GitHub Demo 仓库地址：https://github.com/awu826474-prog/Byte_cp
- 飞书产品/技术文档地址：待复制本文档和关联文档后填写。
- Demo 视频地址：待录制后填写。
## Android 移动端 APK

- APK：`deliverables/AgentHub-Mobile-release.apk`
- 工程：`mobile/android-agenthub`
- 构建命令：`npm run mobile:android:apk`
- 验收命令：`npm run test:agenthub:mobile`，并已纳入 `npm run agenthub:verify`
- 功能：移动端提供账号登录/同步页，输入电脑端账号后同步用户信息；首页参考微信聊天主界面，用多行会话方框展示多条 Agent 对话，右上角 `+` 可新建 Agent 群聊或单聊；点进会话后加载完整响应式工作台，覆盖 IM 聊天、Agent 选择、artifact inspector、移动审批队列、Diff 应用确认、部署确认和发布包下载；源码 zip、静态站点 zip、Dockerfile recipe 等文件下载会从 WebView 调起系统浏览器处理。
- 公网同步：正式 APK 通过 `AGENTHUB_SYNC_URL` 内置公网同步服务地址，用户侧不需要填写模拟器地址或电脑局域网 IP；实际跨地域使用前需要先部署 AgentHub Web/API 到公网 HTTPS 地址，并用该地址重新构建 APK。
- 操作说明：`docs/agenthub-mobile-app-guide.md`
