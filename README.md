# PepaPico

## 2026-06-10 交付状态更新

本次交付已补齐 AgentHub Web、Electron 桌面端、Android APK、Word 技术文档和移动端同步演示材料。移动端当前采用“公网同步预留 + 同 Wi-Fi/LAN 发现 + 离线同步码快照”三路方案：

- 公网实时同步需要后续部署 HTTPS AgentHub 同步服务，并通过 `AGENTHUB_SYNC_URL` 重新构建 APK。
- 同 Wi-Fi/LAN 同步已实现，但实际可用性受 Windows 防火墙、公共 Wi-Fi、热点/AP 隔离影响。
- 当前最稳定的演示方式是离线同步码：电脑端点击 `手机同步地址` → `同步码`，手机端点击 `Import Sync Code` 或主页 `Import` 导入。导入后可查看同步时刻的电脑端会话和消息快照；若电脑端后续新增消息，需要重新生成并导入新的同步码。

最新产物：

- Android APK: `deliverables/AgentHub-Mobile-release.apk`
- Word 技术文档: `deliverables/AgentHub-technical-design.docx`
- 移动端同步成功截图: `deliverables/agenthub-doc-assets/agenthub-mobile-sync-success.jpg`

## AgentHub 移动端 APK

本仓库现在同时提供 Android 移动端客户端工程和 release APK 交付物。移动端已经从单纯 WebView 壳升级为用户友好的原生移动体验：首次进入展示账号登录/同步页，输入电脑端账号后调用 `/api/mobile/login` 同步桌面端用户信息；登录后第一屏参考微信聊天主界面，用多行会话方框展示多条 Agent 对话，右上角 `+` 可新建 Agent 群聊或单聊。点进会话后加载同一套 AgentHub 工作台，因此继续覆盖聊天、Agent 选择、移动审批队列、Diff 批准/驳回、部署确认和 artifact 预览。源码 zip、静态站点 zip 和 Dockerfile 等文件下载会从 WebView 调起系统浏览器处理，保证手机端也能拿到发布产物。用户不需要填写模拟器地址或电脑局域网 IP；正式 APK 通过构建变量 `AGENTHUB_SYNC_URL` 内置公网同步服务地址，手机端和电脑端联网并登录同一账号即可同步。没有公网服务器时，手机和电脑连同一个 Wi-Fi，电脑端启动 AgentHub 后，手机端会自动发现局域网内的 AgentHub 服务。实际跨地域使用前，需要先部署 AgentHub Web/API 到公网 HTTPS 地址，并用该地址重新构建 APK；未设置时构建脚本使用示例占位地址。

```powershell
npm run mobile:android:apk
```

公网同步版 APK 构建：

```powershell
$env:AGENTHUB_SYNC_URL='https://your-agenthub-domain.example/'
npm run mobile:android:apk
```

APK 产物：`deliverables/AgentHub-Mobile-release.apk`。

移动端操作说明：`docs/agenthub-mobile-app-guide.md`。

## AgentHub Demo 快速入口

本仓库已经叠加了 `AgentHub` 产品层，用于覆盖《AgentHub - 多 Agent 协作平台》课题要求。AgentHub 是一个 IM-first 多 Agent 协作工作台，支持单聊、群聊、`@` 指定 Agent、Orchestrator 自动分派、自建 Agent、内联代码/Diff/图片/网页/文档/PPT/部署产物，以及聊天内预览、编辑、引用选中片段和源码包下载。

部署闭环提供真实本地接口：`/agenthub-preview`、`/api/static-site.zip`、`/api/container-recipe.Dockerfile`、`/api/source-package.zip`。仓库同时提供 GitHub Actions 验收工作流 `.github/workflows/agenthub-verify.yml`，推送到 GitHub 后会自动运行 `npm run agenthub:verify`。

桌面端 `Pepa Code Shell` 顶部也提供 `AgentHub` 入口，可启动/复用本地 AgentHub server、打开独立桌面窗口并发送系统通知，用于覆盖桌面端的本地文件访问、Agent 进程管理和通知演示。

快速运行：

```powershell
npm install
npm run agenthub:verify
npm run agenthub:web
```

打开：

```text
http://127.0.0.1:4317
```

如果 4317 被占用：

```powershell
npm run agenthub:web -- 4318
```

关键交付文档：

- `docs/agenthub-requirements-coverage.md`：Word 需求逐项覆盖矩阵。
- `docs/agenthub-product-design.md`：产品设计文档。
- `docs/agenthub-technical-design.md`：技术架构文档。
- `docs/agenthub-ai-collaboration-record.md`：AI 协作开发记录。
- `docs/agenthub-ai-collaboration-spec.md`：AI 协作 Spec / Skill / Rules。
- `docs/agenthub-demo-script.md`：3-10 分钟 Demo 视频脚本。
- `docs/agenthub-submission-overview.md`：提交总览和外部交付清单。
- `docs/agenthub-feishu-copy.md`：可直接搬到飞书的提交整合稿。
- `docs/agenthub-final-audit.md`：最终审计报告，逐项标注仓库内已证明和外部待提交内容。
- `docs/agenthub-github-recovery.md`：GitHub 账号或远端受阻时的恢复发布指南。

PepaPico 是一个把多模型 Provider、Agent OS、项目工作树、协作 root-service，以及桌面 / CLI / TUI 交互层压在同一套 TypeScript 代码里的实验性项目托管系统。

它不是单纯的聊天壳，也不是只有 UI 的 demo。这个仓库里真正有分量的部分，在于后端如何把“模型调用”“Agent 自主循环”“项目权限边界”“工作区状态持久化”“协作 server 视图”拼成一个可运行的 runtime。

## 这项目在做什么

可以把 PepaPico 理解成一个本地优先的项目 Agent 平台：

- 用统一 Provider 层接 OpenAI-compatible、Anthropic-compatible、Copilot、图像模型等能力
- 用 Agent OS 跑任务循环、子 Agent、权限守卫、信号总线和模型路由
- 用 WorkTreeServerKernel 表达项目节点、工作区、授权、报告、portal mailbox、知识图谱等结构化状态
- 用 PepaPico runtime 把这些能力暴露给 CLI / 桌面端 / 协作面板
- 用本地 root-service registry 把“当前项目 server”从单次会话抽出来，做成可观察、可复用、可附着的本地集中式服务

## 最值得展示的后端代码

如果你要对外展示这个项目的“后端核心”，优先看下面这些文件。

### 1. WorkTree 内核

文件：src/worktree/server-kernel.ts

这是整个项目最有辨识度的一块。它不是简单的树结构，而是一个有状态的项目工作内核，负责：

- root node / child node 的 delegation
- work area、resource、grant、report、escalation 的状态维护
- provider deployment 绑定
- portal link / portal mailbox 的异步协作语义
- client session / intervention / knowledge graph 元数据的承载

如果要证明这个项目不是“调几个 LLM API 的壳”，这一块最能说明问题。

### 2. PepaPico Runtime

文件：src/pepapico.ts

这是当前系统最重的 runtime 文件，也是把后端真正跑起来的入口。它负责：

- 项目工作区初始化与恢复
- CLI 会话状态、聊天模式、附件、授权同步
- agent 调度入口
- /server、/portal、/kg、/attach 等运行时命令
- 本地 root-service 的 attach / observe / open 流程
- 把 WorkTree、Provider、UserAuth、Desktop 绑定成一个统一 shell

如果你只给别人看一个文件来解释“这个系统现在已经能跑什么”，通常就是它。

### 3. Agent Runtime

文件：src/os/agent-runtime.ts

这一层负责把 agent 从一次性调用变成可持续运行的 actor：

- 手动运行与自主循环
- idle → wake → run → idle 的 runtime 语义
- 定时触发器与 signal bus 联动
- 并行子 agent 执行
- 生命周期事件输出

它展示的是“Agent 作为 runtime 单元”而不是“Agent 作为函数调用”的实现思路。

### 4. 模型路由器

文件：src/os/model-router.ts

这里不是简单写死 model name，而是把任务类型、难度评估、规则优先级和 fallback 组合成路由器。

目前它最值得展示的点有两个：

- 难度评估不是常量表，而是一个多因子评分器
- 路由规则层和 Provider 注册层是分开的，后续替换策略不会把 provider 实现绑死

### 5. Provider 注册与兼容层

文件：src/provider/registry.ts

这部分让项目可以统一管理不同 provider：

- OpenAI-compatible
- Anthropic-compatible
- GitHub Copilot
- 图像 provider

它的重要性不在“封装 HTTP 请求”，而在它给上层 OS 提供了统一的 provider registry 和快捷创建入口。

### 6. 工作区持久层

文件：src/workspace.ts

这个文件定义了 .pepapico 目录下的大部分持久化契约，包括：

- models.json / providers.json / agents.json
- conversation memory / auto memory
- project authorization
- scan config
- collaboration config

它决定了这个系统为什么能“切换项目、恢复状态、跨轮延续”，而不是每次启动都是一次性聊天。

### 7. 本地 root-service

文件：src/root-service/local-service.ts

这是当前 server 方向最值得展示的实现切面。它已经把“项目 server”从进程内临时状态推进到：

- 全局 registry 持久化
- 在线 client 跟踪
- 历史用户汇总
- host pid / last command / rootServer 绑定信息

虽然它还不是完整的跨进程 socket server，但已经是一个明确的本地集中式 server state layer。

## 当前系统分层

```text
Desktop / GUI / CLI / TUI
        │
        ▼
Pepa UI / Pepa GUI / PepaPico Runtime
        │
        ▼
ByteOS / Agent Runtime / Model Router / Tool System
        │
        ▼
WorkTreeServerKernel / Permission Guard / Signal Bus
        │
        ▼
Workspace Persistence / Root Service Registry / Provider Registry
        │
        ▼
OpenAI-compatible / Anthropic-compatible / Copilot / Image Providers
```

## 仓库结构导览

```text
src/
  index.ts                 统一导出入口
  pepapico.ts              主 runtime / CLI shell
  pepa-ui.ts               Electron 桌面主进程入口
  pepa-gui.ts              终端 GUI
  workspace.ts             .pepapico 工作区持久化
  document-text.ts         文档文本抽取（含 PDF/Office）

  os/
    agent-runtime.ts       agent 运行时
    model-router.ts        模型路由与难度评估
    agent-loop.ts          agent 主循环
    permission-guard.ts    权限守卫
    signal-bus.ts          信号总线
    tools/                 内置工具集

  worktree/
    server-kernel.ts       项目工作树内核
    capability.ts          capability grant 规则
    guard.ts               work area 访问守卫
    persistence.ts         工作树持久化

  provider/
    registry.ts            provider 注册表
    openai-compatible.ts   OpenAI-compatible provider
    anthropic-compatible.ts
    copilot.ts

  root-service/
    local-service.ts       本地集中式 server registry
```

## 已有能力

当前仓库里已经实际具备的能力，不是规划中的理想态，而是代码里已经落地的内容：

- 多 Provider 注册、选择与工作区配置绑定
- Agent runtime、自主循环、并行 child agent
- WorkTree 节点授权、工作区资源、报告、升级、portal mailbox
- PepaPico shell 与桌面端统一 runtime
- 本地 root-service 目录级 registry 与 server 状态展示
- PDF / Word / Excel / PPT 附件与 file_read 文本抽取
- 项目级持久化目录 .pepapico 的初始化、恢复与配置管理

## 当前还在演进的部分

这个项目的真实状态更接近“架构已拉开、部分子系统已能跑”，而不是全部收口完成。

当前仍在持续演进的点主要有：

- server 从本地集中式 registry 继续走向真正的跨进程 attach / command routing
- WorkTree / portal / knowledge graph 之间更稳定的协作流
- UI 与 runtime 的进一步拆层
- 更细粒度的 agent tool safety 与 supervisor 流

## 快速启动

### 环境要求

- Node >= 22.6
- npm
- Windows 本地环境已验证较多

### 安装依赖

```bash
npm install
```

如果你的本机环境设置了失效代理，安装依赖前先清掉 HTTP_PROXY / HTTPS_PROXY / ALL_PROXY。

### 常用命令

```bash
npm run build
npm run pico
npm run ui
npm run gui
npm run server
```

含义：

- npm run pico: 启动 PepaPico 项目 shell
- npm run ui: 启动 Electron 桌面端
- npm run gui: 启动 terminal GUI
- npm run server: 以 server-host 模式启动独立 root-service terminal

## 这个 README 推荐怎么读

如果你是第一次看这个仓库，建议按下面顺序读：

1. 先看 src/index.ts，确认系统暴露出的公共 API 面
2. 再看 src/worktree/server-kernel.ts，理解项目状态内核
3. 再看 src/pepapico.ts，理解系统是怎么真正跑起来的
4. 然后看 src/os/agent-runtime.ts 和 src/os/model-router.ts
5. 最后回到 docs/ 里的设计文档，对照现在的实现判断哪些已经落地、哪些还停留在规划

## 文档

docs/ 目录里保留了大量设计与阶段性文档，推荐重点看：

- docs/architecture.md
- docs/root-service-manager-plan.md
- docs/openclaw-worktree-architecture.md
- docs/reference/cc/agent-architecture.md
- docs/reference/cc/source-structure.md

这些文档并不总是和当前实现完全同步，但很适合用来理解作者想把系统推进到什么方向。

## 一句话总结

PepaPico 最有价值的部分，不是某个 UI 页面，而是它已经在一个仓库里把 Provider 抽象、Agent runtime、项目工作树、协作 server 状态层和多入口运行时拼成了一个可以继续演进的本地 Agent 平台。
