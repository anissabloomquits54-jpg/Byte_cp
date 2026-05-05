/**
 * AgentLoop — Agentic 循环引擎（v2: 并行 + 信号驱动 + 权限确认）
 *
 * 核心变化：
 * 1. 任务完成后 agent 回到 idle 等待下一个信号（不是 done）
 * 2. 多个子 agent 的工具调用并行执行（Promise.allSettled）
 * 3. 工具执行前经过 PermissionGuard 权限检查
 * 4. 支持自主模式——agent 被信号唤醒后自动执行任务
 */

import { Agent } from './agent.ts'
import type { Tool, ToolContext, ToolResult } from './tool.ts'
import { toToolDefinitions } from './tool.ts'
import type {
  ChatMessage,
  ChatRequest,
  ChatResponse,
  ToolCall,
} from '../provider/types.ts'
import type { PermissionGuard } from './permission-guard.ts'

// ---- 重试配置 ----

const MAX_API_RETRIES = 3
const RETRY_BASE_DELAY_MS = 1000
const RETRYABLE_STATUS_CODES = new Set([429, 500, 502, 503, 504])
const XML_TOOL_NAME_ALIASES: Record<string, string> = {
  read_file: 'file_read',
  write_file: 'file_write',
  list_dir: 'bash',
  list_directory: 'bash',
}

export interface AgentLoopOptions {
  /** 用户输入 */
  userMessage: string
  /** 可选：附加到用户消息的上下文 */
  context?: string
  /** 中止信号 */
  signal?: AbortSignal
  /** 权限守卫（不提供则跳过权限检查） */
  permissionGuard?: PermissionGuard
  /** 是否在完成后回到 idle（默认 true） */
  returnToIdle?: boolean
  /** 是否自主模式触发（影响权限检查行为） */
  autonomous?: boolean
}

export interface AgentLoopResult {
  /** 最终文本响应 */
  response: string
  /** 消耗 token */
  totalTokens: number
  /** 工具调用次数 */
  toolUses: number
  /** 循环轮次 */
  turns: number
  /** 耗时 ms */
  durationMs: number
  /** 是否因权限被拒绝而终止 */
  abortedByPermission: boolean
  /** 是否因外部中止信号而提前终止 */
  abortedBySignal?: boolean
}

/**
 * 运行 Agent 循环
 * 完成后 agent 回到 idle（可被再次唤醒）
 */
export async function runAgentLoop(
  agent: Agent,
  options: AgentLoopOptions,
): Promise<AgentLoopResult> {
  if (!agent.provider) {
    throw new Error(`Agent "${agent.name}" has no provider`)
  }
  if (!agent.model) {
    throw new Error(`Agent "${agent.name}" has no model`)
  }

  agent.setStatus('running')
  agent.startTime = Date.now()

  if (agent.driftGuard) {
    const runGoal = agent.role === 'coordinator' || !agent.driftGuard.mainGoal.trim()
      ? options.userMessage
      : undefined
    agent.driftGuard.beginRun(runGoal)
  }

  // 构建初始消息，保留上一轮的文本对话脉络。
  const systemContent = agent.buildSystemMessage()
  const carriedMessages = buildCarryoverMessages(agent.messages)
  agent.messages = [
    { role: 'system', content: systemContent },
    ...carriedMessages,
    {
      role: 'user',
      content: options.context
        ? `${options.userMessage}\n\n${options.context}`
        : options.userMessage,
    },
  ]

  const toolDefs = agent.tools.length > 0 ? toToolDefinitions(agent.tools) : undefined
  const toolMap = new Map(agent.tools.map((t) => [t.name, t]))

  let turns = 0
  let abortedByPermission = false
  let abortedBySignal = false

  try {
    while (turns < agent.maxTurns) {
      // 检查中止
      if (options.signal?.aborted) {
        agent.setStatus('killed')
        abortedBySignal = true
        break
      }

      // 检查 token 预算
      if (agent.totalTokens >= agent.maxBudgetTokens) {
        agent.log(`Token 预算已耗尽 (${agent.totalTokens}/${agent.maxBudgetTokens})`)
        break
      }

      turns++
      agent.log(`[轮次 ${turns}/${agent.maxTurns}] 调用模型 ${agent.model}`)

      // 构建请求
      const request: ChatRequest = {
        model: agent.model,
        messages: agent.messages,
        tools: toolDefs,
        tool_choice: toolDefs ? 'auto' : undefined,
      }

      // 调用模型（带重试）
      const response = await callWithRetry(agent, request, options.signal)

      // 计数
      if (response.usage) {
        agent.totalTokens += response.usage.total_tokens
      }

      // 记录延迟
      if (response.latencyMs !== undefined) {
        agent.log(`  模型延迟: ${response.latencyMs}ms`)
      }

      const choice = response.choices[0]
      if (!choice) {
        agent.log('模型返回空响应')
        break
      }

      const assistantMsg = choice.message

      if ((!assistantMsg.tool_calls || assistantMsg.tool_calls.length === 0) && typeof assistantMsg.content === 'string') {
        const compat = extractXmlToolCalls(assistantMsg.content, toolMap)
        if (compat.toolCalls.length > 0) {
          assistantMsg.tool_calls = compat.toolCalls
          assistantMsg.content = compat.remainingContent
          agent.log(`模型返回 XML 工具标签，已兼容解析 ${compat.toolCalls.length} 个调用`)
        }
      }

      agent.messages.push(assistantMsg)

      // 输出文本
      if (assistantMsg.content && typeof assistantMsg.content === 'string') {
        agent.emit({
          type: 'progress',
          agentId: agent.id,
          content: assistantMsg.content,
        })
      }

      if (assistantMsg.tool_calls && assistantMsg.tool_calls.length > 0) {
        const execResult = await executeToolCalls(
          agent,
          assistantMsg.tool_calls,
          toolMap,
          options.signal,
          options.permissionGuard,
          options.autonomous,
        )

        if (execResult.aborted) {
          abortedByPermission = true
          agent.log('Agent 因权限拒绝而终止')
          agent.messages.push({
            role: 'user',
            content: '[系统] 操作因权限被拒绝而终止。',
          })
          break
        }

        for (const tr of execResult.results) {
          agent.messages.push(tr)
        }

        agent.toolUses += assistantMsg.tool_calls.length
      }

      const driftDelegated = await handleDriftCheck(agent, assistantMsg, options)
      if (driftDelegated) continue

      if (!assistantMsg.tool_calls || assistantMsg.tool_calls.length === 0) {
        agent.log('模型结束响应（无工具调用）')
        break
      }
    }

    // 完成后回到 idle（不是 done），除非被 kill
    if (agent.status === 'running') {
      const returnToIdle = options.returnToIdle ?? true
      agent.setStatus(returnToIdle ? 'idle' : 'done')
    }
  } catch (err) {
    agent.setStatus('failed')
    reportProgressBlockForAgent(agent, `模型执行失败: ${err instanceof Error ? err.message : String(err)}`)
    agent.log(`Agent 错误: ${err instanceof Error ? err.message : String(err)}`)
    throw err
  }

  // 汇报给父 agent
  if (agent.parent) {
    agent.reportToParent()
  }

  const durationMs = Date.now() - agent.startTime
  return {
    response: abortedBySignal ? '已停止当前运行。' : agent.getLastAssistantMessage(),
    totalTokens: agent.totalTokens,
    toolUses: agent.toolUses,
    turns,
    durationMs,
    abortedByPermission,
    abortedBySignal,
  }
}

function buildCarryoverMessages(messages: ChatMessage[]): ChatMessage[] {
  return messages
    .filter((message) => message.role === 'user' || message.role === 'assistant')
    .filter((message) => typeof message.content === 'string' && message.content.trim().length > 0)
    .filter((message) => message.role !== 'assistant' || !message.tool_calls || message.tool_calls.length === 0)
    .slice(-16)
    .map((message) => ({
      role: message.role,
      content: String(message.content),
    }))
}

async function handleDriftCheck(
  agent: Agent,
  assistantMsg: ChatMessage,
  options: AgentLoopOptions,
): Promise<boolean> {
  if (!agent.driftGuard) return false

  const assessment = agent.driftGuard.assess(
    agent.messages,
    typeof assistantMsg.content === 'string' ? assistantMsg.content : '',
    assistantMsg.tool_calls?.length ?? 0,
  )

  if (!assessment.shouldDelegate || !agent.provider || !agent.model) return false

  const child = agent.createChild({
    name: `drift-handler-${agent.children.length + 1}`,
    role: 'worker',
    systemPrompt: '你是 DriftGuard 分流 Worker。只处理当前旁支问题，并输出让主线 Agent 能立即继续推进的简明结论。不要扩展任务范围。',
    provider: agent.provider,
    model: agent.model,
    maxTurns: agent.driftGuard.config.delegationMaxTurns,
    tools: agent.tools.filter((tool) => tool.name !== 'sub_agent'),
  })

  agent.emit({
    type: 'drift_delegated',
    agentId: agent.id,
    childId: child.id,
    score: assessment.score,
    label: assessment.label,
    goal: agent.driftGuard.mainGoal,
  })
  agent.log(`[DriftGuard] score=${assessment.score} ${assessment.label}，已分流给 ${child.name}`)

  let delegateSummary = ''
  try {
    const result = await runAgentLoop(child, {
      userMessage: buildDriftDelegationTask(agent, assessment),
      context: options.context,
      signal: options.signal,
      permissionGuard: options.permissionGuard,
      returnToIdle: true,
      autonomous: false,
    })
    delegateSummary = result.response.trim() || '子 Agent 未返回文本结果'
  } catch (error) {
    delegateSummary = `分流处理失败: ${error instanceof Error ? error.message : String(error)}`
  }

  agent.driftGuard.markDelegated()
  agent.recycleChild(child.id)
  agent.messages.push({
    role: 'user',
    content: `[系统][DriftGuard] 检测到你连续偏离主线目标 "${agent.driftGuard.mainGoal}"（${assessment.reason}）。\n相关子问题已交给 ${child.name} 处理，结果如下：\n${delegateSummary.slice(0, 1600)}\n\n请基于这份结果回到主线目标，直接推进主任务，不要继续深挖旁支。`,
  })
  return true
}

function buildDriftDelegationTask(agent: Agent, assessment: { label: string; reason: string }): string {
  const recentContext = summarizeRecentMessages(agent.messages)
  return `主线目标: ${agent.driftGuard?.mainGoal ?? '未设置'}\n偏离类型: ${assessment.label}\n偏离原因: ${assessment.reason}\n\n请只处理当前旁支问题，并产出一段可以直接交还给主线 Agent 的结论、修复建议或下一步动作。\n\n最近上下文:\n${recentContext}`
}

function summarizeRecentMessages(messages: ChatMessage[]): string {
  return messages
    .filter((message) => typeof message.content === 'string' && message.content.trim().length > 0)
    .slice(-6)
    .map((message) => {
      const content = String(message.content).replace(/\s+/g, ' ').trim()
      return `[${message.role}] ${content.slice(0, 220)}`
    })
    .join('\n')
}

/**
 * 并行运行多个子 agent
 * 所有子 agent 同时启动，各自独立运行，全部完成后返回
 */
export async function runChildrenParallel(
  parent: Agent,
  children: Agent[],
  tasks: { agent: Agent; message: string; context?: string }[],
  options?: { signal?: AbortSignal; permissionGuard?: PermissionGuard },
): Promise<AgentLoopResult[]> {
  parent.log(`并行启动 ${tasks.length} 个子 agent`)

  const promises = tasks.map(async (task) => {
    return runAgentLoop(task.agent, {
      userMessage: task.message,
      context: task.context,
      signal: options?.signal,
      permissionGuard: options?.permissionGuard,
      returnToIdle: true,
    })
  })

  const results = await Promise.allSettled(promises)

  return results.map((r, i) => {
    if (r.status === 'fulfilled') return r.value
    // 失败的子 agent 返回错误结果
    const agent = tasks[i].agent
    agent.setStatus('failed')
    return {
      response: `子 agent "${agent.name}" 失败: ${r.reason instanceof Error ? r.reason.message : String(r.reason)}`,
      totalTokens: agent.totalTokens,
      toolUses: agent.toolUses,
      turns: 0,
      durationMs: Date.now() - agent.startTime,
      abortedByPermission: false,
    }
  })
}

/**
 * 带指数退避的模型 API 调用重试
 * 仅对网络错误和可重试 HTTP 状态码（429/5xx）重试
 */
async function callWithRetry(
  agent: Agent,
  request: ChatRequest,
  signal?: AbortSignal,
): Promise<ChatResponse> {
  let lastError: unknown
  for (let attempt = 0; attempt <= MAX_API_RETRIES; attempt++) {
    if (signal?.aborted) throw new Error('已中止')
    try {
      return await agent.provider!.chat(request)
    } catch (err) {
      lastError = err
      const msg = err instanceof Error ? err.message : String(err)
      // 判断是否可重试
      const isRetryable =
        /ECONNRESET|ETIMEDOUT|ENOTFOUND|fetch failed|socket hang up/i.test(msg) ||
        RETRYABLE_STATUS_CODES.has(extractStatusCode(msg))
      if (!isRetryable || attempt >= MAX_API_RETRIES) throw err
      const delay = RETRY_BASE_DELAY_MS * Math.pow(2, attempt)
      agent.log(`  API 调用失败 (${msg})，${delay}ms 后重试 (${attempt + 1}/${MAX_API_RETRIES})`)
      await new Promise((r) => setTimeout(r, delay))
    }
  }
  throw lastError
}

/** 从错误消息中提取 HTTP 状态码 */
function extractStatusCode(msg: string): number {
  const m = msg.match(/\b(4\d{2}|5\d{2})\b/)
  return m ? Number(m[1]) : 0
}

/**
 * 执行一组 tool_calls，带权限检查 + 独立工具并行执行
 *
 * 并行策略：
 * - 只读工具（readOnly=true）可并行执行
 * - 写操作工具按顺序执行（保证一致性）
 * - 权限检查在执行前进行
 */
async function executeToolCalls(
  agent: Agent,
  toolCalls: ToolCall[],
  toolMap: Map<string, Tool>,
  signal?: AbortSignal,
  permissionGuard?: PermissionGuard,
  autonomous?: boolean,
): Promise<{ results: ChatMessage[]; aborted: boolean }> {
  const results: ChatMessage[] = []

  // 分类：只读 vs 写操作
  const readOnlyCalls: { tc: ToolCall; tool: Tool | undefined; input: Record<string, unknown> }[] = []
  const writeCalls: { tc: ToolCall; tool: Tool | undefined; input: Record<string, unknown> }[] = []

  for (const tc of toolCalls) {
    const tool = toolMap.get(tc.function.name)
    const input = parseToolInput(tc)
    if (isToolConcurrencySafe(tool, input)) {
      readOnlyCalls.push({ tc, tool, input })
    } else {
      writeCalls.push({ tc, tool, input })
    }
  }

  // 并行执行只读工具
  if (readOnlyCalls.length > 0) {
    const readResults = await Promise.all(
      readOnlyCalls.map((entry) =>
        executeSingleTool(agent, entry.tc, entry.tool, entry.input, signal, permissionGuard, autonomous),
      ),
    )
    for (const r of readResults) {
      if (r.aborted) return { results, aborted: true }
      results.push(r.message)
    }
  }

  // 顺序执行写操作工具
  for (const entry of writeCalls) {
    const r = await executeSingleTool(agent, entry.tc, entry.tool, entry.input, signal, permissionGuard, autonomous)
    if (r.aborted) return { results, aborted: true }
    results.push(r.message)
  }

  return { results, aborted: false }
}

/** 执行单个工具调用（含权限检查） */
async function executeSingleTool(
  agent: Agent,
  tc: ToolCall,
  tool: Tool | undefined,
  input: Record<string, unknown>,
  signal?: AbortSignal,
  permissionGuard?: PermissionGuard,
  autonomous?: boolean,
): Promise<{ message: ChatMessage; aborted: boolean }> {
  agent.emit({
    type: 'tool_call',
    agentId: agent.id,
    toolName: tc.function.name,
    input,
  })

  const context: ToolContext = {
    cwd: process.cwd(),
    agentId: agent.id,
    agentName: agent.name,
    onProgress: (msg) =>
      agent.emit({ type: 'progress', agentId: agent.id, content: msg }),
    signal,
  }

  if (tool?.validateInput) {
    const validation = await tool.validateInput(input, context)
    if (!validation.ok) {
      const message = validation.message ?? `工具 ${tool.name} 输入校验失败`
      reportProgressBlockForAgent(agent, message, [message])
      return finishToolWithError(agent, tc, tool.name, message)
    }
  }

  if (tool?.checkPermissions) {
    const permission = await tool.checkPermissions(input, context)
    if (!permission.allowed) {
      const message = permission.message ?? `工具 ${tool.name} 权限检查失败`
      reportProgressBlockForAgent(agent, message, [message])
      if (permission.abort) {
        return {
          message: { role: 'tool', tool_call_id: tc.id, content: message },
          aborted: true,
        }
      }
      return finishToolWithError(agent, tc, tool.name, message)
    }
  }

  const workTreeAccess = checkWorkTreeAccess(agent, tc.function.name, input)
  if (!workTreeAccess.allowed) {
    return finishToolWithError(agent, tc, tc.function.name, workTreeAccess.message)
  }

  // ---- 权限检查 ----
  if (permissionGuard && tool) {
    // 自主模式下，检查工具是否在自动放行列表中
    const isAutoApproved = autonomous && agent.autonomous.autoApproveTools.includes(tool.name)

    if (!isAutoApproved) {
      const decision = await permissionGuard.check(agent.id, tc.function.name, input)

      if (decision.action === 'deny') {
        const result: ToolResult = {
          output: `权限被拒绝: ${decision.reason ?? '用户拒绝了此操作'}`,
          error: true,
        }
        agent.emit({
          type: 'tool_result',
          agentId: agent.id,
          toolName: tc.function.name,
          output: result.output,
          error: true,
        })
        return {
          message: { role: 'tool', tool_call_id: tc.id, content: result.output },
          aborted: false,
        }
      }

      if (decision.action === 'deny_and_abort') {
        return {
          message: { role: 'tool', tool_call_id: tc.id, content: '操作被拒绝，Agent 终止' },
          aborted: true,
        }
      }
    }
  }

  // ---- 执行工具 ----
  let result: ToolResult

  if (!tool) {
    result = {
      output: `工具 "${tc.function.name}" 不存在`,
      error: true,
    }
  } else {
    try {
      result = await tool.call(input, context)
    } catch (err) {
      reportProgressBlockForAgent(agent, `工具 ${tool.name} 执行失败: ${err instanceof Error ? err.message : String(err)}`)
      result = {
        output: `工具执行出错: ${err instanceof Error ? err.message : String(err)}`,
        error: true,
      }
    }
  }

  agent.emit({
    type: 'tool_result',
    agentId: agent.id,
    toolName: tc.function.name,
    output: result.output,
    error: result.error,
  })

  return {
    message: { role: 'tool', tool_call_id: tc.id, content: result.output },
    aborted: false,
  }
}

function parseToolInput(tc: ToolCall): Record<string, unknown> {
  try {
    return JSON.parse(tc.function.arguments)
  } catch {
    return { raw: tc.function.arguments }
  }
}

function isToolConcurrencySafe(tool: Tool | undefined, input: Record<string, unknown>): boolean {
  if (!tool) return false
  if (tool.isConcurrencySafe) return tool.isConcurrencySafe(input)
  return Boolean(tool.readOnly)
}

function finishToolWithError(
  agent: Agent,
  tc: ToolCall,
  toolName: string,
  output: string,
): { message: ChatMessage; aborted: boolean } {
  agent.emit({
    type: 'tool_result',
    agentId: agent.id,
    toolName,
    output,
    error: true,
  })
  return {
    message: { role: 'tool', tool_call_id: tc.id, content: output },
    aborted: false,
  }
}

function checkWorkTreeAccess(
  agent: Agent,
  toolName: string,
  input: Record<string, unknown>,
): { allowed: true } | { allowed: false; message: string } {
  const binding = agent.runtimeBinding?.worktree
  const access = binding?.toolAccess?.[toolName]
  if (!binding || !access) return { allowed: true }

  const workAreaId = typeof access.workAreaIdArg === 'string' && typeof input[access.workAreaIdArg] === 'string'
    ? String(input[access.workAreaIdArg])
    : access.workAreaId ?? binding.defaultWorkAreaId

  if (!workAreaId) {
    const message = `工具 ${toolName} 缺少 WorkArea 绑定`
    reportProgressBlockForAgent(agent, message, [message])
    return { allowed: false, message }
  }

  const resourceId = typeof access.resourceIdArg === 'string' && typeof input[access.resourceIdArg] === 'string'
    ? String(input[access.resourceIdArg])
    : undefined

  const request = {
    nodeId: binding.nodeId,
    workAreaId,
    capability: access.capability,
    resourceId,
  }
  const decision = binding.kernel.checkAccess(request)
  if (decision.allowed) return { allowed: true }

  if (access.escalateOnDeny !== false) {
    binding.kernel.reportAccessBlock({
      nodeId: binding.nodeId,
      request,
      detail: access.detail ?? decision.reason,
    })
  }

  return {
    allowed: false,
    message: decision.reason ?? `WorkTree 拒绝 ${toolName} 访问`,
  }
}

function reportProgressBlockForAgent(agent: Agent, detail: string, blockers?: string[]): void {
  const binding = agent.runtimeBinding?.worktree
  if (!binding || binding.progressBlockOnToolError === false) return
  binding.kernel.reportProgressBlock({
    nodeId: binding.nodeId,
    detail,
    blockers: blockers ?? [detail],
    context: {
      agentId: agent.id,
      agentName: agent.name,
      providerDeploymentId: agent.runtimeBinding?.providerDeployment?.deploymentId,
    },
  })
}

function extractXmlToolCalls(
  content: string,
  toolMap: Map<string, Tool>,
): { toolCalls: ToolCall[]; remainingContent: string } {
  const toolCalls: ToolCall[] = []
  const blockRanges: Array<[number, number]> = []
  const blockRe = /<([a-zA-Z_][\w-]*)>([\s\S]*?)<\/\1>/g
  let match: RegExpExecArray | null

  while ((match = blockRe.exec(content)) !== null) {
    const rawName = match[1]
    const rawBody = match[2]
    const normalizedName = resolveXmlToolName(rawName, rawBody, toolMap)
    if (!normalizedName) continue

    const input = buildXmlToolInput(rawName, normalizedName, rawBody)
    toolCalls.push({
      id: `xml-${toolCalls.length + 1}-${Date.now()}`,
      type: 'function',
      function: {
        name: normalizedName,
        arguments: JSON.stringify(input),
      },
    })
    blockRanges.push([match.index, match.index + match[0].length])
  }

  if (toolCalls.length === 0) {
    return { toolCalls, remainingContent: content }
  }

  const remainingParts: string[] = []
  let cursor = 0
  for (const [start, end] of blockRanges) {
    if (start > cursor) remainingParts.push(content.slice(cursor, start))
    cursor = end
  }
  if (cursor < content.length) remainingParts.push(content.slice(cursor))

  return {
    toolCalls,
    remainingContent: remainingParts.join('').trim(),
  }
}

function resolveXmlToolName(
  rawName: string,
  rawBody: string,
  toolMap: Map<string, Tool>,
): string | null {
  const normalized = rawName.trim().toLowerCase().replace(/-/g, '_')
  const mapped = XML_TOOL_NAME_ALIASES[normalized] ?? normalized

  if (normalized === 'attempt_completion') {
    return null
  }

  if (mapped === 'bash') {
    return toolMap.has('bash') ? 'bash' : null
  }

  if (toolMap.has(mapped)) {
    return mapped
  }

  if (toolMap.has(normalized)) {
    return normalized
  }

  if (mapped === 'file_read' || mapped === 'file_write') {
    return mapped
  }

  if (/^\s*</.test(rawBody)) {
    return null
  }

  return toolMap.has(normalized) ? normalized : null
}

function buildXmlToolInput(
  rawName: string,
  toolName: string,
  rawBody: string,
): Record<string, unknown> {
  const params = parseXmlParams(rawBody)

  if (toolName === 'bash' && ['list_dir', 'list_directory'].includes(rawName.trim().toLowerCase())) {
    return {
      command: buildListDirectoryCommand(String(params.path ?? params.dir ?? params.directory ?? '.')),
    }
  }

  if (Object.keys(params).length > 0) {
    return params
  }

  if (toolName === 'bash') {
    return { command: rawBody.trim() }
  }

  return { raw: rawBody.trim() }
}

function parseXmlParams(rawBody: string): Record<string, unknown> {
  const params: Record<string, unknown> = {}
  const paramRe = /<([a-zA-Z_][\w-]*)>([\s\S]*?)<\/\1>/g
  let match: RegExpExecArray | null

  while ((match = paramRe.exec(rawBody)) !== null) {
    const key = match[1]
    const value = match[2].trim()
    params[key] = coerceXmlValue(value)
  }

  return params
}

function coerceXmlValue(value: string): unknown {
  if (value === '') return ''
  if (/^-?\d+$/.test(value)) return Number(value)
  if (/^-?\d+\.\d+$/.test(value)) return Number(value)
  if (value === 'true') return true
  if (value === 'false') return false
  return value
}

function buildListDirectoryCommand(path: string): string {
  const safePath = JSON.stringify(path || '.')
  if (process.platform === 'win32') {
    return `Get-ChildItem -Force -LiteralPath ${safePath} | Select-Object Name, Mode, Length | Format-Table -AutoSize | Out-String`
  }
  return `ls -la ${safePath}`
}
