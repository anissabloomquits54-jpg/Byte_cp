# AgentHub 3-10 分钟 Demo 脚本

## 准备

```powershell
npm install
npm run agenthub:verify
npm run agenthub:web
```

打开：`http://127.0.0.1:4317`

如果 4317 被占用，启动时指定端口：

```powershell
npm run agenthub:web -- 4318
```

## 0:00-0:40 开场

介绍课题：AgentHub 是 IM-first 多 Agent 协作平台。当前 Demo 把 Agent 当作联系人，把任务当作聊天消息，把代码/Diff/网页/部署结果当作聊天流里的内联产物。

## 0:40-1:40 IM 核心体验

展示左侧会话列表、联系人列表、新建对话面板。

操作：

1. 新建一个群聊，勾选 Claude Code、Codex、OpenCode。
2. 新建一个单聊，只勾选 Codex。
3. 展示中间“并行会话窗口”，说明多个会话可同时保持上下文。

## 1:40-3:00 群聊与 Orchestrator

在群聊输入：

```text
@Claude Code @Codex @OpenCode 帮我做一个 AgentHub 聊天工作台，要有 Diff 卡片、网页预览和部署状态。
```

讲解：

- Orchestrator 解析 @mention。
- 三个 Agent 并行回复。
- Claude Code 产出组件代码和网页预览。
- Codex 产出 Diff 和验证计划。
- OpenCode 产出部署状态和源码包。
- Orchestrator 汇总结果。

## 3:00-4:30 产物预览与编辑

操作：

1. 点击网页预览卡片，展示 iframe/预览区域。
2. 点击 Diff 卡片，进入右侧编辑器。
3. 修改一行内容，点击“保存本地版本”。
4. 点击“全屏”和“复制”，说明代码二次编辑和评审流程。

## 4:30-5:30 自建 Agent

在左侧创建自建 Agent：

- 名称：`QA Agent`
- System Prompt：`Review AgentHub acceptance criteria and report gaps.`
- 工具集：`read_project, run_tests`
- 标签：`qa, acceptance`

新建单聊选择 QA Agent，发送：

```text
检查这个 Demo 是否覆盖 Word 文档里的验收点。
```

说明：自建 Agent 通过同一个 adapter contract 接入。

## 5:30-6:30 部署发布

点击顶部“部署”或在聊天中发送：

```text
@OpenCode 部署当前聊天产物，返回预览 URL、静态站点包、容器 recipe 和源码包。
```

展示 deployment card、preview URL、static site zip、container Dockerfile、source zip artifact。

打开部署卡里的本地预览链接，说明 `/agenthub-preview` 是真实可访问页面；点击静态站点包下载，说明 `/api/static-site.zip` 可独立托管；点击容器 recipe 下载，说明 `/api/container-recipe.Dockerfile` 给出容器化部署方式；点击源码包下载，说明 `/api/source-package.zip` 会动态打包 AgentHub Demo、验收脚本和交付文档。

## 6:30-7:30 技术架构

打开 `docs/agenthub-technical-design.md`，讲：

- Web UI -> HTTP API -> JSON Store -> Orchestrator -> Adapter。
- `AgentHubAdapter` 屏蔽平台差异。
- `AgentHubOrchestrator` 负责单聊固定路由、群聊 @mention、自动分派、并行调度和聚合。
- 现有 PepaPico/ByteOS 提供桌面、本地文件、Agent runtime、WorkTree 底座。

## 7:30-8:30 验收证据

运行或展示：

```powershell
npm run agenthub:verify
npm run test:agenthub
npm run test:agenthub:web
npm run test:agenthub:docs
```

说明测试覆盖显式 @mention、自动分派、单聊、自建 Agent、artifact、pin/archive/search、历史持久化、Web API、部署预览页和源码包下载。

如果仓库已经发布到 GitHub，再展示 `.github/workflows/agenthub-verify.yml` 或 Actions 页面，说明 push/PR 会自动运行 `npm run agenthub:verify`。
