/**
 * Agent 类 — 核心设计
 *
 * 照搬 cc 的 AgentTool/coordinator 模式，打包为类：
 * - 每个 Agent 有唯一 ID、角色、可用工具集
 * - 上下级关系：parent ↔ children
 * - Coordinator 生成 Worker，Worker 独立运行后汇报
 * - 事件回调：onLog / onProgress / onResult
 */

import type { Tool } from './tool.ts'
import type { ChatMessage, ModelProvider } from '../provider/types.ts'

// ---- Agent 角色 ----

export type AgentRole = 'coordinator' | 'worker' | 'standalone'

// ---- Agent 状态 ----

export type AgentStatus = 'idle' | 'running' | 'done' | 'failed' | 'killed'

// ---- Agent 配置 ----

export interface AgentConfig {
  /** 唯一 ID（不填则自动生成） */
  id?: string
  /** 显示名称 */
  name: string
  /** 角色 */
  role: AgentRole
  /** 系统 prompt（定义 agent 能力与行为） */
  systemPrompt: string
  /** 可使用的工具列表（为空则无工具） */
  tools?: Tool[]
  /** 使用的模型 provider */
  provider?: ModelProvider
  /** 使用的模型名称 */
  model?: string
  /** 最大循环轮次 */
  maxTurns?: number
  /** 最大 token 预算 */
  maxBudgetTokens?: number
  /** 标签（用于 ModelRouter 匹配能力） */
  tags?: string[]
}

// ---- 任务通知（子 agent 完成后回报给父 agent，照搬 cc 的 <task-notification>） ----

export interface TaskNotification {
  agentId: string
  agentName: string
  status: 'completed' | 'failed' | 'killed'
  summary: string
  result: string
  usage: {
    totalTokens: number
    toolUses: number
    durationMs: number
  }
}

// ---- Agent 事件 ----

export type AgentEvent =
  | { type: 'log'; agentId: string; message: string }
  | { type: 'progress'; agentId: string; content: string }
  | { type: 'tool_call'; agentId: string; toolName: string; input: unknown }
  | { type: 'tool_result'; agentId: string; toolName: string; output: string; error?: boolean }
  | { type: 'status_change'; agentId: string; from: AgentStatus; to: AgentStatus }
  | { type: 'child_created'; parentId: string; childId: string }
  | { type: 'child_done'; parentId: string; notification: TaskNotification }

export type AgentEventHandler = (event: AgentEvent) => void

// ---- Agent 类 ----

let agentCounter = 0

export class Agent {
  readonly id: string
  readonly name: string
  readonly role: AgentRole
  readonly systemPrompt: string
  readonly tools: Tool[]
  readonly tags: string[]

  /** 使用的 provider（可被 ModelRouter 动态替换） */
  provider: ModelProvider | undefined
  /** 使用的模型 */
  model: string | undefined
  /** 最大轮次 */
  maxTurns: number
  /** 最大 token */
  maxBudgetTokens: number

  /** 对话历史 */
  messages: ChatMessage[] = []
  /** 当前状态 */
  status: AgentStatus = 'idle'
  /** token 计数 */
  totalTokens = 0
  /** 工具调用计数 */
  toolUses = 0
  /** 开始时间 */
  startTime = 0

  // ---- 上下级关系 ----
  /** 父 agent（null 表示顶层） */
  parent: Agent | null = null
  /** 子 agent 列表 */
  children: Agent[] = []
  /** 子 agent 完成通知队列 */
  childNotifications: TaskNotification[] = []

  // ---- 事件 ----
  private eventHandlers: AgentEventHandler[] = []

  constructor(config: AgentConfig) {
    this.id = config.id ?? `agent-${++agentCounter}`
    this.name = config.name
    this.role = config.role
    this.systemPrompt = config.systemPrompt
    this.tools = config.tools ?? []
    this.tags = config.tags ?? []
    this.provider = config.provider
    this.model = config.model
    this.maxTurns = config.maxTurns ?? 20
    this.maxBudgetTokens = config.maxBudgetTokens ?? 100_000
  }

  // ---- 事件系统 ----

  on(handler: AgentEventHandler): () => void {
    this.eventHandlers.push(handler)
    return () => {
      this.eventHandlers = this.eventHandlers.filter((h) => h !== handler)
    }
  }

  emit(event: AgentEvent): void {
    for (const handler of this.eventHandlers) handler(event)
    // 冒泡到父 agent
    this.parent?.emit(event)
  }

  // ---- 状态管理 ----

  setStatus(status: AgentStatus): void {
    const from = this.status
    this.status = status
    this.emit({ type: 'status_change', agentId: this.id, from, to: status })
  }

  log(message: string): void {
    this.emit({ type: 'log', agentId: this.id, message })
  }

  // ---- 上下级关系 ----

  /**
   * 创建子 agent — 照搬 cc 的 forkSubagent 模式
   * 子 agent 继承父 agent 的事件总线，但拥有独立的消息历史和工具集
   */
  createChild(config: AgentConfig): Agent {
    const child = new Agent(config)
    child.parent = this
    this.children.push(child)

    // 子 agent 事件冒泡到父 agent
    this.emit({ type: 'child_created', parentId: this.id, childId: child.id })
    return child
  }

  /**
   * 子 agent 完成后汇报（照搬 cc 的 <task-notification>）
   */
  reportToParent(): TaskNotification {
    const notification: TaskNotification = {
      agentId: this.id,
      agentName: this.name,
      status: this.status === 'done' ? 'completed' : this.status === 'failed' ? 'failed' : 'killed',
      summary: this.getSummary(),
      result: this.getLastAssistantMessage(),
      usage: {
        totalTokens: this.totalTokens,
        toolUses: this.toolUses,
        durationMs: Date.now() - this.startTime,
      },
    }

    if (this.parent) {
      this.parent.childNotifications.push(notification)
      this.parent.emit({ type: 'child_done', parentId: this.parent.id, notification })
    }

    return notification
  }

  // ---- 上下文构建 ----

  /** 构建系统消息（包含子 agent 通知） */
  buildSystemMessage(): string {
    let system = this.systemPrompt

    // 注入待处理的子 agent 通知
    if (this.childNotifications.length > 0) {
      system += '\n\n# 子 Agent 通知\n'
      for (const n of this.childNotifications) {
        system += `\n<task-notification>
  <task-id>${n.agentId}</task-id>
  <agent-name>${n.agentName}</agent-name>
  <status>${n.status}</status>
  <summary>${n.summary}</summary>
  <result>${n.result}</result>
  <usage>
    <total_tokens>${n.usage.totalTokens}</total_tokens>
    <tool_uses>${n.usage.toolUses}</tool_uses>
    <duration_ms>${n.usage.durationMs}</duration_ms>
  </usage>
</task-notification>\n`
      }
      this.childNotifications = [] // 已注入，清空
    }

    return system
  }

  // ---- 辅助方法 ----

  /** 获取最后一条 assistant 消息 */
  getLastAssistantMessage(): string {
    for (let i = this.messages.length - 1; i >= 0; i--) {
      const msg = this.messages[i]
      if (msg.role === 'assistant' && typeof msg.content === 'string') {
        return msg.content
      }
    }
    return ''
  }

  /** 简要摘要 */
  getSummary(): string {
    const lastMsg = this.getLastAssistantMessage()
    if (lastMsg.length <= 200) return lastMsg
    return lastMsg.slice(0, 200) + '...'
  }

  /** 获取完整的 agent 层级树 */
  getHierarchy(): AgentHierarchyNode {
    return {
      id: this.id,
      name: this.name,
      role: this.role,
      status: this.status,
      model: this.model,
      children: this.children.map((c) => c.getHierarchy()),
    }
  }

  /** 向上追溯获取根 agent */
  getRoot(): Agent {
    let current: Agent = this
    while (current.parent) current = current.parent
    return current
  }

  /** 获取层级深度（root = 0） */
  getDepth(): number {
    let depth = 0
    let current: Agent = this
    while (current.parent) {
      depth++
      current = current.parent
    }
    return depth
  }

  /** 按 ID 在整棵树中查找 agent */
  findById(id: string): Agent | undefined {
    if (this.id === id) return this
    for (const child of this.children) {
      const found = child.findById(id)
      if (found) return found
    }
    return undefined
  }
}

// ---- 层级树节点（用于可视化） ----

export interface AgentHierarchyNode {
  id: string
  name: string
  role: AgentRole
  status: AgentStatus
  model?: string
  children: AgentHierarchyNode[]
}
