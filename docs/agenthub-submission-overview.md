# AgentHub 提交总览

## 2026-06-10 移动端同步补充

本次最终交付版 Android APK 已补齐离线同步码方案，用于绕过公共 Wi-Fi、手机热点、Windows 防火墙和 AP 隔离造成的局域网互通失败问题。桌面端在 `手机同步地址` 弹窗中提供 `同步码` 按钮，复制 `AGENTHUB_SYNC_V1:...` 快照；手机端在登录页 `Import Sync Code` 或主页 `Import` 中导入后，可直接查看电脑端同步时刻的会话列表、消息内容和 artifact 数量。

已保存移动端同步成功截图：

```text
deliverables/agenthub-doc-assets/agenthub-mobile-sync-success.jpg
```

限制说明：离线同步码是快照同步，不是实时推送。电脑端后续新增消息后，需要重新生成并导入新的同步码；若要实现微信式实时同步，需要部署公网 HTTPS AgentHub 同步服务，并通过 `AGENTHUB_SYNC_URL` 重新构建 APK。

## 一句话说明

AgentHub 是叠加在 PepaPico/ByteOS 底座上的 IM-first 多 Agent 协作平台 Demo。用户可以像使用飞书/微信一样创建单聊或群聊，选择 Claude Code、Codex、OpenCode 或自建 Agent，通过 `@` 或 Orchestrator 自动分派任务，并在聊天流中查看代码、Diff、网页预览、部署状态和源码包等内联产物。

## 快速运行

```powershell
npm install
npm run agenthub:verify
npm run agenthub:web
```

默认 Web 地址：

```text
http://127.0.0.1:4317
```

如果 4317 被占用，可以指定端口：

```powershell
npm run agenthub:web -- 4318
```

## 验收命令

```powershell
npm run build
npm run test:agenthub
npm run test:agenthub:web
npm run test:agenthub:desktop
npm run test:agenthub:docs
npm run test:agenthub:release
npm run agenthub:demo
node --check src/agenthub/web/app.js
```

`npm run agenthub:verify` 会串联以上主要检查，适合录屏前和提交前运行。

仓库已提供 GitHub Actions 工作流 `.github/workflows/agenthub-verify.yml`。推送到 GitHub 后，push、PR 或手动触发都会运行同一条 `npm run agenthub:verify` 验收链路，作为可运行 Demo 仓库的自动化证据。

GitHub Demo 仓库地址：

```text
https://github.com/awu826474-prog/Byte_cp
```

启动 Web Demo 后，源码包下载接口为：

```text
http://127.0.0.1:4317/api/source-package.zip
```

部署相关接口为：

```text
http://127.0.0.1:4317/agenthub-preview
http://127.0.0.1:4317/api/apply-diff
http://127.0.0.1:4317/api/static-site.zip
http://127.0.0.1:4317/api/container-recipe.Dockerfile
```

## 交付文档

| 文档 | 用途 |
| --- | --- |
| `docs/agenthub-product-design.md` | 产品设计文档，可复制到飞书 |
| `docs/agenthub-technical-design.md` | 技术文档和架构说明，可复制到飞书 |
| `docs/agenthub-requirements-coverage.md` | Word 要求逐项覆盖矩阵 |
| `docs/agenthub-ai-collaboration-record.md` | AI 协作开发记录 |
| `docs/agenthub-ai-collaboration-spec.md` | AI 协作 Spec / Skill / Rules |
| `docs/agenthub-demo-script.md` | 3-10 分钟 Demo 视频脚本 |
| `docs/agenthub-feishu-copy.md` | 可直接搬到飞书的提交整合稿 |
| `docs/agenthub-final-audit.md` | 最终审计报告，逐项列出已证明和外部待提交内容 |
| `docs/agenthub-release-checklist.md` | 发布前命令、提交范围、GitHub Actions 和飞书/视频检查清单 |
| `docs/agenthub-github-recovery.md` | GitHub 账号或远端受阻时的恢复发布指南 |

## 核心代码入口

| 文件 | 说明 |
| --- | --- |
| `src/agenthub/types.ts` | Conversation、Message、Contact、Artifact、Adapter 类型契约 |
| `src/agenthub/adapters.ts` | Claude Code / Codex / OpenCode / Custom / Process adapter |
| `src/agenthub/orchestrator.ts` | 单聊路由、群聊 @mention、自动分派、并行调度、聚合和冲突提示 |
| `src/agenthub/store.ts` | JSON 持久化、pin、archive、search、历史消息 |
| `src/agenthub-web.ts` | 本地 HTTP API、部署预览、源码 zip 动态打包 |
| `src/agenthub/web/*` | 三栏 IM 工作台和 artifact inspector |
| `src/pepa-ui.ts`, `src/pepa/desktop/*` | Electron 桌面壳中的 AgentHub 启动入口、本地文件与进程能力 |
| `src/test-agenthub-desktop.ts` | 桌面端 AgentHub 入口验收 |
| `src/test-agenthub-release.ts` | GitHub 远端、忽略规则和发布清单验收 |
| `.github/workflows/agenthub-verify.yml` | GitHub Actions 自动运行 AgentHub 验收 |

## 主流 Agent 平台接入

默认 Demo 使用 scripted adapter，保证无外部账号和 CLI 时也能稳定演示。若本机已有真实平台命令，可通过环境变量切换到外部进程桥：

```powershell
$env:AGENTHUB_CLAUDE_CODE_COMMAND='claude --print'
$env:AGENTHUB_CODEX_COMMAND='codex exec --json'
$env:AGENTHUB_OPENCODE_COMMAND='opencode run'
$env:AGENTHUB_AGENT_TIMEOUT_MS='120000'
npm run agenthub:web
```

AgentHub 会把消息和上下文 JSON 写入命令 stdin，并读取 stdout。stdout 可以是纯文本，也可以是 `{ "text": "...", "artifacts": [] }`。

## 外部提交动作

仓库内已经准备好代码、验收脚本、产品文档、技术文档、覆盖矩阵和视频脚本。最终提交前还需要在外部平台完成：

1. 将产品设计文档、技术文档、AI 协作记录整理到飞书文档。
2. 将当前仓库发布到 GitHub：`https://github.com/awu826474-prog/Byte_cp`，确认 `AgentHub Verify` workflow 通过，并在提交表单中填写 Demo 仓库地址。
3. 按 `docs/agenthub-demo-script.md` 录制 3-10 分钟 Demo 视频。
## Android 移动端 APK

本地已生成 Android 安装包：

```text
deliverables/AgentHub-Mobile-release.apk
```

重新构建命令：

```powershell
npm run mobile:android:apk
```

移动端验收命令已纳入一键验收：

```powershell
npm run test:agenthub:mobile
npm run agenthub:verify
```

使用说明：用户打开 App 后直接输入电脑端同一账号或邮箱，点击“同步并进入”；首页会以类似微信聊天主界面的方式展示多条 Agent 会话，右上角 `+` 可新建群聊或单聊。用户不需要填写模拟器地址或电脑局域网 IP；正式 APK 通过 `AGENTHUB_SYNC_URL` 内置公网同步服务地址，联网并登录同一账号即可同步。实际跨地域使用前，需要先部署 AgentHub Web/API 到公网 HTTPS 地址，并用该地址重新构建 APK。源码 zip、静态站点 zip、Dockerfile recipe 等发布文件下载会从 WebView 调起系统浏览器处理。

公网同步版 APK 构建示例：

```powershell
$env:AGENTHUB_SYNC_URL='https://your-agenthub-domain.example/'
npm run mobile:android:apk
```

移动端详细操作说明见：

```text
docs/agenthub-mobile-app-guide.md
```
