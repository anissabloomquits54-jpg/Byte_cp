#!/usr/bin/env node

import React from 'react'
import { render, Box, Text, useInput, useApp } from 'ink'
import TextInput from 'ink-text-input'
import { randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, extname, isAbsolute, join, resolve } from 'node:path'

import {
  Agent,
  ByteOS,
  createCopilot,
  registerAnthropicProvider,
  registerProvider,
} from './index.ts'
import { executeShellCommand } from './pepa/command-service.ts'
import type { PepaShellCommandResult } from './pepa/shell-types.ts'
import {
  getPepaPicoRuntimeSnapshot,
  openPepaPicoTerminalRuntime,
  runPepaPicoTerminalInput,
} from './pepapico.ts'
import type {
  PepaPicoRuntimeSnapshot,
  PepaPicoTerminalInputResult,
} from './pepapico.ts'
import type {
  AgentLoopResult,
  ChatMessage,
  ModelProvider,
  Tool,
  WorkNode,
  WorkTreeState,
} from './index.ts'
import { PepacooWorkspace, resolveModelDefinition } from './workspace.ts'
import type { ProvidersConfig, WorkspaceModelDefinition } from './workspace.ts'

const h = React.createElement

type ChatMode = 'agent' | 'ask' | 'plan'
type ThinkingMode = 'off' | 'low' | 'medium' | 'high' | 'xhigh'
type ComposerMode = 'chat' | 'attach' | 'session'
type AttachmentKind = 'text' | 'image' | 'binary'

interface GuiAttachment {
  id: string
  path: string
  name: string
  kind: AttachmentKind
  mime: string
  size: number
  addedAt: string
}

interface GuiTurn {
  id: string
  ref: string
  nodeId: string
  agentId: string
  sessionId: string
  sessionName: string
  branchId: string
  branchName: string
  turnIndex: number
  createdAt: string
  parentTurnId?: string
  mode: ChatMode
  thinking: ThinkingMode
  modelId: string
  user: string
  assistant: string
  attachments: GuiAttachment[]
  beforeMessages: ChatMessage[]
  afterMessages: ChatMessage[]
  totalTokens: number
  toolUses: number
  durationMs: number
}

interface GuiBranch {
  id: string
  name: string
  rootTurnId?: string
  headTurnId?: string
  createdAt: string
}

interface GuiSession {
  id: string
  name: string
  nodeId: string
  agentId: string
  activeBranchId: string
  branches: GuiBranch[]
  turns: GuiTurn[]
  createdAt: string
  updatedAt: string
}

interface GuiHistoryFile {
  version: string
  activeSessionId: string
  updatedAt: string
  sessions: GuiSession[]
}

interface RuntimeBundle {
  ws: PepacooWorkspace
  os: ByteOS
  agent: Agent
  workTreeState: WorkTreeState
  focusedNode: WorkNode
  modelIds: string[]
  modelId: string
  modelDefinition: WorkspaceModelDefinition
  historyFile: GuiHistoryFile
}

const TEXT_ATTACHMENT_MAX_CHARS = 60_000
const MAX_VISIBLE_TURNS = 9
const GUI_ADAPTER_COMMANDS = ['/fork', '/restore', '/session']

function parseProjectPath(): string {
  const args = process.argv.slice(2)
  const projectFlag = args.findIndex((arg) => arg === '--project' || arg === '-p')
  if (projectFlag >= 0 && args[projectFlag + 1]) return resolve(args[projectFlag + 1])
  const positional = args.find((arg) => !arg.startsWith('-'))
  return resolve(positional ?? '.')
}

function resolveSecret(value: string | undefined): string {
  if (!value) return ''
  const trimmed = value.trim()
  if (trimmed.startsWith('${') && trimmed.endsWith('}')) {
    return process.env[trimmed.slice(2, -1)] ?? ''
  }
  return trimmed
}

function createWorkspaceProvider(providers: ProvidersConfig, providerName: string): ModelProvider {
  const providerConfig = providers.providers[providerName]
  if (!providerConfig) throw new Error(`Provider 未配置: ${providerName}`)

  if (providerConfig.type === 'copilot') {
    const token = resolveSecret(providerConfig.token ?? providerConfig.apiKey)
    if (!token) throw new Error(`Provider ${providerName} 缺少 token`)
    return createCopilot(token)
  }

  const apiKey = resolveSecret(providerConfig.apiKey)
  if (!apiKey) throw new Error(`Provider ${providerName} 缺少 apiKey`)

  if (providerConfig.type === 'anthropic-compatible') {
    if (!providerConfig.baseUrl) throw new Error(`Provider ${providerName} 缺少 baseUrl`)
    return registerAnthropicProvider(providerName, {
      apiKey,
      baseURL: providerConfig.baseUrl,
    })
  }

  if (providerConfig.type === 'openrouter') {
    return registerProvider(providerName, {
      apiKey,
      baseURL: providerConfig.baseUrl ?? 'https://openrouter.ai/api/v1',
      headers: {
        'HTTP-Referer': 'https://byte-cp.local',
        'X-Title': 'Byte_cp',
      },
    })
  }

  if (providerConfig.type === 'openai-compatible') {
    if (!providerConfig.baseUrl) throw new Error(`Provider ${providerName} 缺少 baseUrl`)
    return registerProvider(providerName, {
      apiKey,
      baseURL: providerConfig.baseUrl,
    })
  }

  throw new Error(`GUI chat 暂不支持 Provider 类型: ${providerConfig.type}`)
}

function getHistoryPath(ws: PepacooWorkspace): string {
  return join(ws.pepacooDir, 'gui-sessions.json')
}

function createDefaultGuiSession(nodeId: string, agentId: string): GuiSession {
  const now = new Date().toISOString()
  return {
    id: `session-${randomUUID().slice(0, 8)}`,
    name: 'main',
    nodeId,
    agentId,
    activeBranchId: 'b0',
    branches: [{ id: 'b0', name: 'main', createdAt: now }],
    turns: [],
    createdAt: now,
    updatedAt: now,
  }
}

function loadGuiHistory(ws: PepacooWorkspace, nodeId: string, agentId: string): GuiHistoryFile {
  const filePath = getHistoryPath(ws)
  if (existsSync(filePath)) {
    try {
      const parsed = JSON.parse(readFileSync(filePath, 'utf-8')) as GuiHistoryFile
      if (parsed.sessions?.length) return parsed
    } catch {
      // fall through to fresh history
    }
  }

  const session = createDefaultGuiSession(nodeId, agentId)
  return {
    version: '0.1.0',
    activeSessionId: session.id,
    updatedAt: new Date().toISOString(),
    sessions: [session],
  }
}

function saveGuiHistory(ws: PepacooWorkspace, history: GuiHistoryFile): void {
  mkdirSync(ws.pepacooDir, { recursive: true })
  writeFileSync(getHistoryPath(ws), JSON.stringify({
    ...history,
    updatedAt: new Date().toISOString(),
  }, null, 2), 'utf-8')
}

function ensureActiveSession(history: GuiHistoryFile, nodeId: string, agentId: string): GuiSession {
  let session = history.sessions.find((entry) => entry.id === history.activeSessionId)
  if (!session) {
    session = createDefaultGuiSession(nodeId, agentId)
    history.sessions.unshift(session)
    history.activeSessionId = session.id
  }
  return session
}

async function createRuntimeBundle(projectPath: string): Promise<RuntimeBundle> {
  const opened = await openPepaPicoTerminalRuntime(projectPath, {
    clientKind: 'legacy-gui',
    clientLabel: 'Legacy GUI',
  })
  const runtimeSession = opened.session
  const snapshot = opened.snapshot
  const models = runtimeSession.ws.getModels()
  const modelIds = Object.keys(models.models)
  const modelId = snapshot.modelId ?? models.coordinator.modelId
  const modelDefinition = resolveModelDefinition(models, modelId)
  const focusedNode = runtimeSession.workTreeKernel.getNode(snapshot.focusedNodeId)
    ?? runtimeSession.workTreeKernel.getRootNode()
  const historyFile = loadGuiHistory(runtimeSession.ws, focusedNode.id, runtimeSession.coordinator.id)
  const session = ensureActiveSession(historyFile, focusedNode.id, runtimeSession.coordinator.id)
  const activeBranch = session.branches.find((branch) => branch.id === session.activeBranchId) ?? session.branches[0]
  const headTurn = activeBranch?.headTurnId
    ? session.turns.find((turn) => turn.id === activeBranch.headTurnId)
    : undefined
  if (headTurn) runtimeSession.coordinator.messages = cloneMessages(headTurn.afterMessages)

  return {
    ws: runtimeSession.ws,
    os: runtimeSession.os,
    agent: runtimeSession.coordinator,
    workTreeState: snapshot.workTreeState,
    focusedNode,
    modelIds,
    modelId,
    modelDefinition,
    historyFile,
  }
}

function applyRuntimeSnapshot(runtime: RuntimeBundle, snapshot: PepaPicoRuntimeSnapshot): RuntimeBundle {
  const models = runtime.ws.getModels()
  const modelId = snapshot.modelId ?? runtime.modelId
  return {
    ...runtime,
    workTreeState: snapshot.workTreeState,
    focusedNode: snapshot.workTreeState.nodes[snapshot.focusedNodeId] ?? runtime.focusedNode,
    modelId,
    modelDefinition: resolveModelDefinition(models, modelId),
  }
}

function buildGuiSystemPrompt(ws: PepacooWorkspace, tree: WorkTreeState): string {
  const meta = ws.getMeta()
  const memory = ws.loadAutoMemory()
  return [
    ws.getAgentsConfig().coordinatorPrompt,
    '# Pepa GUI Client Context',
    '- 当前入口是 Pepa terminal GUI，不是传统 line REPL。',
    '- 每次用户与 agent 的交互都会记录为一个可 fork / restore 的 turn checkpoint。',
    '- 回答要简洁，中文优先；涉及命令时只引用真实可用命令。',
    '',
    '## Project',
    `- name: ${meta.projectName}`,
    `- path: ${meta.projectPath}`,
    `- rootNodeId: ${tree.rootNodeId}`,
    '',
    '## Memory Entrypoint',
    memory.entrypointContent.slice(0, 8000),
  ].join('\n')
}

function cloneMessages(messages: ChatMessage[]): ChatMessage[] {
  return JSON.parse(JSON.stringify(messages)) as ChatMessage[]
}

function getModeScopedTools(agent: Agent, mode: ChatMode): Tool[] {
  if (mode === 'agent') return [...agent.tools]
  if (mode === 'ask') return []
  return agent.tools.filter((tool) => tool.readOnly && tool.name !== 'sub_agent')
}

async function runAgentTurn(agent: Agent, os: ByteOS, message: string, context: string, mode: ChatMode): Promise<AgentLoopResult> {
  const originalTools = [...agent.tools]
  const scopedTools = getModeScopedTools(agent, mode)
  agent.tools.splice(0, agent.tools.length, ...scopedTools)
  try {
    return await os.run(agent, message, { context })
  } finally {
    agent.tools.splice(0, agent.tools.length, ...originalTools)
  }
}

function inferAttachmentKind(pathValue: string): AttachmentKind {
  const ext = extname(pathValue).toLowerCase()
  if (['.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg'].includes(ext)) return 'image'
  if (isTextAttachment(pathValue)) return 'text'
  return 'binary'
}

function inferAttachmentMime(pathValue: string): string {
  const ext = extname(pathValue).toLowerCase()
  const mimes: Record<string, string> = {
    '.txt': 'text/plain',
    '.md': 'text/markdown',
    '.json': 'application/json',
    '.jsonl': 'application/jsonl',
    '.ts': 'text/typescript',
    '.tsx': 'text/typescript',
    '.js': 'text/javascript',
    '.jsx': 'text/javascript',
    '.py': 'text/x-python',
    '.css': 'text/css',
    '.html': 'text/html',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.svg': 'image/svg+xml',
  }
  return mimes[ext] ?? 'application/octet-stream'
}

function isTextAttachment(pathValue: string): boolean {
  return [
    '.txt', '.md', '.markdown', '.json', '.jsonl', '.yaml', '.yml', '.toml', '.xml', '.html', '.css',
    '.js', '.jsx', '.ts', '.tsx', '.py', '.rs', '.go', '.java', '.c', '.cpp', '.h', '.hpp', '.cs',
    '.rb', '.php', '.sh', '.ps1', '.bat', '.sql', '.csv', '.log', '.env', '.gitignore', '.dockerfile',
  ].includes(extname(pathValue).toLowerCase())
}

function createAttachment(projectPath: string, rawPath: string): GuiAttachment {
  const cleaned = rawPath.trim().replace(/^['"]|['"]$/g, '')
  const absPath = isAbsolute(cleaned) ? cleaned : resolve(projectPath, cleaned)
  if (!existsSync(absPath)) throw new Error(`附件不存在: ${cleaned}`)
  const stat = statSync(absPath)
  if (!stat.isFile()) throw new Error(`附件必须是文件: ${cleaned}`)
  return {
    id: randomUUID(),
    path: absPath,
    name: basename(absPath),
    kind: inferAttachmentKind(absPath),
    mime: inferAttachmentMime(absPath),
    size: stat.size,
    addedAt: new Date().toISOString(),
  }
}

function formatAttachmentContext(attachments: GuiAttachment[]): string {
  if (attachments.length === 0) return ''
  const lines = ['## Attachments']
  for (const attachment of attachments) {
    lines.push(`- ${attachment.name}: kind=${attachment.kind} mime=${attachment.mime} size=${attachment.size} path=${attachment.path}`)
    if (attachment.kind === 'text') {
      try {
        const content = readFileSync(attachment.path, 'utf-8')
        lines.push('', `### ${attachment.name}`, '```text', content.slice(0, TEXT_ATTACHMENT_MAX_CHARS), '```')
      } catch (error) {
        lines.push(`  readError=${error instanceof Error ? error.message : String(error)}`)
      }
    }
  }
  return lines.join('\n')
}

function buildTurnRef(agentName: string, sessionName: string, branchId: string, turnIndex: number): string {
  const agentShort = agentName.replace(/-gui-root$/, '').replace(/[^a-zA-Z0-9_-]+/g, '-').slice(0, 18) || 'agent'
  return `${agentShort}@${sessionName}/${branchId}#${String(turnIndex).padStart(2, '0')}`
}

function formatTime(value: string): string {
  return value.slice(0, 19).replace('T', ' ')
}

function findTurnByRef(history: GuiHistoryFile, ref: string): { session: GuiSession; turn: GuiTurn } | null {
  for (const session of history.sessions) {
    const turn = session.turns.find((item) => item.ref === ref || item.id === ref)
    if (turn) return { session, turn }
  }
  return null
}

function appendTurn(history: GuiHistoryFile, session: GuiSession, turn: GuiTurn): GuiHistoryFile {
  const nextSessions = history.sessions.map((item) => {
    if (item.id !== session.id) return item
    const branches = item.branches.map((branch) => branch.id === turn.branchId
      ? { ...branch, headTurnId: turn.id }
      : branch)
    return {
      ...item,
      activeBranchId: turn.branchId,
      branches,
      turns: [...item.turns, turn],
      updatedAt: turn.createdAt,
    }
  })
  return { ...history, activeSessionId: session.id, sessions: nextSessions, updatedAt: new Date().toISOString() }
}

function createSession(history: GuiHistoryFile, nodeId: string, agentId: string, name: string): GuiHistoryFile {
  const session = createDefaultGuiSession(nodeId, agentId)
  session.name = name.trim() || `session-${history.sessions.length + 1}`
  return {
    ...history,
    activeSessionId: session.id,
    sessions: [session, ...history.sessions],
    updatedAt: new Date().toISOString(),
  }
}

function createBranchFromTurn(history: GuiHistoryFile, target: GuiSession, turn: GuiTurn, name?: string): GuiHistoryFile {
  const branchId = `b${target.branches.length}`
  const branch: GuiBranch = {
    id: branchId,
    name: name?.trim() || `fork-${turn.turnIndex}`,
    rootTurnId: turn.id,
    headTurnId: turn.id,
    createdAt: new Date().toISOString(),
  }
  return {
    ...history,
    activeSessionId: target.id,
    sessions: history.sessions.map((session) => session.id === target.id
      ? { ...session, activeBranchId: branchId, branches: [...session.branches, branch], updatedAt: branch.createdAt }
      : session),
    updatedAt: new Date().toISOString(),
  }
}

function restoreTurn(history: GuiHistoryFile, target: GuiSession, turn: GuiTurn): GuiHistoryFile {
  return {
    ...history,
    activeSessionId: target.id,
    sessions: history.sessions.map((session) => {
      if (session.id !== target.id) return session
      return {
        ...session,
        activeBranchId: turn.branchId,
        branches: session.branches.map((branch) => branch.id === turn.branchId ? { ...branch, headTurnId: turn.id } : branch),
        updatedAt: new Date().toISOString(),
      }
    }),
    updatedAt: new Date().toISOString(),
  }
}

function modeLabel(mode: ChatMode): string {
  if (mode === 'agent') return 'Agent'
  if (mode === 'ask') return 'Ask'
  return 'Plan'
}

function Button(props: { active?: boolean; label: string; shortcut?: string }) {
  return h(Text, { color: props.active ? 'black' : 'cyan', backgroundColor: props.active ? 'cyan' : undefined },
    ` ${props.shortcut ? `[${props.shortcut}] ` : ''}${props.label} `,
  )
}

function Header(props: { projectName: string; nodeLabel: string; mode: ChatMode; workspacePath: string }) {
  return h(Box, { flexDirection: 'column', borderStyle: 'single', borderColor: 'cyan', paddingX: 1 },
    h(Box, null,
      h(Text, { color: 'magenta', bold: true }, 'Pepa'),
      h(Text, null, ` (${props.projectName})`),
      h(Text, { color: 'cyan' }, `[${props.nodeLabel}]`),
      h(Text, { color: 'yellow' }, `{${props.mode}}`),
      h(Text, { color: 'gray' }, ` ${props.workspacePath} >`),
    ),
  )
}

function LeftPane(props: { history: GuiHistoryFile; activeSession: GuiSession; tree: WorkTreeState }) {
  const root = props.tree.nodes[props.tree.rootNodeId]
  const activeBranch = props.activeSession.branches.find((branch) => branch.id === props.activeSession.activeBranchId)
  return h(Box, { flexDirection: 'column', width: 28, borderStyle: 'single', borderColor: 'gray', paddingX: 1 },
    h(Text, { bold: true, color: 'cyan' }, 'WorkTree'),
    h(Text, null, `${root?.name ?? props.tree.rootNodeId}`),
    h(Text, { color: 'gray' }, `nodes ${Object.keys(props.tree.nodes).length}`),
    h(Text, null, ''),
    h(Text, { bold: true, color: 'cyan' }, 'Node Session'),
    h(Text, null, `+ ${props.activeSession.name}`),
    h(Text, { color: 'gray' }, `branch ${activeBranch?.id ?? 'b0'} ${activeBranch?.name ?? ''}`),
    h(Text, { color: 'gray' }, `turns ${props.activeSession.turns.length}`),
    h(Text, null, ''),
    h(Text, { color: 'gray' }, '[n] add session'),
    h(Text, { color: 'gray' }, '[h] session history'),
    h(Text, null, ''),
    h(Text, { bold: true, color: 'cyan' }, 'Sessions'),
    ...props.history.sessions.slice(0, 6).map((session) => h(Text, {
      key: session.id,
      color: session.id === props.activeSession.id ? 'green' : 'white',
    }, `${session.id === props.activeSession.id ? '>' : ' '} ${session.name}`)),
  )
}

function TurnView(props: { turns: GuiTurn[]; selectedTurnId: string | null }) {
  if (props.turns.length === 0) {
    return h(Box, { flexDirection: 'column', paddingX: 1 },
      h(Text, { color: 'gray' }, '还没有对话。输入消息后，每一轮末尾都会出现可操作 checkpoint。'),
    )
  }
  const visible = props.turns.slice(-MAX_VISIBLE_TURNS)
  return h(Box, { flexDirection: 'column', paddingX: 1 },
    ...visible.map((turn) => {
      const selected = turn.id === props.selectedTurnId
      const userText = turn.user.replace(/\s+/g, ' ').slice(0, 140)
      const assistantText = turn.assistant.replace(/\s+/g, ' ').slice(0, 260)
      return h(Box, { key: turn.id, flexDirection: 'column', marginBottom: 1 },
        h(Text, { color: selected ? 'black' : 'gray', backgroundColor: selected ? 'yellow' : undefined },
          `${selected ? '>' : ' '} ${turn.ref}  ${formatTime(turn.createdAt)}  ${turn.mode}  ${turn.modelId}`,
        ),
        h(Text, { color: 'cyan' }, `U: ${userText}`),
        h(Text, null, `A: ${assistantText}`),
        h(Text, { color: selected ? 'yellow' : 'gray' },
          `   ${selected ? '[r] 还原检查点   [f] fork' : '还原检查点 | fork'}   tokens=${turn.totalTokens} tools=${turn.toolUses} attachments=${turn.attachments.length}`,
        ),
      )
    }),
  )
}

function CenterPane(props: {
  activeSession: GuiSession
  selectedTurnId: string | null
  status: string
}) {
  return h(Box, { flexDirection: 'column', flexGrow: 1, borderStyle: 'single', borderColor: 'gray' },
    h(Box, { paddingX: 1, justifyContent: 'space-between' },
      h(Text, { bold: true, color: 'cyan' }, 'Conversation'),
      h(Text, { color: 'gray' }, props.status),
    ),
    h(TurnView, { turns: props.activeSession.turns, selectedTurnId: props.selectedTurnId }),
  )
}

function RightPane(props: {
  mode: ChatMode
  modelId: string
  modelIds: string[]
  thinking: ThinkingMode
  attachments: GuiAttachment[]
}) {
  return h(Box, { flexDirection: 'column', width: 30, borderStyle: 'single', borderColor: 'gray', paddingX: 1 },
    h(Text, { bold: true, color: 'cyan' }, 'Mode'),
    h(Box, null,
      h(Button, { shortcut: '1', label: 'Agent', active: props.mode === 'agent' }),
      h(Text, null, ' '),
      h(Button, { shortcut: '2', label: 'Ask', active: props.mode === 'ask' }),
    ),
    h(Box, null, h(Button, { shortcut: '3', label: 'Plan', active: props.mode === 'plan' })),
    h(Text, null, ''),
    h(Text, { bold: true, color: 'cyan' }, 'Model'),
    h(Text, null, props.modelId),
    h(Text, { color: 'gray' }, `[m] next (${props.modelIds.length})`),
    h(Text, null, ''),
    h(Text, { bold: true, color: 'cyan' }, 'Thinking'),
    h(Text, null, props.thinking),
    h(Text, { color: 'gray' }, '[t] off/low/medium/high/xhigh'),
    h(Text, null, ''),
    h(Text, { bold: true, color: 'cyan' }, 'Attachments'),
    props.attachments.length === 0
      ? h(Text, { color: 'gray' }, 'none')
      : null,
    ...props.attachments.slice(0, 6).map((item) => h(Text, { key: item.id }, `${item.kind} ${item.name}`)),
    h(Text, { color: 'gray' }, '[a] paste/drop path'),
    h(Text, { color: 'gray' }, '[x] clear attachments'),
  )
}

function Composer(props: {
  mode: ComposerMode
  value: string
  onChange: (value: string) => void
  onSubmit: (value: string) => void
}) {
  const label = props.mode === 'attach'
    ? 'Attachment path'
    : props.mode === 'session'
      ? 'New session'
      : 'Message'
  const placeholder = props.mode === 'attach'
    ? '拖入/粘贴文件路径后 Enter'
    : props.mode === 'session'
      ? 'session name'
      : '输入消息；/help /mode /thinking /fork <ref> /restore <ref> /attach <path>'
  return h(Box, { borderStyle: 'single', borderColor: props.mode === 'chat' ? 'cyan' : 'yellow', paddingX: 1 },
    h(Text, { color: 'gray' }, `${label}: `),
    h(TextInput, {
      value: props.value,
      onChange: props.onChange,
      onSubmit: props.onSubmit,
      placeholder,
    }),
  )
}

function HelpLine() {
  return h(Text, { color: 'gray' }, 'keys: 1/2/3 mode  m model  t thinking  /help commands  a attach  n new session  up/down select turn  r restore  f fork  q quit')
}

function PepaGuiApp() {
  const { exit } = useApp()
  const [runtime, setRuntime] = React.useState<RuntimeBundle | null>(null)
  const [error, setError] = React.useState<string | null>(null)
  const [mode, setMode] = React.useState<ChatMode>('agent')
  const [thinking, setThinking] = React.useState<ThinkingMode>('off')
  const [modelId, setModelId] = React.useState('')
  const [composerMode, setComposerMode] = React.useState<ComposerMode>('chat')
  const [input, setInput] = React.useState('')
  const [attachments, setAttachments] = React.useState<GuiAttachment[]>([])
  const [history, setHistory] = React.useState<GuiHistoryFile | null>(null)
  const [selectedTurnId, setSelectedTurnId] = React.useState<string | null>(null)
  const [status, setStatus] = React.useState('booting')
  const [processing, setProcessing] = React.useState(false)

  React.useEffect(() => {
    let disposed = false
    void (async () => {
      try {
        const bundle = await createRuntimeBundle(parseProjectPath())
        if (disposed) return
        setRuntime(bundle)
        setHistory(bundle.historyFile)
        setModelId(bundle.modelId)
        const activeSession = ensureActiveSession(bundle.historyFile, bundle.focusedNode.id, bundle.agent.id)
        const lastTurn = activeSession.turns[activeSession.turns.length - 1]
        setSelectedTurnId(lastTurn?.id ?? null)
        setStatus('ready')
      } catch (err) {
        if (disposed) return
        setError(err instanceof Error ? err.message : String(err))
        setStatus('error')
      }
    })()
    return () => { disposed = true }
  }, [])

  const activeSession = React.useMemo(() => {
    if (!runtime || !history) return null
    return ensureActiveSession(history, runtime.focusedNode.id, runtime.agent.id)
  }, [runtime, history])

  function commitHistory(next: GuiHistoryFile): void {
    if (!runtime) return
    saveGuiHistory(runtime.ws, next)
    setHistory(next)
  }

  function setAgentModel(nextModelId: string): void {
    if (!runtime) return
    const models = runtime.ws.getModels()
    const definition = resolveModelDefinition(models, nextModelId)
    const provider = createWorkspaceProvider(runtime.ws.getProviders(), definition.provider)
    runtime.agent.provider = provider
    runtime.agent.model = definition.name
    runtime.modelId = nextModelId
    runtime.modelDefinition = definition
    setRuntime({ ...runtime })
    setModelId(nextModelId)
    setStatus(`model -> ${nextModelId}`)
  }

  function selectRelativeTurn(delta: number): void {
    if (!activeSession || activeSession.turns.length === 0) return
    const currentIndex = selectedTurnId
      ? activeSession.turns.findIndex((turn) => turn.id === selectedTurnId)
      : activeSession.turns.length - 1
    const nextIndex = Math.max(0, Math.min(activeSession.turns.length - 1, currentIndex + delta))
    setSelectedTurnId(activeSession.turns[nextIndex]?.id ?? null)
  }

  function selectedTurn(): GuiTurn | null {
    if (!activeSession || !selectedTurnId) return null
    return activeSession.turns.find((turn) => turn.id === selectedTurnId) ?? null
  }

  function applyShellCommandResult(result: PepaShellCommandResult): boolean {
    if (!result.handled && !result.passthrough) return false
    if (result.statePatch?.chatMode) setMode(result.statePatch.chatMode)
    if (result.statePatch?.thinkingMode) setThinking(result.statePatch.thinkingMode)
    if (result.output) {
      const firstLine = result.output.text.split(/\r?\n/)[0] ?? result.output.text
      setStatus(result.output.title ? `${result.output.title}: ${firstLine}` : firstLine)
      if (result.output.kind === 'error') setError(result.output.text)
      else setError(null)
    }
    return true
  }

  function forkTurn(turn: GuiTurn, name?: string): void {
    if (!runtime || !history) return
    const resolved = history.sessions.find((session) => session.id === turn.sessionId)
    if (!resolved) return
    runtime.agent.messages = cloneMessages(turn.afterMessages)
    const next = createBranchFromTurn(history, resolved, turn, name)
    commitHistory(next)
    setSelectedTurnId(turn.id)
    setStatus(`forked ${turn.ref}`)
  }

  function restoreSelected(turn: GuiTurn): void {
    if (!runtime || !history) return
    const resolved = history.sessions.find((session) => session.id === turn.sessionId)
    if (!resolved) return
    runtime.agent.messages = cloneMessages(turn.afterMessages)
    const next = restoreTurn(history, resolved, turn)
    commitHistory(next)
    setSelectedTurnId(turn.id)
    setStatus(`restored ${turn.ref}`)
  }

  function applyPicoResult(result: PepaPicoTerminalInputResult): RuntimeBundle | null {
    if (!runtime) return null
    const nextRuntime = applyRuntimeSnapshot(runtime, result.snapshot)
    setRuntime(nextRuntime)
    setMode(result.snapshot.chatMode)
    setModelId(nextRuntime.modelId)
    return nextRuntime
  }

  function appendTerminalTurn(message: string, result: PepaPicoTerminalInputResult, nextRuntime: RuntimeBundle): void {
    if (!history || !activeSession) return
    const output = (result.response ?? result.output ?? '').trim()
    const branch = activeSession.branches.find((item) => item.id === activeSession.activeBranchId) ?? activeSession.branches[0]
    const parentTurn = branch?.headTurnId ? activeSession.turns.find((turn) => turn.id === branch.headTurnId) : undefined
    const turnIndex = activeSession.turns.filter((turn) => turn.branchId === activeSession.activeBranchId).length + 1
    const turn: GuiTurn = {
      id: `turn-${randomUUID().slice(0, 10)}`,
      ref: buildTurnRef(nextRuntime.agent.name, activeSession.name, activeSession.activeBranchId, turnIndex),
      nodeId: result.nodeId ?? result.snapshot.focusedNodeId,
      agentId: result.agentId ?? nextRuntime.agent.id,
      sessionId: activeSession.id,
      sessionName: activeSession.name,
      branchId: activeSession.activeBranchId,
      branchName: branch?.name ?? activeSession.activeBranchId,
      turnIndex,
      createdAt: new Date().toISOString(),
      parentTurnId: parentTurn?.id,
      mode: result.snapshot.chatMode,
      thinking,
      modelId: nextRuntime.modelId,
      user: message,
      assistant: output || '(done)',
      attachments,
      beforeMessages: result.beforeMessages ?? cloneMessages(nextRuntime.agent.messages),
      afterMessages: result.afterMessages ?? cloneMessages(nextRuntime.agent.messages),
      totalTokens: result.totalTokens ?? 0,
      toolUses: result.toolUses ?? 0,
      durationMs: result.durationMs ?? 0,
    }
    const nextHistory = appendTurn(history, activeSession, turn)
    commitHistory(nextHistory)
    setSelectedTurnId(turn.id)
    const firstLine = output.split(/\r?\n/)[0] || result.kind
    setStatus(`${result.kind} ${firstLine.slice(0, 80)}`)
  }

  async function submitChat(value: string): Promise<void> {
    const message = value.trim()
    if (!message || !runtime || !history || !activeSession) return

    if (message.startsWith('/')) {
      await handleCommand(message)
      setInput('')
      return
    }

    setProcessing(true)
    setStatus('running')
    setInput('')
    try {
      const result = await runPepaPicoTerminalInput(message)
      const nextRuntime = applyPicoResult(result)
      if (nextRuntime) appendTerminalTurn(message, result, nextRuntime)
      setAttachments([])
    } catch (err) {
      setStatus('error')
      const detail = err instanceof Error ? err.message : String(err)
      setError(detail)
    } finally {
      setProcessing(false)
    }
  }

  async function handleCommand(commandLine: string): Promise<void> {
    if (!runtime || !history || !activeSession) return
    const [raw, ...args] = commandLine.slice(1).split(/\s+/)
    const command = raw.toLowerCase()
    if (command === 'thinking' || command === 'think') {
      const shellResult = executeShellCommand(commandLine, {
        host: 'terminal-gui',
        chatMode: mode,
        thinkingMode: thinking,
        modelId,
        projectPath: runtime.ws.projectPath,
        focusedNodeId: runtime.focusedNode.id,
      }, { adapterCommands: GUI_ADAPTER_COMMANDS })
      if (applyShellCommandResult(shellResult)) return
    }
    if (command === 'attach') {
      const pathValue = args.join(' ')
      if (!pathValue) { setComposerMode('attach'); return }
      try {
        const result = await runPepaPicoTerminalInput(commandLine)
        const nextRuntime = applyPicoResult(result)
        if (nextRuntime) appendTerminalTurn(commandLine, result, nextRuntime)
        setAttachments((items) => [...items, createAttachment(runtime.ws.projectPath, pathValue)])
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err))
      }
      return
    }
    if (command === 'fork') {
      const ref = args[0]
      const found = ref ? findTurnByRef(history, ref) : selectedTurn() ? { session: activeSession, turn: selectedTurn()! } : null
      if (found) forkTurn(found.turn, args.slice(1).join(' '))
      return
    }
    if (command === 'restore') {
      const ref = args[0]
      const found = ref ? findTurnByRef(history, ref) : selectedTurn() ? { session: activeSession, turn: selectedTurn()! } : null
      if (found) restoreSelected(found.turn)
      return
    }
    if (command === 'session') {
      const sub = args[0]
      if (sub === 'new') {
        const next = createSession(history, runtime.focusedNode.id, runtime.agent.id, args.slice(1).join(' ') || `session-${history.sessions.length + 1}`)
        runtime.agent.messages = []
        commitHistory(next)
        setSelectedTurnId(null)
      }
      if (sub === 'history') setStatus(`sessions ${history.sessions.length}, turns ${activeSession.turns.length}`)
      return
    }
    if (command === 'model') {
      const result = await runPepaPicoTerminalInput(commandLine)
      const nextRuntime = applyPicoResult(result)
      if (nextRuntime) appendTerminalTurn(commandLine, result, nextRuntime)
      return
    }
    const result = await runPepaPicoTerminalInput(commandLine)
    const nextRuntime = applyPicoResult(result)
    if (nextRuntime) appendTerminalTurn(commandLine, result, nextRuntime)
  }

  function cycleModel(): void {
    if (!runtime || runtime.modelIds.length === 0) return
    const index = runtime.modelIds.indexOf(modelId)
    const next = runtime.modelIds[(index + 1) % runtime.modelIds.length]
    setAgentModel(next)
  }

  function cycleThinking(): void {
    const all: ThinkingMode[] = ['off', 'low', 'medium', 'high', 'xhigh']
    setThinking((current) => all[(all.indexOf(current) + 1) % all.length])
  }

  function handleSubmit(value: string): void {
    if (composerMode === 'attach') {
      if (runtime && value.trim()) void handleCommand(`/attach ${value.trim()}`)
      setInput('')
      setComposerMode('chat')
      return
    }
    if (composerMode === 'session') {
      if (runtime && history && value.trim()) {
        const next = createSession(history, runtime.focusedNode.id, runtime.agent.id, value)
        runtime.agent.messages = []
        commitHistory(next)
        setSelectedTurnId(null)
        setStatus(`session ${value}`)
      }
      setInput('')
      setComposerMode('chat')
      return
    }
    void submitChat(value)
  }

  useInput((inputValue, key) => {
    if (processing) return
    if (key.escape) {
      setComposerMode('chat')
      setInput('')
      return
    }
    if (inputValue === 'q' && !input.trim()) {
      exit()
      return
    }
    if (composerMode !== 'chat') return
    if (input.trim().length > 0) return
    if (inputValue === '1') { void handleCommand('/agent'); return }
    if (inputValue === '2') { void handleCommand('/ask'); return }
    if (inputValue === '3') { void handleCommand('/plan'); return }
    if (inputValue === 'm') { cycleModel(); return }
    if (inputValue === 't') { cycleThinking(); return }
    if (inputValue === 'a') { setComposerMode('attach'); setInput(''); return }
    if (inputValue === 'x') { setAttachments([]); setStatus('attachments cleared'); return }
    if (inputValue === 'n') { setComposerMode('session'); setInput(''); return }
    if (inputValue === 'r') { const turn = selectedTurn(); if (turn) restoreSelected(turn); return }
    if (inputValue === 'f') { const turn = selectedTurn(); if (turn) forkTurn(turn); return }
    if (key.upArrow) { selectRelativeTurn(-1); return }
    if (key.downArrow) { selectRelativeTurn(1); return }
  })

  if (error && !runtime) {
    return h(Box, { flexDirection: 'column', paddingX: 1 },
      h(Text, { bold: true, color: 'red' }, 'Pepa GUI failed to start'),
      h(Text, null, error),
      h(Text, { color: 'gray' }, '检查 .pepapico/providers.json、环境变量 API key，或使用 --project 指定项目。'),
    )
  }

  if (!runtime || !history || !activeSession) {
    return h(Box, { paddingX: 1 }, h(Text, { color: 'cyan' }, 'Loading Pepa GUI...'))
  }

  const projectName = basename(runtime.ws.projectPath) || runtime.ws.getMeta().projectName
  return h(Box, { flexDirection: 'column' },
    h(Header, { projectName, nodeLabel: 'root', mode, workspacePath: projectName }),
    error ? h(Text, { color: 'red' }, `error: ${error}`) : null,
    h(Box, { flexDirection: 'row', minHeight: 24 },
      h(LeftPane, { history, activeSession, tree: runtime.workTreeState }),
      h(CenterPane, { activeSession, selectedTurnId, status: processing ? 'running...' : status }),
      h(RightPane, { mode, modelId, modelIds: runtime.modelIds, thinking, attachments }),
    ),
    h(Composer, { mode: composerMode, value: input, onChange: setInput, onSubmit: handleSubmit }),
    h(HelpLine),
  )
}

if (process.argv.includes('--check')) {
  try {
    const bundle = await createRuntimeBundle(parseProjectPath())
    const activeSession = ensureActiveSession(bundle.historyFile, bundle.focusedNode.id, bundle.agent.id)
    console.log(`Pepa GUI ready: project=${basename(bundle.ws.projectPath)} node=${bundle.focusedNode.id} model=${bundle.modelId} session=${activeSession.name}`)
    process.exit(0)
  } catch (err) {
    console.error(`Pepa GUI check failed: ${err instanceof Error ? err.message : String(err)}`)
    process.exit(1)
  }
}

render(h(PepaGuiApp))