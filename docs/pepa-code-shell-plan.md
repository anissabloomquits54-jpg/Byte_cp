# Pepa Code Shell 方案

目标不是再做一个“套在 terminal 里的面板”，而是把 `npm run pico` 的真实 CLI 能力搬进一个 Claude Code 风格的交互载体。GUI 应该成为 PepaPico 的主入口，传统 readline REPL 只是同一套 runtime 的简化 renderer。

## 现在这版的问题

1. GUI 是一套平行 runtime，不是 CLI 的 host。
   - `src/pepa-gui.ts` 自己创建 `ByteOS`、agent、session history，只手写了 `/mode`、`/attach`、`/fork`、`/restore`、`/session`、`/model`。
   - `src/pepapico.ts` 里已有的 `/help`、`/tree`、`/node`、`/memory`、`/compact`、`/provider`、`/lan`、`/portal`、`/plugin`、`/config`、`/template` 等完整功能没有进入 GUI，所以用户输入 `/help` 会变成 `unknown command /help`。

2. 侧栏是状态展示，不是可操作控制面。
   - Mode、model、thinking 只是文字和快捷键提示。
   - 终端里不能靠鼠标点击这些文本，必须有明确的 focus model、菜单、command palette 或 slash command。

3. 布局是固定宽度面板，不是响应式 shell。
   - 左栏固定 28，右栏固定 30，中间靠剩余空间，窄屏就拥挤。
   - 没有根据 terminal 宽高切换单栏、双栏、三栏，也没有 drawer 或 overlay。

4. 视觉语言太“控制台框框”。
   - 全屏边框、强青色、硬分栏会像 BIOS/老 TUI。
   - Claude Code 风格更接近 chat-first 工作台：少边框、强内容区、状态 pill、浮层菜单、轻量 inspector。

5. 核心行为还没对齐 PepaPico 已有语义。
   - 自然语言没有按 focused WorkNode 路由到对应 authority agent。
   - `/tree` 语义没有完整 WorkTree 控制面。
   - thinking 只是 prompt 文本，没有进入 provider request。
   - restore/fork 只还原消息，不还原 WorkTree 或文件 checkpoint。

## 产品定位

新入口建议命名为 Pepa Code Shell。

它不是“GUI 版 pico”，而是同一个 PepaPico runtime 的现代 terminal host：

- Chat 是主界面，不再让用户感觉自己在输入传统 shell 命令。
- Slash command 始终保留，且必须和现有 CLI 命令完全同源。
- Mode、thinking、model、node、attachment、session 都有可视化状态和快捷菜单。
- WorkTree、agent、memory、provider 作为 inspector 或 overlay 出现，不抢主对话空间。
- terminal 尺寸变化时自动收起边栏，必要时变成单列工作台。

## 目标交互模型

### 默认界面

```text
Pepa  Byte_cp  root  agent  deepseek-v4-pro  think:off                 Ctrl+K commands

Assistant timeline
  user turn
  tool events
  assistant answer
  checkpoint actions: restore  fork  copy-ref

Composer
  > 输入自然语言或 / 命令
  attachments: README.md  screenshot.png
```

关键变化：

- 取消三块等权重边框。主对话占 70% 以上面积。
- 左侧只保留窄 activity rail，类似 `Chat / Tree / Runs / Memory / Files`。
- 右侧 inspector 默认可隐藏，只在查看 node、turn、tool、provider 时打开。
- 底部 composer 是绝对核心，输入 `/` 时弹出命令候选。

### Command Palette

`Ctrl+K` 打开命令面板，内容直接来自 `PEPAPICO_COMMANDS`：

```text
Run command
  /help              查看帮助或按关键词搜索命令
  /tree              查看完整 WorkTree
  /mode plan         切换到规划模式
  /memory            查看 memory 入口
```

要求：

- `/help` 不应该打印到状态栏，而是打开帮助 overlay。
- `/` 输入时使用同一套候选，不再复制命令列表。
- 命令执行返回结构化结果，GUI 决定显示为 toast、panel、timeline event 或 modal。

### Mode 和 Thinking

不要把 Mode/Thinking 放在不可点击侧栏里当文字。改为两层入口：

- `Ctrl+M` 打开 mode selector：`agent / ask / plan`。
- `Ctrl+T` 打开 thinking selector：`off / low / medium / high`。
- slash command 同步支持：`/mode plan`、`/thinking high`。
- 顶部状态栏始终显示当前值。

`agent / ask / plan` 的语义沿用 `pepapico.ts`：

- `agent`: 当前 authority agent 可按权限调用工具。
- `ask`: 不提供工具，纯问答。
- `plan`: 只提供只读工具，适合先出方案。

thinking 需要最终写入 provider request，而不只是系统 prompt。实现上先在 session state 中保存，后续在 `ByteOS.run` 或 provider request 构造层转成 `thinking` / `reasoning_effort`。

### WorkTree 和 Node

左侧 activity rail 只显示入口：

- `Chat`: 当前对话。
- `Tree`: WorkTree 浏览器。
- `Runs`: agent/tool 运行记录。
- `Memory`: `MEMORY.md` 和 topics。
- `Config`: model/provider/permission。

进入 `Tree` overlay 后：

- 展示完整 WorkTree，不是 runtime agent tree。
- 每个 node 显示 agent 绑定、model、progress、grant 摘要。
- Enter 聚焦 node，后续自然语言发给该 node 的 authority agent。
- `/agents` 仍然存在，但只是 runtime agent 树调试视图。

### Turn Checkpoint

每轮 assistant 回复底部显示轻量 action row：

```text
Byte_cp@main/b0#03  2026-05-05  agent  deepseek-v4-pro
restore  fork  copy-ref  inspect
```

第一阶段：还原 agent messages。

第二阶段：增加 WorkTree state checkpoint。

第三阶段：如果 turn 发生文件修改，记录 file patch 或 git worktree checkpoint。

## 响应式布局规则

使用 `useStdoutDimensions()` 或等价窗口尺寸 hook，按宽度切换布局。

### 宽屏: >= 140 columns

- 顶栏一行完整状态。
- 左侧 activity rail 8 columns。
- 主对话区自适应。
- 右侧 inspector 34 到 42 columns。
- 底部 composer 横跨主区和 inspector。

### 常规: 100 到 139 columns

- activity rail 保留图标和短标签。
- inspector 默认隐藏，按 `Ctrl+I` 作为右侧 drawer 打开。
- 主对话区最大化。

### 窄屏: 80 到 99 columns

- 单主栏。
- 顶栏只显示 `project node mode model`。
- Tree/Memory/Config 都用全屏 overlay。
- checkpoint action row 缩短为 `r restore  f fork  i inspect`。

### 极窄或低高度

- 只显示最近 1 到 3 个 turn。
- 底部 composer 保持可见。
- 状态信息压成一行。
- 不允许文本溢出或覆盖输入框。

## 架构改造

### 已落地的服务边界

当前已经先补出 host-neutral 的第一层边界：

- `src/pepa/shell-types.ts`: 定义 `PepaShellState`、chat mode、thinking mode、命令结果和状态补丁。
- `src/pepa/command-service.ts`: 统一读取 `PEPAPICO_COMMANDS`，提供 `/help`、`/mode`、`/agent`、`/ask`、`/plan`、`/thinking` 的结构化执行结果。
- `src/pepa/webview-protocol.ts`: 定义未来 VS Code Webview / Electron UI 和 host 之间的消息协议，不依赖 VS Code API。
- `src/pepa/index.ts`: 共享 shell 层 barrel export。
- `src/pepapico.ts`: 已增加可导入的 embedded runtime API，`openPepaPicoTerminalRuntime()` 复用真实 `createSession()`，`runPepaPicoTerminalInput()` 复用 focused authority routing 和现有 CLI 命令 handler。
- `src/pepa-gui.ts`: 当前 Ink GUI 已改为通过 PepaPico runtime API 启动和执行自然语言 / 真实 slash command；本地只保留 `/fork`、`/restore`、`/session` 这些 GUI timeline adapter 命令，`/attach`、`/tree`、`/node`、`/memory`、`/compact`、`/provider`、`/model` 等走 PepaPico dispatcher。

这一步已经消掉最危险的平行 runtime：GUI 不再自己创建独立 `ByteOS` / coordinator。剩余差距主要是 renderer 还不够现代，以及少量需要隐藏输入、外部窗口或确认交互的命令在 embedded GUI 中暂时阻断而不是接管。

### 1. 抽出 PepaSessionService

新建服务层，供 readline REPL 和 Ink Shell 共用。

建议文件：

- `src/pepa/session-service.ts`
- `src/pepa/command-service.ts`
- `src/pepa/checkpoint-store.ts`
- `src/pepa/events.ts`

核心接口：

```ts
interface PepaSessionService {
  state(): PepaShellState
  runMessage(input: UserTurnInput): Promise<TurnResult>
  executeCommand(input: CommandInput): Promise<CommandResult>
  setMode(mode: ChatMode): void
  setThinking(mode: ThinkingMode): void
  setModel(modelId: string): Promise<void>
  addAttachment(path: string): Promise<ConversationAttachment>
  clearAttachments(): void
  focusNode(nodeId: string): Promise<void>
  restoreTurn(ref: string): Promise<void>
  forkTurn(ref: string, name?: string): Promise<void>
  subscribe(handler: (event: PepaShellEvent) => void): () => void
}
```

这样 GUI 不再自己造 agent，不再自己解析一堆 CLI 命令。

### 2. 抽出 CommandService

现在命令逻辑散在 `interactiveLoop()` 的巨大 switch 里。要拆成命令注册表：

```ts
interface PepaCommand {
  id: string
  command: string
  aliases?: string[]
  description: string
  category: string
  complete(ctx, tokens): CommandSuggestion[]
  execute(ctx, args): Promise<CommandResult>
}
```

`src/command-registry.ts` 继续负责展示和搜索 metadata，但真正执行不应该再靠 GUI 复制 switch。

### 3. Renderer 分离

同一条命令可能返回不同呈现：

- readline REPL: 打印文本。
- Ink Shell: 显示 panel、toast、timeline item、selector、modal。

所以 `CommandResult` 要结构化：

```ts
type CommandResult =
  | { kind: 'text'; title?: string; body: string }
  | { kind: 'table'; title: string; rows: TableRow[] }
  | { kind: 'tree'; tree: WorkTreeView }
  | { kind: 'editor'; filePath: string; content: string }
  | { kind: 'status'; level: 'info' | 'success' | 'warning' | 'error'; message: string }
```

### 4. 事件流和 Timeline

GUI 不应等 agent 完成后只塞一段 answer。需要把工具调用、权限请求、子 agent 结果变成 timeline events：

- user message
- assistant text delta
- tool call start/end
- permission request
- sub-agent spawned/completed
- checkpoint created
- command result

这才像 Claude Code，而不是普通聊天框。

## 第一批实现顺序

### Phase 0: 立刻止血

1. GUI 接入 `PEPAPICO_COMMANDS` 搜索，修掉 `/help` unknown。
2. 增加 `/thinking <off|low|medium|high>`。
3. 增加 command palette：`Ctrl+K` 或 `/` 后候选。
4. mode/thinking/model 改成 selector overlay，而不是侧栏文字。
5. 使用 terminal 尺寸做三档布局，窄屏隐藏 side panes。

### Phase 1: CLI 功能同源

1. 从 `interactiveLoop()` 抽出 `executeSlashCommand()`。
2. GUI 和 REPL 都调用同一套 command service。
3. `/tree`、`/node`、`/memory`、`/compact`、`/provider`、`/model` 先完成 GUI 展示。
4. 自然语言入口改成复用 `resolveFocusedAuthorityAgent()` 和 `runAuthorityAgentTurn()` 的语义。

### Phase 2: 现代 Shell UI

1. 改为 chat-first 主画面。
2. activity rail + overlay/drawer，而不是三栏硬边框。
3. timeline 支持 tool event、turn checkpoint、command result。
4. composer 支持附件队列、命令补全、模式状态 pill。

### Phase 3: 深层能力补齐

1. thinking 写入 provider request。
2. image attachment 转成 `ContentPart[]`，支持真正 multimodal provider。
3. restore/fork 扩展到 WorkTree state 和文件 patch checkpoint。
4. command palette 支持参数级补全，复用现有 runtime argument suggestions。

## 验收标准

- 在 GUI 输入 `/help`、`/tree`、`/memory`、`/mode plan`、`/attach list`、`/compact` 不出现 unknown。
- 任何 `src/command-registry.ts` 中的命令都有搜索结果；已实现命令可执行，未实现命令给出明确 disabled 状态和原因。
- mode/thinking/model 可通过快捷键菜单和 slash command 两种方式修改。
- terminal 宽度在 80、100、140、180 columns 下不重叠、不截断核心输入。
- 自然语言消息路由到当前 focused WorkNode 的 authority agent。
- 每个 turn 都能 restore/fork，并显示 ref、时间、session、branch、agent identity。
- 构建通过，至少保留 `npm run gui -- --check`，再新增 layout smoke check。

## 结论

现在这版 `pepa-gui.ts` 只能算原型，不能当主入口。正确路线是：先抽 shared session/command service，再用 Ink 做 Claude Code 风格 renderer。这样不会再出现“CLI 功能在 pico，GUI 里没有”的割裂，也能让 terminal GUI 真正成为 PepaPico 的主载体。