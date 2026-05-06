/**
 * Anthropic 兼容 API Provider
 * 支持 Anthropic / DeepSeek Anthropic 兼容入口等 Messages API
 */

import type {
  AnthropicContentBlock,
  AnthropicRedactedThinkingContentBlock,
  ChatMessage,
  ChatRequest,
  ChatResponse,
  ChatStreamChunk,
  ModelProvider,
  ProviderConfig,
  ToolCall,
} from './types.ts'
import { LatencyTracker } from './types.ts'
import { ProxyAgent, fetch as undiciFetch } from 'undici'

type AnthropicInputTextBlock = {
  type: 'text'
  text: string
}

type AnthropicInputThinkingBlock = {
  type: 'thinking'
  thinking: string
  signature?: string
}

type AnthropicInputRedactedThinkingBlock = {
  type: 'redacted_thinking'
  data: string
}

type AnthropicInputToolUseBlock = {
  type: 'tool_use'
  id: string
  name: string
  input: unknown
}

type AnthropicInputToolResultBlock = {
  type: 'tool_result'
  tool_use_id: string
  content: string
  is_error?: boolean
}

type AnthropicInputContentBlock =
  | AnthropicInputTextBlock
  | AnthropicInputThinkingBlock
  | AnthropicInputRedactedThinkingBlock
  | AnthropicInputToolUseBlock
  | AnthropicInputToolResultBlock

type AnthropicInputMessage = {
  role: 'user' | 'assistant'
  content: string | AnthropicInputContentBlock[]
}

type AnthropicToolDefinition = {
  name: string
  description?: string
  input_schema: Record<string, unknown>
}

type AnthropicToolChoice =
  | { type: 'auto' | 'none' | 'any' }
  | { type: 'tool'; name: string }

type AnthropicThinkingConfig = {
  type: 'enabled' | 'disabled'
}

type AnthropicResponseTextBlock = {
  type: 'text'
  text: string
}

type AnthropicResponseThinkingBlock = {
  type: 'thinking'
  thinking: string
  signature?: string
}

type AnthropicResponseRedactedThinkingBlock = {
  type: 'redacted_thinking'
  data: string
}

type AnthropicResponseToolUseBlock = {
  type: 'tool_use'
  id: string
  name: string
  input: unknown
}

type AnthropicResponseContentBlock =
  | AnthropicResponseTextBlock
  | AnthropicResponseThinkingBlock
  | AnthropicResponseRedactedThinkingBlock
  | AnthropicResponseToolUseBlock
  | { type: string; [key: string]: unknown }

type AnthropicMessageResponse = {
  id: string
  type: 'message'
  role: 'assistant'
  model: string
  content: AnthropicResponseContentBlock[]
  stop_reason?: 'end_turn' | 'max_tokens' | 'stop_sequence' | 'tool_use' | null
  stop_sequence?: string | null
  usage?: {
    input_tokens?: number
    output_tokens?: number
  }
}

function getProxyUrl(): string | undefined {
  return (
    process.env.HTTPS_PROXY ||
    process.env.https_proxy ||
    process.env.HTTP_PROXY ||
    process.env.http_proxy ||
    process.env.ALL_PROXY ||
    process.env.all_proxy ||
    undefined
  )
}

let proxyAgent: ProxyAgent | undefined
function getProxyAgent(): ProxyAgent | undefined {
  const url = getProxyUrl()
  if (!url) return undefined
  if (!proxyAgent) proxyAgent = new ProxyAgent(url)
  return proxyAgent
}

function summarizeFetchFailure(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error)
  const cause = (error as { cause?: unknown })?.cause
  if (!cause || !(cause instanceof Error)) return message

  const detail = cause as Error & { code?: string; address?: string; port?: number }
  const parts = [cause.message]
  if (detail.code) parts.push(detail.code)
  if (detail.address || detail.port) parts.push([detail.address, detail.port].filter(Boolean).join(':'))
  return `${message}: ${parts.filter(Boolean).join(' · ')}`
}

function flattenMessageContent(content: ChatMessage['content']): string {
  if (typeof content === 'string') return content

  const texts: string[] = []
  for (const part of content) {
    if (part.type === 'text') {
      texts.push(part.text)
      continue
    }
    throw new Error('Anthropic-compatible provider 暂不支持 image_url 输入')
  }
  return texts.join('\n')
}

function parseToolArguments(args: string): unknown {
  if (!args.trim()) return {}
  try {
    return JSON.parse(args)
  } catch {
    return { raw: args }
  }
}

function stringifyToolResultContent(content: ChatMessage['content']): string {
  return flattenMessageContent(content)
}

function mapStoredAnthropicBlocks(blocks: AnthropicContentBlock[]): AnthropicInputContentBlock[] {
  const mapped: AnthropicInputContentBlock[] = []
  for (const block of blocks) {
    switch (block.type) {
      case 'text':
        mapped.push({ type: 'text', text: block.text })
        break
      case 'thinking':
        mapped.push({ type: 'thinking', thinking: block.thinking, signature: block.signature })
        break
      case 'redacted_thinking':
        mapped.push({ type: 'redacted_thinking', data: block.data })
        break
      case 'tool_use':
        mapped.push({ type: 'tool_use', id: block.id, name: block.name, input: block.input })
        break
      case 'tool_result':
        mapped.push({
          type: 'tool_result',
          tool_use_id: block.tool_use_id,
          content: block.content,
          is_error: block.is_error,
        })
        break
      default:
        break
    }
  }
  return mapped
}

function buildAnthropicMessageContent(message: ChatMessage): string | AnthropicInputContentBlock[] {
  if (message.role === 'tool') {
    return [
      {
        type: 'tool_result',
        tool_use_id: message.tool_call_id ?? 'unknown-tool-call',
        content: stringifyToolResultContent(message.content),
      },
    ]
  }

  if (message.role === 'assistant' && message.providerState?.anthropicContentBlocks?.length) {
    const preserved = mapStoredAnthropicBlocks(message.providerState.anthropicContentBlocks)
    if (preserved.length > 0) return preserved
  }

  const blocks: AnthropicInputContentBlock[] = []
  if (message.role === 'assistant' && message.reasoning_content) {
    blocks.push({
      type: 'thinking',
      thinking: message.reasoning_content,
    })
  }

  const text = flattenMessageContent(message.content)
  if (text) {
    blocks.push({ type: 'text', text })
  }

  if (message.role === 'assistant' && message.tool_calls?.length) {
    for (const toolCall of message.tool_calls) {
      blocks.push({
        type: 'tool_use',
        id: toolCall.id,
        name: toolCall.function.name,
        input: parseToolArguments(toolCall.function.arguments),
      })
    }
  }

  return blocks.length === 0 ? '' : blocks
}

function normalizeMessages(messages: ChatMessage[]): { system?: string; messages: AnthropicInputMessage[] } {
  const systemParts: string[] = []
  const converted: AnthropicInputMessage[] = []

  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index]

    if (message.role === 'system') {
      const text = flattenMessageContent(message.content)
      if (text.trim()) systemParts.push(text)
      continue
    }

    if (message.role === 'tool') {
      const toolResultBlocks: AnthropicInputContentBlock[] = []
      while (index < messages.length && messages[index].role === 'tool') {
        const toolMessage = messages[index]
        const toolContent = buildAnthropicMessageContent(toolMessage)
        if (Array.isArray(toolContent)) {
          toolResultBlocks.push(...toolContent)
        }
        index += 1
      }
      converted.push({
        role: 'user',
        content: toolResultBlocks,
      })
      index -= 1
      continue
    }

    converted.push({
      role: message.role,
      content: buildAnthropicMessageContent(message),
    })
  }

  return {
    system: systemParts.length > 0 ? systemParts.join('\n\n') : undefined,
    messages: converted,
  }
}

function mapToolChoice(choice: ChatRequest['tool_choice']): AnthropicToolChoice | undefined {
  if (!choice) return undefined
  if (choice === 'auto' || choice === 'none') return { type: choice }
  if (choice === 'required') return { type: 'any' }
  return { type: 'tool', name: choice.function.name }
}

function mapStopReason(reason: AnthropicMessageResponse['stop_reason']): 'stop' | 'length' | 'tool_calls' | 'content_filter' | null {
  if (reason === 'tool_use') return 'tool_calls'
  if (reason === 'max_tokens') return 'length'
  if (reason === 'end_turn' || reason === 'stop_sequence') return 'stop'
  return null
}

function normalizeToolArguments(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return '{}'
  try {
    JSON.parse(trimmed)
    return trimmed
  } catch {
    return JSON.stringify({ raw: trimmed })
  }
}

function convertResponse(response: AnthropicMessageResponse): ChatResponse {
  const textParts: string[] = []
  const reasoningParts: string[] = []
  const toolCalls: ToolCall[] = []
  const anthropicContentBlocks: AnthropicContentBlock[] = []

  for (const block of response.content ?? []) {
    if (block.type === 'text' && typeof block.text === 'string') {
      textParts.push(block.text)
      anthropicContentBlocks.push({ type: 'text', text: block.text })
      continue
    }
    if (block.type === 'thinking' && typeof block.thinking === 'string') {
      reasoningParts.push(block.thinking)
      anthropicContentBlocks.push({
        type: 'thinking',
        thinking: block.thinking,
        signature: typeof block.signature === 'string' ? block.signature : undefined,
      })
      continue
    }
    if (block.type === 'redacted_thinking' && typeof block.data === 'string') {
      anthropicContentBlocks.push({
        type: 'redacted_thinking',
        data: block.data,
      } satisfies AnthropicRedactedThinkingContentBlock)
      continue
    }
    if (block.type === 'tool_use' && typeof block.id === 'string' && typeof block.name === 'string') {
      anthropicContentBlocks.push({
        type: 'tool_use',
        id: block.id,
        name: block.name,
        input: block.input ?? {},
      })
      toolCalls.push({
        id: block.id,
        type: 'function',
        function: {
          name: block.name,
          arguments: JSON.stringify(block.input ?? {}),
        },
      })
    }
  }

  const promptTokens = response.usage?.input_tokens ?? 0
  const completionTokens = response.usage?.output_tokens ?? 0

  return {
    id: response.id,
    model: response.model,
    created: Math.floor(Date.now() / 1000),
    usage: {
      prompt_tokens: promptTokens,
      completion_tokens: completionTokens,
      total_tokens: promptTokens + completionTokens,
    },
    choices: [
      {
        index: 0,
        finish_reason: mapStopReason(response.stop_reason),
        message: {
          role: 'assistant',
          content: textParts.join(''),
          tool_calls: toolCalls.length > 0 ? toolCalls : undefined,
          reasoning_content: reasoningParts.length > 0 ? reasoningParts.join('') : undefined,
          providerState: anthropicContentBlocks.length > 0
            ? { anthropicContentBlocks }
            : undefined,
        },
      },
    ],
  }
}

export class AnthropicCompatibleProvider implements ModelProvider {
  readonly name: string
  private config: ProviderConfig
  readonly latency = new LatencyTracker()

  constructor(name: string, config: ProviderConfig) {
    this.name = name
    this.config = {
      timeout: 60_000,
      ...config,
    }
  }

  async chat(request: ChatRequest): Promise<ChatResponse> {
    const body = this.buildRequestBody(request, false)
    const t0 = Date.now()
    const res = await this.fetch('/v1/messages', body)

    if (!res.ok) {
      const errText = await res.text()
      throw new Error(`[${this.name}] API error ${res.status}: ${errText}`)
    }

    const response = convertResponse((await res.json()) as AnthropicMessageResponse)
    const latencyMs = Date.now() - t0
    response.latencyMs = latencyMs
    this.latency.record(latencyMs)
    return response
  }

  async *chatStream(request: ChatRequest): AsyncIterable<ChatStreamChunk> {
    const body = this.buildRequestBody(request, true)
    const t0 = Date.now()
    const res = await this.fetch('/v1/messages', body)
    let responseId = `anthropic-${Date.now()}`
    let responseModel = request.model

    if (!res.ok) {
      const errText = await res.text()
      throw new Error(`[${this.name}] API error ${res.status}: ${errText}`)
    }

    if (!res.body) {
      throw new Error(`[${this.name}] Response body is null`)
    }

    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    const toolBlocks = new Map<number, { id: string; name: string; partialJson: string }>()

    try {
      while (true) {
        const { done, value } = await reader.read()
        if (done) break

        buffer += decoder.decode(value, { stream: true })
        const events = buffer.split('\n\n')
        buffer = events.pop() ?? ''

        for (const rawEvent of events) {
          const parsed = this.parseSseEvent(rawEvent)
          if (!parsed) continue

          const eventType = typeof parsed.data.type === 'string' ? parsed.data.type : parsed.event

          if (eventType === 'message_start') {
            const message = parsed.data.message as { id?: string; model?: string } | undefined
            responseId = message?.id ?? responseId
            responseModel = message?.model ?? responseModel
            continue
          }

          if (eventType === 'content_block_start') {
            const index = Number(parsed.data.index)
            const block = parsed.data.content_block as { type?: string; id?: string; name?: string; input?: unknown }
            if (Number.isInteger(index) && block?.type === 'tool_use' && block.id && block.name) {
              toolBlocks.set(index, {
                id: block.id,
                name: block.name,
                partialJson: block.input ? JSON.stringify(block.input) : '',
              })
            }
            continue
          }

          if (eventType === 'content_block_delta') {
            const index = Number(parsed.data.index)
            const delta = parsed.data.delta as { type?: string; text?: string; thinking?: string; partial_json?: string }

            if (delta?.type === 'text_delta' && typeof delta.text === 'string') {
              yield {
                id: responseId,
                model: responseModel,
                choices: [{ index: 0, delta: { content: delta.text }, finish_reason: null }],
              }
              continue
            }

            if (delta?.type === 'thinking_delta' && typeof delta.thinking === 'string') {
              yield {
                id: responseId,
                model: responseModel,
                choices: [{ index: 0, delta: { reasoning_content: delta.thinking }, finish_reason: null }],
              }
              continue
            }

            if (delta?.type === 'input_json_delta' && typeof delta.partial_json === 'string') {
              const toolState = toolBlocks.get(index)
              if (toolState) toolState.partialJson += delta.partial_json
            }
            continue
          }

          if (eventType === 'content_block_stop') {
            const index = Number(parsed.data.index)
            const toolState = toolBlocks.get(index)
            if (toolState) {
              yield {
                id: responseId,
                model: responseModel,
                choices: [{
                  index: 0,
                  delta: {
                    tool_calls: [{
                      id: toolState.id,
                      type: 'function',
                      function: {
                        name: toolState.name,
                        arguments: normalizeToolArguments(toolState.partialJson),
                      },
                    }],
                  },
                  finish_reason: null,
                }],
              }
              toolBlocks.delete(index)
            }
            continue
          }

          if (eventType === 'message_delta') {
            const delta = parsed.data.delta as { stop_reason?: AnthropicMessageResponse['stop_reason'] } | undefined
            const finishReason = mapStopReason(delta?.stop_reason)
            if (finishReason) {
              yield {
                id: responseId,
                model: responseModel,
                choices: [{ index: 0, delta: {}, finish_reason: finishReason }],
              }
            }
            continue
          }

          if (eventType === 'message_stop') {
            this.latency.record(Date.now() - t0)
            return
          }
        }
      }
    } finally {
      reader.releaseLock()
    }

    this.latency.record(Date.now() - t0)
  }

  async listModels(): Promise<string[]> {
    const res = await this.fetch('/v1/models', undefined, 'GET')
    if (!res.ok) return []
    const json = (await res.json()) as { data?: Array<{ id: string }> }
    return json.data?.map((m) => m.id) ?? []
  }

  private buildRequestBody(request: ChatRequest, stream: boolean): Record<string, unknown> {
    const normalized = normalizeMessages(request.messages)
    const body: Record<string, unknown> = {
      model: request.model,
      messages: normalized.messages,
      max_tokens: request.max_tokens ?? 4096,
      stream,
    }

    if (normalized.system) body.system = normalized.system
    if (request.temperature !== undefined) body.temperature = request.temperature
    if (request.top_p !== undefined) body.top_p = request.top_p
    if (request.stop) body.stop_sequences = Array.isArray(request.stop) ? request.stop : [request.stop]
    if (request.thinking) body.thinking = request.thinking as AnthropicThinkingConfig
    if (request.reasoning_effort) body.output_config = { effort: request.reasoning_effort }
    if (request.tools?.length) {
      body.tools = request.tools.map((tool): AnthropicToolDefinition => ({
        name: tool.function.name,
        description: tool.function.description,
        input_schema: tool.function.parameters,
      }))
    }

    const toolChoice = mapToolChoice(request.tool_choice)
    if (toolChoice) body.tool_choice = toolChoice
    return body
  }

  private buildUrl(path: string): string {
    const baseURL = this.config.baseURL.replace(/\/+$/, '')
    const normalizedPath = baseURL.endsWith('/v1') && path.startsWith('/v1/')
      ? path.slice(3)
      : path
    return `${baseURL}${normalizedPath}`
  }

  private async fetch(
    path: string,
    body: unknown,
    method: 'GET' | 'POST' = 'POST',
  ): Promise<Response> {
    const url = this.buildUrl(path)
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'x-api-key': this.config.apiKey,
      'anthropic-version': '2023-06-01',
      ...this.config.headers,
    }

    const agent = getProxyAgent()
    const opts: Record<string, unknown> = {
      method,
      headers,
      body: method === 'POST' ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(this.config.timeout!),
    }
    if (agent) opts.dispatcher = agent

    try {
      return await undiciFetch(url, opts as never) as unknown as Response
    } catch (error) {
      const proxyUrl = getProxyUrl()
      if (agent) {
        const directOpts = { ...opts }
        delete directOpts.dispatcher
        try {
          return await undiciFetch(url, directOpts as never) as unknown as Response
        } catch (directError) {
          throw new Error(
            `[${this.name}] fetch failed via proxy ${proxyUrl}; direct retry also failed. proxy=${summarizeFetchFailure(error)}; direct=${summarizeFetchFailure(directError)}`,
          )
        }
      }
      throw new Error(`[${this.name}] fetch failed: ${summarizeFetchFailure(error)}`)
    }
  }

  private parseSseEvent(rawEvent: string): { event: string; data: Record<string, unknown> } | null {
    const lines = rawEvent
      .split(/\r?\n/)
      .map((line) => line.trimEnd())
      .filter(Boolean)

    if (lines.length === 0) return null

    let event = 'message'
    const dataLines: string[] = []
    for (const line of lines) {
      if (line.startsWith('event:')) {
        event = line.slice(6).trim()
        continue
      }
      if (line.startsWith('data:')) {
        dataLines.push(line.slice(5).trimStart())
      }
    }

    if (dataLines.length === 0) return null

    const rawData = dataLines.join('\n')
    if (rawData === '[DONE]') return null

    try {
      const data = JSON.parse(rawData) as Record<string, unknown>
      return { event, data }
    } catch {
      return null
    }
  }
}