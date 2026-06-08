import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import type {
  AgentHubContact,
  AgentHubConversation,
  AgentHubMessage,
  AgentHubState,
  CreateConversationInput,
} from './types.ts'
import { createAgentHubId, nowIso } from './types.ts'

const EMPTY_STATE: AgentHubState = {
  contacts: [],
  conversations: [],
  messages: [],
}

export class AgentHubJsonStore {
  readonly filePath: string
  private state: AgentHubState

  constructor(filePath: string) {
    this.filePath = resolve(filePath)
    this.state = this.read()
  }

  snapshot(): AgentHubState {
    return clone(this.state)
  }

  replaceContacts(contacts: AgentHubContact[]): AgentHubState {
    const existingCustom = this.state.contacts.filter((contact) => contact.platform === 'custom')
    const merged = new Map<string, AgentHubContact>()
    for (const contact of [...contacts, ...existingCustom]) merged.set(contact.id, contact)
    this.state.contacts = [...merged.values()]
    this.flush()
    return this.snapshot()
  }

  upsertContact(contact: AgentHubContact): AgentHubContact {
    const index = this.state.contacts.findIndex((entry) => entry.id === contact.id)
    if (index >= 0) this.state.contacts[index] = contact
    else this.state.contacts.push(contact)
    this.flush()
    return clone(contact)
  }

  createConversation(input: CreateConversationInput): AgentHubConversation {
    const now = nowIso()
    const conversation: AgentHubConversation = {
      id: createAgentHubId('conv'),
      title: input.title.trim() || '未命名会话',
      mode: input.mode,
      agentIds: [...new Set(input.agentIds)],
      createdAt: now,
      updatedAt: now,
      pinned: false,
      archived: false,
      pinnedMessageIds: [],
      artifactVersions: {},
    }
    this.state.conversations.push(conversation)
    this.flush()
    return clone(conversation)
  }

  getConversation(conversationId: string): AgentHubConversation {
    const conversation = this.state.conversations.find((entry) => entry.id === conversationId)
    if (!conversation) throw new Error(`AgentHub conversation not found: ${conversationId}`)
    return conversation
  }

  listMessages(conversationId: string): AgentHubMessage[] {
    return this.state.messages
      .filter((message) => message.conversationId === conversationId)
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      .map((message) => clone(message))
  }

  addMessage(message: AgentHubMessage): AgentHubMessage {
    this.state.messages.push(clone(message))
    this.touchConversation(message.conversationId)
    this.flush()
    return clone(message)
  }

  addMessages(messages: AgentHubMessage[]): AgentHubMessage[] {
    for (const message of messages) {
      this.state.messages.push(clone(message))
      this.touchConversation(message.conversationId)
    }
    this.flush()
    return messages.map((message) => clone(message))
  }

  pinConversation(conversationId: string, pinned: boolean): AgentHubConversation {
    const conversation = this.getMutableConversation(conversationId)
    conversation.pinned = pinned
    conversation.updatedAt = nowIso()
    this.flush()
    return clone(conversation)
  }

  archiveConversation(conversationId: string, archived: boolean): AgentHubConversation {
    const conversation = this.getMutableConversation(conversationId)
    conversation.archived = archived
    conversation.updatedAt = nowIso()
    this.flush()
    return clone(conversation)
  }

  pinMessage(conversationId: string, messageId: string, pinned: boolean): AgentHubConversation {
    const conversation = this.getMutableConversation(conversationId)
    const message = this.state.messages.find((entry) => entry.id === messageId && entry.conversationId === conversationId)
    if (!message) throw new Error(`AgentHub message not found: ${messageId}`)
    message.pinned = pinned
    const pinnedIds = new Set(conversation.pinnedMessageIds)
    if (pinned) pinnedIds.add(messageId)
    else pinnedIds.delete(messageId)
    conversation.pinnedMessageIds = [...pinnedIds]
    conversation.updatedAt = nowIso()
    this.flush()
    return clone(conversation)
  }

  searchConversations(query: string): AgentHubConversation[] {
    const normalized = query.trim().toLowerCase()
    const conversations = [...this.state.conversations].sort((left, right) => {
      if (left.pinned !== right.pinned) return left.pinned ? -1 : 1
      return right.updatedAt.localeCompare(left.updatedAt)
    })
    if (!normalized) return conversations.map((conversation) => clone(conversation))
    return conversations
      .filter((conversation) => {
        if (conversation.title.toLowerCase().includes(normalized)) return true
        return this.state.messages.some((message) =>
          message.conversationId === conversation.id && message.text.toLowerCase().includes(normalized),
        )
      })
      .map((conversation) => clone(conversation))
  }

  seedIfEmpty(contacts: AgentHubContact[]): AgentHubConversation {
    if (this.state.contacts.length === 0) this.replaceContacts(contacts)
    const existing = this.state.conversations.find((conversation) => conversation.title === 'AgentHub 群聊 Demo')
    if (existing) return clone(existing)
    const conversation = this.createConversation({
      title: 'AgentHub 群聊 Demo',
      mode: 'group',
      agentIds: contacts.slice(0, 3).map((contact) => contact.id),
    })
    this.addMessage({
      id: createAgentHubId('msg'),
      conversationId: conversation.id,
      role: 'system',
      senderId: 'system',
      senderName: 'AgentHub',
      text: '这是一个多 Agent 群聊会话。可以 @Claude Code、@Codex、@OpenCode，或直接描述任务让 Orchestrator 自动分派。',
      createdAt: nowIso(),
      mentions: [],
      artifacts: [],
      status: 'done',
    })
    return conversation
  }

  private getMutableConversation(conversationId: string): AgentHubConversation {
    const conversation = this.state.conversations.find((entry) => entry.id === conversationId)
    if (!conversation) throw new Error(`AgentHub conversation not found: ${conversationId}`)
    return conversation
  }

  private touchConversation(conversationId: string): void {
    const conversation = this.state.conversations.find((entry) => entry.id === conversationId)
    if (conversation) conversation.updatedAt = nowIso()
  }

  private read(): AgentHubState {
    if (!existsSync(this.filePath)) return clone(EMPTY_STATE)
    try {
      const parsed = JSON.parse(readFileSync(this.filePath, 'utf-8')) as Partial<AgentHubState>
      return {
        contacts: Array.isArray(parsed.contacts) ? parsed.contacts : [],
        conversations: Array.isArray(parsed.conversations) ? parsed.conversations : [],
        messages: Array.isArray(parsed.messages) ? parsed.messages : [],
      }
    } catch {
      return clone(EMPTY_STATE)
    }
  }

  private flush(): void {
    mkdirSync(dirname(this.filePath), { recursive: true })
    writeFileSync(this.filePath, `${JSON.stringify(this.state, null, 2)}\n`, 'utf-8')
  }
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}
