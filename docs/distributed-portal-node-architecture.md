# PepaPico 分布式 Portal Node 架构草案

记录日期：2026-05-05

## 1. 结论

现有 WorkTree 内核已经基本收口，可以作为多人分布式架构的本地核心继续往上设计。

已经稳定的部分：

- 一个项目对应一棵 WorkTree，运行在 root server / worktree kernel 上。
- WorkNode 表达责任边界、权限边界、任务边界和汇报义务。
- WorkArea 表达抽象资源集合，不绑定文件夹语义。
- CapabilityGrant 表达节点自己的资源和能力授权。
- ClientSession 表达外部访问者对若干子树的监督和介入范围。
- LAN collaboration 配置已经开始表达节点映射、账号 ACL、黑白名单模式、外部端口和密码门槛。

还没有完全收口的部分：

- 跨设备、跨账号、跨 worktree 的异步协作边界。
- 远端子树离线时，上层树如何继续下发任务、收集报告、追问背景。
- 节点内容如何递归整理，并把子节点知识产物上卷成父节点报告。

Portal Node 负责填补这块边界。它不是替代 WorkTree，而是 WorkTree 之间的异步连接节点。

## 2. Portal Node 定义

Portal Node 是一种特殊 WorkNode。

对上层树而言，Portal Node 是黑盒子节点：

- 它有目标、进度、报告义务和阻塞上报。
- 它占据上层树中的一个节点位置。
- 上层只能看到它承诺暴露的进度、报告、证据摘要和可咨询接口。
- 上层不能直接展开远端内部树结构，除非远端显式映射。

对下层树而言，Portal Node 是一个入口协议：

- 它把上层任务、问题、权限请求和背景资料异步投递给远端 worktree。
- 它接收远端的报告、回答、证据摘要、阻塞和权限请求。
- 它不要求远端在线，也不要求消息实时返回。

建议实现形态：

```ts
interface PortalNodeMetadata {
  kind: 'portal-node'
  linkId: string
  remoteTreeId?: string
  remoteRootServerId?: string
  remoteMappedNodeId?: string
  contractVersion: string
  syncMode: 'async-mailbox'
  visibility: 'black-box' | 'mapped-subtree'
}
```

现有 WorkNode 不需要新增顶层字段。第一阶段可以把这些信息放进 `node.metadata`。

## 3. Portal Link

Portal Link 是两个 worktree 之间的连接契约，而不是两棵树的合并。

```text
Parent WorkTree                         Remote WorkTree
┌─────────────────────┐                 ┌─────────────────────┐
│ parent node          │                 │ remote exposed node  │
│  └─ portal node      │  async link     │  └─ internal subtree │
└─────────────────────┘  <----------->  └─────────────────────┘
```

Portal Link 包含：

- 本地 portal node id
- 远端 root server id / endpoint / fingerprint
- 远端映射节点 id
- 双方承诺的可见性
- 账号 ACL 和权限映射
- 双邮箱同步状态
- 最近一次成功同步的 checkpoint

建议配置形态：

```ts
interface PortalLink {
  id: string
  localNodeId: string
  remoteTreeId?: string
  remoteNodeId?: string
  endpoint?: string
  fingerprint?: string
  visibility: 'black-box' | 'mapped-subtree'
  status: 'active' | 'paused' | 'offline' | 'revoked'
  createdAt: string
  updatedAt: string
}
```

Portal Link 可以先存在 `.pepapico/collaboration.json` 或 `.pepapico-tree-root/portal-links.json`，后续再迁到更严谨的 store。

## 4. 双邮箱模型

Portal Node 不走实时 RPC，而走异步双邮箱。

每条 Portal Link 至少有两个方向的队列：

- downlink mailbox：上层树发给下层树。
- uplink mailbox：下层树发给上层树。

命名上建议避免“inbox/outbox”歧义，用方向命名：

```text
portal-link/<linkId>/downlink/  parent -> child
portal-link/<linkId>/uplink/    child  -> parent
```

每一侧本地都可以保存自己的 outbox 和已同步 mirror：

```text
parent side:
  downlink-outbox
  uplink-inbox-mirror

child side:
  downlink-inbox-mirror
  uplink-outbox
```

消息必须 append-only，不直接覆盖。这样远端离线时，上层仍然可以继续写入 downlink，等远端上线后按 checkpoint 补投递。

## 5. Portal Message

Portal Message 是跨树通信的最小单位。

```ts
type PortalMessageType =
  | 'directive'
  | 'query'
  | 'answer'
  | 'report'
  | 'summary'
  | 'evidence-request'
  | 'access-request'
  | 'access-decision'
  | 'heartbeat'
  | 'sync-ack'

interface PortalMessage {
  id: string
  linkId: string
  direction: 'downlink' | 'uplink'
  type: PortalMessageType
  fromNodeId: string
  toNodeId: string
  subject?: string
  body: string
  payload?: Record<string, unknown>
  evidenceRefs?: EvidenceRef[]
  causalMessageIds?: string[]
  status: 'queued' | 'sent' | 'acked' | 'applied' | 'rejected' | 'expired'
  createdAt: string
  updatedAt: string
  expiresAt?: string
}
```

关键约束：

- query / answer 不是实时问答，只是异步知识咨询。
- directive 可以被远端拒绝，拒绝必须带 reason。
- report / summary 必须尽量带 evidenceRefs。
- access-request 不直接扩大权限，只进入上层审批或 ACL 修改流程。
- sync-ack 只确认消息同步，不等价于任务完成。

## 6. 权限语义

Portal 权限不应该把两棵树的内部 grant 混在一起。

正确边界是：

- Parent tree 只给 portal node 本地可访问的背景资料和咨询权限。
- Remote tree 只暴露它愿意映射出来的节点、权限和报告。
- 双方通过 Portal Message 交换任务、问题、摘要、证据和权限请求。
- 任何一方都不能直接修改对方内部节点 grant。

也就是说，Portal Node 是跨树契约，不是跨树继承。

当前 `/lan map` 的黑白名单模型可以作为 Portal Link 的访问控制基础：

```text
node mapping:
  nodeId: remote exposed node
  mode: whitelist | blacklist
  exportedPermissions: read, summarize, report, revise-goal ...
  allowList: account -> permissions
  denyList: account -> permissions
```

需要补充的一个字段是映射范围：

```ts
scope: 'exact-node' | 'subtree'
```

对外访客权限默认推荐 `subtree`，因为它更符合“映射某个节点作为一棵远端责任子树入口”的语义。

## 7. Portal Node 的任务与汇报义务

Portal Node 不是空通道。它本身也有任务。

它的职责包括：

- 维护与远端子树的消息同步。
- 把上层目标转成远端可执行的异步 directive。
- 把上层问题转成远端 query。
- 把远端 report / summary 汇总成上层可读的 WorkReport。
- 在远端离线、超时、拒绝或证据不足时，向上层报告阻塞。
- 在必要时请求上层补充背景资料或授权。

所以 Portal Node 的 progress 可以这样解释：

- pending：已创建 portal，但尚未建立 link。
- active：link 可用，消息可同步。
- blocked：远端离线、授权不足、消息过期、证据不足。
- revised：上层修改了 portal contract 或目标。
- completed：该跨树任务完成，远端已给出最终报告。

## 8. 递归内容整理

工作树需要一套“内容整理”能力，用于周期性或手动触发。

它不是简单总结，而是按节点树递归上卷知识产物。

建议叫 Curation Job。

```ts
interface CurationJob {
  id: string
  rootNodeId: string
  mode: 'manual' | 'scheduled' | 'event' | 'threshold'
  depth: 'self' | 'children' | 'subtree'
  purpose: 'weekly-report' | 'risk-digest' | 'todo-ledger' | 'meeting-followup' | 'cli-knowledge-push' | 'custom'
  status: 'queued' | 'running' | 'blocked' | 'completed' | 'failed'
  createdAt: string
  completedAt?: string
}
```

递归整理流程：

1. 从目标节点开始。
2. 如果 depth 是 subtree，先触发所有子节点整理。
3. 普通子节点直接生成 node summary。
4. Portal 子节点先发送 summary-request 到 downlink。
5. 如果远端在线，等待其 uplink summary。
6. 如果远端离线，使用最近一次已确认 summary，并标记 freshness。
7. 父节点把所有子节点 summary、自己的资源摘要、阻塞和证据合并成 WorkReport。

这正好对应 OpenClaw 的“主动知识服务”：

- 周报：weekly-report。
- 会前背景：meeting-followup 的 event 触发。
- CLI 报错知识推送：cli-knowledge-push 的 event/threshold 触发。
- 重点事项推进表：todo-ledger 的 scheduled + threshold 触发。

## 9. Curation Report

整理结果不要只是一段自然语言，应该结构化保存。

```ts
interface CurationReport {
  id: string
  nodeId: string
  jobId: string
  title: string
  summary: string
  decisions: string[]
  todos: Array<{
    title: string
    owner?: string
    dueAt?: string
    priority?: 'low' | 'medium' | 'high'
    status?: string
    evidenceRefs: EvidenceRef[]
  }>
  risks: Array<{
    title: string
    severity: 'low' | 'medium' | 'high'
    evidenceRefs: EvidenceRef[]
  }>
  asks: string[]
  childReportIds: string[]
  evidenceRefs: EvidenceRef[]
  freshness: 'fresh' | 'stale' | 'partial'
  createdAt: string
}
```

这样效果验证报告可以直接统计：

- 有多少结论带证据。
- 有多少 todo 被补齐负责人和截止时间。
- 有多少风险被提前发现。
- 推送后有多少任务完成或被确认。

## 10. 与 OpenClaw 课题的落点

推荐参赛主线仍然是方向 D 为骨架，融合方向 B 和 C。

```text
团队重点事项推进总表
+ 会议 Action Items 自动转任务
+ CLI / 飞书群主动知识提醒
+ Portal Node 跨设备/跨人异步协作
```

Portal Node 的价值在于：

- 不要求每个人、每台设备、每个 worktree 实时在线。
- 每个人可以只暴露自己负责的子树，而不是暴露整棵树。
- 上层团队树能把多个远端个人树当成可汇报的黑盒节点。
- 递归整理能把分散知识上卷成团队级报告和行动表。

这比传统问答强，因为它从“搜索一条答案”变成“维护一棵持续整理、持续上报、可主动分发的办公知识树”。

## 11. Demo 建议

Demo 不必第一步做真实网络。

第一阶段可以用本地双目录模拟两棵 worktree：

```text
demo-parent-project/
demo-remote-personal-tree/
```

演示流程：

1. parent tree 创建 portal node。
2. remote tree 暴露一个子树映射。
3. parent 通过 portal downlink 发 summary-request。
4. remote 离线时，消息停留在 downlink outbox。
5. remote 上线后同步消息，执行整理，写入 uplink summary。
6. parent 收到 summary，把它纳入团队周报或重点事项推进表。
7. 推送到 CLI 或飞书群卡片。

这样可以证明架构价值，同时不被真实网络握手拖住 demo 节奏。

## 12. 实现路线

当前实现状态：Phase 1 的本地控制面已经开始落地。WorkTree state 已持久化 `portalLinks` 与 `portalMessages`；内核已支持创建 portal node/link、启动与验证 challenge/response 握手、写入 downlink/uplink 消息、标记消息状态；CLI 已提供 `/portal` 命令族。真实 LAN 同步、消息加密传输和远端执行仍属于后续阶段。

### Phase 1：Portal 控制面

- 在 WorkNode metadata 中标记 `kind='portal-node'`。
- 增加 portal link 持久化文件。
- 增加 downlink/uplink mailbox 持久化。
- 增加 `/portal` 或 `/node portal` 命令：create, link, send, sync, inbox, outbox。

### Phase 2：Curation Job

- 增加手动触发命令：`/curate [nodeId] [self|children|subtree]`。
- 支持普通节点生成 summary。
- 支持 portal 节点发送 summary-request。
- 支持父节点聚合 child summaries。

### Phase 3：主动触发

- 定时触发 weekly report。
- 飞书会议纪要完成后触发 meeting followup。
- CLI 报错或命令事件触发知识推送。
- todo 多日未推进触发风险预警。

### Phase 4：真实 LAN 同步

- 把 `/lan map` 的节点映射接到 portal link。
- handshake 前执行密码门槛和速率限制。
- 双方交换 checkpoint，只同步未 ack 消息。
- 消息签名与加密。

## 13. 需要守住的边界

- Portal Node 不合并两棵树。
- Portal Node 不绕过远端 ACL。
- Portal Node 不要求远端在线。
- Portal Node 不直接修改远端 grant。
- 递归整理可以使用 stale summary，但必须标记 freshness。
- 对外推送必须带证据链或明确标记证据不足。

这套边界让分布式协作可以安全扩展，同时保留现有 WorkTree 内核的简单性。

## 14. 参考系统抽象与当前落点

这份 Portal / KG 设计不是照搬某个现成系统，而是抽取了两类公开协作系统里最稳定的结构：

### 14.1 local-first / network-agnostic

可借的点：

- 本地状态优先，网络只负责同步。
- 快照可长期保存，变更可以重放或重新合并。
- 同一模型可以跑在本地回环、局域网、浏览器或桌面端。

落到 Byte_cp：

- root knowledgeGraph 与节点 alignmentContract 是本地优先的 durable state。
- Portal link / mailbox 是同步机制，不是数据真相本身。
- LAN、公网 relay、文件交换都应该只是 transport provider，而不是新的知识模型。

### 14.2 provider abstraction / provider mesh

可借的点：

- provider 负责同步链路，文档/图谱模型不依赖单一协议。
- 多个 provider 可以并行，提高可达性和冗余。
- awareness / presence 与持久文档分离。

落到 Byte_cp：

- control plane：WorkTree、权限绑定、Portal contract、node mapping。
- data plane：append-only portal mailbox、ack checkpoint、summary/report/access-request。
- durable plane：root knowledgeGraph 快照与 alignmentContract。
- awareness plane：在线状态、同步提示、临时 presence，只存在于 UI / session，不写回知识图谱。

### 14.3 因此建议坚持的工程约束

- root 图谱不要直接依赖某条网络链路是否在线。
- Portal mailbox 必须允许离线积压和上线补投递。
- presence 不能当 evidence，也不能直接升级为 graph node。
- 后续如果引入 WebSocket / WebRTC / relay，也应该保持同一个 knowledgeGraph / alignmentContract 结构不变。

这样扩公网时，变化只会发生在 provider 和同步策略，不会反向破坏 WorkTree 与知识图谱的数据模型。