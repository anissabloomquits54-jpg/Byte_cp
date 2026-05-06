# OpenClaw 办公知识 Agent 工作树架构

记录日期：2026-05-04

## 1. 新架构一句话

PepaPico 不再只是“项目目录里的多 Agent 编排器”，而是一个运行在 root server 上的工作树系统：一个项目对应一棵工作树，工作树节点把项目拆成多个抽象工作区域，每个工作区域由一个责任智能体托管，并携带该区域的访问、编辑、管理、报告和被监督义务。

放到 OpenClaw 赛题里，这棵工作树托管的不是代码目录，而是企业办公知识流：飞书 Docs、Minutes、群聊、任务、邮件、日历、表格和分发渠道。

## 2. 核心概念

### Root Server

root server 是工作树的运行宿主，负责：

- 托管项目工作树
- 持久化工作区、任务、进度、权限和审计
- 执行 OpenClaw / CLI / 飞书 API 工具
- 做权限裁决与事件调度
- 向用户、群聊或终端主动分发知识产物

root server 可以是本机，也可以是远程服务。它不是“项目文件夹”，而是整个工作树的运行控制面。

对 PepaPico CLI 来说，默认单人模式也按“集成服务器”理解：

- 载入项目时先恢复或启动 root server / worktree kernel
- 当前 CLI 进程作为唯一的本地 client/player 接入这个 server
- 之后如果要开放到 LAN 或多人模式，扩展的是同一个 server，而不是重新设计另一套单人运行时

这里借鉴的是“本地客户端接入本地集成 server”的运行逻辑：本地项目与协作项目共享同一套状态机，只是当前默认只有一个本地客户端连接。

当前 demo 范围也应当收紧为本机展示：

- demo 默认只需要在 `127.0.0.1` 上演示，不要求真实局域网或公网联机。
- 也就是说，现阶段的“多人协作”首先是架构方向和安全约束，不是 demo 必须完成的网络能力。
- 因此 CLI 仍然主要作为本机入口存在，而不是一开始就做成独立公网服务。

换句话说，CLI 和 WorkTree 的关系应该这样理解：

- CLI 不是 worktree 本身，CLI 是本地控制台、默认客户端、人工介入入口。
- WorkTree 才是项目的托管本体，负责节点、工作区、权限、进度、报告、持久化和监督边界。
- root server / worktree kernel 是运行控制面；CLI 只是连接并操纵这个控制面的默认 shell。
- 在今天的实现里，它们仍运行在同一个本地进程里；以后如果拆开，优先拆的是“CLI 与 root server 的部署位置”，而不是推翻 worktree 模型本身。

理想 CLI 形态应当是项目启动页：

- 启动页负责选择项目环境，而不是默认把当前目录当成唯一入口。
- 本地项目是打开或创建本机项目：CLI 读取/搭建该项目的 WorkTree，并以 root 节点身份进入。
- 协作项目是进入别人的项目：CLI 先以外部访问者身份连接对方 root server，被统一落到 visitor 节点，再由对方的权限和分流策略进入可见子树。
- 运行过程中可以回到启动页切换环境；这只改变当前 client 连接的项目环境，不改变 WorkTree 作为托管本体的语义。

### Private Collaboration First

多人协作的目标不是“把 root server 直接暴露到公网”，而是默认走私有协作路径：

- 第一优先级是局域网内的 NAS 形态部署，root server 只在私网中被手动发现和邀请接入。
- 默认不启用公网入口，不做匿名发现，不做开放注册。
- 即使未来要穿透到公网，也必须先完成强握手与加密链路，至少满足 RSA 级别的密钥交换与后续端到端加密通信。
- 协作入口应当是 invite-only，而不是“知道地址就能连”。

也就是说，PepaPico 的多人模式应该优先被理解为“私有工作树协作”，而不是“公开托管服务”。

### Work Tree

Work Tree 是一个项目的托管拓扑。它描述项目如何被拆成多个可监督、可委派、可汇报的区域。

```text
enterprise-knowledge-project
└─ root-office-agent
   ├─ docs-area-agent
   ├─ meetings-area-agent
   ├─ todo-ledger-area-agent
   └─ cli-dev-assistant-area-agent
```

树节点不是只能对应目录。节点对应的是责任边界、权限边界和任务边界。

### Work Area

Work Area 是抽象工作区，不是文件夹。它负责托管一组资源列表，这组资源可以来自不同位置、不同系统、不同格式。

```ts
interface WorkArea {
  id: string
  name: string
  resources: WorkResource[]
  ownerNodeId: string
  goal: string
  progress: WorkProgress
  evidencePolicy: EvidencePolicy
}

type WorkResource =
  | { type: 'feishu-doc'; token: string; title?: string }
  | { type: 'feishu-minutes'; token: string; meetingId?: string }
  | { type: 'feishu-chat'; chatId: string; range: TimeRange }
  | { type: 'feishu-task'; taskId?: string; projectId?: string }
  | { type: 'local-file'; pattern: string }
  | { type: 'cli-event'; pattern: string }
```

一个工作区可以同时包含“某个项目群过去一周的消息”、“三篇需求文档”、“两个会议纪要”和“飞书任务列表”。这才贴合办公知识的真实形态。

### Area Agent

每个工作区都绑定一个责任智能体，但这里的“智能体管理”不再另起一套自定义 runtime，而是直接采用 Claude Code 的单 agent 模型，参考 `docs/reference/cc/agent-architecture.md`。

### Model Catalog

Provider 和 Model 在新架构里必须拆开。

- Provider 只负责供应商接入信息，例如 `providerKey`、`type`、`apiKey`、`baseUrl`。
- Model 是工作区内真正被人工配置、切换和分配的对象。
- Agent / WorkTree / 调度器只讨论 `modelId`，不直接讨论“默认 provider”。

工作区内的模型目录至少要包含：

```ts
interface WorkspaceModelDefinition {
  provider: string
  name: string
  contextWindow?: number
  reasoning?: 'low' | 'medium' | 'high'
  multimodal?: boolean
  pricing?: {
    currency?: string
    inputPerMillion?: number
    outputPerMillion?: number
  }
}
```

也就是说，运行时绑定必须长这样：

- `modelSelection.modelId` 决定当前 Agent 使用哪个模型。
- 执行前再根据该 `modelId` 解析出 `provider` 和底层模型名。
- `providerDeployment` 只是控制面记录，来源于模型绑定后的派生结果，不反向决定模型。

### Authority Boundary

多人模式下，必须把“谁拥有执行权”和“谁只是本地辅助者”分开。

- tree authority agent 的 provider/model 归属永远是树本身，而不是访问者本地 CLI。
- 本地 helper agent 未来可以使用访问者个人的 provider/model，但它不能替代 tree authority 去执行节点内的权威动作。
- 当前版本只落地 tree authority 路径；`local-helper` 只是运行时绑定中的显式保留位，`helperCarrierEnabled=false`，不提供独立载体。
- 运行时 prompt 需要显式注入 `authority.mode`、provider/model owner，以及当前 actor 身份，避免节点 agent 把“树主 CLI”和“访客 CLI”混成同一个主体。
- 自然语言入口按当前 CLI focused node 解析 authority agent：优先发送给该 WorkNode 绑定的本地 agent；如果该节点没有本地 authority agent，才回退到 root coordinator。
- `/tree` 是 WorkTree 视图，必须展示完整节点树并附带 agent/model/progress/grant/work area 信息；运行时 agent 树另由 `/agents` 查看。
- REPL 支持 `agent` / `ask` / `plan` 三种对话模式：`agent` 可按权限执行，`ask` 不提供工具，`plan` 只提供只读工具。
- `/attach <path>` 将本地文件作为下一轮对话附件；文本文件会内联到上下文，图片和二进制文件当前只注入路径与元数据，视觉模型直传是后续能力。

这意味着同一个节点 agent 至少要能回答三件事：

1. 我现在是以 tree authority 还是 local helper 身份在运行。
2. 当前 provider/model 属于树还是属于访问者个人。
3. 这次访问我的 CLI 用户是谁。

当前实现的推进顺序需要继续围绕这个边界展开：桌面账号登录/切换后，应绑定为 WorkTree runtime actor，并进入 agent prompt、审计、节点指令和 portal 消息元数据；未登录时才退回 `local-root-client`。后续多人协作不是先做公开服务，而是先把账号主体、节点授权、portal link 与 mailbox 事件串成同一条权限链。

近期优先级固定为：

- 用户账号 → WorkTree `ClientSubject` / `AgentActorBinding` 的稳定绑定。
- 节点能力授权 → UI 操作、CLI 命令、agent 工具调用共用同一套 capability 裁决。
- Portal node → 以本地 black-box/mapped-subtree 形态先跑通 link、handshake、mailbox、审计，再考虑 LAN 同步。
- 多人协作 → invite-only、私有协作优先，所有外部 client 先落到可审计的 visitor / portal 边界。

此外，worker 选模优先级需要显式固定下来：

- 目标树节点可携带 `tags`。
- 规划阶段允许模型直接产出 `tags`，恢复旧快照时则根据 `goal` 文本做本地补推断。
- 调度时优先命中 `tagOverrides`，其次命中 `depthOverrides`，最后回退到 `worker.modelId`。

也就是说，单个节点内部的执行面直接按 Claude Code 的 QueryEngine / Tool / Permission / AgentTool 组织：

1. 构建 system prompt 与上下文。
2. 调用模型并流式接收输出。
3. 遇到 `tool_use` 时先做权限检查，再执行工具，再把 `tool_result` 回传模型。
4. 直到 `end_turn`、达到 `maxTurns` 或任务终止。

工作树不再发明“节点内智能体生命周期管理器”。工作树只负责给这个 Claude Code 风格 runtime 提供外层控制面：

- 当前节点的 goal、work area、capability grant 和 supervisor binding
- progress / report / escalation 的状态回写
- client supervision / intervention 的入口
- tree root 持久化、恢复和审计

### Memory And Compact

记忆层也要直接贴近 Claude Code，而不是在 prompt 里长期塞一份会被 `[truncated]` 的对话摘要。

- 持久记忆入口固定为 `.pepapico/memory/MEMORY.md`。
- 详细主题文件按 topic 拆开，例如 `.pepapico/memory/compact-history.md`。
- `MEMORY.md` 只保存精简索引和稳定约束，启动时只加载入口文件，不默认展开所有 topic file。
- `/compact` 只负责把当前会话压缩成结构化摘要并追加到 `compact-history.md`，然后用摘要替换短期对话历史。
- 最近几轮 user/assistant 文本仍可单独持久化用于重启恢复，但它不再充当长期项目记忆的主载体。

之前那种“管理、处理、报告、分发、被监督”五类义务，可以保留为节点业务职责，但它们应该体现在 prompt、tool set、trigger 和 work area 配置上，而不是体现在另一套自造的单节点运行时上。

## 3. 权限模型

父节点创建子节点时，只能向下分配自己已经拥有的权限子集。

```text
child.workAreas      ⊆ parent.workAreas
child.capabilities   ⊆ parent.capabilities
child.resources      ⊆ parent.resources
child.delegateScopes ⊆ parent.delegateScopes
```

权限不只是工具风险，而是资源访问权与操作权。

```ts
type Capability =
  | 'read'
  | 'summarize'
  | 'index'
  | 'write'
  | 'create-task'
  | 'push-card'
  | 'schedule'
  | 'delegate'
  | 'approve'
  | 'intervene'
```

所以工具调用要过两道检查：

1. 风险检查：这个操作危险吗？例如写文件、发飞书消息、改任务状态。
2. 工作区检查：这个节点是否拥有对应资源和能力？例如能不能读某篇飞书文档、能不能向某个群发卡片。

用户权限也从工作树来：用户拥有对若干子树最高节点的监督与介入权，而不是默认能看全局。

```text
user -> supervisedRootNodes -> reachableSubtree -> allowedIntervention
```

这能覆盖企业知识系统最关键的问题：谁可以看什么、谁可以批准什么、谁可以把什么知识分发给谁。

## 4. 和 OpenClaw 赛题的关系

赛题要求的是“企业办公知识整合与分发 Agent”，核心不是聊天机器人，而是办公知识流系统。工作树模型正好对应三件事：

### Define it：重新定义知识获取

知识不等于原始飞书数据。工作区智能体负责把原始材料压缩成当前场景需要的知识产物。

示例：

- Docs 区域智能体：从长文档提炼决策、约束、接口、风险和变更点
- Minutes 区域智能体：从会议纪要提炼 Action Items、结论、争议和负责人
- Chat 区域智能体：从碎片聊天中提炼阻塞、隐性共识和历史答复
- Todo 区域智能体：把任务、评论、纪要和文档中的待办合并成推进总表

这比通用搜索强，因为它按工作区域、任务目标、用户权限和触发场景生成知识。

### Build it：构建场景化知识应用

工作树天然支持主动触发：

- 定时触发：每周生成工作总结、风险洞察、重点事项推进表
- 事件触发：文档更新、会议结束、任务状态变化、群聊出现阻塞词
- 阈值触发：某事项多日无进展、会议 Action Item 未落任务、CLI 报错命中内部知识库

分发形态也不局限于对话框：

- 飞书群卡片
- 飞书任务
- 飞书多维表格/电子表格
- CLI 终端提示
- 周报/日报文档
- 项目风险摘要

### Prove it：证明效果与价值

工作区智能体天然可以记录证据链和评测数据：

- 每个知识结论绑定引用来源
- 每次主动推送记录触发原因、接收对象、点击/确认/完成状态
- 每个任务追踪负责人、截止时间、状态变化和阻塞原因
- 每次回答记录是否命中权限、是否拒答、是否有足够证据

这些数据可以直接进入效果验证报告。

## 5. 建议参赛主线

推荐主线不要只选单一方向，而是以方向 D 为骨架，融合方向 B 和 C：

```text
团队重点事项追踪表自动维护器
+ 会议 Action Item 自动转任务
+ CLI / 飞书群主动知识提醒
```

理由：

- 方向 D 最容易证明闭环价值：事项是否被识别、是否补齐负责人、是否推进、是否预警。
- 方向 B 能展示飞书 Minutes、日历、任务和文档 API 的协同链路。
- 方向 C 能保留 PepaPico CLI 的差异化：终端内实时知识推送不是普通飞书机器人。

## 6. 工作树对应的办公场景拆分

```text
root-office-agent
├─ source-ingest-area
│  ├─ docs-agent: 飞书文档、知识库、制度、需求文档
│  ├─ minutes-agent: 会议纪要、Action Items、决议
│  └─ chat-agent: 群聊、历史讨论、阻塞信号
├─ knowledge-refine-area
│  ├─ summary-agent: 高密度总结与洞察
│  ├─ evidence-agent: 引用来源与事实核验
│  └─ acl-agent: 用户/部门/资源权限检查
├─ delivery-area
│  ├─ weekly-report-agent: 周报卡片与风险洞察
│  ├─ todo-ledger-agent: 重点事项推进总表
│  └─ cli-push-agent: 终端事件触发的知识提示
└─ evaluation-area
   ├─ accuracy-agent: 引用准确率与幻觉检查
   ├─ efficiency-agent: 传统流程 vs Agent 流程耗时对比
   └─ adoption-agent: 点击率、确认率、任务完成率
```

每个节点都有自己的工作区域、权限、目标、进度、报告频率和可监督用户。

但如果只停在“节点拆分”，后续 Demo 很容易退化成多个松散 Agent。OpenClaw 赛题真正需要的是：

- 每个节点的任务边界能被父节点和下游节点共同校验。
- 每个节点的注意点能被持续上浮，而不是埋在长文摘要里。
- 决议、约束、风险、Todo、负责人、分发结果和评测指标，能进入同一张知识图谱。

因此建议把 WorkTree 的节点编排固定成“两层契约”：

- WorkNode.metadata.alignmentContract：节点任务对齐与注意点契约。
- root / refine 节点 metadata.knowledgeGraph：全树知识图谱快照。

详细拆分见：`docs/openclaw-node-alignment.md`

## 7. 交付物对照

### 场景定义文档

要写清楚：

- 目标用户：项目经理、团队负责人、开发者、执行人
- 痛点：信息散落在 Docs、Minutes、群聊和任务里，靠人手搜和追问效率低
- 核心价值：自动识别重点事项、补齐背景、主动分发、持续对账、提前预警
- 为什么通用搜索/问答不够：不会主动触发、不会维护进度状态、不会跨来源合并 Todo、不会按权限分发

### 可运行 Demo

最小闭环建议：

1. 用 OpenClaw / CLI 启动 root server。
2. 导入一批模拟飞书数据，或接入真实飞书 Docs / Minutes / Task API。
3. 创建工作树与多个工作区智能体。
4. 触发一次“会议结束事件”或“定时周报事件”。
5. 自动生成：
   - 会后 Action Items
   - 关联背景知识链接
   - 重点事项推进表
   - 飞书群卡片或 CLI 推送

至少要有一种主动触发方式。推荐先做“会议结束事件触发”，再补“每周定时触发”。

### 效果验证报告

建议指标：

- 准确性：Action Item 识别准确率、负责人/截止时间提取准确率、引用来源正确率
- 权限安全：无权限资源拒答率、越权分发拦截率
- 效率提升：人工整理会议纪要和推进表耗时 vs Agent 自动耗时
- 用户接受度：卡片点击率、任务确认率、任务完成率、手动修改率
- 信息密度：摘要 token/字数压缩比、被用户标记有用的结论比例

## 8. 需要新增的系统模块

当前 PepaPico 已有 Agent 树、Provider、REPL、权限风险检查和状态持久化，但还缺以下模块。

这里有一条硬约束：单节点运行时不新增 `area-agent.ts` 这一类自定义智能体管理器，而是直接复用并继续对齐 Claude Code 风格的执行面；新增的只是 WorkTree 对该执行面的绑定层。

```text
src/worktree/
  work-tree.ts          工作树与节点模型
  work-area.ts          抽象工作区域与资源列表
  alignment.ts          节点任务对齐契约与注意点/图谱 metadata helper
  runtime-binding.ts    WorkNode / WorkArea 与单节点 runtime 的绑定层
  capability.ts         权限/能力继承与裁决
  progress.ts           目标与进度状态

src/knowledge/
  connectors/feishu.ts  飞书 Docs / Minutes / Task / Chat 接入
  indexer.ts            文档切片、索引、引用片段
  distiller.ts          高密度知识提炼
  evidence.ts           来源证据链

src/delivery/
  scheduler.ts          定时触发
  event-router.ts       飞书/CLI/任务事件触发
  feishu-card.ts        飞书卡片生成与推送
  cli-push.ts           终端知识推送

src/evaluation/
  cases.ts              评测用例
  metrics.ts            准确性、效率、接受度指标
  report.ts             效果验证报告生成
```

### 当前已落地的 server 内核切片

本轮先完成了树状托管的 server 端内核，不接入具体 UI / 飞书 API：

- `src/worktree/types.ts`：Work Tree、Work Area、Work Node、Capability、Progress、Report、Escalation、Client Session 类型。
- `src/worktree/capability.ts`：父子节点能力/工作区/资源委派子集校验。
- `src/worktree/guard.ts`：WorkAreaGuard，执行节点对工作区资源和能力的访问检查。
- `src/worktree/server-kernel.ts`：WorkTreeServerKernel，负责建树、建工作区、委派节点、进度上行聚合、升级上报、上级指令下发。
- `src/worktree/persistence.ts`：WorkTreeRootStore，负责首次创建顶层 tree root 文件夹、持续落盘和重启恢复。
- `src/worktree/index.ts` 与 `src/index.ts`：把 server 内核作为公开 API 导出。

单节点执行面则直接以 Claude Code 参考为准，不在 worktree 内核里重写一份：

- 参考基线：`docs/reference/cc/agent-architecture.md`
- 当前本仓已有基础：`src/os/agent-loop.ts`、`src/os/agent-runtime.ts`、`src/os/tool.ts`、`src/os/permission-guard.ts`
- 后续要求：这些模块向 Claude Code 的 QueryEngine / Tool / AgentTool 结构继续收敛，而不是再为 WorkNode 发明一套新的节点内 agent 管理器

人工 client 目前只预留三类接口：创建 client session、读取可监督子树视图、把介入请求排入队列。介入请求暂不直接执行，后续再接入账号、审批和可视化控制台。

### 当前 tree root 落盘约定

首次创建工作树时，会在项目顶层生成一个专用的 tree root 文件夹：

```text
<project>/
└─ .pepapico-tree-root/
  ├─ tree-state.json
  ├─ root-node.json
  └─ root-meta.json
```

- `tree-state.json`：完整工作树快照。
- `root-node.json`：root node 的单独锚点文件，便于恢复入口直接定位。
- `root-meta.json`：workTreeId、projectId、rootNodeId 等恢复元信息。

托管进程重启后，不再依赖内存态 Agent 树，而是从这个 tree root 文件夹恢复 WorkTreeServerKernel，再继续挂接运行时。

### 反向报告

新版现在有三层：

- 通用上报：`requestEscalation()`
- 访问受阻专用上报：`reportAccessBlock()`
- 推进受阻专用上报：`reportProgressBlock()`

`reportAccessBlock()` 用于子节点在访问某个 Work Area / resource / capability 时被 WorkAreaGuard 拒绝的场景，会形成 `kind = 'access-blocked'` 的上行报告，并把被拒请求和拒绝原因写进 escalation context。

`reportProgressBlock()` 用于子节点任务推进受阻的场景，例如缺依赖、等上游输入、缺决策、信息不足、执行多次失败等。它会形成 `kind = 'progress-blocked'` 的上行报告，并把当前 progress 快照和 blockers 一起写进 escalation context。

也就是说：

- 你之前说的“hard to access by son node”对应 `reportAccessBlock()`
- 你刚纠正的“子节点任务推进受阻”现在对应 `reportProgressBlock()`

目前这两类反向报告都已经作为 server 内核能力存在，但还没有自动接到具体 tool 调用链和 agent loop 上；下一步要把它们分别挂到 WorkAreaGuard 拒绝分支，以及任务多轮推进失败/等待依赖的运行时分支。

## 9. 最小可行实现顺序

### P0：先把工作树模型落地

- 新增 WorkTree / WorkArea / WorkNode / CapabilityGrant 类型
- Agent 创建子节点时必须传入工作区授权
- PermissionGuard 前增加 WorkAreaGuard，校验资源权限
- 目标树节点绑定 workAreaId、progress、reportingDuty

### P1：做办公知识最小闭环

- 先用本地 JSON 模拟飞书数据源
- 支持 Docs / Minutes / Tasks / Chat 四类样例数据
- 生成重点事项推进表和会议 Action Items
- 每个结论带来源引用

### P2：接 OpenClaw / 飞书真实能力

- 接入飞书 Docs、Minutes、Task、Chat API
- 通过事件或定时任务触发工作区智能体
- 推送飞书卡片或更新飞书表格

### P3：补评测与演示包装

- 标准评测集
- 人工标注对照
- 效率提升对比
- 演示脚本与场景定义文档

## 10. 结论

这套工作树架构和赛题是匹配的，而且比“做一个知识问答 Bot”更强。

赛题要的是主动办公知识服务：它需要场景、权限、分发、证据、评测和闭环。工作树负责把复杂办公知识拆成可托管的工作区域；每个工作区智能体负责该区域的知识提炼、进度维护、主动分发和被监督义务；用户权限则来自其能监督的最高子树节点。

因此 PepaPico 的参赛定位应该从“项目托管 Agent OS”升级为：

```text
基于工作树的企业办公知识整合与主动分发 Agent
```

这能同时解释为什么要多 Agent、为什么要权限继承、为什么要 CLI、为什么能主动推送，以及为什么它比通用搜索/问答更适合办公场景。