#!/usr/bin/env node

import { rmSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  AgentHubJsonStore,
  AgentHubOrchestrator,
  createBuiltinAgentHubAdapters,
} from './agenthub/index.ts'

async function main(): Promise<void> {
  const adapters = createBuiltinAgentHubAdapters()
  const statePath = resolve(process.env.AGENTHUB_DEMO_STATE_PATH ?? '.agenthub/demo-state.json')
  if (process.env.AGENTHUB_DEMO_APPEND !== '1') rmSync(statePath, { force: true })
  const store = new AgentHubJsonStore(statePath)
  store.replaceContacts(adapters.map((adapter) => adapter.contact))
  const conversation = store.seedIfEmpty(adapters.map((adapter) => adapter.contact))
  const orchestrator = new AgentHubOrchestrator(adapters)

  const result = await orchestrator.run({
    conversation,
    messages: store.listMessages(conversation.id),
    text: '@Claude Code @Codex @OpenCode 帮我做一个 AgentHub 的聊天工作台，要求有 Diff 卡片、网页预览和部署状态。',
  })

  store.addMessages([
    result.userMessage,
    ...result.agentMessages,
    ...(result.orchestratorMessage ? [result.orchestratorMessage] : []),
  ])

  const state = store.snapshot()
  const messages = state.messages.filter((message) => message.conversationId === conversation.id)
  const artifacts = messages.flatMap((message) => message.artifacts)

  console.log('AgentHub demo completed')
  console.log(`Conversation: ${conversation.title} (${conversation.mode})`)
  console.log(`Contacts: ${state.contacts.map((contact) => contact.name).join(', ')}`)
  console.log(`Messages: ${messages.length}`)
  console.log(`Artifacts: ${artifacts.length}`)
  for (const artifact of artifacts) {
    console.log(`- [${artifact.type}] ${artifact.title}: ${artifact.summary}`)
  }
  console.log(`State: ${store.filePath}`)
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})
