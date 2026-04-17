/**
 * AgentLoop — Agentic 循环引擎
 *
 * 照搬 cc QueryEngine 的核心模式：
 * while(shouldContinue) { think → act → observe }
 *
 * 支持 tool_calls 循环、流式输出、token 计数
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

// ---- 重试配置 ----

const MAX_API_RETRIES = 3
const RETRY_BASE_DELAY_MS = 1000
const RETRYABLE_STATUS_CODES = new Set([429, 500, 502, 503, 504])

export interface AgentLoopOptions {
  /** 用户输入 */
  userMessage: string
  /** 可选：附加到用户消息的上下文 */
  context?: string
  /** 中止信号 */
  signal?: AbortSignal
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
}

/**
 * 运行 Agent 循环
 * 照搬 cc QueryEngine.query() 的核心流程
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

  // 构建初始消息
  const systemContent = agent.buildSystemMessage()
  agent.messages = [
    { role: 'system', content: systemContent },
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

  try {
    while (turns < agent.maxTurns) {
      // 检查中止
      if (options.signal?.aborted) {
        agent.setStatus('killed')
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
      agent.messages.push(assistantMsg)

      // 输出文本
      if (assistantMsg.content && typeof assistantMsg.content === 'string') {
        agent.emit({
          type: 'progress',
          agentId: agent.id,
          content: assistantMsg.content,
        })
      }

      // 无 tool_calls → 结束循环
      if (!assistantMsg.tool_calls || assistantMsg.tool_calls.length === 0) {
        agent.log('模型结束响应（无工具调用）')
        break
      }

      // 执行工具调用
      const toolResults = await executeToolCalls(
        agent,
        assistantMsg.tool_calls,
        toolMap,
        options.signal,
      )

      // 将工具结果追加到消息历史
      for (const tr of toolResults) {
        agent.messages.push(tr)
      }

      agent.toolUses += assistantMsg.tool_calls.length
    }

    agent.setStatus('done')
  } catch (err) {
    agent.setStatus('failed')
    agent.log(`Agent 错误: ${err instanceof Error ? err.message : String(err)}`)
    throw err
  }

  // 汇报给父 agent
  if (agent.parent) {
    agent.reportToParent()
  }

  const durationMs = Date.now() - agent.startTime
  return {
    response: agent.getLastAssistantMessage(),
    totalTokens: agent.totalTokens,
    toolUses: agent.toolUses,
    turns,
    durationMs,
  }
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
 * 执行一组 tool_calls，返回 tool result 消息
 */
async function executeToolCalls(
  agent: Agent,
  toolCalls: ToolCall[],
  toolMap: Map<string, Tool>,
  signal?: AbortSignal,
): Promise<ChatMessage[]> {
  const results: ChatMessage[] = []

  for (const tc of toolCalls) {
    const tool = toolMap.get(tc.function.name)

    agent.emit({
      type: 'tool_call',
      agentId: agent.id,
      toolName: tc.function.name,
      input: tc.function.arguments,
    })

    let result: ToolResult

    if (!tool) {
      result = {
        output: `工具 "${tc.function.name}" 不存在`,
        error: true,
      }
    } else {
      const context: ToolContext = {
        cwd: process.cwd(),
        agentId: agent.id,
        onProgress: (msg) =>
          agent.emit({ type: 'progress', agentId: agent.id, content: msg }),
        signal,
      }

      let input: Record<string, unknown>
      try {
        input = JSON.parse(tc.function.arguments)
      } catch {
        input = { raw: tc.function.arguments }
      }

      try {
        result = await tool.call(input, context)
      } catch (err) {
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

    results.push({
      role: 'tool',
      tool_call_id: tc.id,
      content: result.output,
    })
  }

  return results
}
