import type {
  AgentHubAdapter,
  AgentHubArtifact,
  AgentHubConversation,
  AgentHubDispatchStep,
  AgentHubMessage,
  AgentHubRunInput,
  AgentHubRunResult,
} from './types.ts'
import { createAgentHubId, nowIso } from './types.ts'

export class AgentHubOrchestrator {
  private readonly adapters = new Map<string, AgentHubAdapter>()

  constructor(adapters: AgentHubAdapter[]) {
    for (const adapter of adapters) this.adapters.set(adapter.contact.id, adapter)
  }

  getAdapters(): AgentHubAdapter[] {
    return [...this.adapters.values()]
  }

  addAdapter(adapter: AgentHubAdapter): void {
    this.adapters.set(adapter.contact.id, adapter)
  }

  async run(input: AgentHubRunInput): Promise<AgentHubRunResult> {
    const mentions = this.extractMentions(input.text)
    const userMessage = this.createMessage({
      conversation: input.conversation,
      role: 'user',
      senderId: 'user',
      senderName: 'User',
      text: input.text,
      mentions,
      replyToMessageId: input.replyToMessageId,
      quote: input.quote,
      artifacts: [],
    })

    const dispatchPlan = this.plan(input.conversation, input.text, mentions)
    const agentMessages: AgentHubMessage[] = []

    const agentResults = await Promise.all(dispatchPlan.map(async (step) => {
      const adapter = this.adapters.get(step.agentId)
      if (!adapter) {
        return {
          step,
          result: {
            agentId: step.agentId,
            agentName: step.agentId,
            text: `Agent ${step.agentId} 未注册，已跳过。`,
            artifacts: [],
            failed: true,
            error: 'adapter-not-found',
          },
        }
      }
      const result = await adapter.run(input.text, {
        conversation: input.conversation,
        messages: [...input.messages, userMessage],
        contact: adapter.contact,
        selectedText: input.quote,
      })
      return { step, result }
    }))

    for (const { result } of agentResults) {
      agentMessages.push(this.createMessage({
        conversation: input.conversation,
        role: 'agent',
        senderId: result.agentId,
        senderName: result.agentName,
        text: result.text,
        mentions: [],
        artifacts: result.artifacts,
        metadata: result.failed ? { failed: true, error: result.error } : undefined,
      }))
    }

    const orchestratorMessage = input.conversation.mode === 'group'
      ? this.createMessage({
        conversation: input.conversation,
        role: 'orchestrator',
        senderId: 'orchestrator',
        senderName: 'Orchestrator',
        text: this.summarize(input.text, dispatchPlan, agentMessages),
        mentions: [],
        artifacts: this.createConflictArtifacts(agentMessages),
      })
      : undefined

    return {
      userMessage,
      agentMessages,
      orchestratorMessage,
      dispatchPlan,
    }
  }

  private plan(conversation: AgentHubConversation, text: string, mentions: string[]): AgentHubDispatchStep[] {
    if (conversation.mode === 'single') {
      const agentId = conversation.agentIds[0] ?? this.adapters.keys().next().value
      return agentId ? [{ agentId, reason: '单聊会话固定路由到当前 Agent' }] : []
    }

    const mentionedAgentIds = mentions
      .map((mention) => this.resolveMention(mention))
      .filter((agentId): agentId is string => !!agentId)
      .filter((agentId) => conversation.agentIds.includes(agentId))

    if (mentionedAgentIds.length > 0) {
      return [...new Set(mentionedAgentIds)].map((agentId) => ({
        agentId,
        reason: '用户在群聊中显式 @ 该 Agent',
      }))
    }

    const selected = new Set<string>()
    const lower = text.toLowerCase()
    const addIfPresent = (agentId: string, pattern: RegExp) => {
      if (conversation.agentIds.includes(agentId) && pattern.test(lower)) selected.add(agentId)
    }
    addIfPresent('claude-code', /ui|前端|界面|react|页面|预览|组件|im|聊天/)
    addIfPresent('codex', /代码|diff|仓库|实现|修复|测试|typescript|文件/)
    addIfPresent('opencode', /部署|发布|打包|workflow|preview|url|容器/)

    if (selected.size === 0) {
      for (const agentId of conversation.agentIds.slice(0, 2)) selected.add(agentId)
    }

    return [...selected].map((agentId) => ({
      agentId,
      reason: 'Orchestrator 根据任务关键词自动分派',
    }))
  }

  private extractMentions(text: string): string[] {
    const mentions = new Set<string>()
    const mentionRe = /@(Claude Code|OpenCode|Codex|[\w-]+)/gi
    let match: RegExpExecArray | null
    while ((match = mentionRe.exec(text)) !== null) mentions.add(match[1])
    return [...mentions]
  }

  private resolveMention(mention: string): string | null {
    const normalized = mention.toLowerCase().replace(/\s+/g, '-')
    if (this.adapters.has(normalized)) return normalized
    for (const adapter of this.adapters.values()) {
      if (adapter.contact.name.toLowerCase().replace(/\s+/g, '-') === normalized) return adapter.contact.id
    }
    return null
  }

  private summarize(text: string, plan: AgentHubDispatchStep[], messages: AgentHubMessage[]): string {
    const artifactCount = messages.reduce((sum, message) => sum + message.artifacts.length, 0)
    const failed = messages.filter((message) => message.metadata?.failed).map((message) => message.senderName)
    const planText = plan.map((step) => `${this.adapters.get(step.agentId)?.contact.name ?? step.agentId}: ${step.reason}`).join('；')
    return [
      `已完成群聊编排：${planText || '无可用 Agent'}`,
      `本轮任务：“${text.slice(0, 80)}${text.length > 80 ? '...' : ''}”`,
      `共收到 ${messages.length} 个 Agent 回复，生成 ${artifactCount} 个内联产物卡片。`,
      failed.length > 0 ? `降级处理：${failed.join(', ')}` : '未触发失败降级。',
    ].join('\n')
  }

  private createConflictArtifacts(messages: AgentHubMessage[]): AgentHubArtifact[] {
    const diffArtifacts = messages.flatMap((message) => message.artifacts.filter((artifact) => artifact.type === 'diff'))
    if (diffArtifacts.length <= 1) return []
    return [{
      id: createAgentHubId('artifact-conflict'),
      type: 'status',
      title: '代码冲突处理',
      summary: `检测到 ${diffArtifacts.length} 个 Diff 产物。Orchestrator 已要求用户先预览，再选择应用顺序。`,
      status: 'running',
      actions: ['preview'],
      metadata: {
        diffArtifactIds: diffArtifacts.map((artifact) => artifact.id),
      },
    }]
  }

  private createMessage(input: {
    conversation: AgentHubConversation
    role: AgentHubMessage['role']
    senderId: string
    senderName: string
    text: string
    mentions: string[]
    artifacts: AgentHubArtifact[]
    replyToMessageId?: string
    quote?: string
    metadata?: Record<string, unknown>
  }): AgentHubMessage {
    return {
      id: createAgentHubId('msg'),
      conversationId: input.conversation.id,
      role: input.role,
      senderId: input.senderId,
      senderName: input.senderName,
      text: input.text,
      createdAt: nowIso(),
      mentions: input.mentions,
      artifacts: input.artifacts,
      replyToMessageId: input.replyToMessageId,
      quote: input.quote,
      status: 'done',
      metadata: input.metadata,
    }
  }
}
