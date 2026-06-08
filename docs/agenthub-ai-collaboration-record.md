# AgentHub AI 协作开发记录

## 协作目标

将现有 PepaPico/ByteOS 项目改造成覆盖《AgentHub - 多 Agent 协作平台》要求的可运行 Demo，并沉淀可答辩的产品文档、技术文档和验收证据。

## 协作规范

- 先解析 Word 需求，再拆成可验证功能点。
- 代码改动以课题核心闭环为优先：IM、会话、Agent adapter、Orchestrator、artifact、部署、自建 Agent。
- 每个核心功能必须有文件级证据，关键路径必须有自动化验收。
- scripted adapter 用于稳定 Demo；真实平台接入通过统一 adapter 扩展。
- 运行态数据放在 `.agenthub/`，不进入交付代码。

## 关键协作节点

| 阶段 | AI 协作产物 | 仓库证据 |
| --- | --- | --- |
| 需求解读 | 从 Word 文档提取核心功能、评分维度、交付物 | `docs/agenthub-requirements-coverage.md` |
| 架构落点 | 选择在现有 ByteOS 上叠加 AgentHub 产品层 | `src/agenthub/types.ts`, `src/agenthub/orchestrator.ts` |
| Demo 实现 | 新增 Web Demo、HTTP API、JSON store、adapter | `src/agenthub-web.ts`, `src/agenthub/web/*` |
| 产品补齐 | 新增自建 Agent、Agent 选择建会话、并行会话窗口、artifact 编辑/全屏 | `src/agenthub/web/app.js`, `src/agenthub/web/styles.css` |
| 验收闭环 | 把关键要求写成可重复运行的断言 | `src/test-agenthub.ts` |
| 文档交付 | 生成产品设计、技术设计、覆盖矩阵、Demo 脚本 | `docs/agenthub-*.md` |

## 发现并修复的问题

- `@Claude Code` mention 一开始会被正则先匹配成 `Claude`，导致三 Agent 群聊只分派两个 Agent。
- 修复方式：在 Orchestrator mention 正则中优先匹配带空格的完整 Agent 名称，再匹配普通 id。
- 验证方式：`npm run test:agenthub` 中显式断言 `@Claude Code @Codex @OpenCode` 分派长度为 3。

## 可复用 rules

- 需求覆盖必须能指向具体文件、命令或界面行为。
- UI Demo 必须优先展示真实工作台，而不是 landing page。
- 多 Agent 能力不能只写在文档里，至少要能通过一条消息触发多个 Agent 回复。
- 产物要结构化为 artifact，而不是混在纯文本里。
- 交付文档要区分“仓库内已准备”和“需要外部发布/录制”的内容。
