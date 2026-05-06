# PepaPico 独立 Root Service / Server Manager 最小改造方案

## 1. 目标

这份方案只回答一件事：如何把当前“Pepa Shell 进程内集成 root server”的模式，拆成“独立 root-service + 单机唯一 server manager + 多客户端 attach”的最小可落地版本。

本轮目标：

- 项目被托管后，真正持有 WorkTree root authority 的是独立 root-service 进程，而不是当前 Shell 进程。
- root-service 可以在一个独立终端里运行，但 Pepa Shell 仍然可以 attach 到它，并把它可视化映射成可管理界面。
- Shell attach 后，仍然可以管理节点、查看和管理用户、输入命令、看运行日志。
- 同一项目在单机范围内只能有一个可写 primary root-service。

本轮不做：

- 不做跨机器 leader election。
- 不做公网暴露。
- 不做多 primary 写入。
- 不重写 WorkTree / Portal / 授权模型本身，只做宿主进程和控制面的拆分。

## 2. 当前现状

现状已经非常明确：

- `src/pepapico.ts` 在打开项目时，直接在当前进程内创建或恢复 runtime session。
- `src/workspace.ts` 通过 `createOrRestoreWorkTreeKernel()` 直接恢复/创建 WorkTree 内核，并把 store attach 到当前内核。
- `src/worktree/server-kernel.ts` 在 `WorkTreeServerKernel.create()` 中，如果没有传入 `rootServer`，会直接生成一个本地 root server 标识，默认名也是 `local-root-server`。
- `docs/distributed-portal-node-architecture.md` 也已经明确当前 Portal 仍处于本地控制面阶段，真实 LAN 同步和远端执行尚未落地。

因此，当前模型本质上是：

- 当前终端 / 当前 Shell 进程 = runtime 宿主
- runtime 宿主 = root server 宿主
- root server 生命周期跟随 Shell 生命周期

这套模型的优点是简单，缺点也很集中：

- root authority 和 UI 绑定在同一个进程里。
- 终端关闭、UI 崩溃、窗口切换都会影响 server 生命周期。
- 没有单独的 server 唯一性控制层。
- Shell attach 到项目时，本质上不是“连接到一个 server”，而是“自己成为 server 宿主”。

## 3. 最小架构结论

最小改造不应该直接跳到“分布式集群”。

最小可落地架构应该只有三层：

1. `server-manager`：单机单例的服务注册与拉起器
2. `root-service`：每个项目唯一的 primary 托管进程
3. `pepa-shell / desktop / tui`：attach 到 root-service 的客户端

图示如下：

```text
┌─────────────────────────────────────────────────────────┐
│                 Pepa Shell / Desktop / TUI             │
│                                                         │
│  - WorkTree 可视化                                      │
│  - 节点管理                                              │
│  - 历史用户 / 在线用户面板                               │
│  - 命令输入 / 日志查看                                   │
└───────────────────────┬─────────────────────────────────┘
                        │ attach / subscribe / exec
                        │ local socket
┌───────────────────────▼─────────────────────────────────┐
│                Root Service (per project)               │
│                                                         │
│  - WorkTreeServerKernel 唯一写入者                       │
│  - 授权 / Portal / mailbox / audit                       │
│  - 命令执行入口                                           │
│  - 在线会话表 / 用户历史视图                              │
│  - stdout/stderr 终端控制台                               │
└───────────────────────┬─────────────────────────────────┘
                        │ register / lease / health
                        │ local IPC
┌───────────────────────▼─────────────────────────────────┐
│              Server Manager (machine singleton)         │
│                                                         │
│  - 保证单机唯一 manager                                  │
│  - 管理 project -> service registry                      │
│  - 拉起 / attach / stop / health check                   │
│  - 处理 stale lock 与 split-brain fencing                │
└─────────────────────────────────────────────────────────┘
```

## 4. 进程边界

### 4.1 Server Manager

职责只有控制面，不持有项目运行态。

它负责：

- 维护“哪个项目当前由哪个 root-service 托管”的注册表。
- 把“启动项目”变成“ensure 这个项目已经有唯一 root-service”。
- 分配 attach token、下发 socket 地址、做 heartbeat 健康检查。
- 处理 stale lock 回收。

它不负责：

- 不直接修改 WorkTree。
- 不直接执行 `/node`、`/portal`、`/lan` 命令。
- 不持有项目业务状态真相。

### 4.2 Root Service

它是项目级唯一 primary。

它负责：

- 独占持有 `WorkTreeServerKernel`。
- 独占写入 `.pepapico-tree-root`、Portal mailbox、协作状态、运行态快照。
- 统一处理节点编辑、授权、Portal、命令执行、审计写入。
- 维护“历史用户视图”和“在线用户会话表”。

它同时暴露两种界面：

- 终端控制台：给独立终端直接看日志、直接输入命令。
- socket 服务：给 Pepa Shell / Desktop attach。

### 4.3 Pepa Shell / Desktop / TUI

客户端不再直接成为 server 宿主。

客户端只做三件事：

- attach 到 manager / root-service
- 渲染快照和事件流
- 发送受权的命令或结构化操作

也就是说，后续 Shell 的“打开项目”语义应从：

- 旧语义：我来恢复/启动这个项目

改成：

- 新语义：帮我确保这个项目已有唯一 root-service，然后我 attach 上去

## 5. 唯一性模型

你关心的“如何保证 server 唯一性”，核心答案不是“靠端口”，而是四层围栏同时成立：

1. 稳定 server identity
2. manager 单例
3. 项目级独占锁
4. lease fencing

### 5.1 四个 ID

最小方案里要区分四种标识：

- `projectKey`：项目稳定键。由 canonical project path + 项目 meta 组成。
- `serverId`：项目级稳定 root-service 标识。持久化在项目 store 中，只生成一次。
- `instanceId`：单次 root-service 启动实例 ID。每次启动都变。
- `leaseEpoch`：manager 分配给当前 primary 的租约代号。用于 fencing。

推荐规则：

- `serverId` 存在 `.pepapico-tree-root/server.json`。
- `instanceId` 只存在内存和 registry 中。
- 所有写请求都要携带 `serverId + instanceId + leaseEpoch`。

### 5.2 单机唯一 manager

先保证 manager 自己只有一个。

Windows 下最小可行实现：

- 固定 named pipe：`\\.\pipe\pepa-root-manager-v1`
- 启动时同时创建全局 lock file：`<globalDir>/services/manager.lock`
- lock file 内记录 PID、startedAt、pipeName、managerId

如果第二个 manager 启动：

- 先探测 named pipe 是否可连
- 可连则直接退出并 attach 到已有 manager
- 不可连则判断 lock 是否 stale，必要时回收

### 5.3 单项目唯一 primary root-service

每个项目只能有一个 primary root-service。

最小规则：

- 项目级 lock file：`.pepapico-tree-root/service.lock`
- 项目级 registry entry：`<globalDir>/services/registry/<projectKey>.json`
- 项目级 socket 名称：基于 `serverId` 派生，而不是临时随机端口

只有同时满足以下条件，服务才被视为 primary：

- 成功拿到 `service.lock`
- 成功绑定项目 socket
- 成功向 manager 注册 `projectKey -> serverId -> instanceId -> leaseEpoch`
- heartbeat 正常续租

### 5.4 Split-brain 防线

要明确约束：

- 单机范围内，任何时刻一个项目只能有一个“可写 primary”。
- 可以有多个 console / UI / shell attach 到它。
- 不能有多个服务实例同时写入项目 store。

最小 split-brain 防线：

- file lock 防止双写 store
- socket bind 防止双监听地址
- manager registry 防止双 primary 被客户端同时发现
- leaseEpoch 防止 stale 旧实例继续处理写请求

关键规则：

- root-service 一旦失去 lease renew，必须立即进入只读或自杀退出。
- 客户端的写请求如果带的是旧 `leaseEpoch`，必须被拒绝。
- manager 如果发现旧实例还活着但 lease 已过期，只允许它继续输出日志，不允许它继续接受写命令。

### 5.5 你要的那个场景如何工作

这是最关键的一条：

- “server 在一个终端里运行” 和 “server 被 Pepa Shell 可视化映射” 不是两个 server，而是同一个 root-service 的两个 console/client。

因此推荐把命令语义定成：

- `pepa server host <projectPath>`：确保该项目 primary root-service 存在，如果已存在则不要再拉起第二个，而是直接把当前终端 attach 成 console。
- `pepa shell open <projectPath>`：attach 到已有 root-service，如果不存在则通过 manager ensure 一个。

这样就不会出现“我又开了一个终端，于是启动了第二个 primary”的问题。

正确的语义应该是：

- 一个项目只有一个 primary
- 可以有很多 attach 上去的 terminal / shell / desktop client

## 6. 权限模型

最小方案里必须把“服务权力”和“用户权力”拆开。

### 6.1 Server Actor

需要引入一个非人类主体：

- `@root-service:<serverId>`

它代表 root-service 本体。

它的权限：

- 唯一允许直接写入项目 root store
- 唯一允许执行底层 snapshot flush、mailbox append、运行态持久化

它不应该出现在普通用户 ACL 里，也不应该被用户切换成当前账号。

### 6.2 Manager Actor

manager 也应是独立主体：

- `@server-manager:<managerId>`

它只能做 lifecycle 权限：

- start
- stop
- restart
- ensure
- health check
- lease revoke

它不应该直接拥有节点编辑权。

### 6.3 Human Session Actor

人类用户仍然沿用当前账号体系，但 attach 到 service 后变成 service session：

- `sessionId`
- `accountId`
- `clientKind` (`terminal-console` / `desktop-ui` / `tui`)
- `connectedAt`
- `lastSeenAt`
- `selectedNodeId`

用户真正执行写操作时，需要两层通过：

- 传输层：当前 session 已认证且 attach token 合法
- 项目层：当前账号在项目授权与节点 ACL 上有权限

### 6.4 历史用户与在线用户

用户管理要拆成两个视图：

- 历史用户：来自 auth store、project binding、审计记录、lastSeen
- 在线用户：来自当前 root-service 的 live session table

最小实现里不建议让在线用户表直接修改 auth store。

应该这样分工：

- 历史用户管理：查 auth + project bindings
- 在线用户管理：看当前 attach 的 session，支持踢下线、只读降级、强制刷新权限

## 7. IPC / Socket 协议

### 7.1 传输选型

为了先把 Windows 跑通，最小方案建议全部走本地 named pipe，而不是先上 HTTP。

推荐：

- manager pipe：`\\.\pipe\pepa-root-manager-v1`
- service pipe：`\\.\pipe\pepa-root-<serverId>-v1`

消息格式推荐用“带 envelope 的 JSON frame”，不要一开始就引入复杂 RPC 框架。

统一 envelope：

```json
{ "type": "request", "id": "req-1", "method": "service.ensure", "params": {} }
{ "type": "response", "id": "req-1", "ok": true, "result": {} }
{ "type": "event", "event": "snapshot.changed", "seq": 42, "payload": {} }
```

### 7.2 Manager 方法

最小方法集：

- `service.ensure({ projectPath, preferredMode })`
- `service.list()`
- `service.attach({ projectPath })`
- `service.stop({ projectPath })`
- `service.inspect({ projectPath })`

返回内容最少应包含：

- `projectKey`
- `serverId`
- `instanceId`
- `leaseEpoch`
- `pipeName`
- `pid`
- `attachToken`
- `status`

### 7.3 Root Service 方法

最小方法集：

- `session.open({ attachToken, clientKind, accountToken, readOnly })`
- `snapshot.get()`
- `snapshot.subscribe()`
- `command.exec({ text, mode })`
- `node.describe({ nodeId })`
- `node.apply({ nodeId, patch })`
- `node.createChild({ parentNodeId, input })`
- `user.history.list()`
- `user.online.list()`
- `user.online.kick({ sessionId })`
- `service.status()`

这样就足够覆盖：

- 节点管理
- 用户视图
- 终端指令输入
- Shell 可视化映射

### 7.4 事件流

事件不要只传日志文本，要传结构化事件。

最低需要：

- `snapshot.changed`
- `node.changed`
- `user.online.changed`
- `audit.appended`
- `command.output`
- `service.status`

终端里看到的人类可读日志，只是这些结构化事件的一个视图，不应该是唯一协议。

## 8. Pepa Shell 中的“服务映射”应该长什么样

这里建议不要把 root-service 本身塞成一个普通 WorkNode。

更合理的最小形态是：

- WorkTree 仍然显示真实业务树。
- 服务自身状态作为一个独立 panel 或 meta surface 挂在 Shell 里。

最小 UI 面板应包含四块：

1. `Server`：serverId、instanceId、pid、lease、运行模式、terminal attached 与否
2. `Nodes`：沿用现在的 WorkTree explorer / graph / node editor
3. `Users`：历史用户列表 + 在线用户列表
4. `Console`：把命令输入直接发到 `command.exec()`，输出显示为日志流

这样做的原因很简单：

- root-service 是宿主，不是业务节点
- 如果把它变成 WorkNode，会污染授权树和业务语义
- UI 上“可视化映射”是 attach view，不是再造一棵树

## 9. 最小代码拆分建议

为了尽量不推翻现有实现，建议先抽一个 runtime facade，再把当前全局函数包进去。

建议新增目录：

```text
src/root-service/
  manager.ts
  registry.ts
  protocol.ts
  lease.ts
  service-host.ts
  service-session.ts
  service-console.ts
  runtime-facade.ts
```

第一轮不要大迁移，只做“包一层”：

- 把当前 `createSession()`、runtime snapshot、命令执行、节点编辑、授权编辑等能力收束到 `runtime-facade.ts`
- 先保留 in-process adapter
- 再加 root-service adapter

这样可以确保：

- 桌面端 IPC 不需要一次性全改
- TUI / CLI / Desktop 可以先继续调 facade
- 只是 facade 背后从 in-process 切到 remote service

## 10. 迁移顺序

### Phase 0：文档落地

输出：

- 本文档

验收：

- 明确“单项目唯一 primary，多 client attach”是目标语义

### Phase 1：提取 runtime facade

输出：

- `PepaRuntimeFacade` 接口
- `InProcessRuntimeFacade` 实现

验收：

- 当前桌面、CLI、节点编辑、授权编辑全部仍能走 facade
- 行为与现在一致

### Phase 2：先做无 manager 的 root-service

输出：

- `src/root-service/service-host.ts`
- 独立终端可运行一个项目 service
- 暴露 project local named pipe

验收：

- 同一项目可以在一个终端跑 service
- Pepa Shell 可以手动 attach 到 pipe

### Phase 3：补 server-manager 与唯一性围栏

输出：

- manager 单例
- registry
- service.lock
- heartbeat + leaseEpoch

验收：

- 重复启动同一项目不会出现两个 primary
- 第二个启动者会 attach 到现有 service，而不是再开一个

### Phase 4：Shell 可视化映射

输出：

- service status 面板
- 用户面板
- console attach 面板
- 当前节点管理改为走 service socket

验收：

- shell 可以管理节点、看历史用户、看在线用户、输入命令
- service 本体仍在独立终端里运行

### Phase 5：收口 integrated 模式

输出：

- 默认打开项目改为 `ensure-service + attach`
- in-process 模式退为 dev fallback

验收：

- 项目生命周期与 shell 生命周期解耦

## 11. 对“如何保证 server 唯一性”的直接回答

最小方案里的直接答案是：

- 不保证“只有一个窗口”，而是保证“只有一个 primary root-service”。
- 终端、Pepa Shell、Desktop 都只是 attach 到同一个 primary。
- 真正的唯一性由 `manager singleton + project lock + stable serverId + lease fencing` 四层共同保证。

可以把它理解成一句话：

- 一个项目可以有很多观察者和操作者，但只能有一个持有写主权的 root-service。

如果未来要做跨机器唯一 primary，再在这套基础上往外加一层远端协调器；但当前这轮最小改造不应该先碰那一步。

## 12. 本轮建议结论

如果按“最小可落地”来做，下一步代码实现应该严格按下面顺序走：

1. 先抽 facade，不动行为。
2. 再做 root-service host。
3. 再做 manager singleton 和唯一性围栏。
4. 最后把 Shell 改成 attach client。

不要反过来先做 UI attach；否则 UI 看起来像是在连 server，实际上底下仍然是当前进程在偷偷持有 root authority，问题不会真正解决。