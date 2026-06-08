export type AgentHubPlatform = 'claude-code' | 'codex' | 'opencode' | 'custom'

export type AgentHubConversationMode = 'single' | 'group'

export type AgentHubMessageRole = 'user' | 'agent' | 'orchestrator' | 'system'

export type AgentHubArtifactType =
  | 'code'
  | 'diff'
  | 'image'
  | 'web-preview'
  | 'file'
  | 'document'
  | 'ppt'
  | 'deployment'
  | 'status'

export type AgentHubArtifactAction =
  | 'preview'
  | 'fullscreen'
  | 'copy'
  | 'apply-diff'
  | 'edit'
  | 'download'
  | 'deploy'
  | 'open-url'
  | 'quote-selection'

export interface AgentHubArtifact {
  id: string
  type: AgentHubArtifactType
  title: string
  summary: string
  actions: AgentHubArtifactAction[]
  content?: string
  language?: string
  url?: string
  fileName?: string
  status?: 'queued' | 'running' | 'success' | 'failed'
  version?: number
  metadata?: Record<string, unknown>
}

export interface AgentHubMessage {
  id: string
  conversationId: string
  role: AgentHubMessageRole
  senderId: string
  senderName: string
  text: string
  createdAt: string
  mentions: string[]
  artifacts: AgentHubArtifact[]
  replyToMessageId?: string
  quote?: string
  pinned?: boolean
  status?: 'sending' | 'done' | 'failed'
  metadata?: Record<string, unknown>
}

export interface AgentHubContact {
  id: string
  platform: AgentHubPlatform
  name: string
  avatar: string
  description: string
  capabilityTags: string[]
  systemPrompt: string
  toolset: string[]
  enabled: boolean
  createdAt: string
}

export interface AgentHubConversation {
  id: string
  title: string
  mode: AgentHubConversationMode
  agentIds: string[]
  createdAt: string
  updatedAt: string
  pinned: boolean
  archived: boolean
  pinnedMessageIds: string[]
  artifactVersions: Record<string, number>
}

export interface AgentHubState {
  contacts: AgentHubContact[]
  conversations: AgentHubConversation[]
  messages: AgentHubMessage[]
}

export interface AgentHubRunInput {
  conversation: AgentHubConversation
  messages: AgentHubMessage[]
  text: string
  replyToMessageId?: string
  quote?: string
}

export interface AgentHubAgentResult {
  agentId: string
  agentName: string
  text: string
  artifacts: AgentHubArtifact[]
  failed?: boolean
  error?: string
}

export interface AgentHubDispatchStep {
  agentId: string
  reason: string
}

export interface AgentHubRunResult {
  userMessage: AgentHubMessage
  agentMessages: AgentHubMessage[]
  orchestratorMessage?: AgentHubMessage
  dispatchPlan: AgentHubDispatchStep[]
}

export interface AgentHubAdapterContext {
  conversation: AgentHubConversation
  messages: AgentHubMessage[]
  contact: AgentHubContact
  selectedText?: string
}

export interface AgentHubAdapter {
  readonly contact: AgentHubContact
  run(text: string, context: AgentHubAdapterContext): Promise<AgentHubAgentResult>
}

export interface CreateConversationInput {
  title: string
  mode: AgentHubConversationMode
  agentIds: string[]
}

export interface CreateCustomAgentInput {
  name: string
  systemPrompt: string
  toolset: string[]
  capabilityTags: string[]
}

export function nowIso(): string {
  return new Date().toISOString()
}

let idCounter = 0

export function createAgentHubId(prefix: string): string {
  idCounter += 1
  return `${prefix}-${Date.now()}-${idCounter}`
}
