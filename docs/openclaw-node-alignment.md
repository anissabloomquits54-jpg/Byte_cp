# OpenClaw WorkTree 节点任务对齐与注意点知识图谱

记录日期：2026-05-06

## 1. 目标

这份文档把 OpenClaw 赛题里的 WorkTree 节点从“粗粒度功能区”推进到“可对齐、可分发、可验证”的执行单元。

目标不是再造一个大而全的知识库，而是让每个节点都明确回答四个问题：

1. 我负责产出什么。
2. 我的上游输入和下游消费者是谁。
3. 我有哪些必须持续暴露的注意点。
4. 这些任务、注意点、证据、负责人和分发动作如何进入统一知识图谱。

WorkTree 里的节点任务对齐，建议统一落到两层结构：

- 节点侧：每个 WorkNode 维护一份 WorkNodeAlignmentContract。
- 项目侧：root 节点维护一份 KnowledgeGraphSnapshot，作为全树的共享知识图谱。

对应代码契约已经预留在：

- src/worktree/types.ts
- src/worktree/alignment.ts

## 2. 推荐节点树与职责边界

推荐按“方向 D 为骨架，融合 B 和 C”的思路拆树：

```text
root-office-agent
├─ source-ingest-area
│  ├─ docs-agent
│  ├─ minutes-agent
│  └─ chat-agent
├─ knowledge-refine-area
│  ├─ summary-agent
│  ├─ evidence-agent
│  └─ acl-agent
├─ delivery-area
│  ├─ todo-ledger-agent
│  ├─ weekly-report-agent
│  └─ cli-push-agent
└─ evaluation-area
   ├─ accuracy-agent
   ├─ efficiency-agent
   └─ adoption-agent
```

各节点建议按下面的对齐表初始化：

| 节点 | 主要任务 | 上游输入 | 下游输出 | 关键注意点 |
|---|---|---|---|---|
| docs-agent | 提炼制度、需求、方案和更新差异 | 飞书 Docs、知识库目录、文档评论 | 约束、术语、接口说明、历史变更点 | 文档版本滞后、废弃页误引用、评论与正文冲突 |
| minutes-agent | 从会议纪要抽取决议、Action Items 和争议 | 飞书 Minutes、日历参会人、附件文档 | 决议节点、待办节点、负责人候选 | 负责人缺失、截止时间不明确、口头承诺未落文 |
| chat-agent | 识别群聊中的阻塞、补充背景和隐性共识 | 群聊消息、话题串、历史问答 | 阻塞节点、FAQ、争议补充证据 | 噪声高、情绪性表达、权限边界、私聊不可见 |
| summary-agent | 生成高密度知识产物而非原始摘要 | Docs/Minutes/Chat 的提炼结果 | 周报草案、会前背景卡、风险概览 | 过度压缩、跨来源矛盾、上下文不完整 |
| evidence-agent | 审核结论是否有足够引用和出处 | 全部提炼结果、原始资源片段 | 证据链、引用片段、置信度 | 无出处结论、重复引用、低质量截图证据 |
| acl-agent | 审查资源可见性和分发边界 | 用户身份、节点授权、资源 ACL | 可分发集合、拒绝原因、脱敏建议 | 越权分发、跨群误投、敏感文档泄漏 |
| todo-ledger-agent | 维护重点事项推进总表 | Minutes Action Items、Docs 评论 Todo、飞书任务 | 统一 Todo 表、责任人、优先级、状态 | 重复 Todo、状态漂移、责任人变更未同步 |
| weekly-report-agent | 周期性生成团队总结和风险洞察 | Todo 总表、风险节点、关键决议 | 周报卡片、领导摘要、风险提示 | 只报结果不报风险、口径不一致、引用不足 |
| cli-push-agent | 在 CLI/终端场景主动推送知识提醒 | CLI 事件、错误模式、知识图谱命中 | 终端提示、避坑指南、历史案例链接 | 误报过多、打断体验、内容过长 |
| accuracy-agent | 检查事实正确性与引用充分性 | 产出的知识卡片、任务结果 | 准确率报告、幻觉样例、拒答样例 | 样本偏置、人工标注口径漂移 |
| efficiency-agent | 对比 Agent 流程与传统流程的效率 | 触发日志、任务完成日志、人工操作记录 | 时长对比、节省环节、瓶颈定位 | 指标口径不统一、自动化收益高估 |
| adoption-agent | 跟踪用户接受度与实际使用情况 | 卡片点击、任务确认、二次编辑、完成率 | 接受度报告、反馈聚类、低采纳原因 | 点击高但无行动、强推引发反感 |

## 3. 节点任务对齐机制

### 3.1 每个节点必须维护的对齐契约

每个 WorkNode 都应维护一份 WorkNodeAlignmentContract，至少包含：

- objective：该节点当前阶段的唯一主目标。
- task.deliverables：必须稳定产出的产物列表。
- task.upstreamInputs：它依赖哪些上游节点或资源。
- task.downstreamConsumers：它的产出最终喂给谁。
- attentionPoints：当前必须持续提醒的注意点。
- checkpoints：需要和哪些节点按什么节奏对齐。

推荐把这份契约挂到节点 metadata 的 alignmentContract 键下，由 root 或父节点统一校验。

### 3.2 对齐节拍

OpenClaw 赛题下建议至少固定四类 checkpoint：

1. meeting-close-t+10m
说明：会议结束 10 分钟内，minutes-agent 必须把 Action Items 发给 todo-ledger-agent 与 evidence-agent。

2. daily-ledger-sync
说明：每天固定时刻，docs-agent、minutes-agent、chat-agent 与 todo-ledger-agent 对账，合并新增 Todo、责任人变化和阻塞状态。

3. weekly-report-freeze
说明：weekly-report-agent 在周报生成前从 todo-ledger-agent、summary-agent、evidence-agent 拉取冻结快照，避免周报口径漂移。

4. cli-risk-hit
说明：当 CLI 命中错误模式或高频避坑点时，cli-push-agent 只能推送 evidence-agent 已盖章、acl-agent 已确认可见的图谱节点。

### 3.3 冲突处理顺序

当不同节点给出冲突结论时，统一按以下顺序处理：

1. 先保留证据而不是先定结论。
2. 由 evidence-agent 合并冲突引用，标注置信度。
3. 若涉及权限或分发对象，acl-agent 先裁决可见范围。
4. 若仍无法收敛，向 root-office-agent 或人工 supervisor 提交 blocker 级注意点。

## 4. 注意点分类

建议所有注意点统一进入四级严重度：

- info：提示但不阻断，例如文档最近 7 天未更新。
- watch：需要持续关注，例如负责人仍为空。
- risk：已影响结果质量，例如会议决议与文档版本冲突。
- blocker：阻断下游流程，例如无权限引用、关键结论无证据、无法确定责任人。

OpenClaw 场景下最常见的注意点类型有：

1. Source Freshness
说明：文档、纪要或群聊上下文已经过期，产物不能继续沿用。

2. Ownership Ambiguity
说明：待办存在动作，但负责人、截止时间或归属团队不明确。

3. Evidence Gap
说明：总结结论没有引用来源，或者只来自单一、低可信来源。

4. Permission Boundary
说明：结论可以在本节点可见，但不应被推送到所有群、所有人。

5. Duplication / Conflict
说明：多条 Todo、决议或风险节点描述的是同一件事，或者结论互相矛盾。

6. Delivery Misfire
说明：推送时机不对、对象不对、内容过长、容易打断用户。

## 5. 知识图谱模型

### 5.1 图谱节点类型

建议统一使用以下实体类型：

- objective：项目目标、阶段目标、节点目标
- source：原始来源，例如某篇 Docs、某次 Minutes、某个群聊话题
- decision：决议、共识、通过/否决项
- constraint：制度、边界、接口约束、权限规则
- risk：显性风险、阻塞、争议项
- attention：注意点、告警点、观察项
- task：Todo、Action Item、待确认事项
- owner：负责人、团队、群、角色
- delivery：卡片、报告、CLI 提示、表格行
- metric：评测指标、点击率、完成率、准确率

### 5.2 图谱边类型

建议统一使用以下关系：

- depends-on：任务或总结依赖某个目标/来源
- derived-from：知识结论从原始来源提炼而来
- evidenced-by：某个结论被哪些引用支撑
- assigned-to：任务指向负责人
- blocks：风险或注意点阻塞某项任务
- feeds：上游节点向下游节点供给结果
- delivers-to：分发产物投递给对象
- measures：某个指标衡量哪个目标或流程
- mitigates：某项行动缓解某个风险
- supersedes：新结论或新版本替代旧版本
- belongs-to：子结论挂到更大的项目目标或专题下

### 5.3 示例图谱

```mermaid
graph TD
  M[minutes: 决议与 Action Item] -->|derived-from| S[source: 飞书 Minutes]
  T[task: 补齐重点事项追踪表] -->|derived-from| M
  T -->|assigned-to| O[owner: 项目经理]
  R[risk: 负责人缺失] -->|blocks| T
  A[attention: 本周周报口径未冻结] -->|blocks| W[delivery: 周报卡片]
  E[evidence: 会议纪要片段] -->|evidenced-by| M
  C[constraint: 仅项目群可见] -->|mitigates| W
  W -->|delivers-to| G[delivery: 部门群]
  K[metric: Action Item 识别准确率] -->|measures| T
```

### 5.4 谁负责更新图谱

建议按下面的责任划分：

- source-ingest-area：新增 source、decision、task、risk 候选节点。
- knowledge-refine-area：负责去重、证据绑定、冲突归并和权限裁决。
- delivery-area：把 delivery 节点和实际分发结果回写进图谱。
- evaluation-area：把 metric 节点和评测结果回写进图谱。

root-office-agent 不负责逐条抽取，而负责维护图谱主版本和跨节点 ID 规范。

## 6. 对 WorkTree 的落地建议

### 6.1 元数据挂载约定

推荐统一使用两把 metadata key：

- alignmentContract：挂在 WorkNode.metadata 上，保存节点任务对齐契约。
- knowledgeGraph：挂在 root 节点或专门的 refine 节点 metadata 上，保存全树知识图谱快照。

### 6.2 节点产物必须满足的最小规范

任何一个节点在向下游发布结果前，至少要补齐：

1. 产物 summary。
2. evidenceRefs 或明确的“证据不足”标记。
3. attentionPoints 中是否存在 risk / blocker。
4. 下游消费者和分发范围。

### 6.3 不要做的事

以下做法会直接削弱 OpenClaw 的效果自证：

1. 只保留全文摘要，不提炼结构化任务、决议和风险。
2. 只做问答，不做事件/周期触发的主动分发。
3. 只用自然语言串联节点，不保存显式 graph node / edge。
4. 不区分“节点能知道什么”和“用户能看到什么”。
5. 推送时不带证据和来源链接。

## 7. 建议的最小实现顺序

1. 先给每个 WorkNode 建 alignmentContract，至少覆盖 summary-agent、todo-ledger-agent、weekly-report-agent、cli-push-agent 四个关键节点。
2. 再把 docs-agent、minutes-agent、chat-agent 的提炼结果转成 graph node/edge，而不是只写自然语言摘要。
3. 然后让 delivery-area 只消费已通过 evidence-agent 和 acl-agent 检查的图谱节点。
4. 最后把 evaluation-area 的准确率、接受度和效率指标回写成 metric 节点，形成闭环。

这样做的结果是：WorkTree 不再只是“多 Agent 树”，而是一个围绕任务对齐、注意点治理和主动分发而运行的企业办公知识图谱系统。

## 8. 图谱分发与多人协作落点

知识图谱部分如果要进入多人协作，建议不要把“持久知识”“异步消息”“在线状态”混成一个层。

更稳定的拆法是三层：

- durable knowledge layer：root 节点的 knowledgeGraph 快照，以及每个节点自己的 alignmentContract。
- async transport layer：Portal downlink/uplink mailbox、ack checkpoint、summary-request / report / access-request 等异步消息。
- ephemeral awareness layer：在线状态、编辑焦点、临时 presence、同步中的 loading badge。

这三层里，只有第一层应该进入项目持久化和证据体系。第二层只负责传输和补投递，第三层只服务交互体验。

### 8.1 参考架构抽象

在公开协作系统里，有两类模式特别值得借：

1. local-first / network-agnostic
含义：本地副本是一等公民，网络只是同步路径，不决定数据真相。

这类模式的价值在于：

- 离线时仍然能继续维护节点对齐和知识图谱。
- 同步链路可以换成 LAN、WebSocket、WebRTC、文件交换，而不必改图谱模型本身。
- 冲突收敛时，先看变更历史和证据，而不是直接覆盖远端状态。

2. provider abstraction / provider mesh
含义：同步协议和编辑/数据模型分离，多个 provider 可以并存，presence 与持久文档分层。

这类模式的价值在于：

- 同一份 WorkTree 图谱可以同时走本地回环、局域网 Host、后续公网 relay。
- 临时 awareness 不会污染持久知识图谱。
- 冗余 provider 可以降低单条链路抖动时的不可用概率。

### 8.2 在 Byte_cp 中的映射

对应到当前架构，建议明确成下面的角色分工：

- WorkNode.metadata.alignmentContract：节点责任、交付物、注意点、checkpoint 的本地契约。
- root.metadata.knowledgeGraph：项目级共享知识图谱快照，是 durable knowledge layer。
- Portal mailbox：异步 transport layer，负责 directive/query/report/summary/access-request/sync-ack。
- LAN / 后续公网 provider：只是 provider layer，不是新的知识模型。
- UI presence：只显示当前谁在线、谁在编辑、最近是否已同步，不写回 evidence。

### 8.3 推荐合并策略

为了让“自动从树同步”与“人工补图谱”可以并存，建议图谱实体分成两类：

- 自动实体：由 alignmentContract 推导，ID 固定加前缀 `sync:`，允许重复生成。
- 人工实体：由人工维护，不允许自动同步覆盖。

因此 root 图谱的更新顺序应该是：

1. 先保留人工节点和人工边。
2. 再重建所有 `sync:` 前缀的自动节点和自动边。
3. 最后更新时间戳和分发元数据。

这样，任务对齐机制既能持续自动出图，又不会把人工补充的约束、决议、风险链路冲掉。