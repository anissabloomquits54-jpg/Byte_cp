#!/usr/bin/env node

import { strict as assert } from 'node:assert'
import { rmSync } from 'node:fs'
import { resolve } from 'node:path'
import {
  AgentHubJsonStore,
  AgentHubOrchestrator,
  ScriptedAgentHubAdapter,
  createAgentHubId,
  createBuiltinAgentHubAdapters,
  createCustomAgentAdapter,
  createProcessAgentHubAdapter,
} from './agenthub/index.ts'

async function main(): Promise<void> {
  const testStatePath = resolve('.agenthub/test-agenthub-state.json')
  rmSync(testStatePath, { force: true })

  const adapters = createBuiltinAgentHubAdapters()
  const mainstreamPlatforms = new Set(adapters.map((adapter) => adapter.contact.platform))
  assert.ok(mainstreamPlatforms.has('claude-code'), 'Claude Code adapter is required')
  assert.ok(mainstreamPlatforms.has('codex'), 'Codex adapter is required')
  assert.ok(mainstreamPlatforms.has('opencode'), 'OpenCode adapter is required')
  assert.ok(mainstreamPlatforms.size >= 3, 'at least two mainstream Agent platforms must be wired')

  const store = new AgentHubJsonStore(testStatePath)
  store.replaceContacts(adapters.map((adapter) => adapter.contact))
  const seeded = store.seedIfEmpty(adapters.map((adapter) => adapter.contact))
  assert.equal(seeded.mode, 'group', 'seed conversation should demonstrate group chat')
  assert.ok(store.snapshot().contacts.every((contact) => contact.capabilityTags.length > 0), 'contacts need capability tags')

  const orchestrator = new AgentHubOrchestrator(adapters)
  const mentionResult = await orchestrator.run({
    conversation: seeded,
    messages: store.listMessages(seeded.id),
    text: '@Claude Code @Codex @OpenCode build an AgentHub IM workspace with diff, web preview, deployment and source zip artifacts',
  })
  store.addMessages([
    mentionResult.userMessage,
    ...mentionResult.agentMessages,
    ...(mentionResult.orchestratorMessage ? [mentionResult.orchestratorMessage] : []),
  ])

  assert.equal(mentionResult.dispatchPlan.length, 3, 'explicit @ mentions should dispatch to three agents')
  assert.equal(mentionResult.agentMessages.length, 3, 'each dispatched agent should reply')
  const artifactTypes = new Set<string>(mentionResult.agentMessages.flatMap((message) => message.artifacts.map((artifact) => artifact.type)))
  for (const expected of ['code', 'web-preview', 'image', 'diff', 'status', 'document', 'deployment', 'file', 'ppt']) {
    assert.ok(artifactTypes.has(expected), `missing inline artifact type: ${expected}`)
  }
  const artifactTitles = new Set<string>(mentionResult.agentMessages.flatMap((message) => message.artifacts.map((artifact) => artifact.title)))
  assert.ok(artifactTitles.has('agenthub-static-site.zip'), 'deployment flow should include a static site package')
  assert.ok(artifactTitles.has('agenthub-container.Dockerfile'), 'deployment flow should include a container recipe')
  assert.ok(mentionResult.orchestratorMessage, 'group chat should produce an Orchestrator summary')

  const replyResult = await orchestrator.run({
    conversation: seeded,
    messages: store.listMessages(seeded.id),
    text: 'Reply to the previous orchestration result with a follow-up.',
    replyToMessageId: mentionResult.agentMessages[0].id,
    quote: mentionResult.agentMessages[0].text.slice(0, 80),
  })
  assert.equal(replyResult.userMessage.replyToMessageId, mentionResult.agentMessages[0].id, 'reply action should preserve reply target id')
  assert.ok(replyResult.userMessage.quote, 'reply action should preserve quoted context')

  const autoConversation = store.createConversation({
    title: 'Auto dispatch regression',
    mode: 'group',
    agentIds: adapters.map((adapter) => adapter.contact.id),
  })
  const autoResult = await orchestrator.run({
    conversation: autoConversation,
    messages: store.listMessages(autoConversation.id),
    text: 'Need a UI preview and deployment workflow for the multi session chat product',
  })
  const autoAgents = new Set(autoResult.dispatchPlan.map((step) => step.agentId))
  assert.ok(autoAgents.has('claude-code'), 'UI requests should auto-dispatch to Claude Code')
  assert.ok(autoAgents.has('opencode'), 'deployment requests should auto-dispatch to OpenCode')

  const singleConversation = store.createConversation({
    title: 'Codex single chat',
    mode: 'single',
    agentIds: ['codex'],
  })
  const singleResult = await orchestrator.run({
    conversation: singleConversation,
    messages: [],
    text: 'Generate a TypeScript diff and tests',
  })
  assert.deepEqual(singleResult.dispatchPlan.map((step) => step.agentId), ['codex'], 'single chat should route to the selected agent')

  const selectedCodeResult = await orchestrator.run({
    conversation: singleConversation,
    messages: [],
    text: 'Modify the selected code locally',
    quote: 'export function ArtifactActions() {}',
  })
  assert.match(selectedCodeResult.agentMessages[0]?.text ?? '', /选中的代码片段/, 'quoted artifact selection should be passed to the Agent context')

  const customAdapter = createCustomAgentAdapter({
    name: 'QA Agent',
    systemPrompt: 'Review AgentHub acceptance criteria and report gaps.',
    toolset: ['read_project', 'run_tests'],
    capabilityTags: ['qa', 'acceptance'],
  })
  orchestrator.addAdapter(customAdapter)
  store.upsertContact(customAdapter.contact)
  const customConversation = store.createConversation({
    title: 'Custom QA review',
    mode: 'single',
    agentIds: [customAdapter.contact.id],
  })
  const customResult = await orchestrator.run({
    conversation: customConversation,
    messages: [],
    text: 'Check whether the product covers the Word requirements',
  })
  assert.equal(customResult.agentMessages[0]?.senderId, customAdapter.contact.id, 'custom Agent should run through the same adapter layer')

  const bridgeScript = "let data='';process.stdin.on('data',chunk=>data+=chunk);process.stdin.on('end',()=>{const payload=JSON.parse(data);process.stdout.write(JSON.stringify({text:'bridge:'+payload.text,artifacts:[]}));});"
  const processAdapter = createProcessAgentHubAdapter({
    contact: adapters[0].contact,
    command: `${JSON.stringify(process.execPath)} -e ${JSON.stringify(bridgeScript)}`,
    timeoutMs: 5_000,
  })
  const bridgeResult = await processAdapter.run('process bridge smoke', {
    conversation: seeded,
    messages: [],
    contact: adapters[0].contact,
  })
  assert.equal(bridgeResult.text, 'bridge:process bridge smoke', 'process adapter should bridge a real external command through stdin/stdout')

  const unstableAdapter = new ScriptedAgentHubAdapter(
    {
      id: 'unstable-agent',
      platform: 'custom',
      name: 'Unstable Agent',
      avatar: 'UA',
      description: 'Test adapter that fails so Orchestrator downgrade behavior is provable.',
      capabilityTags: ['failure-test'],
      systemPrompt: 'Throw during test.',
      toolset: ['throw'],
      enabled: true,
      createdAt: new Date().toISOString(),
    },
    async () => {
      throw new Error('simulated adapter failure')
    },
  )
  const downgradeOrchestrator = new AgentHubOrchestrator([unstableAdapter])
  const downgradeConversation = store.createConversation({
    title: 'Failure downgrade regression',
    mode: 'group',
    agentIds: [unstableAdapter.contact.id],
  })
  const downgradeResult = await downgradeOrchestrator.run({
    conversation: downgradeConversation,
    messages: [],
    text: '@unstable-agent please fail for downgrade verification',
  })
  assert.equal(downgradeResult.agentMessages[0]?.metadata?.failed, true, 'failed adapter should be marked on the agent message')
  assert.equal(downgradeResult.agentMessages[0]?.artifacts[0]?.status, 'failed', 'failed adapter should emit a failed status artifact')
  assert.match(downgradeResult.orchestratorMessage?.text ?? '', /降级处理/, 'group summary should report downgrade handling')

  const diffA = createDiffTestAdapter('diff-a', 'Diff A')
  const diffB = createDiffTestAdapter('diff-b', 'Diff B')
  const conflictOrchestrator = new AgentHubOrchestrator([diffA, diffB])
  const conflictConversation = store.createConversation({
    title: 'Diff conflict regression',
    mode: 'group',
    agentIds: [diffA.contact.id, diffB.contact.id],
  })
  const conflictResult = await conflictOrchestrator.run({
    conversation: conflictConversation,
    messages: [],
    text: '@diff-a @diff-b both propose diffs for conflict verification',
  })
  assert.equal(conflictResult.agentMessages.flatMap((message) => message.artifacts.filter((artifact) => artifact.type === 'diff')).length, 2, 'test setup should produce two diff artifacts')
  assert.equal(conflictResult.orchestratorMessage?.artifacts[0]?.title, '代码冲突处理', 'multiple diffs should create a conflict status artifact')

  const messageToPin = mentionResult.userMessage
  store.pinMessage(seeded.id, messageToPin.id, true)
  store.pinConversation(seeded.id, true)
  assert.ok(store.getConversation(seeded.id).pinnedMessageIds.includes(messageToPin.id), 'messages should support long-context pinning')
  assert.ok(store.searchConversations('AgentHub IM workspace').some((conversation) => conversation.id === seeded.id), 'conversation search should include message text')
  store.archiveConversation(autoConversation.id, true)
  assert.equal(store.getConversation(autoConversation.id).archived, true, 'conversation archive should persist')

  const finalState = store.snapshot()
  assert.ok(finalState.conversations.length >= 4, 'parallel sessions need multiple persisted conversations')
  assert.ok(finalState.messages.length >= 5, 'conversation history should be persisted across turns')

  rmSync(testStatePath, { force: true })
  console.log('AgentHub acceptance checks passed')
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exit(1)
})

function createDiffTestAdapter(id: string, name: string): ScriptedAgentHubAdapter {
  return new ScriptedAgentHubAdapter(
    {
      id,
      platform: 'custom',
      name,
      avatar: name.slice(0, 2).toUpperCase(),
      description: 'Test adapter that emits a diff artifact for conflict handling.',
      capabilityTags: ['diff-test'],
      systemPrompt: 'Return one diff artifact.',
      toolset: ['diff'],
      enabled: true,
      createdAt: new Date().toISOString(),
    },
    async (_text, context) => ({
      agentId: context.contact.id,
      agentName: context.contact.name,
      text: `${context.contact.name} proposed a test diff.`,
      artifacts: [{
        id: createAgentHubId(`artifact-${id}`),
        type: 'diff',
        title: `${id}.diff`,
        summary: 'Synthetic diff artifact for conflict handling verification.',
        language: 'diff',
        content: `diff --git a/${id}.ts b/${id}.ts\n+export const ${id.replace('-', '')} = true\n`,
        actions: ['preview', 'apply-diff'],
        version: 1,
      }],
    }),
  )
}
