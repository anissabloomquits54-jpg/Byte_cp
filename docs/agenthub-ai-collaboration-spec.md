# AgentHub AI 协作 Spec / Skill / Rules

## 目标

把 Word 需求转化为可运行、可验收、可讲解的 AgentHub 产品。AI 协作不只产出代码，还要留下需求拆解、设计决策、验收脚本、Demo 叙事和提交材料。

## Spec

### 输入

- 原始需求：`C:\Users\18850\Downloads\AgentHub-_多Agent协作平台设计.docx`
- 当前项目：PepaPico/ByteOS TypeScript 仓库
- 目标形态：IM-first 多 Agent 协作平台 Demo

### 必须覆盖

1. IM 聊天核心：会话列表、新建对话、单聊、群聊、消息操作、上下文连续。
2. 多 Agent 调度：Claude Code、Codex、OpenCode、自建 Agent、统一 adapter、Orchestrator。
3. 产物内联：代码、Diff、图片、网页预览、文件、文档、PPT、部署状态。
4. 产物操作：预览、复制、全屏、本地编辑、版本保存、引用选中片段继续对话修改。
5. 部署发布：聊天中触发部署，返回状态卡、预览 URL、静态站点包、容器化 recipe、源码包下载。
6. 多端表达：Web 全功能、桌面底座、本地文件/进程能力、移动端轻量响应式布局。
7. 可解释交付：产品文档、技术文档、AI 协作记录、覆盖矩阵、Demo 脚本、提交总览。

### 输出

- 可运行 Web Demo：`npm run agenthub:web`
- 一键验收：`npm run agenthub:verify`
- CI 验收：`.github/workflows/agenthub-verify.yml`
- 交付文档：`docs/agenthub-*.md`
- 源码包：`/api/source-package.zip`

## Skill

### 需求拆解 Skill

1. 从 Word 文档提取功能项、评分项、交付项。
2. 将每个条目映射到仓库证据：文件、命令、UI 行为或文档。
3. 对 P2 项区分“Demo 覆盖”和“底座已覆盖”，避免夸大真实状态。

### 产品实现 Skill

1. 先保持 IM 工作台为第一屏，不做营销落地页。
2. 以会话、联系人、消息、产物为核心对象建模。
3. 统一产物卡片协议，新增产物类型时同时补 adapter、inspector、CSS、测试、文档。
4. 默认 scripted adapter 保证演示稳定，可选 process adapter 对接真实平台。

### 验收 Skill

1. 每个关键功能至少有一个自动化断言或可视化 QA 证据。
2. `test:agenthub` 覆盖编排、store、adapter、artifact、上下文。
3. `test:agenthub:web` 覆盖 Web API、部署预览、源码包、响应式和 artifact 类型。
4. `test:agenthub:docs` 覆盖交付文档、评分维度和外部提交清单。
5. 录屏前运行 `npm run agenthub:verify`，确保 Demo 状态可重复。

## Rules

1. 任何新增能力必须能指向 Word 文档中的明确要求或评分点。
2. 不把真实平台账号、密钥、运行态 state 写进仓库。
3. UI 优先展示可操作工作台，而不是说明型页面。
4. 演示稳定性优先：没有外部 Agent 时 scripted adapter 必须完整可用。
5. 真实平台接入走 `AgentHubAdapter` 或 `ProcessAgentHubAdapter`，不在 UI 层写平台分支。
6. 产物卡片必须保留统一动作集合：preview、copy、fullscreen、edit、download、deploy 等。
7. 文档必须区分仓库内已准备和外部平台仍需完成的内容。
8. 提交前必须运行一键验收，并确认 Web Demo、源码包、GitHub Actions workflow 和文档都能打开。

## 审核清单

| 检查项 | 证据 |
| --- | --- |
| Word 需求逐项覆盖 | `docs/agenthub-requirements-coverage.md` |
| AI 协作流程可解释 | `docs/agenthub-ai-collaboration-record.md` |
| AI 协作规范可复用 | `docs/agenthub-ai-collaboration-spec.md` |
| 产品/技术答辩材料 | `docs/agenthub-product-design.md`, `docs/agenthub-technical-design.md` |
| Demo 可录制 | `docs/agenthub-demo-script.md`, `npm run agenthub:web` |
| GitHub 仓库可自动验收 | `.github/workflows/agenthub-verify.yml` |
| 提交路径清晰 | `docs/agenthub-submission-overview.md` |
