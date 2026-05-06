#!/usr/bin/env node
/**
 * PepaPico — 项目托管 Agent 系统
 *
 * 启动:
 *   npm run pico                    ← 托管当前目录
 *   npm run pico -- D:\my-project   ← 托管指定项目
 *
 * 终端内命令管理 Provider、切换项目、操控 Agent 树。
 */

import * as readline from 'node:readline'
import { createHash, generateKeyPairSync, randomBytes, randomUUID, scryptSync } from 'node:crypto'
import { networkInterfaces } from 'node:os'
import { resolve, basename, join, relative, isAbsolute, extname } from 'node:path'
import { existsSync, mkdirSync, readFileSync, writeFileSync, statSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import {
  LOCAL_ROOT_CLIENT_ACCOUNT_ID,
  PepacooWorkspace,
  normalizeModelsConfig,
  resolveModelDefinition,
} from './workspace.ts'
import type {
  CollaborationAccessEntry,
  AutoMemorySnapshot,
  CollaborationConfig,
  CollaborationInviteRole,
  CollaborationInviteSummary,
  CollaborationMappingMode,
  CollaborationNodeMapping,
  CollaborationPermission,
  ConversationMemoryMessage,
  ConversationMemorySnapshot,
  ModelsConfig,
  ProvidersConfig,
  AgentsConfig,
  DriftGuardPluginSettings,
  ProjectAuthorizationBinding,
  ProjectAuthorizationConfig,
  ProjectScan,
  WorkspaceMeta,
  SerializedGoalNode,
  WorkspaceModelDefinition,
} from './workspace.ts'

import {
  ByteOS,
  Agent,
  DEFAULT_DRIFT_GUARD_CONFIG,
  formatAgentRuntimeBindingForPrompt,
  WorkTreeServerKernel,
  WORKTREE_CAPABILITIES,
  createOpenRouter,
  createCopilot,
  createPortalHandshakeResponse,
  createSubAgentTool,
  inferTaskType,
  isKnowledgeGraphSnapshot,
  isWorkNodeAlignmentContract,
  readKnowledgeGraphSnapshot,
  readWorkNodeAlignment,
  registerAnthropicProvider,
  registerProvider,
  writeKnowledgeGraphMetadata,
  writeWorkNodeAlignmentMetadata,
} from './index.ts'
import { authenticateCopilot } from './provider/copilot.ts'
import type {
  AgentActorBinding,
  AgentAuthorityBinding,
  AgentLoopResult,
  Capability,
  ChatMessage,
  ClientSubject,
  DriftGuardConfig,
  GoalNode,
  KnowledgeGraphEdge,
  KnowledgeGraphNode,
  KnowledgeGraphSnapshot,
  ModelProvider,
  PermissionRequest,
  PortalLink,
  PortalMessage,
  PortalMessageDirection,
  PortalMessageStatus,
  PortalMessageType,
  PortalNodeProperties,
  PortalNodeRole,
  ProviderDeploymentBinding,
  RolePermission,
  SupervisorCapability,
  Tool,
  WorkArea,
  WorkNode,
  WorkNodeAlignmentContract,
  WorkTreeState,
  WorkTreeAgentBinding,
  WorkTreeToolAccessBinding,
} from './index.ts'

import {
  initGlobalConfig,
  resolveGlobalDir,
  readGlobalConfig,
  updateGlobalConfig,
  addRecentProject,
  listProviderProfiles,
  getProviderProfile,
  saveProviderProfile,
  deleteProviderProfile,
  exportProjectProvidersAsProfile,
  applyProviderProfileToProject,
  listTemplates,
  getTemplate,
  saveTemplate,
  deleteTemplate,
  exportProjectAsTemplate,
  applyTemplateToProject,
  relocate,
  migrate,
  packConfig,
  unpackConfig,
  getGlobalSummary,
} from './global-config.ts'
import type { ProjectTemplate, GlobalProviderProfile } from './global-config.ts'
import {
  extractReadableFileText,
  inferDocumentAttachmentKind as inferReadableAttachmentKind,
  inferDocumentMime as inferReadableAttachmentMime,
} from './document-text.ts'
import { openDetachedNodeWindow, runNodeScriptInCurrentTerminal } from './terminal-window.ts'
import {
  buildCommandInitials,
  getCommandCompletions,
  getCommandIndexBuckets,
  getExtensionLabel,
  getFeaturedCommandEntries,
  normalizeCommandLookup,
  searchCommandRegistry,
} from './command-registry.ts'
import type { ReplCommandEntry } from './command-registry.ts'
import { promptHiddenInput } from './secret-prompt.ts'
import {
  UserAuthStore,
  createUserAuthConfig,
} from './user-auth.ts'
import type {
  AuthAccountSummary,
  AuthUser,
  UserAuthConfig,
  UserSessionContext,
} from './user-auth.ts'
import {
  attachLocalRootServiceClient,
  detachLocalRootServiceClient,
  ensureLocalRootService,
  getLocalRootServiceState,
  recordLocalRootServiceCommand,
  touchLocalRootServiceClient,
  updateLocalRootServiceClientIdentity,
} from './root-service/local-service.ts'
import type {
  PepaLocalRootServiceClientSession,
  PepaLocalRootServiceState,
} from './root-service/local-service.ts'

// ============================================================
//  ANSI
// ============================================================

const C = {
  reset: '\x1b[0m',
  bold: '\x1b[1m',
  dim: '\x1b[2m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  magenta: '\x1b[35m',
  cyan: '\x1b[36m',
  white: '\x1b[37m',
  pink: '\x1b[38;5;218m',
  hotpink: '\x1b[38;5;205m',
  bgBlue: '\x1b[44m',
  bgGreen: '\x1b[42m',
  bgYellow: '\x1b[43m',
  bgMagenta: '\x1b[45m',
  darkGray: '\x1b[1;90m',
  gold: '\x1b[38;5;220m',
  brightRed: '\x1b[38;5;196m',
}

const COLLABORATION_SUPERVISOR_PERMISSIONS = ['view', 'pause', 'resume', 'revise-goal', 'update-grant', 'recycle', 'approve'] as const
const COLLABORATION_POLICY_PERMISSIONS = [...new Set([...WORKTREE_CAPABILITIES, ...COLLABORATION_SUPERVISOR_PERMISSIONS])]
const COLLABORATION_POLICY_PERMISSION_SET = new Set<string>(COLLABORATION_POLICY_PERMISSIONS)

function log(msg: string) { console.log(msg) }
function info(msg: string) { log(`${C.cyan}ℹ${C.reset} ${msg}`) }
function ok(msg: string) { log(`${C.green}✓${C.reset} ${msg}`) }
function warn(msg: string) { log(`${C.yellow}⚠${C.reset} ${msg}`) }
function err(msg: string) { log(`${C.red}✗${C.reset} ${msg}`) }
function header(msg: string) { log(`\n${C.bgBlue}${C.white}${C.bold} ${msg} ${C.reset}\n`) }
function divider() { log(`${C.dim}${'─'.repeat(60)}${C.reset}`) }
/** Agent Manager 日志（前缀 [MGR]）*/
function mgrLog(msg: string) { log(`${C.dim}[MGR]${C.reset} ${msg}`) }

function parseToolEventInput(input: unknown): Record<string, unknown> | null {
  if (typeof input === 'string') {
    try {
      const parsed = JSON.parse(input)
      return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : null
    } catch {
      return null
    }
  }
  return input && typeof input === 'object' ? input as Record<string, unknown> : null
}

function formatToolCallLabel(toolName: string, input: unknown): string {
  if (toolName !== 'file_read' && toolName !== 'file_write') return ''
  const parsed = parseToolEventInput(input)
  const rawPath = typeof parsed?.path === 'string' ? parsed.path : ''
  if (!rawPath) return ''
  const fileName = basename(rawPath.replace(/[\\/]+$/, '')) || rawPath
  return ` ${C.dim}[${fileName}]${C.reset}`
}

// ============================================================
//  Provider 模型建议
// ============================================================

const MODEL_SUGGESTIONS: Record<string, string[]> = {
  copilot: ['gpt-4o', 'gpt-4o-mini', 'claude-sonnet-4', 'o3-mini', 'o1-mini'],
  openrouter: ['anthropic/claude-sonnet-4-5', 'openai/gpt-4o', 'google/gemini-2.5-flash', 'meta-llama/llama-3.1-70b-instruct', 'deepseek/deepseek-chat-v3-0324'],
}

class StepBackError extends Error {
  constructor(message = '返回上一步') {
    super(message)
    this.name = 'StepBackError'
  }
}

function suggestModels(providerName: string): string[] {
  for (const [key, models] of Object.entries(MODEL_SUGGESTIONS)) {
    if (providerName.toLowerCase().includes(key)) return models
  }
  return ['gpt-4o', 'claude-sonnet-4']
}

// ============================================================
//  带模型重试的 os.run 包装
// ============================================================

async function runWithRetry(
  os: ByteOS, agent: Agent, message: string,
  options?: { context?: string; interactiveRecovery?: boolean; signal?: AbortSignal },
): Promise<import('./index.ts').AgentLoopResult> {
  while (true) {
    try {
      return await os.run(agent, message, options)
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      const interactiveRecovery = options?.interactiveRecovery ?? true
      if (!interactiveRecovery || !isRecoverableRunError(msg)) throw e

      err(`${isModelSelectionError(msg) ? '模型错误' : '外部 Provider 错误'}: ${msg}`)
      const action = await chooseRunRecoveryAction(agent, msg)

      if (action === 'retry') continue
      if (action === 'switch_model') {
        const newModel = await promptForModelSelection(agent)
        if (!newModel) continue
        await applyModelSelection(agent, newModel)
        ok(`模型已切换为: ${getAgentAssignedModelId(agent) ?? 'unknown'} -> ${agent.model}，重试中...`)
        continue
      }
      if (action === 'switch_provider') {
        await switchProviderForAgents([agent])
        ok('当前模型所需 Provider 凭证已更新，重试中...')
        continue
      }
      if (action === 'back') {
        throw new StepBackError()
      }

      throw e
    }
  }
}

function isModelSelectionError(msg: string): boolean {
  return msg.includes('model_not_supported') || msg.includes('does not exist') ||
    (msg.includes('400') && msg.includes('model'))
}

function isRecoverableProviderError(msg: string): boolean {
  return /API error|fetch failed|ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|socket hang up|401|403|429|500|502|503|504/i.test(msg)
}

function isRecoverableRunError(msg: string): boolean {
  return isModelSelectionError(msg) || isRecoverableProviderError(msg)
}

async function chooseRunRecoveryAction(
  agent: Agent,
  msg: string,
): Promise<'retry' | 'switch_model' | 'switch_provider' | 'back'> {
  const providerName = getAgentProviderLabel(agent)
  const modelId = getAgentAssignedModelId(agent)
  log('')
  info(`当前 Agent: ${C.bold}${agent.name}${C.reset}`)
  info(`当前 Provider/模型: ${providerName} / ${agent.model}${modelId ? ` (${modelId})` : ''}`)
  if (isModelSelectionError(msg)) {
    const suggestions = suggestModels(providerName)
    log(`  ${C.dim}建议模型: ${suggestions.join(', ')}${C.reset}`)
  }
  log(`  ${C.dim}1${C.reset} 重试当前步骤`)
  log(`  ${C.dim}2${C.reset} 更换模型后重试`)
  log(`  ${C.dim}3${C.reset} 修复当前模型的 Provider 凭证后重试`)
  log(`  ${C.dim}4${C.reset} 返回上一步`)

  while (true) {
    const choice = await ask('选择恢复动作 [1/2/3/4]: ')
    switch (choice || '1') {
      case '1': return 'retry'
      case '2': return 'switch_model'
      case '3': return 'switch_provider'
      case '4': return 'back'
      default:
        warn('无效选择，请重新输入 1/2/3/4')
    }
  }
}

async function promptForModelSelection(agent: Agent): Promise<string | null> {
  const currentModelId = getAgentAssignedModelId(agent)
  info(`当前模型: ${C.bold}${currentModelId ?? agent.model ?? '未设置'}${C.reset}`)

  if (session) {
    const modelsCfg = session.ws.getModels()
    log(`  ${C.dim}可用模型目录:${C.reset}`)
    for (const [modelId, definition] of Object.entries(modelsCfg.models)) {
      const marker = modelId === currentModelId ? `${C.green}●${C.reset}` : `${C.dim}○${C.reset}`
      log(`  ${marker} ${modelId} -> ${definition.provider} / ${definition.name}`)
    }
    const selectedModelId = await ask('请输入新的模型 ID: ')
    return selectedModelId ? selectedModelId.trim() : null
  }

  const newModel = await ask('请输入新的模型 ID: ')
  return newModel ? newModel.trim() : null
}

async function applyModelSelection(agent: Agent, newModelId: string): Promise<void> {
  const modelId = newModelId.trim()
  if (!session) return

  await ensureModelProviderReady(session.ws, modelId)

  const modelsCfg = session.ws.getModels()
  if (agent.role === 'coordinator') {
    modelsCfg.coordinator = { modelId }
    modelsCfg.worker = { modelId }
    modelsCfg.scanner = { modelId }
  } else {
    modelsCfg.worker = { modelId }
  }
  session.ws.writeConfig('models.json', modelsCfg)
  applyAgentModelRuntimeBinding(
    agent,
    session.ws,
    session.workTreeKernel,
    modelId,
    agent.role === 'coordinator' ? 'coordinator' : 'worker',
  )
  if (agent.role === 'coordinator') attachSubAgentTool(agent, session.ws, session.os)
}

async function switchProviderForAgents(agents: Agent[]): Promise<void> {
  if (!session) throw new Error('当前无活跃会话，无法切换 Provider')
  const modelIds = [...new Set(
    agents
      .map((agent) => getAgentAssignedModelId(agent, agent.role === 'coordinator' ? 'coordinator' : 'worker'))
      .filter((modelId): modelId is string => Boolean(modelId)),
  )]

  for (const modelId of modelIds) {
    const definition = resolveModelDefinition(session.ws.getModels(), modelId)
    await setupProviderInteractive(session.ws, {
      forceInteractive: true,
      preferredProviderName: definition.provider,
    })
  }

  for (const agent of agents) {
    const modelId = getAgentAssignedModelId(agent, agent.role === 'coordinator' ? 'coordinator' : 'worker')
    if (!modelId) continue
    applyAgentModelRuntimeBinding(
      agent,
      session.ws,
      session.workTreeKernel,
      modelId,
      agent.runtimeBinding?.modelSelection?.assignedBy ?? (agent.role === 'coordinator' ? 'coordinator' : 'worker'),
    )
  }

  attachSubAgentTool(session.coordinator, session.ws, session.os)
}

// ============================================================
//  启动画面 — img2text ASCII 风格真彩佩奇 + PepaPico 信息卡
// ============================================================

function stripAnsi(value: string): string {
  return value.replace(/\x1b\[[0-9;]*m/g, '')
}

function padAnsi(value: string, width: number): string {
  const visible = stripAnsi(value).length
  return value + ' '.repeat(Math.max(0, width - visible))
}

function renderSplashPanel(label: string, value: string, tone: string = C.cyan): string {
  return `${C.dim}  ${label.padEnd(8)}${C.reset} ${tone}${value}${C.reset}`
}

const SPLASH_ASSET_URL = new URL('./assets/peppa-splash-ansi.txt', import.meta.url)

function loadSplashMascot(): string[] {
  const content = readFileSync(SPLASH_ASSET_URL, 'utf-8')
  const lines = content
    .split(/\r?\n/)
    .map((line) => line.replace(/(?:\x1b\[0m)+$/g, ''))

  while (lines.length > 0 && stripAnsi(lines[0]).trim().length === 0) lines.shift()
  while (lines.length > 0 && stripAnsi(lines[lines.length - 1]).trim().length === 0) lines.pop()

  return lines.length > 0 ? lines : ['']
}

function showSplash(projectPath: string) {
  const b = C.cyan
  const r = C.reset
  const mascot = loadSplashMascot()

  const cwdName = basename(projectPath) || projectPath
  const currentUser = picoUserState?.context.user ?? null
  const savedAccounts = picoUserState?.store.getKnownAccounts() ?? []
  const activeAccountCount = savedAccounts.filter((account) => account.hasValidSession).length
  const accountSummary = currentUser
    ? `${currentUser.role}  •  saved ${savedAccounts.length} / active ${activeAccountCount}`
    : '需要先完成账号登录'
  const panel = [
    `${C.hotpink}${C.bold}PepaPico${C.reset} ${C.dim}// terminal orchestration shell${C.reset}`,
    `${C.dim}${'─'.repeat(42)}${C.reset}`,
    renderSplashPanel('workspace', cwdName, C.white),
    renderSplashPanel('runtime', `node ${process.version}`, C.green),
    renderSplashPanel('platform', `${process.platform}/${process.arch}`, C.yellow),
    renderSplashPanel('account', currentUser?.displayName ?? '未登录', currentUser?.role === 'admin' ? C.gold : C.hotpink),
    renderSplashPanel('email', currentUser?.email ?? '等待认证', C.white),
    renderSplashPanel('session', accountSummary, C.cyan),
    renderSplashPanel('switch', currentUser ? '/user switch  /user' : '登录后显示账号信息', C.gold),
    '',
    `${C.bold}${b}  ____                  ____  _${r}`,
    `${C.bold}${b} |  _ \\ ___  _ __   __ |  _ \\(_) ___ ___${r}`,
    `${C.bold}${b} | |_) / _ \\| '_ \\ / _\`| |_) | |/ __/ _ \\${r}`,
    `${C.bold}${b} |  __/  __/| |_) | (_| |  __/| | (_| (_) |${r}`,
    `${C.bold}${b} |_|   \\___|| .__/ \\__,_|_|   |_|\\___\\___/${r}`,
    `${C.bold}${b}             |_|${r}`,
    `${C.dim}  Multi-Agent Project Hosting System${C.reset}`,
    `${C.dim}  v0.1.0  •  fastfetch-style startup card${C.reset}`,
  ]

  const leftWidth = Math.max(...mascot.map((line) => stripAnsi(line).length)) + 4
  const rowCount = Math.max(mascot.length, panel.length)

  log('')
  for (let index = 0; index < rowCount; index += 1) {
    const left = mascot[index] ?? ''
    const right = panel[index] ?? ''
    log(`${padAnsi(left, leftWidth)}${right}`)
  }
  log('')
}

// ============================================================
//  readline 助手
// ============================================================

let rl: readline.Interface
let livePromptResolver: (() => string) | null = null
let liveCommandHintSignature = ''
let liveCommandHintsEnabled = false
let liveCommandSuggestions: Array<{ command: string; description: string }> = []

interface InteractiveInputSuggestion {
  value: string
  description: string
}

export interface PepaPicoInteractiveSuggestion {
  value: string
  description: string
}

function getRlState(): { line: string; cursor: number } {
  const typed = rl as readline.Interface & { line?: string; cursor?: number }
  return {
    line: typed.line ?? '',
    cursor: typed.cursor ?? 0,
  }
}

function buildSuggestion(value: string, description = ''): InteractiveInputSuggestion {
  return { value, description }
}

function dedupeSuggestions(suggestions: InteractiveInputSuggestion[]): InteractiveInputSuggestion[] {
  const seen = new Set<string>()
  const next: InteractiveInputSuggestion[] = []
  for (const suggestion of suggestions) {
    const key = suggestion.value.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    next.push(suggestion)
  }
  return next
}

function filterSuggestionsByQuery(query: string, suggestions: InteractiveInputSuggestion[]): InteractiveInputSuggestion[] {
  const lowerQuery = query.toLowerCase()
  return suggestions.filter((suggestion) => suggestion.value.toLowerCase().startsWith(lowerQuery))
}

function parseInteractiveCommandQuery(line: string): { query: string; tokens: string[]; trailingSpace: boolean } {
  const query = line.trimStart()
  const trailingSpace = /\s$/.test(query)
  const tokens = query.startsWith('/')
    ? query.slice(1).split(/\s+/).filter(Boolean)
    : []
  return { query, tokens, trailingSpace }
}

function makeAppendedSuggestions(
  query: string,
  prefix: string,
  items: Array<{ token: string; description: string }>,
): InteractiveInputSuggestion[] {
  return filterSuggestionsByQuery(query, items.map((item) => buildSuggestion(`${prefix} ${item.token}`.trim(), item.description)))
}

function getAllRuntimeAgents(): Agent[] {
  if (!session) return []
  const all = [session.coordinator, ...session.coordinator.getAllActive()]
  const deduped = new Map<string, Agent>()
  for (const agent of all) deduped.set(agent.id, agent)
  return [...deduped.values()]
}

function getWorkNodeMetadataValue(node: WorkNode, key: string): string {
  return typeof node.metadata?.[key] === 'string' ? String(node.metadata[key]) : ''
}

function resolveAgentForWorkNode(node: WorkNode): Agent | null {
  if (!session) return null
  const rootNode = session.workTreeKernel.getRootNode()
  if (node.id === rootNode.id) return session.coordinator

  const agentId = getWorkNodeMetadataValue(node, 'agentId')
  if (agentId) {
    const byId = getAllRuntimeAgents().find((agent) => agent.id === agentId)
    if (byId) return byId
  }

  const agentName = typeof node.metadata?.agentName === 'string' ? node.metadata.agentName : ''
  if (!agentName) return null
  return getAllRuntimeAgents().find((agent) => agent.name === agentName) ?? null
}

function resolveGoalNodeForWorkNode(node: WorkNode): GoalNode | null {
  if (!session) return null
  const rootNode = session.workTreeKernel.getRootNode()
  if (node.id === rootNode.id) {
    return session.os.manager.getGoal(session.coordinator.id) ?? null
  }

  const goalNodeId = getWorkNodeMetadataValue(node, 'goalNodeId')
  if (goalNodeId) {
    const goalById = session.os.manager.getGoalById(goalNodeId)
    if (goalById) return goalById
  }

  const agent = resolveAgentForWorkNode(node)
  if (agent) {
    return session.os.manager.getGoal(agent.id) ?? null
  }

  return null
}

function describeWorkNode(node: WorkNode): string {
  const goal = node.goal?.trim()
  return goal ? `${node.name} · ${goal.slice(0, 40)}` : node.name
}

function resolveNodeTargetSuggestions(query: string, prefix: string): InteractiveInputSuggestion[] {
  if (!session) return []
  const focusedNode = getCliFocusedNode() ?? session.workTreeKernel.getRootNode()
  const suggestions: InteractiveInputSuggestion[] = [
    buildSuggestion(`${prefix} .`, '当前聚焦节点'),
    buildSuggestion(`${prefix} ..`, '回到最近父节点'),
    buildSuggestion(`${prefix} /`, '回到 root 节点'),
  ]

  for (const child of session.workTreeKernel.listChildren(focusedNode.id)) {
    suggestions.push(buildSuggestion(`${prefix} ${child.id}`, describeWorkNode(child)))
  }

  return filterSuggestionsByQuery(query, dedupeSuggestions(suggestions))
}

function resolveNodeEnterAreaSuggestions(query: string, nodeArg: string): InteractiveInputSuggestion[] {
  if (!session) return []
  const binding = getCliWorkTreeBinding()
  if (!binding) return []

  let targetNodeId = nodeArg
  if (nodeArg === '..') {
    const focusedNode = getCliFocusedNode()
    if (!focusedNode?.parentId) return []
    targetNodeId = focusedNode.parentId
  } else if (nodeArg === '/' || nodeArg === 'root') {
    targetNodeId = session.workTreeKernel.getRootNode().id
  }

  const targetNode = session.workTreeKernel.getNode(targetNodeId)
  if (!targetNode) return []

  return makeAppendedSuggestions(
    query,
    `/node enter ${nodeArg}`,
    listReadableAreasForNode(binding.nodeId, targetNode.id).map((area) => ({
      token: area.id,
      description: area.name,
    })),
  )
}

function tokensToCommandPrefix(tokens: string[]): string {
  return `/${tokens.join(' ')}`.trim()
}

function listWorkspaceModelSuggestionItems(): Array<{ token: string; description: string }> {
  if (!session) return []
  const modelsCfg = session.ws.getModels()
  return Object.entries(modelsCfg.models).map(([modelId, definition]) => ({
    token: modelId,
    description: `${definition.provider} / ${definition.name}`,
  }))
}

function resolveNodeCreateSuggestions(query: string, tokens: string[], currentTokenIndex: number): InteractiveInputSuggestion[] {
  const previousToken = tokens[currentTokenIndex - 1] ?? ''
  const currentPrefix = tokensToCommandPrefix(tokens.slice(0, currentTokenIndex))
  if (previousToken === '--model' || previousToken === '-m') {
    return makeAppendedSuggestions(query, currentPrefix, listWorkspaceModelSuggestionItems())
  }

  if (currentTokenIndex >= 3) {
    return makeAppendedSuggestions(query, currentPrefix, [
      { token: '--model', description: '指定该子节点 agent 使用的模型 ID' },
      { token: '--agent', description: '指定该子节点的独立 agent 名称' },
      ...listWorkspaceModelSuggestionItems(),
    ])
  }

  return []
}

function resolveRuntimeArgumentSuggestions(line: string): InteractiveInputSuggestion[] {
  const { query, tokens, trailingSpace } = parseInteractiveCommandQuery(line)
  if (!query.startsWith('/')) return []

  const root = tokens[0] ?? ''
  const currentTokenIndex = trailingSpace ? tokens.length : Math.max(tokens.length - 1, 0)

  if (root === 'node') {
    if (tokens.length <= 1 && (trailingSpace || tokens.length === 1)) {
      return makeAppendedSuggestions(query, '/node', [
        { token: 'list', description: '查看当前 CLI 的权限节点、聚焦节点与可操作节点' },
        { token: 'enter', description: '进入指定子节点；支持 .. 和 /' },
        { token: 'create', description: '在当前聚焦节点下创建子节点并绑定独立 agent' },
        { token: 'model', description: '修改当前节点 authority agent 的模型' },
        { token: 'freeze', description: '冻结当前节点' },
        { token: 'resume', description: '恢复当前节点' },
        { token: 'grant', description: '给节点授权新的本地工作路径与能力' },
        { token: 'goal', description: '修订当前节点目标' },
      ])
    }

    const sub = tokens[1] ?? ''
    if (sub === 'enter') {
      if (currentTokenIndex === 2) return resolveNodeTargetSuggestions(query, '/node enter')
      if (currentTokenIndex === 3 && tokens[2]) return resolveNodeEnterAreaSuggestions(query, tokens[2])
    }

    if (sub === 'create') {
      return resolveNodeCreateSuggestions(query, tokens, currentTokenIndex)
    }

    if (sub === 'model' && currentTokenIndex === 2) {
      return makeAppendedSuggestions(query, '/node model', listWorkspaceModelSuggestionItems())
    }

    if (sub === 'grant') {
      if (currentTokenIndex === 2) return resolveNodeTargetSuggestions(query, '/node grant')
      if (currentTokenIndex === 4 && tokens[2] && tokens[3]) {
        return makeAppendedSuggestions(
          query,
          `/node grant ${tokens[2]} ${tokens[3]}`,
          WORKTREE_CAPABILITIES.map((capability) => ({ token: capability, description: `授予 ${capability} 能力` })),
        )
      }
    }

    if (sub === 'goal' && currentTokenIndex === 2) {
      return makeAppendedSuggestions(query, '/node goal', [
        { token: 'ai', description: '进入 AI 交互式目标修订会话' },
        { token: 'force', description: '直接强制修改当前节点目标' },
      ])
    }
  }

  if (root === 'model') {
    if (tokens.length <= 1 && (trailingSpace || tokens.length === 1)) {
      return makeAppendedSuggestions(query, '/model', [
        { token: 'list', description: '查看模型目录与调度分配' },
        { token: 'add', description: '新增模型定义' },
        { token: 'set', description: '修改模型属性' },
        { token: 'use', description: '切换 coordinator/worker/scanner 模型' },
        { token: 'remove', description: '删除模型定义' },
        { token: 'override', description: '设置 depth/tag 路由' },
      ])
    }

    const sub = tokens[1] ?? ''
    if (sub === 'use' && session) {
      if (currentTokenIndex === 2) {
        return makeAppendedSuggestions(
          query,
          '/model use',
          Object.keys(session.ws.getModels().models).map((modelId) => ({ token: modelId, description: `模型 ${modelId}` })),
        )
      }
      if (currentTokenIndex === 3 && tokens[2]) {
        return makeAppendedSuggestions(query, `/model use ${tokens[2]}`, [
          { token: 'coordinator', description: '切换协调者模型' },
          { token: 'worker', description: '切换后续 worker 默认模型' },
          { token: 'scanner', description: '切换扫描/认知模型' },
        ])
      }
    }

    if (sub === 'override' && currentTokenIndex === 2) {
      return makeAppendedSuggestions(query, '/model override', [
        { token: 'depth', description: '按目标树深度路由' },
        { token: 'tag', description: '按任务标签路由' },
      ])
    }
  }

  if (root === 'provider' && (tokens.length <= 1 && (trailingSpace || tokens.length === 1))) {
    return makeAppendedSuggestions(query, '/provider', [
      { token: 'list', description: '查看当前项目 Provider 配置' },
      { token: 'edit', description: '打开内置 JSON 编辑器' },
      { token: 'reload', description: '重载当前会话 Provider 配置' },
    ])
  }

  if (root === 'plugin') {
    if (tokens.length <= 1 && (trailingSpace || tokens.length === 1)) {
      return makeAppendedSuggestions(query, '/plugin', [
        { token: 'list', description: '查看内建插件状态' },
        { token: 'enable', description: '启用插件' },
        { token: 'disable', description: '禁用插件' },
        { token: 'config', description: '查看或修改插件配置' },
      ])
    }

    const sub = tokens[1] ?? ''
    if ((sub === 'enable' || sub === 'disable') && currentTokenIndex === 2) {
      return makeAppendedSuggestions(query, `/plugin ${sub}`, [
        { token: 'drift-guard', description: 'DriftGuard 偏航守卫' },
      ])
    }

    if (sub === 'config') {
      if (currentTokenIndex === 2) {
        return makeAppendedSuggestions(query, '/plugin config', [
          { token: 'drift-guard', description: 'DriftGuard 偏航守卫' },
        ])
      }
      if (currentTokenIndex === 3 && tokens[2] === 'drift-guard') {
        return makeAppendedSuggestions(query, '/plugin config drift-guard', [
          { token: 'threshold', description: '主阈值' },
          { token: 'preCheckThreshold', description: '预检阈值' },
          { token: 'windowSize', description: '检测窗口大小' },
          { token: 'consecutiveTurns', description: '连续轮数阈值' },
        ])
      }
    }
  }

  if (root === 'lan') {
    if (tokens.length <= 1 && (trailingSpace || tokens.length === 1)) {
      return makeAppendedSuggestions(query, '/lan', [
        { token: 'host', description: '开启局域网私有协作控制面' },
        { token: 'invite', description: '签发协作邀请' },
        { token: 'map', description: '把某个节点映射给外部账号' },
        { token: 'acl', description: '维护节点映射的白名单/黑名单' },
        { token: 'ports', description: '声明外部入站/出站端口' },
        { token: 'password', description: '设置额外访问密码门槛' },
        { token: 'revoke', description: '撤销协作邀请' },
        { token: 'stop', description: '关闭局域网私有协作' },
      ])
    }

    if ((tokens[1] ?? '') === 'invite' && currentTokenIndex === 3 && tokens[2]) {
      return makeAppendedSuggestions(query, `/lan invite ${tokens[2]}`, [
        { token: 'viewer', description: '只读查看者' },
        { token: 'operator', description: '可操作协作者' },
      ])
    }

    if ((tokens[1] ?? '') === 'map') {
      if (currentTokenIndex === 2) {
        return makeAppendedSuggestions(query, '/lan map', [
          { token: 'list', description: '查看所有已映射节点' },
          { token: 'add', description: '新增或更新一个节点映射' },
          { token: 'mode', description: '切换节点映射模式' },
          { token: 'remove', description: '取消节点映射' },
        ])
      }

      if ((tokens[2] === 'add' || tokens[2] === 'mode' || tokens[2] === 'remove') && currentTokenIndex === 3) {
        return resolveNodeTargetSuggestions(query, `/lan map ${tokens[2]}`)
      }

      if ((tokens[2] === 'add' || tokens[2] === 'mode') && currentTokenIndex === 4 && tokens[3]) {
        return makeAppendedSuggestions(query, `/lan map ${tokens[2]} ${tokens[3]}`, [
          { token: 'whitelist', description: '默认拒绝，仅允许白名单' },
          { token: 'blacklist', description: '默认允许导出权限，仅阻断黑名单' },
        ])
      }

      if (tokens[2] === 'add' && currentTokenIndex >= 5 && tokens[3] && tokens[4]) {
        return makeAppendedSuggestions(query, `/lan map add ${tokens[3]} ${tokens[4]}`, COLLABORATION_POLICY_PERMISSIONS.map((token) => ({
          token,
          description: `导出权限 ${token}`,
        })))
      }
    }

    if ((tokens[1] ?? '') === 'acl') {
      if (currentTokenIndex === 2) {
        return makeAppendedSuggestions(query, '/lan acl', [
          { token: 'allow', description: '对白名单追加账号权限' },
          { token: 'deny', description: '对黑名单追加账号权限' },
          { token: 'clear', description: '移除账号 ACL 条目' },
          { token: 'list', description: '查看 ACL 详情' },
        ])
      }

      if ((tokens[2] === 'allow' || tokens[2] === 'deny' || tokens[2] === 'clear' || tokens[2] === 'list') && currentTokenIndex === 3) {
        return resolveNodeTargetSuggestions(query, `/lan acl ${tokens[2]}`)
      }

      if (tokens[2] === 'clear' && currentTokenIndex === 4 && tokens[3]) {
        return makeAppendedSuggestions(query, `/lan acl clear ${tokens[3]}`, [
          { token: 'allow', description: '清除白名单账号条目' },
          { token: 'deny', description: '清除黑名单账号条目' },
        ])
      }

      if ((tokens[2] === 'allow' || tokens[2] === 'deny') && currentTokenIndex >= 5 && tokens[3] && tokens[4]) {
        return makeAppendedSuggestions(query, `/lan acl ${tokens[2]} ${tokens[3]} ${tokens[4]}`, COLLABORATION_POLICY_PERMISSIONS.map((token) => ({
          token,
          description: `账号权限 ${token}`,
        })))
      }
    }

    if ((tokens[1] ?? '') === 'password' && currentTokenIndex === 2) {
      return makeAppendedSuggestions(query, '/lan password', [
        { token: 'set', description: '设置外部访问密码' },
        { token: 'clear', description: '清除外部访问密码' },
        { token: 'status', description: '查看密码门槛状态' },
      ])
    }
  }

  if (root === 'server') {
    if (tokens.length <= 1 && (trailingSpace || tokens.length === 1)) {
      return makeAppendedSuggestions(query, '/server', [
        { token: 'status', description: '查看当前本地 root-service 状态' },
        { token: 'host', description: '确保当前项目已由本地 root-service 托管' },
        { token: 'open', description: '打开独立 Root Service Terminal' },
        { token: 'share', description: '映射整个项目并签发分享 capsule' },
        { token: 'admin', description: '管理项目管理员授权' },
        { token: 'demo', description: '一键准备三人协作演示材料' },
        { token: 'attach', description: '把当前 shell 重新附着到本地 root-service' },
        { token: 'clients', description: '查看在线客户端' },
        { token: 'users', description: '查看历史用户与在线用户' },
        { token: 'stop', description: '查看第一阶段本地停用限制' },
      ])
    }

    if ((tokens[1] ?? '') === 'admin' && currentTokenIndex === 2) {
      return makeAppendedSuggestions(query, '/server admin', [
        { token: 'self', description: '把当前账号绑定为项目管理员' },
        { token: 'grant', description: '按邮箱授予项目管理员权限' },
        { token: 'code', description: '生成项目管理员授权码' },
        { token: 'apply', description: '应用项目管理员授权码' },
        { token: 'list', description: '查看项目管理员绑定' },
      ])
    }

    if ((tokens[1] ?? '') === 'demo' && currentTokenIndex === 2) {
      return makeAppendedSuggestions(query, '/server demo', [
        { token: 'prepare', description: '准备三人协作 demo：server、root 映射、分享链接、管理员授权' },
      ])
    }
  }

  if (root === 'portal') {
    if (tokens.length <= 1 && (trailingSpace || tokens.length === 1)) {
      return makeAppendedSuggestions(query, '/portal', [
        { token: 'list', description: '查看 Portal Link 状态' },
        { token: 'create', description: '创建 Portal Node' },
        { token: 'link', description: '把现有节点标记为 Portal Node' },
        { token: 'handshake', description: '启动或验证 portal 握手' },
        { token: 'send', description: '写入双邮箱异步消息' },
        { token: 'messages', description: '查看双邮箱消息' },
        { token: 'mark', description: '标记消息状态' },
      ])
    }

    if ((tokens[1] === 'create' || tokens[1] === 'link') && currentTokenIndex === 2) {
      return resolveNodeTargetSuggestions(query, `/portal ${tokens[1]}`)
    }

    if (tokens[1] === 'handshake' && currentTokenIndex === 2) {
      return makeAppendedSuggestions(query, '/portal handshake', [
        { token: 'start', description: '生成 challenge' },
        { token: 'response', description: '为对端 challenge 生成 response' },
        { token: 'verify', description: '验证 response 并激活 link' },
      ])
    }

    if (tokens[1] === 'send' && currentTokenIndex === 3 && tokens[2]) {
      return makeAppendedSuggestions(query, `/portal send ${tokens[2]}`, [
        { token: 'downlink', description: '上层树发给下层树' },
        { token: 'uplink', description: '下层树发给上层树' },
      ])
    }

    if (tokens[1] === 'send' && currentTokenIndex === 4 && tokens[2] && tokens[3]) {
      return makeAppendedSuggestions(query, `/portal send ${tokens[2]} ${tokens[3]}`, [
        { token: 'query', description: '异步咨询' },
        { token: 'directive', description: '异步任务/指令' },
        { token: 'summary', description: '摘要结果' },
        { token: 'report', description: '报告' },
        { token: 'answer', description: '异步回答' },
        { token: 'access-request', description: '请求授权' },
      ])
    }

    if (tokens[1] === 'messages' && currentTokenIndex === 3 && tokens[2]) {
      return makeAppendedSuggestions(query, `/portal messages ${tokens[2]}`, [
        { token: 'downlink', description: 'parent -> child' },
        { token: 'uplink', description: 'child -> parent' },
      ])
    }

    if (tokens[1] === 'mark' && currentTokenIndex === 3 && tokens[2]) {
      return makeAppendedSuggestions(query, `/portal mark ${tokens[2]}`, [
        { token: 'sent', description: '已发送' },
        { token: 'acked', description: '已确认同步' },
        { token: 'applied', description: '已应用' },
        { token: 'rejected', description: '已拒绝' },
        { token: 'expired', description: '已过期' },
      ])
    }
  }

  if (root === 'user' && (tokens.length <= 1 && (trailingSpace || tokens.length === 1))) {
    return makeAppendedSuggestions(query, '/user', [
      { token: 'show', description: '查看当前登录用户与已保存账号' },
      { token: 'switch', description: '切换或登录另一个账号' },
    ])
  }

  if (root === 'config' && (tokens.length <= 1 && (trailingSpace || tokens.length === 1))) {
    return makeAppendedSuggestions(query, '/config', [
      { token: 'relocate', description: '修改全局配置目录指向' },
      { token: 'migrate', description: '迁移全局配置目录' },
      { token: 'pack', description: '打包导出全局配置' },
      { token: 'unpack', description: '恢复全局配置' },
    ])
  }

  if (root === 'wake' && currentTokenIndex === 1) {
    return filterSuggestionsByQuery(query, getAllRuntimeAgents()
      .filter((agent) => agent.id !== session?.coordinator.id)
      .map((agent) => buildSuggestion(`/wake ${agent.id}`, agent.name)))
  }

  if (root === 'recycle' && currentTokenIndex === 1) {
    return filterSuggestionsByQuery(query, session?.coordinator.children
      .map((agent) => buildSuggestion(`/recycle ${agent.id}`, agent.name)) ?? [])
  }

  return []
}

function getInteractiveInputSuggestions(line: string): InteractiveInputSuggestion[] {
  const query = line.trimStart()
  if (!query.startsWith('/')) return []

  if (query === '/') {
    return getFeaturedCommandEntries()
      .slice(0, 10)
      .map((entry) => buildSuggestion(entry.command, entry.description))
  }

  const contextual = resolveRuntimeArgumentSuggestions(query)
  if (contextual.length > 0) return contextual.slice(0, 10)

  const candidates = getCommandCompletions(query)
    .filter((candidate) => candidate !== query)
    .slice(0, 10)

  const rankedEntries = searchCommandRegistry(query, { mode: 'prefix', sortBy: 'relevance' })
  return candidates.map((candidate) => {
    const matched = rankedEntries.find((entry) => entry.command === candidate || entry.aliases?.includes(candidate))
      ?? searchCommandRegistry(candidate, { mode: 'prefix', sortBy: 'relevance' })
        .find((entry) => entry.command === candidate || entry.aliases?.includes(candidate))

    return buildSuggestion(candidate, matched?.description ?? '')
  })
}

export function getPepaPicoInteractiveSuggestions(line: string, limit = 10): PepaPicoInteractiveSuggestion[] {
  return getInteractiveInputSuggestions(line)
    .slice(0, limit)
    .map((suggestion) => ({
      value: suggestion.value,
      description: suggestion.description,
    }))
}

function resolveLiveCommandSuggestions(query: string): Array<{ command: string; description: string }> {
  return getInteractiveInputSuggestions(query)
    .slice(0, 6)
    .map((suggestion) => ({ command: suggestion.value, description: suggestion.description }))
}

function buildLiveCommandHintLines(): string[] {
  if (liveCommandSuggestions.length === 0) return []

  const commandWidth = Math.max(18, ...liveCommandSuggestions.map((item) => item.command.length))
  const lines = [`${C.dim}┌ 候选输入${C.reset}`]

  for (let index = 0; index < liveCommandSuggestions.length; index += 1) {
    const item = liveCommandSuggestions[index]
    const marker = index === 0 ? `${C.cyan}›${C.reset}` : `${C.dim}│${C.reset}`
    const command = index === 0
      ? `${C.bold}${C.cyan}${item.command}${C.reset}`
      : `${C.white}${item.command}${C.reset}`
    const description = item.description ? `${C.dim}${item.description}${C.reset}` : ''
    lines.push(`${marker} ${padAnsi(command, commandWidth)}  ${description}`)
  }

  lines.push(`${C.dim}└ 继续输入以缩小范围 · Tab 可直接补全${C.reset}`)
  return lines
}

function clearLiveCommandHintArea(): void {
  if (!process.stdout.isTTY) return
  readline.clearLine(process.stdout, 0)
  readline.cursorTo(process.stdout, 0)
  readline.clearScreenDown(process.stdout)
}

function renderLiveCommandHint(): void {
  if (!liveCommandHintsEnabled || !livePromptResolver || !process.stdout.isTTY) return

  const promptText = livePromptResolver()
  const { line, cursor } = getRlState()
  const hintLines = buildLiveCommandHintLines()

  readline.clearLine(process.stdout, 0)
  readline.cursorTo(process.stdout, 0)
  process.stdout.write(`${promptText}${line}`)
  readline.clearScreenDown(process.stdout)

  if (hintLines.length > 0) {
    process.stdout.write(`\n${hintLines.join('\n')}`)
    readline.moveCursor(process.stdout, 0, -hintLines.length)
    readline.cursorTo(process.stdout, stripAnsi(promptText).length + cursor)
  }
}

function refreshLiveCommandHint(line?: string): void {
  if (!liveCommandHintsEnabled) return
  const currentLine = line ?? getRlState().line
  const query = currentLine.trimStart()
  const nextSuggestions = query.startsWith('/') && query.length > 1
    ? resolveLiveCommandSuggestions(query)
    : []
  const nextSignature = nextSuggestions.map((item) => `${item.command}:${item.description}`).join('|')

  if (nextSignature === liveCommandHintSignature) return
  liveCommandSuggestions = nextSuggestions
  liveCommandHintSignature = nextSignature
  renderLiveCommandHint()
}

function setLiveCommandHintContext(enabled: boolean, promptResolver?: (() => string) | null): void {
  if (!enabled) clearLiveCommandHintArea()
  liveCommandHintsEnabled = enabled
  livePromptResolver = enabled ? (promptResolver ?? null) : null
  liveCommandSuggestions = []
  liveCommandHintSignature = ''
  if (enabled) refreshLiveCommandHint('')
}

const PROVIDER_CONFIG_SAMPLE = `{
  // 当前项目默认使用的 Provider 名称
  "default": "deepseek",

  "providers": {
    // OpenRouter: 也可以写成环境变量引用，例如 "\${OPENROUTER_API_KEY}"
    "openrouter": {
      "type": "openrouter",
      "apiKey": "\${OPENROUTER_API_KEY}"
    },

    // DeepSeek: 走官方 Anthropic 兼容入口，baseUrl 按官方文档填写 /anthropic
    "deepseek": {
      "type": "anthropic-compatible",
      "baseUrl": "https://api.deepseek.com/anthropic",
      "apiKey": "\${DEEPSEEK_API_KEY}"
    },

    // GitHub Copilot: token 留空时请通过运行时授权重新写入
    "copilot": {
      "type": "copilot",
      "token": ""
    },

    // 自定义 OpenAI 兼容服务
    "custom": {
      "type": "openai-compatible",
      "baseUrl": "https://your-endpoint.example/v1",
      "apiKey": "\${CUSTOM_API_KEY}"
    },

    // 自定义 Anthropic 兼容服务
    "custom-anthropic": {
      "type": "anthropic-compatible",
      "baseUrl": "https://your-anthropic-endpoint.example",
      "apiKey": "\${ANTHROPIC_API_KEY}"
    }
  }
}
`

function completeSlashCommands(line: string): [string[], string] {
  if (!line.trimStart().startsWith('/')) return [[], line]
  const matches = getInteractiveInputSuggestions(line).map((item) => item.value)
  return [matches, line.trimStart()]
}

function initRL() {
  rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
    completer: completeSlashCommands,
  })

  if (process.stdin.isTTY) {
    readline.emitKeypressEvents(process.stdin, rl)
    process.stdin.on('keypress', () => {
      if (!liveCommandHintsEnabled) return
      refreshLiveCommandHint()
    })
  }
}

function ask(prompt: string): Promise<string> {
  const input = getReadlineOrThrow()
  return new Promise((res) => input.question(`${C.cyan}?${C.reset} ${prompt}`, (ans) => res(ans.trim())))
}

function askRaw(prompt: string): Promise<string> {
  const input = getReadlineOrThrow()
  return new Promise((res) => input.question(prompt ? `${C.cyan}?${C.reset} ${prompt}` : `${C.cyan}|${C.reset} `, (ans) => res(ans)))
}

async function askHidden(prompt: string): Promise<string> {
  const input = getReadlineOrThrow()
  input.pause()
  try {
    return await promptHiddenInput(`${C.cyan}?${C.reset} ${prompt}`)
  } finally {
    input.resume()
  }
}

function confirm(prompt: string): Promise<boolean> {
  const input = getReadlineOrThrow()
  return new Promise((res) => input.question(`${C.yellow}?${C.reset} ${prompt} [Y/n] `, (ans) => {
    res(ans.trim().toLowerCase() !== 'n')
  }))
}

function getReadlineOrThrow(): readline.Interface {
  if (!rl) {
    throw new Error('当前运行模式不支持交互式输入；请使用完整的非交互命令，或在 CLI 窗口中执行该操作')
  }
  return rl
}

function printCommandIndex(): void {
  const parts = getCommandIndexBuckets()
    .map(({ key, commands }) => `${key}: ${commands.join(' ')}`)
  log(`  ${C.dim}首字母索引: ${parts.join('   ')}${C.reset}`)
}

function printCommandEntries(entries: ReplCommandEntry[]): void {
  const rows = entries.map((entry) => ({
    command: entry.command,
    initials: buildCommandInitials(entry.command),
    description: entry.description,
    category: entry.category,
    extension: getExtensionLabel(entry.extension),
  }))
  const commandWidth = Math.max(18, ...rows.map((row) => row.command.length))
  const initialsWidth = Math.max(3, ...rows.map((row) => row.initials.length))
  const categoryWidth = Math.max(2, ...rows.map((row) => row.category.length))
  const extensionWidth = Math.max(5, ...rows.map((row) => row.extension.length))

  log(`${C.bold}${'命令'.padEnd(commandWidth)}  ${'索引'.padEnd(initialsWidth)}  ${'分类'.padEnd(categoryWidth)}  ${'扩展'.padEnd(extensionWidth)}  说明${C.reset}`)
  divider()
  for (const row of rows) {
    log(`${row.command.padEnd(commandWidth)}  ${row.initials.padEnd(initialsWidth)}  ${row.category.padEnd(categoryWidth)}  ${row.extension.padEnd(extensionWidth)}  ${row.description}`)
  }
}

function showReplHelp(query?: string): void {
  const cleaned = query?.trim() ?? ''
  const entries = cleaned ? searchCommandRegistry(cleaned).slice(0, 12) : getFeaturedCommandEntries()
  if (cleaned && entries.length === 0) {
    warn(`没有匹配到命令: ${cleaned}`)
    info('可尝试 /help provider、/help pga，或 /dictionary 打开独立搜索窗口')
    return
  }

  log(`\n${C.bold}PepaPico 命令帮助${C.reset}`)
  log(`  ${C.dim}快速查询可用 /help provider /help pga；完整搜索与排序请用 /dictionary${C.reset}`)
  printCommandIndex()
  log('')
  printCommandEntries(entries)
}

function getProviderConfigPath(ws: PepacooWorkspace): string {
  return join(ws.pepacooDir, 'providers.json')
}

function ensureProviderConfigExample(ws: PepacooWorkspace): string {
  const examplePath = join(ws.pepacooDir, 'providers.example.jsonc')
  writeFileSync(examplePath, PROVIDER_CONFIG_SAMPLE, 'utf-8')
  return examplePath
}

function readTextFileOrEmpty(filePath: string): string {
  return existsSync(filePath) ? readFileSync(filePath, 'utf-8') : ''
}

interface CollaborationInviteSecretRecord extends CollaborationInviteSummary {
  token: string
}

interface CollaborationGateSecretRecord {
  passwordSalt: string
  passwordHash: string
  updatedAt?: string
}

interface CollaborationSecretsFile {
  version: string
  invites: CollaborationInviteSecretRecord[]
  gate?: CollaborationGateSecretRecord
}

interface BasicNetworkAddress {
  address: string
  family: string | number
  internal: boolean
}

function getCollaborationConfigPath(ws: PepacooWorkspace): string {
  return join(ws.pepacooDir, 'collaboration.json')
}

function getCollaborationDir(ws: PepacooWorkspace): string {
  return join(ws.pepacooDir, 'collaboration')
}

function getCollaborationSecretsPath(ws: PepacooWorkspace): string {
  return join(getCollaborationDir(ws), 'invites.json')
}

function getCollaborationPublicKeyPath(ws: PepacooWorkspace): string {
  return join(getCollaborationDir(ws), 'host-public.pem')
}

function getCollaborationPrivateKeyPath(ws: PepacooWorkspace): string {
  return join(getCollaborationDir(ws), 'host-private.pem')
}

function ensureCollaborationIgnoreRules(ws: PepacooWorkspace): void {
  const gitignorePath = join(ws.pepacooDir, '.gitignore')
  const current = readTextFileOrEmpty(gitignorePath)
  const requiredEntries = ['collaboration.json', 'collaboration/']
  let next = current

  for (const entry of requiredEntries) {
    if (next.includes(entry)) continue
    if (next.length > 0 && !next.endsWith('\n')) next += '\n'
    next += `${entry}\n`
  }

  if (next !== current) {
    writeFileSync(gitignorePath, next, 'utf-8')
  }
}

function ensureCollaborationPrivateFiles(ws: PepacooWorkspace): void {
  mkdirSync(getCollaborationDir(ws), { recursive: true })
  ensureCollaborationIgnoreRules(ws)
}

function loadCollaborationSecrets(ws: PepacooWorkspace): CollaborationSecretsFile {
  ensureCollaborationPrivateFiles(ws)
  const filepath = getCollaborationSecretsPath(ws)
  if (!existsSync(filepath)) {
    return { version: '0.1.0', invites: [] }
  }

  try {
    const raw = JSON.parse(readFileSync(filepath, 'utf-8')) as Partial<CollaborationSecretsFile>
    const invites = Array.isArray(raw.invites)
      ? raw.invites
        .filter((invite): invite is CollaborationInviteSecretRecord => !!invite && typeof invite === 'object' && typeof invite.id === 'string' && typeof invite.token === 'string')
        .map((invite) => {
          const role: CollaborationInviteRole = invite.role === 'viewer' ? 'viewer' : 'operator'
          const status: CollaborationInviteSecretRecord['status'] = invite.status === 'revoked' || invite.status === 'expired' ? invite.status : 'active'
          return {
            id: invite.id,
            label: invite.label,
            role,
            status,
            createdAt: invite.createdAt,
            expiresAt: invite.expiresAt,
            token: invite.token,
          }
        })
      : []
    const gate = raw.gate && typeof raw.gate === 'object'
      && typeof raw.gate.passwordSalt === 'string'
      && typeof raw.gate.passwordHash === 'string'
      ? {
          passwordSalt: raw.gate.passwordSalt,
          passwordHash: raw.gate.passwordHash,
          updatedAt: typeof raw.gate.updatedAt === 'string' && raw.gate.updatedAt.trim() ? raw.gate.updatedAt.trim() : undefined,
        }
      : undefined
    return { version: '0.1.0', invites, gate }
  } catch {
    return { version: '0.1.0', invites: [] }
  }
}

function saveCollaborationSecrets(ws: PepacooWorkspace, file: CollaborationSecretsFile): void {
  ensureCollaborationPrivateFiles(ws)
  writeFileSync(getCollaborationSecretsPath(ws), JSON.stringify(file, null, 2), 'utf-8')
}

function computePublicKeyFingerprint(publicKeyPem: string): string {
  const digest = createHash('sha256').update(publicKeyPem).digest('hex').toUpperCase()
  const grouped = digest.match(/.{1,2}/g)?.join(':') ?? digest
  return `SHA256:${grouped}`
}

function ensureCollaborationKeyPair(ws: PepacooWorkspace): { fingerprint: string; rotatedAt?: string } {
  ensureCollaborationPrivateFiles(ws)

  const publicKeyPath = getCollaborationPublicKeyPath(ws)
  const privateKeyPath = getCollaborationPrivateKeyPath(ws)
  let publicKeyPem = readTextFileOrEmpty(publicKeyPath)
  let privateKeyPem = readTextFileOrEmpty(privateKeyPath)
  let rotatedAt: string | undefined

  if (!publicKeyPem.trim() || !privateKeyPem.trim()) {
    const generated = generateKeyPairSync('rsa', {
      modulusLength: 4096,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    })
    publicKeyPem = generated.publicKey
    privateKeyPem = generated.privateKey
    writeFileSync(publicKeyPath, publicKeyPem, 'utf-8')
    writeFileSync(privateKeyPath, privateKeyPem, 'utf-8')
    rotatedAt = new Date().toISOString()
  }

  return {
    fingerprint: computePublicKeyFingerprint(publicKeyPem),
    rotatedAt,
  }
}

function hashCollaborationPassword(password: string, salt: string): string {
  return scryptSync(password, salt, 64).toString('hex')
}

function hasCollaborationAccessPassword(ws: PepacooWorkspace): boolean {
  const secrets = loadCollaborationSecrets(ws)
  return typeof secrets.gate?.passwordHash === 'string' && typeof secrets.gate.passwordSalt === 'string'
}

function setCollaborationAccessPassword(ws: PepacooWorkspace, password: string): string {
  const normalized = password.trim()
  if (normalized.length < 8) {
    throw new Error('访问密码至少需要 8 个字符')
  }

  const updatedAt = new Date().toISOString()
  const salt = randomBytes(16).toString('hex')
  const passwordHash = hashCollaborationPassword(normalized, salt)
  const secrets = loadCollaborationSecrets(ws)
  secrets.gate = { passwordSalt: salt, passwordHash, updatedAt }
  saveCollaborationSecrets(ws, secrets)

  const config = ws.getCollaborationConfig()
  ws.saveCollaborationConfig({
    ...config,
    accessGate: {
      passwordRequired: true,
      passwordUpdatedAt: updatedAt,
    },
  })
  return updatedAt
}

function clearCollaborationAccessPassword(ws: PepacooWorkspace): void {
  const secrets = loadCollaborationSecrets(ws)
  delete secrets.gate
  saveCollaborationSecrets(ws, secrets)

  const config = ws.getCollaborationConfig()
  ws.saveCollaborationConfig({
    ...config,
    accessGate: {
      passwordRequired: false,
      passwordUpdatedAt: undefined,
    },
  })
}

function getLanKernelForWorkspace(ws: PepacooWorkspace): WorkTreeServerKernel | null {
  if (!session || session.ws.projectPath !== ws.projectPath) return null
  return session.workTreeKernel
}

function resolveLanNodeId(ws: PepacooWorkspace, nodeArg: string): string | null {
  const kernel = getLanKernelForWorkspace(ws)
  if (!kernel) return null
  const normalized = nodeArg.trim()
  if (!normalized) return null
  if (normalized === '/' || normalized === 'root') return kernel.getRootNode().id
  return kernel.getNode(normalized)?.id ?? null
}

function getLanNodeLabel(ws: PepacooWorkspace, nodeId: string): string {
  const kernel = getLanKernelForWorkspace(ws)
  return kernel?.getNode(nodeId)?.name ?? nodeId
}

function parseCollaborationPermissions(tokens: string[]): CollaborationPermission[] {
  const parsed = tokens
    .flatMap((token) => token.split(','))
    .map((token) => token.trim().toLowerCase())
    .filter(Boolean)
  const invalid = parsed.filter((token) => !COLLABORATION_POLICY_PERMISSION_SET.has(token))
  if (invalid.length > 0) {
    throw new Error(`未知权限: ${[...new Set(invalid)].join(', ')}`)
  }
  return [...new Set(parsed)] as CollaborationPermission[]
}

function formatAclEntries(entries: CollaborationAccessEntry[]): string {
  if (entries.length === 0) return '(none)'
  return entries.map((entry) => `${entry.accountId}[${entry.permissions.join(',') || 'none'}]`).join('  ')
}

function printCollaborationMappings(ws: PepacooWorkspace, nodeId?: string): void {
  const config = ws.getCollaborationConfig()
  const mappings = nodeId
    ? config.nodeMappings.filter((mapping) => mapping.nodeId === nodeId)
    : config.nodeMappings

  log(`  本地 root client: ${LOCAL_ROOT_CLIENT_ACCOUNT_ID} ${C.dim}(永远白名单，永不进入黑名单)${C.reset}`)
  if (mappings.length === 0) {
    log('  节点映射: (none)')
    return
  }

  log(`  节点映射: ${mappings.length}`)
  for (const mapping of mappings) {
    log(`    - ${mapping.alias ?? getLanNodeLabel(ws, mapping.nodeId)} ${C.dim}(${mapping.nodeId})${C.reset} mode=${mapping.mode} perms=${mapping.exportedPermissions.join(',') || 'none'}`)
    log(`      allow: ${formatAclEntries(mapping.allowList)}`)
    log(`      deny: ${formatAclEntries(mapping.denyList)}`)
  }
}

function requireNodeMapping(ws: PepacooWorkspace, nodeId: string): CollaborationNodeMapping {
  const mapping = ws.getCollaborationConfig().nodeMappings.find((entry) => entry.nodeId === nodeId)
  if (!mapping) throw new Error(`节点尚未映射: ${nodeId}`)
  return mapping
}

function saveNodeMapping(ws: PepacooWorkspace, nextMapping: CollaborationNodeMapping): CollaborationNodeMapping {
  const config = ws.getCollaborationConfig()
  const nodeMappings = [
    nextMapping,
    ...config.nodeMappings.filter((entry) => entry.nodeId !== nextMapping.nodeId),
  ]
  const saved = ws.saveCollaborationConfig({ ...config, nodeMappings })
  return saved.nodeMappings.find((entry) => entry.nodeId === nextMapping.nodeId) ?? nextMapping
}

function upsertNodeMapping(
  ws: PepacooWorkspace,
  nodeId: string,
  mode: CollaborationMappingMode,
  exportedPermissions: CollaborationPermission[],
): CollaborationNodeMapping {
  const current = ws.getCollaborationConfig().nodeMappings.find((entry) => entry.nodeId === nodeId)
  const nextMapping: CollaborationNodeMapping = {
    nodeId,
    alias: getLanNodeLabel(ws, nodeId),
    mode,
    exportedPermissions,
    allowList: current?.allowList ?? [],
    denyList: current?.denyList ?? [],
    note: current?.note,
  }
  return saveNodeMapping(ws, nextMapping)
}

function removeNodeMapping(ws: PepacooWorkspace, nodeId: string): boolean {
  const config = ws.getCollaborationConfig()
  if (!config.nodeMappings.some((entry) => entry.nodeId === nodeId)) return false
  ws.saveCollaborationConfig({
    ...config,
    nodeMappings: config.nodeMappings.filter((entry) => entry.nodeId !== nodeId),
  })
  return true
}

function updateNodeMappingMode(ws: PepacooWorkspace, nodeId: string, mode: CollaborationMappingMode): CollaborationNodeMapping {
  const mapping = requireNodeMapping(ws, nodeId)
  return saveNodeMapping(ws, { ...mapping, mode })
}

function updateNodeAcl(
  ws: PepacooWorkspace,
  nodeId: string,
  listKind: 'allow' | 'deny',
  accountId: string,
  permissions: CollaborationPermission[],
  action: 'set' | 'clear',
): CollaborationNodeMapping {
  const normalizedAccountId = accountId.trim()
  if (!normalizedAccountId) throw new Error('账号标识不能为空')
  if (normalizedAccountId === LOCAL_ROOT_CLIENT_ACCOUNT_ID && listKind === 'deny') {
    throw new Error('本地 root client 永远不允许进入黑名单')
  }

  const mapping = requireNodeMapping(ws, nodeId)
  const invalidPermissions = permissions.filter((permission) => !mapping.exportedPermissions.includes(permission))
  if (action === 'set' && invalidPermissions.length > 0) {
    throw new Error(`权限未在该节点映射中导出: ${invalidPermissions.join(', ')}`)
  }

  const targetList = listKind === 'allow' ? [...mapping.allowList] : [...mapping.denyList]
  const index = targetList.findIndex((entry) => entry.accountId === normalizedAccountId)

  if (action === 'clear') {
    if (normalizedAccountId === LOCAL_ROOT_CLIENT_ACCOUNT_ID && listKind === 'allow') {
      throw new Error('本地 root client 白名单是保底规则，不能清除')
    }
    if (index >= 0) targetList.splice(index, 1)
  } else if (index >= 0) {
    targetList[index] = {
      ...targetList[index],
      permissions: [...new Set([...targetList[index].permissions, ...permissions])],
    }
  } else {
    targetList.push({ accountId: normalizedAccountId, permissions })
  }

  return saveNodeMapping(ws, {
    ...mapping,
    allowList: listKind === 'allow' ? targetList : mapping.allowList,
    denyList: listKind === 'deny' ? targetList : mapping.denyList,
  })
}

function isPrivateIpv4Address(value: string): boolean {
  if (/^10\./.test(value)) return true
  if (/^192\.168\./.test(value)) return true
  const match = value.match(/^172\.(\d{1,3})\./)
  if (!match) return false
  const second = Number.parseInt(match[1], 10)
  return second >= 16 && second <= 31
}

function isAllowedLanListenHost(value: string): boolean {
  const host = value.trim().toLowerCase()
  if (!host) return false
  if (host === '0.0.0.0' || host === '::' || host === 'localhost' || host === '127.0.0.1') return true
  return isPrivateIpv4Address(host)
}

function listPrivateLanAddresses(): string[] {
  const addresses = new Set<string>()
  const nets = networkInterfaces() as Record<string, BasicNetworkAddress[] | undefined>
  for (const key of Object.keys(nets)) {
    const entries = nets[key]
    if (!entries) continue
    for (const entry of entries) {
      const family = typeof entry.family === 'string' ? entry.family : String(entry.family)
      if (entry.internal || family !== 'IPv4') continue
      if (isPrivateIpv4Address(entry.address)) addresses.add(entry.address)
    }
  }
  return [...addresses]
}

function formatLanAddresses(addresses: string[], port: number): string[] {
  return addresses.map((address) => `${address}:${port}`)
}

function buildInviteCapsule(config: CollaborationConfig, invite: CollaborationInviteSummary, token: string): string {
  const payload = {
    v: 1,
    kind: 'pepapico-lan-invite',
    inviteId: invite.id,
    token,
    endpoint: config.advertisedAddresses?.[0] ?? config.endpoint,
    ingressPort: config.externalPorts.ingress,
    egressPort: config.externalPorts.egress,
    handshake: config.handshake,
    cipher: config.transportCipher,
    fingerprint: config.publicKeyFingerprint,
    passwordRequired: config.accessGate.passwordRequired,
    expiresAt: invite.expiresAt,
  }
  return `pico-lan:${Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url')}`
}

function showLanSummary(ws: PepacooWorkspace): void {
  const config = ws.getCollaborationConfig()
  const passwordReady = hasCollaborationAccessPassword(ws)
  log(`${C.bold}当前项目私有协作${C.reset}`)
  divider()
  log(`  文件: ${getCollaborationConfigPath(ws)}`)
  log(`  私钥目录: ${getCollaborationDir(ws)}`)
  log(`  公网暴露: ${C.red}disabled${C.reset}`)

  if (!config.enabled || config.mode === 'disabled') {
    log(`  模式: ${C.dim}off${C.reset}`)
    log(`  握手: ${config.handshake}`)
    log(`  传输: ${config.transportCipher}`)
    log(`  ${C.dim}执行 /lan host [port] [listenHost] 进入局域网私有模式${C.reset}`)
    return
  }

  log(`  模式: ${C.green}${config.mode}${C.reset} (invite-only / manual discovery)`)
  log(`  监听: ${config.listenHost}:${config.port}`)
  log(`  外部端口: in=${config.externalPorts.ingress} out=${config.externalPorts.egress}`)
  if (config.advertisedAddresses && config.advertisedAddresses.length > 0) {
    log(`  可通告地址: ${config.advertisedAddresses.join(', ')}`)
  }
  log(`  握手: ${config.handshake}`)
  log(`  传输: ${config.transportCipher}`)
  log(`  指纹: ${config.publicKeyFingerprint ?? '(未生成)'}`)
  log(`  密码门槛: ${config.accessGate.passwordRequired ? (passwordReady ? 'enabled' : 'configured-but-missing') : 'off'}`)
  const activeInvites = config.invites.filter((invite) => invite.status === 'active')
  log(`  邀请: active=${activeInvites.length} total=${config.invites.length}`)
  if (config.note) log(`  备注: ${config.note}`)
  printCollaborationMappings(ws)
  log(`  ${C.dim}/lan invite <label> [viewer|operator] [hours]${C.reset}`)
  log(`  ${C.dim}/lan map add <nodeId> <whitelist|blacklist> <permission...>${C.reset}`)
  log(`  ${C.dim}/lan acl <allow|deny|clear|list> ...${C.reset}`)
  log(`  ${C.dim}/lan ports <ingress> [egress]${C.reset}`)
  log(`  ${C.dim}/lan password <set|clear|status>${C.reset}`)
  log(`  ${C.dim}/lan revoke <inviteId>${C.reset}`)
  log(`  ${C.dim}/lan stop${C.reset}`)
}

function issueCollaborationInvite(
  ws: PepacooWorkspace,
  label: string,
  role: CollaborationInviteRole,
  hours: number,
): { summary: CollaborationInviteSummary; token: string; capsule: string } {
  const config = ws.getCollaborationConfig()
  if (!config.enabled || config.mode !== 'lan') {
    throw new Error('当前项目尚未启用局域网协作，请先执行 /lan host')
  }
  if (config.accessGate.passwordRequired && !hasCollaborationAccessPassword(ws)) {
    throw new Error('当前已启用外部访问密码，但本地未找到有效密码记录；请重新执行 /lan password set')
  }

  const now = new Date().toISOString()
  const expiresAt = hours > 0 ? new Date(Date.now() + hours * 60 * 60 * 1000).toISOString() : undefined
  const summary: CollaborationInviteSummary = {
    id: `invite-${randomUUID().slice(0, 8)}`,
    label,
    role,
    status: 'active',
    createdAt: now,
    expiresAt,
  }
  const token = randomBytes(32).toString('base64url')

  const nextConfig = ws.saveCollaborationConfig({
    ...config,
    lastInviteIssuedAt: now,
    invites: [summary, ...config.invites],
  })

  const secrets = loadCollaborationSecrets(ws)
  secrets.invites = [
    { ...summary, token },
    ...secrets.invites.filter((invite) => invite.id !== summary.id),
  ]
  saveCollaborationSecrets(ws, secrets)

  return {
    summary,
    token,
    capsule: buildInviteCapsule(nextConfig, summary, token),
  }
}

function revokeCollaborationInvite(ws: PepacooWorkspace, inviteId: string): boolean {
  const config = ws.getCollaborationConfig()
  const current = config.invites.find((invite) => invite.id === inviteId)
  if (!current) return false

  ws.saveCollaborationConfig({
    ...config,
    invites: config.invites.map((invite) => invite.id === inviteId ? { ...invite, status: 'revoked' } : invite),
  })

  const secrets = loadCollaborationSecrets(ws)
  secrets.invites = secrets.invites.map((invite) => invite.id === inviteId ? { ...invite, status: 'revoked' } : invite)
  saveCollaborationSecrets(ws, secrets)
  return true
}

async function handleLanCommand(ws: PepacooWorkspace, args: string[]): Promise<void> {
  const sub = (args[0] ?? 'status').toLowerCase()

  if (sub === 'status' || sub === 'show' || sub === 'list') {
    showLanSummary(ws)
    return
  }

  if (sub === 'host' || sub === 'start' || sub === 'enable') {
    const current = ws.getCollaborationConfig()
    const port = args[1] ? Number.parseInt(args[1], 10) : current.port
    const listenHost = args[2] ?? current.listenHost
    if (!Number.isInteger(port) || port <= 0 || port > 65535) {
      warn('端口必须是 1-65535 的整数')
      return
    }
    if (!isAllowedLanListenHost(listenHost)) {
      warn('当前只允许 0.0.0.0、localhost、127.0.0.1 或 RFC1918 私网地址')
      return
    }

    const keyPair = ensureCollaborationKeyPair(ws)
    const addresses = formatLanAddresses(listPrivateLanAddresses(), port)
    ws.saveCollaborationConfig({
      ...current,
      enabled: true,
      mode: 'lan',
      listenHost,
      port,
      endpoint: addresses[0] ?? `${listenHost}:${port}`,
      advertisedAddresses: addresses,
      publicKeyFingerprint: keyPair.fingerprint,
      lastKeyRotationAt: keyPair.rotatedAt ?? current.lastKeyRotationAt,
      note: '局域网私有协作已启用。当前版本仅开放 NAS 风格的手动邀请控制面，不允许公网暴露。',
    })
    ok(`局域网私有协作已启用: ${listenHost}:${port}`)
    info('默认仍为 invite-only；公网暴露与自动发现均被禁用。')
    showLanSummary(ws)
    return
  }

  if (sub === 'invite') {
    const label = args[1] ?? `peer-${Date.now().toString().slice(-4)}`
    const role = args[2] === 'viewer' ? 'viewer' : 'operator'
    const hours = args[3] ? Number.parseInt(args[3], 10) : 24
    if (!Number.isInteger(hours) || hours <= 0 || hours > 24 * 30) {
      warn('邀请有效期必须是 1-720 小时')
      return
    }
    const issued = issueCollaborationInvite(ws, label, role, hours)
    ok(`已签发邀请 ${issued.summary.id} (${role})`)
    log(`  Endpoint: ${ws.getCollaborationConfig().advertisedAddresses?.[0] ?? '(未计算)'}`)
    log(`  Fingerprint: ${ws.getCollaborationConfig().publicKeyFingerprint ?? '(未生成)'}`)
    log(`  Token: ${issued.token}`)
    log(`  Capsule: ${issued.capsule}`)
    info('邀请令牌只会在签发时显示一次；请通过可信私密渠道发送。')
    return
  }

  if (sub === 'map') {
    const action = (args[1] ?? 'list').toLowerCase()

    if (action === 'list') {
      const nodeArg = args[2]
      if (!nodeArg) {
        printCollaborationMappings(ws)
        return
      }
      const nodeId = resolveLanNodeId(ws, nodeArg)
      if (!nodeId) {
        warn(`无法解析目标节点: ${nodeArg}`)
        return
      }
      printCollaborationMappings(ws, nodeId)
      return
    }

    if (action === 'add') {
      const nodeArg = args[2]
      const modeArg = args[3]
      if (!nodeArg || !modeArg) {
        warn('用法: /lan map add <nodeId> <whitelist|blacklist> <permission...>')
        return
      }
      const nodeId = resolveLanNodeId(ws, nodeArg)
      if (!nodeId) {
        warn(`无法解析目标节点: ${nodeArg}`)
        return
      }
      const mode: CollaborationMappingMode | null = modeArg === 'blacklist' || modeArg === 'whitelist' ? modeArg : null
      if (!mode) {
        warn('映射模式只能是 whitelist 或 blacklist')
        return
      }
      try {
        const permissions = parseCollaborationPermissions(args.slice(4))
        if (permissions.length === 0) {
          warn('至少需要声明一个导出权限')
          return
        }
        const mapping = upsertNodeMapping(ws, nodeId, mode, permissions)
        ok(`已映射节点 ${mapping.alias ?? nodeId} (${mode})`)
      } catch (error) {
        warn(error instanceof Error ? error.message : String(error))
      }
      return
    }

    if (action === 'mode') {
      const nodeArg = args[2]
      const modeArg = args[3]
      if (!nodeArg || !modeArg) {
        warn('用法: /lan map mode <nodeId> <whitelist|blacklist>')
        return
      }
      const nodeId = resolveLanNodeId(ws, nodeArg)
      if (!nodeId) {
        warn(`无法解析目标节点: ${nodeArg}`)
        return
      }
      const mode: CollaborationMappingMode | null = modeArg === 'blacklist' || modeArg === 'whitelist' ? modeArg : null
      if (!mode) {
        warn('映射模式只能是 whitelist 或 blacklist')
        return
      }
      try {
        const mapping = updateNodeMappingMode(ws, nodeId, mode)
        ok(`已切换 ${mapping.alias ?? nodeId} 的映射模式为 ${mode}`)
      } catch (error) {
        warn(error instanceof Error ? error.message : String(error))
      }
      return
    }

    if (action === 'remove') {
      const nodeArg = args[2]
      if (!nodeArg) {
        warn('用法: /lan map remove <nodeId>')
        return
      }
      const nodeId = resolveLanNodeId(ws, nodeArg)
      if (!nodeId) {
        warn(`无法解析目标节点: ${nodeArg}`)
        return
      }
      if (!removeNodeMapping(ws, nodeId)) {
        warn(`节点未映射: ${nodeId}`)
        return
      }
      ok(`已取消节点映射 ${nodeId}`)
      return
    }
  }

  if (sub === 'acl') {
    const action = (args[1] ?? 'list').toLowerCase()

    if (action === 'list') {
      const nodeArg = args[2]
      if (!nodeArg) {
        printCollaborationMappings(ws)
        return
      }
      const nodeId = resolveLanNodeId(ws, nodeArg)
      if (!nodeId) {
        warn(`无法解析目标节点: ${nodeArg}`)
        return
      }
      printCollaborationMappings(ws, nodeId)
      return
    }

    if (action === 'allow' || action === 'deny') {
      const nodeArg = args[2]
      const accountId = args[3]
      if (!nodeArg || !accountId) {
        warn('用法: /lan acl <allow|deny> <nodeId> <accountId> <permission...>')
        return
      }
      const nodeId = resolveLanNodeId(ws, nodeArg)
      if (!nodeId) {
        warn(`无法解析目标节点: ${nodeArg}`)
        return
      }
      try {
        const permissions = parseCollaborationPermissions(args.slice(4))
        if (permissions.length === 0) {
          warn('至少需要声明一个权限')
          return
        }
        const mapping = updateNodeAcl(ws, nodeId, action, accountId, permissions, 'set')
        ok(`已更新 ${mapping.alias ?? nodeId} 的 ${action} 列表`)
      } catch (error) {
        warn(error instanceof Error ? error.message : String(error))
      }
      return
    }

    if (action === 'clear') {
      const nodeArg = args[2]
      const listKind = args[3]
      const accountId = args[4]
      if (!nodeArg || !listKind || !accountId) {
        warn('用法: /lan acl clear <nodeId> <allow|deny> <accountId>')
        return
      }
      const nodeId = resolveLanNodeId(ws, nodeArg)
      if (!nodeId) {
        warn(`无法解析目标节点: ${nodeArg}`)
        return
      }
      if (listKind !== 'allow' && listKind !== 'deny') {
        warn('清除目标只能是 allow 或 deny')
        return
      }
      try {
        const mapping = updateNodeAcl(ws, nodeId, listKind, accountId, [], 'clear')
        ok(`已清除 ${mapping.alias ?? nodeId} 的 ${listKind} 条目 ${accountId}`)
      } catch (error) {
        warn(error instanceof Error ? error.message : String(error))
      }
      return
    }
  }

  if (sub === 'ports') {
    const ingress = args[1] ? Number.parseInt(args[1], 10) : NaN
    const egress = args[2] ? Number.parseInt(args[2], 10) : ingress
    if (!Number.isInteger(ingress) || ingress <= 0 || ingress > 65535) {
      warn('入站端口必须是 1-65535 的整数')
      return
    }
    if (!Number.isInteger(egress) || egress <= 0 || egress > 65535) {
      warn('出站端口必须是 1-65535 的整数')
      return
    }
    const current = ws.getCollaborationConfig()
    ws.saveCollaborationConfig({
      ...current,
      externalPorts: { ingress, egress },
    })
    ok(`已设置外部端口 in=${ingress} out=${egress}`)
    return
  }

  if (sub === 'password') {
    const action = (args[1] ?? 'status').toLowerCase()
    if (action === 'status') {
      const current = ws.getCollaborationConfig()
      info(`外部访问密码: ${current.accessGate.passwordRequired ? (hasCollaborationAccessPassword(ws) ? 'enabled' : 'configured-but-missing') : 'off'}`)
      return
    }
    if (action === 'set') {
      const password = await askHidden('设置 LAN 外部访问密码: ')
      const confirmPassword = await askHidden('再次输入密码确认: ')
      if (password !== confirmPassword) {
        warn('两次输入的密码不一致')
        return
      }
      try {
        setCollaborationAccessPassword(ws, password)
        ok('已设置外部访问密码门槛')
      } catch (error) {
        warn(error instanceof Error ? error.message : String(error))
      }
      return
    }
    if (action === 'clear') {
      clearCollaborationAccessPassword(ws)
      ok('已清除外部访问密码门槛')
      return
    }
  }

  if (sub === 'revoke') {
    const inviteId = args[1]
    if (!inviteId) {
      warn('用法: /lan revoke <inviteId>')
      return
    }
    if (!revokeCollaborationInvite(ws, inviteId)) {
      warn(`邀请不存在: ${inviteId}`)
      return
    }
    ok(`已撤销邀请 ${inviteId}`)
    return
  }

  if (sub === 'stop' || sub === 'disable') {
    const current = ws.getCollaborationConfig()
    ws.saveCollaborationConfig({
      ...current,
      enabled: false,
      mode: 'disabled',
      endpoint: undefined,
      advertisedAddresses: undefined,
      note: '局域网私有协作已停用。',
    })
    ok('局域网私有协作已停用')
    return
  }

  log('  /lan                 查看当前私有协作状态')
  log('  /lan host [port] [listenHost]   启用局域网私有协作控制面')
  log('  /lan invite <label> [viewer|operator] [hours]   签发私有邀请')
  log('  /lan map add <nodeId> <whitelist|blacklist> <permission...>   映射节点并声明导出权限')
  log('  /lan map remove <nodeId>        取消节点映射')
  log('  /lan acl <allow|deny|clear|list> ...   维护节点账号 ACL')
  log('  /lan ports <ingress> [egress]   设置外部入站/出站端口')
  log('  /lan password <set|clear|status>   维护访问密码门槛')
  log('  /lan revoke <inviteId>          撤销邀请')
  log('  /lan stop                       关闭局域网私有协作')
}

function reloadProviderConfig(ws: PepacooWorkspace): boolean {
  providerCache.clear()
  try {
    refreshSessionCoordinatorModelBinding()
    ok('Provider 配置已重载')
    info(`当前协调者模型保持为: ${session?.coordinator.model ?? 'unknown'}`)
    return true
  } catch (error) {
    err(`Provider 重载失败: ${error instanceof Error ? error.message : String(error)}`)
    info('当前会话继续使用旧 Provider；修正 JSON 后可再次执行 /provider reload 或 /restart')
    return false
  }
}

function showProviderSummary(ws: PepacooWorkspace): void {
  const cfg = ws.getProviders()
  log(`${C.bold}当前项目 Provider${C.reset}`)
  divider()
  log(`  文件: ${getProviderConfigPath(ws)}`)
  log(`  默认: ${cfg.default || '(未设置)'}`)
  for (const [name, provider] of Object.entries(cfg.providers)) {
    const marker = name === cfg.default ? `${C.green}●${C.reset}` : `${C.dim}○${C.reset}`
    const endpoint = provider.baseUrl ? ` ${C.dim}${provider.baseUrl}${C.reset}` : ''
    log(`  ${marker} ${name} (${provider.type})${endpoint}`)
  }
  if (Object.keys(cfg.providers).length === 0) {
    log(`  ${C.dim}(当前没有 Provider 配置)${C.reset}`)
  }
  log(`  ${C.dim}编辑 JSON: /provider edit${C.reset}`)
  log(`  ${C.dim}重载配置: /provider reload${C.reset}`)
}

function getModelConfigPath(ws: PepacooWorkspace): string {
  return join(ws.pepacooDir, 'models.json')
}

function showModelSummary(ws: PepacooWorkspace, coordinator: Agent): void {
  const modelsCfg = ws.getModels()
  const currentCoordinatorModelId = getAgentAssignedModelId(coordinator, 'coordinator') ?? '(unknown)'

  log(`${C.bold}当前项目 Model Catalog${C.reset}`)
  divider()
  log(`  文件: ${getModelConfigPath(ws)}`)
  log(`  协调者: ${currentCoordinatorModelId} -> ${coordinator.model}`)
  log(`  默认 worker: ${modelsCfg.worker.modelId}`)
  log(`  默认 scanner: ${modelsCfg.scanner.modelId}`)

  if (modelsCfg.depthOverrides && Object.keys(modelsCfg.depthOverrides).length > 0) {
    log(`  Depth Overrides: ${Object.entries(modelsCfg.depthOverrides)
      .map(([depth, selection]) => `${depth}:${selection.modelId}`)
      .join(', ')}`)
  }
  if (modelsCfg.tagOverrides && Object.keys(modelsCfg.tagOverrides).length > 0) {
    log(`  Tag Overrides: ${Object.entries(modelsCfg.tagOverrides)
      .map(([tag, selection]) => `${tag}:${selection.modelId}`)
      .join(', ')}`)
  }

  divider()
  for (const [modelId, definition] of Object.entries(modelsCfg.models)) {
    const usages = collectModelUsageLabels(modelsCfg, coordinator, modelId)
    const usageLabel = usages.length > 0 ? ` ${C.dim}[${usages.join(', ')}]${C.reset}` : ''
    const attrs = [
      definition.contextWindow ? `ctx=${definition.contextWindow}` : '',
      definition.reasoning ? `reasoning=${definition.reasoning}` : '',
      definition.multimodal === true ? 'multimodal=yes' : definition.multimodal === false ? 'multimodal=no' : '',
      definition.pricing?.inputPerMillion !== undefined ? `in=${definition.pricing.inputPerMillion}/${definition.pricing.currency ?? 'USD'}m` : '',
      definition.pricing?.outputPerMillion !== undefined ? `out=${definition.pricing.outputPerMillion}/${definition.pricing.currency ?? 'USD'}m` : '',
    ].filter(Boolean)
    log(`  ${C.bold}${modelId}${C.reset}${usageLabel}`)
    log(`      ${definition.provider} / ${definition.name}`)
    if (attrs.length > 0) log(`      ${C.dim}${attrs.join('  ')}${C.reset}`)
  }

  if (Object.keys(modelsCfg.models).length === 0) {
    log(`  ${C.dim}(当前没有模型定义)${C.reset}`)
  }

  log(`  ${C.dim}/model add <modelId> <provider> <modelName>${C.reset}`)
  log(`  ${C.dim}/model set <modelId> <field> <value>${C.reset}`)
  log(`  ${C.dim}/model use <modelId> [coordinator|worker|scanner]${C.reset}`)
  log(`  ${C.dim}/model override depth <n> <modelId>${C.reset}`)
  log(`  ${C.dim}/model override tag <tag> <modelId>${C.reset}`)
}

function writeModelsConfig(ws: PepacooWorkspace, modelsCfg: ModelsConfig): ModelsConfig {
  const normalized = normalizeModelsConfig(modelsCfg)
  ws.writeConfig('models.json', normalized)
  return normalized
}

function collectModelUsageLabels(modelsCfg: ModelsConfig, coordinator: Agent, modelId: string): string[] {
  const labels: string[] = []
  if (modelsCfg.coordinator.modelId === modelId) labels.push('coordinator')
  if (modelsCfg.worker.modelId === modelId) labels.push('worker')
  if (modelsCfg.scanner.modelId === modelId) labels.push('scanner')
  for (const [depth, selection] of Object.entries(modelsCfg.depthOverrides ?? {})) {
    if (selection.modelId === modelId) labels.push(`depth:${depth}`)
  }
  for (const [tag, selection] of Object.entries(modelsCfg.tagOverrides ?? {})) {
    if (selection.modelId === modelId) labels.push(`tag:${tag}`)
  }
  for (const agent of coordinator.getAllActive()) {
    if (agent.id === coordinator.id) continue
    if (getAgentAssignedModelId(agent) === modelId) labels.push(`active:${agent.name}`)
  }
  return [...new Set(labels)]
}

function parseModelBoolean(value: string): boolean | null {
  const normalized = value.trim().toLowerCase()
  if (['true', '1', 'yes', 'y', 'on'].includes(normalized)) return true
  if (['false', '0', 'no', 'n', 'off'].includes(normalized)) return false
  return null
}

function normalizeTagKey(value: string): string {
  return value.trim().toLowerCase()
}

function updateWorkspaceModelField(
  model: WorkspaceModelDefinition,
  field: string,
  rawValue: string,
): { ok: boolean; message: string; next?: WorkspaceModelDefinition } {
  const next: WorkspaceModelDefinition = {
    ...model,
    pricing: model.pricing ? { ...model.pricing } : undefined,
  }
  const value = rawValue.trim()
  const shouldClear = ['-', 'null', 'none', 'unset'].includes(value.toLowerCase())

  switch (field) {
    case 'provider':
      if (!value) return { ok: false, message: 'provider 不能为空' }
      next.provider = value
      return { ok: true, message: `provider 已更新为 ${value}`, next }
    case 'name':
      if (!value) return { ok: false, message: 'name 不能为空' }
      next.name = value
      return { ok: true, message: `name 已更新为 ${value}`, next }
    case 'context':
    case 'contextwindow': {
      if (shouldClear) {
        delete next.contextWindow
        return { ok: true, message: 'contextWindow 已清空', next }
      }
      const parsed = Number.parseInt(value, 10)
      if (!Number.isFinite(parsed) || parsed <= 0) return { ok: false, message: 'contextWindow 必须是正整数' }
      next.contextWindow = parsed
      return { ok: true, message: `contextWindow 已更新为 ${parsed}`, next }
    }
    case 'reasoning': {
      if (shouldClear) {
        delete next.reasoning
        return { ok: true, message: 'reasoning 已清空', next }
      }
      if (!['low', 'medium', 'high'].includes(value)) return { ok: false, message: 'reasoning 只能是 low / medium / high' }
      next.reasoning = value as WorkspaceModelDefinition['reasoning']
      return { ok: true, message: `reasoning 已更新为 ${value}`, next }
    }
    case 'multimodal': {
      if (shouldClear) {
        delete next.multimodal
        return { ok: true, message: 'multimodal 已清空', next }
      }
      const parsed = parseModelBoolean(value)
      if (parsed === null) return { ok: false, message: 'multimodal 只能是 true/false' }
      next.multimodal = parsed
      return { ok: true, message: `multimodal 已更新为 ${parsed}`, next }
    }
    case 'priceinput':
    case 'pricinginputpermillion': {
      if (shouldClear) {
        if (next.pricing) delete next.pricing.inputPerMillion
        return { ok: true, message: 'pricing.inputPerMillion 已清空', next }
      }
      const parsed = Number.parseFloat(value)
      if (!Number.isFinite(parsed) || parsed < 0) return { ok: false, message: 'pricing.inputPerMillion 必须是非负数字' }
      next.pricing = next.pricing ?? {}
      next.pricing.inputPerMillion = parsed
      return { ok: true, message: `pricing.inputPerMillion 已更新为 ${parsed}`, next }
    }
    case 'priceoutput':
    case 'pricingoutputpermillion': {
      if (shouldClear) {
        if (next.pricing) delete next.pricing.outputPerMillion
        return { ok: true, message: 'pricing.outputPerMillion 已清空', next }
      }
      const parsed = Number.parseFloat(value)
      if (!Number.isFinite(parsed) || parsed < 0) return { ok: false, message: 'pricing.outputPerMillion 必须是非负数字' }
      next.pricing = next.pricing ?? {}
      next.pricing.outputPerMillion = parsed
      return { ok: true, message: `pricing.outputPerMillion 已更新为 ${parsed}`, next }
    }
    case 'pricecurrency':
    case 'pricingcurrency': {
      if (shouldClear) {
        if (next.pricing) delete next.pricing.currency
        return { ok: true, message: 'pricing.currency 已清空', next }
      }
      next.pricing = next.pricing ?? {}
      next.pricing.currency = value.toUpperCase()
      return { ok: true, message: `pricing.currency 已更新为 ${value.toUpperCase()}`, next }
    }
    default:
      return { ok: false, message: `不支持的字段: ${field}` }
  }
}

function syncActiveAgentsForModel(ws: PepacooWorkspace, coordinator: Agent, modelId: string): void {
  if (!session) return
  const activeAgents = coordinator.getAllActive().filter((agent) => getAgentAssignedModelId(agent) === modelId)
  for (const agent of activeAgents) {
    applyAgentModelRuntimeBinding(
      agent,
      ws,
      session.workTreeKernel,
      modelId,
      agent.runtimeBinding?.modelSelection?.assignedBy ?? (agent.role === 'coordinator' ? 'coordinator' : 'worker'),
    )
  }
}

async function handleModelCommand(ws: PepacooWorkspace, coordinator: Agent, args: string[]): Promise<void> {
  const modelsCfg = ws.getModels()
  const sub = (args[0] ?? 'list').toLowerCase()

  if (sub === 'list' || sub === 'show') {
    showModelSummary(ws, coordinator)
    return
  }

  if (sub === 'add') {
    const modelId = args[1] || await ask('模型 ID: ')
    const provider = args[2] || await ask('Provider Key: ')
    const modelName = args.slice(3).join(' ') || await ask('模型名称: ')
    if (!modelId || !provider || !modelName) {
      warn('用法: /model add <modelId> <provider> <modelName>')
      return
    }
    if (modelsCfg.models[modelId]) {
      warn(`模型已存在: ${modelId}`)
      return
    }
    modelsCfg.models[modelId] = { provider, name: modelName }
    writeModelsConfig(ws, modelsCfg)
    ok(`已添加模型 ${modelId}`)
    return
  }

  if (sub === 'remove' || sub === 'delete') {
    const modelId = args[1]
    if (!modelId) {
      warn('用法: /model remove <modelId>')
      return
    }
    if (!modelsCfg.models[modelId]) {
      warn(`模型不存在: ${modelId}`)
      return
    }
    if (Object.keys(modelsCfg.models).length <= 1) {
      warn('至少需要保留一个模型定义')
      return
    }
    const usages = collectModelUsageLabels(modelsCfg, coordinator, modelId)
    if (usages.length > 0) {
      warn(`模型仍在使用中: ${usages.join(', ')}`)
      return
    }
    delete modelsCfg.models[modelId]
    writeModelsConfig(ws, modelsCfg)
    ok(`已删除模型 ${modelId}`)
    return
  }

  if (sub === 'set') {
    const modelId = args[1]
    const field = normalizeCommandLookup(args[2] ?? '')
    const rawValue = args.slice(3).join(' ')
    if (!modelId || !field || !rawValue) {
      warn('用法: /model set <modelId> <field> <value>')
      info('字段: provider, name, contextWindow, reasoning, multimodal, price.input, price.output, price.currency')
      return
    }
    const current = modelsCfg.models[modelId]
    if (!current) {
      warn(`模型不存在: ${modelId}`)
      return
    }
    const updated = updateWorkspaceModelField(current, field, rawValue)
    if (!updated.ok || !updated.next) {
      warn(updated.message)
      return
    }
    modelsCfg.models[modelId] = updated.next
    await ensureModelProviderReady(ws, modelId)
    writeModelsConfig(ws, modelsCfg)
    syncActiveAgentsForModel(ws, coordinator, modelId)
    if (session) attachSubAgentTool(coordinator, ws, session.os)
    ok(updated.message)
    return
  }

  if (sub === 'use') {
    const modelId = args[1]
    const target = (args[2] ?? 'coordinator').toLowerCase() as 'coordinator' | 'worker' | 'scanner'
    if (!modelId || !['coordinator', 'worker', 'scanner'].includes(target)) {
      warn('用法: /model use <modelId> [coordinator|worker|scanner]')
      return
    }
    if (!modelsCfg.models[modelId]) {
      warn(`模型不存在: ${modelId}`)
      return
    }
    await ensureModelProviderReady(ws, modelId)
    modelsCfg[target] = { modelId }
    writeModelsConfig(ws, modelsCfg)

    if (target === 'coordinator' && session) {
      applyAgentModelRuntimeBinding(coordinator, ws, session.workTreeKernel, modelId, 'coordinator')
      ok(`协调者模型已切换为 ${modelId}`)
    } else {
      ok(`${target} 默认模型已切换为 ${modelId}`)
      info(target === 'worker' ? '后续新建 worker 将使用该模型' : '下次扫描/认知阶段将使用该模型')
    }
    if (session) attachSubAgentTool(coordinator, ws, session.os)
    return
  }

  if (sub === 'override') {
    const kind = (args[1] ?? '').toLowerCase()
    const maybeClear = (args[2] ?? '').toLowerCase()
    if (kind === 'depth') {
      if (maybeClear === 'clear') {
        const depth = Number.parseInt(args[3] ?? '', 10)
        if (!Number.isInteger(depth)) {
          warn('用法: /model override depth clear <depth>')
          return
        }
        if (modelsCfg.depthOverrides) delete modelsCfg.depthOverrides[depth]
        writeModelsConfig(ws, modelsCfg)
        ok(`已清除 depth ${depth} override`)
        return
      }
      const depth = Number.parseInt(args[2] ?? '', 10)
      const modelId = args[3]
      if (!Number.isInteger(depth) || !modelId) {
        warn('用法: /model override depth <depth> <modelId>')
        return
      }
      if (!modelsCfg.models[modelId]) {
        warn(`模型不存在: ${modelId}`)
        return
      }
      modelsCfg.depthOverrides = modelsCfg.depthOverrides ?? {}
      modelsCfg.depthOverrides[depth] = { modelId }
      writeModelsConfig(ws, modelsCfg)
      ok(`已设置 depth ${depth} -> ${modelId}`)
      return
    }
    if (kind === 'tag') {
      if (maybeClear === 'clear') {
        const tag = normalizeTagKey(args[3] ?? '')
        if (!tag) {
          warn('用法: /model override tag clear <tag>')
          return
        }
        if (modelsCfg.tagOverrides) delete modelsCfg.tagOverrides[tag]
        writeModelsConfig(ws, modelsCfg)
        ok(`已清除 tag ${tag} override`)
        return
      }
      const tag = normalizeTagKey(args[2] ?? '')
      const modelId = args[3]
      if (!tag || !modelId) {
        warn('用法: /model override tag <tag> <modelId>')
        return
      }
      if (!modelsCfg.models[modelId]) {
        warn(`模型不存在: ${modelId}`)
        return
      }
      modelsCfg.tagOverrides = modelsCfg.tagOverrides ?? {}
      modelsCfg.tagOverrides[tag] = { modelId }
      writeModelsConfig(ws, modelsCfg)
      ok(`已设置 tag ${tag} -> ${modelId}`)
      return
    }
    warn('用法: /model override depth <n> <modelId> | /model override tag <tag> <modelId>')
    return
  }

  info('用法: /model [list|add|set|use|remove|override]')
}

async function openProviderConfigEditor(ws: PepacooWorkspace): Promise<void> {
  const configPath = getProviderConfigPath(ws)
  const examplePath = ensureProviderConfigExample(ws)
  const before = readTextFileOrEmpty(configPath)

  rl.close()
  let exitCode: number | null = null
  try {
    exitCode = await runNodeScriptInCurrentTerminal({
      workingDirectory: process.cwd(),
      scriptPath: 'src/provider-json-editor.ts',
      nodeArgs: ['--experimental-strip-types'],
      scriptArgs: ['--file', configPath, '--example', examplePath],
    })
  } finally {
    initRL()
  }

  if (exitCode && exitCode !== 0 && exitCode !== 10) {
    warn(`内置 Provider 编辑器退出码: ${exitCode}`)
  }

  const after = readTextFileOrEmpty(configPath)
  if (before === after) {
    info('providers.json 未发生变化')
    return
  }

  ok('providers.json 已更新')
  const shouldReload = await confirm('检测到 Provider 配置变更，是否立即重载当前会话?')
  if (shouldReload) {
    reloadProviderConfig(ws)
  } else {
    info('可稍后执行 /provider reload，或用 /restart 重启整个项目会话')
  }
}

async function openCommandDictionaryWindow(initialQuery?: string): Promise<void> {
  const query = initialQuery?.trim() || await ask('独立窗口初始搜索词 (可选): ')
  try {
    openDetachedNodeWindow({
      title: 'PepaPico Command Dictionary',
      workingDirectory: process.cwd(),
      scriptPath: 'src/pepapico.ts',
      nodeArgs: ['--experimental-strip-types'],
      scriptArgs: ['--dictionary-win', ...(query ? ['--query', query] : [])],
    })
    ok(query ? `已打开独立命令窗口，初始搜索: ${query}` : '已打开独立命令窗口')
  } catch (error) {
    warn(`${error instanceof Error ? error.message : String(error)}；可改用 npm run dict`)
  }
}

async function openCommandDictionaryInCurrentTerminal(initialQuery?: string, options?: { allowPrompt?: boolean }): Promise<void> {
  const allowPrompt = options?.allowPrompt ?? true
  const query = initialQuery?.trim() || (allowPrompt ? await ask('当前终端初始搜索词 (可选): ') : '')

  rl.close()
  try {
    const exitCode = await runNodeScriptInCurrentTerminal({
      workingDirectory: process.cwd(),
      scriptPath: 'src/command-dictionary.ts',
      nodeArgs: ['--experimental-strip-types'],
      scriptArgs: query ? ['--query', query] : [],
    })
    if (exitCode && exitCode !== 0) {
      warn(`dictionary_win 退出码: ${exitCode}`)
    }
  } finally {
    initRL()
  }
}

function parseCliFlagValue(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag)
  if (index === -1) return undefined
  return args[index + 1]
}

function printInteractiveCommandSummary(): void {
  log(`  ${C.dim}直接输入即可与当前聚焦节点的 authority agent 对话；/mode 切换 agent/ask/plan，/attach 添加附件，/memory 管理持久记忆。${C.reset}`)
}

function getPromptAccountLabel(): string {
  const user = getCurrentRuntimeUser()
  const raw = user?.displayName?.trim() || user?.email?.split('@')[0]?.trim() || 'guest'
  return Array.from(raw).slice(0, 5).join('') || 'guest'
}

function resolveRegisteredCommandEntry(command: string): ReplCommandEntry | null {
  return searchCommandRegistry(command, { mode: 'prefix', sortBy: 'relevance' })
    .find((entry) => entry.command === command || entry.aliases?.includes(command)) ?? null
}

function buildActualCliCommandGuidance(): string {
  const commands = [
    '/env',
    '/status',
    '/tree',
    '/agents',
    '/mode [agent|ask|plan]',
    '/agent',
    '/ask',
    '/plan',
    '/attach <path>',
    '/attach list',
    '/attach clear',
    '/memory',
    '/memory show [file]',
    '/memory edit [file]',
    '/memory append <file> <content>',
    '/memory topic <name> [description]',
    '/memory archive <topic> <note>',
    '/compact [focus]',
    '/provider',
    '/provider edit',
    '/provider reload',
    '/model',
    '/server status',
    '/server open',
    '/server share <label> [viewer|operator] [hours]',
    '/server admin self',
    '/server admin grant <email> [label]',
    '/server admin code',
    '/server admin apply <authorizationCode>',
    '/server admin list',
    '/server demo prepare <peer1Email> <peer2Email>',
    '/node list',
    '/node enter <nodeId> [areaId]',
    '/node create <name> [--agent <agentName>] [--model <modelId>] <goal>',
    '/node model [nodeId|.|/|..] <modelId>',
    '/node freeze [nodeId|.|/|..] [reason]',
    '/node resume [nodeId|.|/|..] [reason]',
    '/node grant <nodeId> <path> [capability...]',
    '/node goal ai',
    '/node goal force <newGoal>',
    '/kg status',
    '/kg explain',
    '/kg sync [scenario]',
    '/kg node [nodeId|.|/|..]',
    '/kg scaffold [nodeId|.|/|..] [objective]',
    '/kg scaffold-all',
    '/kg show [root|nodeId|.|/|..]',
    '/portal list',
    '/portal create <parentNodeId> <name> <goal>',
    '/portal link <nodeId> [endpoint] [remoteNodeId]',
    '/portal handshake start <linkId> [minutes]',
    '/portal handshake response <linkId> <challenge>',
    '/portal handshake verify <linkId> <response>',
    '/portal send <linkId> <downlink|uplink> <type> <body>',
    '/portal messages [linkId] [downlink|uplink]',
    '/portal mark <messageId> <status>',
    '/help [query]',
    '/dictionary [query]',
    '/restart',
    '/launcher',
    '/exit',
  ]
  const lines = [
    '# 当前真实存在的 PepaPico CLI 命令',
    '- 只能引用下列真实命令；如果不确定某条命令是否存在，先建议用户执行 /help 或 /dictionary，不要臆造命令。',
    '- 在 agent 模式下，如果需要实际执行 PepaPico 控制命令（例如准备 server demo、创建分享链接、授权项目管理员、创建节点、切换节点模型、冻结/恢复节点、创建 portal），优先调用 `pepa_control` 工具；不要回答“我无法执行 CLI 命令”或要求用户代为输入。',
  ]
  for (const command of commands) {
    const entry = resolveRegisteredCommandEntry(command)
    if (!entry) continue
    lines.push(`- ${entry.command}: ${entry.description}`)
  }
  lines.push('- /node enter 只切换当前 CLI 的操作工作区与聚焦节点，不改变当前 CLI 的最高权限节点；`/node enter ..` 回父节点，`/node enter /` 回 root。')
  lines.push('- Portal 快速创建: `/portal create . <name> <goal>` 在当前聚焦节点下创建；`/portal create / <name> <goal>` 在 root 下创建；`/portal create .. <name> <goal>` 在最近父节点下创建。')
  lines.push('- Portal 名称 `<name>` 必须是单个 token，建议 kebab-case；`<goal>` 可以是完整中文句子，会吸收后续所有参数。')
  lines.push('- Portal 创建只建立本地 portal node/link；真实 LAN 同步、远端执行与加密传输仍是后续阶段，不要声称已经完成。')
  lines.push('- 三人协作 demo 快速准备: `/server demo prepare <peer1Email> <peer2Email>` 会打开独立 Root Service Terminal、映射整个项目 root、创建两个分享 capsule、授予两个账号项目管理员权限，并输出 peer shell 命令。')
  lines.push('- Knowledge Graph 快速使用: `/kg status` 看图谱规模，`/kg sync` 从 WorkTree/alignmentContract 重建自动 sync:* 节点，`/kg scaffold .` 给当前节点生成 alignmentContract，`/kg show root` 输出 root knowledgeGraph JSON。')
  lines.push('- 当用户问“KG 能干什么”时，说明它是 WorkTree 的 durable knowledge layer：把节点目标、任务、上游/下游、注意点、checkpoint 和证据关系固化成 graph node/edge；Portal mailbox 只是 transport，presence 只是临时 awareness。')
  return lines.join('\n')
}

const PROMPT_CONTEXT_MAX_COGNITION_CHARS = 3000
const PROMPT_CONTEXT_MAX_INSTRUCTION_CHARS = 4000
const AUTO_MEMORY_ENTRYPOINT_MAX_LINES = 200
const AUTO_MEMORY_ENTRYPOINT_MAX_BYTES = 25 * 1024
const PROMPT_CONTEXT_MAX_NODES = 32
const CONVERSATION_MEMORY_RECENT_LIMIT = 20
const COMPACT_SUMMARY_TURN_LIMIT = 12
const ATTACHMENT_TEXT_MAX_CHARS = 60_000

type ChatMode = 'agent' | 'ask' | 'plan'

interface ConversationAttachment {
  id: string
  path: string
  name: string
  size: number
  kind: 'text' | 'document' | 'image' | 'binary'
  mime: string
  addedAt: string
}

export interface PepaPicoAttachmentSummary {
  id: string
  name: string
  path: string
  size: number
  kind: 'text' | 'document' | 'image' | 'binary'
  mime: string
  addedAt: string
}

interface PersistentInstructionSource {
  label: string
  path: string
  content: string
}

interface PortalCreateToolInput {
  parentNodeId?: string
  name?: string
  goal?: string
  endpoint?: string
  remoteNodeId?: string
  remoteTreeId?: string
  visibility?: string
}

function buildCoordinatorSystemPrompt(
  basePrompt: string,
  ws: PepacooWorkspace,
): string {
  return [
    basePrompt,
    buildPromptProjectContext(ws),
    buildActualCliCommandGuidance(),
    '你有 sub_agent 工具。当任务需要拆分时，主动创建子 Agent 来并行处理子任务；给子 Agent 的任务说明必须自包含，包含目标、路径、约束和验收标准。',
  ].join('\n\n')
}

function buildPromptProjectContext(ws: PepacooWorkspace): string {
  const meta = ws.getMeta()
  const instructionSources = loadPersistentInstructionSources(ws.projectPath)
  const lines = [
    '# PepaPico Project Prompt',
    '- 你运行在 PepaPico REPL 中，面向当前本地项目和内置 WorkTree。',
    '- 回答与操作优先依赖当前动态上下文、真实命令清单和可用工具描述；不要为了确认 CLI 命令而先读源代码。',
    '- 当用户要求创建 Portal Node 时，优先调用 `portal_create` 工具；如果工具不可用，就给出精确 `/portal create ...` 命令。',
    '- 当用户要求查看、同步、解释或初始化知识图谱时，优先使用 `pepa_control` 执行 `/kg status`、`/kg explain`、`/kg sync`、`/kg scaffold ...`；不要把 KG 当成只读 JSON。',
    '- 不要把 Phase 1 portal 控制面描述成真实网络同步；当前只保证本地 node/link/mailbox/handshake 状态。',
    '- 多人模式下，权威执行始终属于 tree authority；本地 helper agent 保留为未来能力，目前不提供独立载体。',
    '',
    '## 当前项目',
    `- 名称: ${meta.projectName}`,
    `- 路径: ${meta.projectPath}`,
    `- 状态: ${meta.alignmentStatus}`,
    '',
    buildPortalOperationGuide(),
    '',
    buildKnowledgeGraphOperationGuide(),
  ]

  if (instructionSources.length > 0) {
    lines.push('', '## Persistent Instructions')
    for (const source of instructionSources) {
      lines.push(`### ${source.label}`)
      lines.push(truncatePromptText(source.content, PROMPT_CONTEXT_MAX_INSTRUCTION_CHARS))
    }
  }

  return lines.join('\n')
}

async function buildCoordinatorRunContext(ws: PepacooWorkspace, kernel: WorkTreeServerKernel, coordinator: Agent): Promise<string> {
  const cognition = ws.loadCognition()
  const autoMemory = ws.loadAutoMemory()
  const conversationMemory = ws.loadConversationMemory()
  const mode = session?.chatMode ?? 'agent'
  const attachmentContext = session ? await formatAttachmentsForContext(session.pendingAttachments) : ''
  const lines = [
    '# PepaPico Runtime Context',
    formatChatModeInstruction(mode),
    '## 当前 CLI 视角',
    `- focusedNodeId: ${session?.cliView.focusedNodeId ?? kernel.getRootNode().id}`,
    `- activeWorkAreaId: ${session?.cliView.activeWorkAreaId ?? '(none)'}`,
    '',
    formatWorkTreePromptSnapshot(kernel),
  ]

  const runtimeBindingPrompt = formatAgentRuntimeBindingForPrompt(coordinator.runtimeBinding)
  if (runtimeBindingPrompt) {
    lines.push('', runtimeBindingPrompt)
  }

  if (cognition?.trim()) {
    lines.push('', '## 历史项目认知', truncatePromptText(cognition, PROMPT_CONTEXT_MAX_COGNITION_CHARS))
  }

  lines.push('', formatAutoMemoryForSystem(autoMemory))

  if (conversationMemory?.recentMessages.length) {
    lines.push('', formatRecentConversationCarryover(conversationMemory))
  }

  if (attachmentContext) {
    lines.push('', attachmentContext)
  }

  return lines.join('\n')
}

function formatChatModeInstruction(mode: ChatMode): string {
  if (mode === 'ask') {
    return [
      '## Chat Mode: ask',
      '- 只回答问题和解释上下文。',
      '- 当前轮不会向模型提供工具；不要声称已经读取或修改未提供的文件。',
    ].join('\n')
  }
  if (mode === 'plan') {
    return [
      '## Chat Mode: plan',
      '- 先分析并给出计划，除只读工具外不要执行会改变项目、系统、WorkTree 或外部状态的动作。',
      '- 输出应包含建议步骤、风险和需要用户确认的决策点。',
    ].join('\n')
  }
  return [
    '## Chat Mode: agent',
    '- 可以按当前权限和工具边界推进任务；必要时可调用工具和子 agent。',
  ].join('\n')
}

function loadPersistentInstructionSources(projectPath: string): PersistentInstructionSource[] {
  const candidates = [
    { label: 'CLAUDE.md', path: join(projectPath, 'CLAUDE.md') },
    { label: '.claude/CLAUDE.md', path: join(projectPath, '.claude', 'CLAUDE.md') },
    { label: 'CLAUDE.local.md', path: join(projectPath, 'CLAUDE.local.md') },
  ]

  return candidates
    .filter((candidate) => existsSync(candidate.path))
    .map((candidate) => ({
      ...candidate,
      content: readFileSync(candidate.path, 'utf-8').trim(),
    }))
    .filter((candidate) => candidate.content.length > 0)
}

function buildPortalOperationGuide(): string {
  return [
    '## Portal Node 操作剧本',
    '- 目标: 在某个 WorkTree 父节点下创建一个黑盒或映射子树式的异步协作入口。',
    '- 位置参数: `.` 表示当前聚焦节点，`/` 或 `root` 表示根节点，`..` 表示最近父节点，也可以直接使用具体 nodeId。',
    '- 快速命令: `/portal create . remote-team 与远端团队树进行异步协作和汇报`。',
    '- 命名规则: `<name>` 必须是单个 token，建议使用 kebab-case；完整中文目标放在 `<goal>`。',
    '- 创建后 CLI 会返回 `Portal Link` id；如需建立信任，继续 `/portal handshake start <linkId>`，把 linkId/challenge 发给对端。',
    '- 对端用 `/portal handshake response <linkId> <challenge>` 输入共享口令生成 response；本端用 `/portal handshake verify <linkId> <response>` 输入同一口令激活 link。',
    '- 双邮箱: `downlink` 是 parent -> child，`uplink` 是 child -> parent；消息类型包括 query/directive/summary/report/answer/access-request。',
    '- 如果用户说“在当前位置/当前节点/这里创建”，直接使用 parentNodeId=`.`；如果说“root 下”，使用 parentNodeId=`/`。',
  ].join('\n')
}

function buildKnowledgeGraphOperationGuide(): string {
  return [
    '## Knowledge Graph 操作剧本',
    '- KG 有两层数据：每个节点的 `metadata.alignmentContract`，以及 root 节点的 `metadata.knowledgeGraph`。',
    '- alignmentContract 描述节点目标、交付物、上游输入、下游消费者、注意点和 checkpoint。',
    '- root knowledgeGraph 是全树共享图谱，自动同步会生成 `sync:` 前缀节点/边，并保留人工维护的非 `sync:` 节点/边。',
    '- 常用命令：`/kg status` 看规模，`/kg explain` 看用途，`/kg scaffold .` 初始化当前节点对齐契约，`/kg sync` 从树同步 root 图谱，`/kg node .` 看当前节点对齐摘要。',
    '- KG 能回答：谁依赖谁、哪个节点阻塞了什么、哪些产物要投给哪个下游、哪些注意点需要持续上浮、哪些结论有证据链。',
    '- 不要把临时在线状态或 presence 写进 evidence/KG；presence 只服务 UI。',
  ].join('\n')
}

function formatWorkTreePromptSnapshot(kernel: WorkTreeServerKernel): string {
  const snapshot = kernel.snapshot()
  const nodes = Object.values(snapshot.nodes).slice(0, PROMPT_CONTEXT_MAX_NODES)
  const links = Object.values(snapshot.portalLinks)
  const messages = Object.values(snapshot.portalMessages)
  const rootGraph = readKnowledgeGraphSnapshot(snapshot.nodes[snapshot.rootNodeId])
  const alignedCount = Object.values(snapshot.nodes).filter((node) => !!readWorkNodeAlignment(node)).length
  const lines = [
    '## 当前 WorkTree 快照',
    `- Root node: ${snapshot.rootNodeId}`,
    `- Nodes: ${Object.keys(snapshot.nodes).length}`,
    `- Portal links: ${links.length}`,
    `- Portal messages: ${messages.length}`,
    `- KG: ${rootGraph ? `${rootGraph.nodes.length} nodes / ${rootGraph.edges.length} edges` : '未生成 root knowledgeGraph'}`,
    `- Node alignment: ${alignedCount}/${Object.keys(snapshot.nodes).length}`,
  ]

  for (const node of nodes) {
    const kind = typeof node.metadata?.kind === 'string' ? ` kind=${node.metadata.kind}` : ''
    const portalLinkId = typeof node.metadata?.portalLinkId === 'string' ? ` portalLink=${node.metadata.portalLinkId}` : ''
    const alignment = readWorkNodeAlignment(node)
    const alignmentSummary = alignment ? ` alignment=on objective=${truncatePromptText(alignment.objective, 120)}` : ' alignment=off'
    lines.push(`- node ${node.id}: name=${node.name} parent=${node.parentId ?? '(none)'} children=${node.childrenIds.length}${kind}${portalLinkId}${alignmentSummary} goal=${node.goal}`)
  }
  if (Object.keys(snapshot.nodes).length > nodes.length) {
    lines.push(`- ... ${Object.keys(snapshot.nodes).length - nodes.length} more nodes hidden; use /node list for full interactive view.`)
  }

  if (links.length > 0) {
    lines.push('', '## Portal Link 快照')
    for (const link of links.slice(0, 16)) {
      lines.push(`- ${link.id}: node=${link.localNodeId} status=${link.status} visibility=${link.visibility} remote=${link.remoteNodeId ?? '(none)'}`)
    }
  }

  return lines.join('\n')
}

function formatAutoMemoryForSystem(memory: AutoMemorySnapshot): string {
  const lines = [
    '## Auto Memory',
    `- 更新时间: ${memory.updatedAt}`,
    `- 入口: ${relative(session?.ws.projectPath ?? '', memory.entrypointPath) || memory.entrypointPath}`,
  ]

  if (memory.topicFiles.length > 0) {
    lines.push(`- Topics: ${memory.topicFiles.join(', ')}`)
  }

  const excerpt = clipAutoMemoryEntrypoint(memory.entrypointContent)
  if (excerpt.trim()) {
    lines.push('', excerpt)
  }

  return lines.join('\n')
}

function formatRecentConversationCarryover(memory: ConversationMemorySnapshot): string {
  const recent = memory.recentMessages.slice(-6)
  const lines = ['## Recent Conversation Carryover', `- 更新时间: ${memory.updatedAt}`]
  if (recent.length > 0) {
    lines.push('', '### 最近对话片段')
    for (const message of recent) {
      lines.push(`- ${message.role}: ${truncatePromptText(message.content.replace(/\s+/g, ' '), 360)}`)
    }
  }
  return lines.join('\n')
}

function clipAutoMemoryEntrypoint(content: string): string {
  const lines = content.split(/\r?\n/)
  const selected: string[] = []
  let bytes = 0

  for (const line of lines) {
    const nextLine = selected.length === 0 ? line : `\n${line}`
    const nextBytes = Buffer.byteLength(nextLine, 'utf-8')
    if (selected.length >= AUTO_MEMORY_ENTRYPOINT_MAX_LINES) break
    if (bytes + nextBytes > AUTO_MEMORY_ENTRYPOINT_MAX_BYTES) break
    selected.push(line)
    bytes += nextBytes
  }

  return selected.join('\n').trim()
}

function createPortalCreateTool(): Tool<PortalCreateToolInput> {
  return {
    name: 'portal_create',
    description: '在当前 PepaPico WorkTree 的指定父节点下创建 Portal Node，并建立待握手 Portal Link。',
    tags: ['worktree', 'portal'],
    readOnly: false,
    inputSchema: {
      type: 'object',
      properties: {
        parentNodeId: { type: 'string', description: '父节点位置。支持 . 当前聚焦节点、/ root、.. 父节点、或具体 nodeId。默认 .' },
        name: { type: 'string', description: 'Portal Node 名称，单个 token，建议 kebab-case。' },
        goal: { type: 'string', description: 'Portal Node 的职责/目标说明。' },
        endpoint: { type: 'string', description: '可选远端 endpoint，占位信息。' },
        remoteNodeId: { type: 'string', description: '可选远端 nodeId。' },
        remoteTreeId: { type: 'string', description: '可选远端 treeId。' },
        visibility: { type: 'string', enum: ['black-box', 'mapped-subtree'], default: 'black-box', description: 'Portal 可见性。' },
      },
      required: ['name', 'goal'],
    },
    prompt() {
      return 'Create a Portal Node/Link in the current PepaPico WorkTree without reading source code. Use parentNodeId="." for the current focused node, "/" for root, ".." for parent, or an explicit nodeId. Returns nodeId/linkId and next handshake commands.'
    },
    validateInput(input) {
      if (!input.name?.trim()) return { ok: false, message: 'name 不能为空' }
      if (!input.goal?.trim()) return { ok: false, message: 'goal 不能为空' }
      if (/\s/.test(input.name.trim())) return { ok: false, message: 'name 必须是单个 token，不能包含空格' }
      return { ok: true }
    },
    async call(input) {
      if (!session) return { error: true, output: '当前不在任何 PepaPico 项目环境中。' }
      const parentArg = input.parentNodeId?.trim() || '.'
      const parentNodeId = resolveNodeTargetArg(parentArg)
      if (!parentNodeId || !session.workTreeKernel.getNode(parentNodeId)) {
        return { error: true, output: `无法解析父节点位置: ${parentArg}` }
      }

      try {
        const { node, link } = session.workTreeKernel.createPortalNode({
          parentNodeId,
          name: input.name!.trim(),
          goal: input.goal!.trim(),
          endpoint: input.endpoint?.trim() || undefined,
          remoteNodeId: input.remoteNodeId?.trim() || undefined,
          remoteTreeId: input.remoteTreeId?.trim() || undefined,
          visibility: input.visibility === 'mapped-subtree' ? 'mapped-subtree' : 'black-box',
        })
        session.ws.updateMeta({ lastActiveAt: new Date().toISOString() })
        return {
          output: [
            `Portal Node created: ${node.name} (${node.id})`,
            `Portal Link: ${link.id} status=${link.status} visibility=${link.visibility}`,
            `Parent: ${parentNodeId}`,
            `Next: /portal handshake start ${link.id}`,
          ].join('\n'),
          metadata: { nodeId: node.id, linkId: link.id, parentNodeId },
        }
      } catch (error) {
        return { error: true, output: error instanceof Error ? error.message : String(error) }
      }
    },
  }
}

function attachPortalControlTool(coordinator: Agent): void {
  const tool = createPortalCreateTool()
  const idx = coordinator.tools.findIndex((entry) => entry.name === tool.name)
  if (idx === -1) coordinator.tools.push(tool)
  else coordinator.tools[idx] = tool
}

const PEPA_CONTROL_ALLOWED_COMMANDS = new Map<string, Set<string> | null>([
  ['tree', null],
  ['agents', null],
  ['goals', null],
  ['status', null],
  ['env', null],
  ['world', null],
  ['help', null],
  ['h', null],
  ['?', null],
  ['server', new Set(['status', 'host', 'start', 'open', 'terminal', 'console', 'attach', 'clients', 'users', 'admin', 'share', 'demo'])],
  ['node', new Set(['list', 'status', 'enter', 'create', 'model', 'freeze', 'pause', 'resume', 'unfreeze', 'grant', 'goal'])],
  ['kg', new Set(['list', 'status', 'show', 'explain', 'sync', 'node', 'scaffold', 'scaffold-all', 'clear-node', 'clear-root'])],
  ['knowledge', new Set(['list', 'status', 'show', 'explain', 'sync', 'node', 'scaffold', 'scaffold-all', 'clear-node', 'clear-root'])],
  ['portal', new Set(['list', 'create', 'link', 'send', 'messages', 'mark', 'handshake'])],
  ['model', new Set(['list', 'show'])],
  ['provider', new Set(['list', 'show'])],
])

function createPepaControlTool(): Tool {
  return {
    name: 'pepa_control',
    description: 'Execute safe, non-interactive PepaPico runtime control commands such as /server status, /server host, /server demo prepare, /server share, /server admin grant, /node create, /node model, /node freeze, /node resume, /tree, /status, /kg sync, /kg scaffold, and safe /portal commands. Use this instead of asking the user to type CLI commands.',
    readOnly: false,
    tags: ['pepapico', 'runtime', 'control'],
    inputSchema: {
      type: 'object',
      required: ['command'],
      properties: {
        command: {
          type: 'string',
          description: 'A single PepaPico slash command to execute. It must start with / and must be non-interactive.',
        },
        reason: {
          type: 'string',
          description: 'Short reason for the control action.',
        },
      },
    },
    validateInput(input) {
      const command = normalizePepaControlCommand(input.command)
      const validation = validatePepaControlCommand(command)
      if (!validation.ok) return validation
      return { ok: true }
    },
    async call(input) {
      if (!session) return { error: true, output: '当前不在任何 PepaPico 项目环境中。' }
      const command = normalizePepaControlCommand(input.command)
      const validation = validatePepaControlCommand(command)
      if (!validation.ok) return { error: true, output: validation.message ?? 'pepa_control 命令被拒绝' }

      const previousEmbeddedMode = embeddedRuntimeMode
      embeddedRuntimeMode = true
      try {
        const captured = await capturePepaPicoOutput(() => dispatchPepaPicoTerminalInput(command))
        const result = captured.value
        const snapshot = result.snapshot
        const output = captured.output || result.output || '(command completed)'
        return {
          error: result.kind === 'blocked',
          output: [
            `$ ${command}`,
            output,
            '',
            `focused_node=${snapshot.focusedNodeName} (${snapshot.focusedNodeId})`,
            `focused_model=${snapshot.focusedNodeModelId ?? snapshot.modelId ?? 'unknown'} -> ${snapshot.focusedNodeModelName || snapshot.modelName || 'unknown'}`,
          ].join('\n').trimEnd(),
          metadata: {
            command,
            kind: result.kind,
            focusedNodeId: snapshot.focusedNodeId,
            focusedModelId: snapshot.focusedNodeModelId,
          },
        }
      } finally {
        embeddedRuntimeMode = previousEmbeddedMode
      }
    },
  }
}

function attachPepaControlTool(agent: Agent): void {
  const tool = createPepaControlTool()
  const idx = agent.tools.findIndex((entry) => entry.name === tool.name)
  if (idx === -1) agent.tools.push(tool)
  else agent.tools[idx] = tool
}

function normalizePepaControlCommand(value: unknown): string {
  return String(value ?? '').trim()
}

function validatePepaControlCommand(command: string): { ok: true } | { ok: false; message: string } {
  if (!command) return { ok: false, message: 'command 不能为空' }
  if (!command.startsWith('/')) return { ok: false, message: 'pepa_control 只接受 PepaPico slash 命令，不能执行普通聊天或 shell 命令' }
  if (/\n|\r/.test(command)) return { ok: false, message: 'pepa_control 一次只能执行一条命令' }

  const [rawRoot, rawSub, rawThird] = command.slice(1).split(/\s+/)
  const root = rawRoot?.toLowerCase()
  const sub = rawSub?.toLowerCase() || ''
  const third = rawThird?.toLowerCase() || ''
  const allowedSubcommands = root ? PEPA_CONTROL_ALLOWED_COMMANDS.get(root) : undefined
  if (allowedSubcommands === undefined) {
    return { ok: false, message: `pepa_control 不允许执行 /${root || ''}；请只使用 server、节点、模型、KG、状态和 portal 的非交互控制命令` }
  }
  if (allowedSubcommands && !allowedSubcommands.has(sub || 'list')) {
    return { ok: false, message: `pepa_control 不允许执行 /${root} ${sub || ''}`.trim() }
  }
  if (root === 'node' && sub === 'goal' && third !== 'force') {
    return { ok: false, message: 'pepa_control 中 /node goal 只允许 /node goal force <newGoal>' }
  }
  if (root === 'portal' && sub === 'handshake' && third !== 'start') {
    return { ok: false, message: 'pepa_control 中 /portal handshake 只允许 start；response/verify 需要隐藏口令交互' }
  }
  return { ok: true }
}

function restoreCoordinatorConversationMemory(ws: PepacooWorkspace, coordinator: Agent): boolean {
  const memory = ws.loadConversationMemory()
  if (!memory || memory.recentMessages.length === 0) return false
  coordinator.messages.push(...memory.recentMessages.slice(-12).map((message): ChatMessage => ({
    role: message.role,
    content: message.content,
  })))
  return true
}

function saveCoordinatorConversationMemory(ws: PepacooWorkspace, coordinator: Agent): void {
  const recentMessages = collectConversationMemoryMessages(coordinator.messages)
  if (recentMessages.length === 0) return
  const previous = ws.loadConversationMemory()
  const updatedAt = new Date().toISOString()
  ws.saveConversationMemory({
    version: '0.2.0',
    updatedAt,
    summary: previous?.summary ?? '',
    recentMessages: recentMessages.slice(-CONVERSATION_MEMORY_RECENT_LIMIT),
  })
}

function collectConversationMemoryMessages(messages: ChatMessage[]): ConversationMemoryMessage[] {
  const at = new Date().toISOString()
  return messages
    .filter((message) => message.role === 'user' || message.role === 'assistant')
    .filter((message) => typeof message.content === 'string' && message.content.trim().length > 0)
    .filter((message) => message.role !== 'assistant' || !message.tool_calls || message.tool_calls.length === 0)
    .map((message) => ({
      role: message.role as ConversationMemoryMessage['role'],
      content: truncatePromptText(String(message.content).trim(), 2000),
      at,
    }))
}

function buildCompactSummary(
  recentMessages: ConversationMemoryMessage[],
  updatedAt: string,
  focus?: string,
  runtimeBindingPrompt?: string,
): string {
  const digest = recentMessages.slice(-COMPACT_SUMMARY_TURN_LIMIT)
  const lines = [`## Compact ${updatedAt}`]
  if (focus?.trim()) {
    lines.push(`- Focus: ${focus.trim()}`)
  }
  if (runtimeBindingPrompt?.trim()) {
    lines.push('', runtimeBindingPrompt)
  }
  lines.push('', '### Conversation Digest')
  for (const message of digest) {
    lines.push(`- ${message.role}: ${truncatePromptText(message.content.replace(/\s+/g, ' '), 420)}`)
  }

  const lastUser = [...digest].reverse().find((message) => message.role === 'user')
  if (lastUser) {
    lines.push('', '### Last User Intent', `- ${truncatePromptText(lastUser.content.replace(/\s+/g, ' '), 600)}`)
  }

  const lastAssistant = [...digest].reverse().find((message) => message.role === 'assistant')
  if (lastAssistant) {
    lines.push('', '### Last Assistant State', `- ${truncatePromptText(lastAssistant.content.replace(/\s+/g, ' '), 600)}`)
  }

  return lines.join('\n')
}

function compactCoordinatorConversation(ws: PepacooWorkspace, coordinator: Agent, focus?: string): string | null {
  const recentMessages = collectConversationMemoryMessages(coordinator.messages)
  if (recentMessages.length === 0) return null

  const updatedAt = new Date().toISOString()
  const runtimeBindingPrompt = formatAgentRuntimeBindingForPrompt(coordinator.runtimeBinding)
  const summary = buildCompactSummary(recentMessages, updatedAt, focus, runtimeBindingPrompt)

  ws.appendAutoMemoryFile('compact-history.md', `${summary}\n\n`)
  coordinator.messages = [
    {
      role: 'assistant',
      content: `会话已压缩。后续继续基于以下摘要推进：\n${truncatePromptText(summary, 2400)}`,
    },
  ]
  saveCoordinatorConversationMemory(ws, coordinator)
  return summary
}

function truncatePromptText(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value
  return value.slice(0, Math.max(0, maxLength)).trimEnd()
}

function truncateFromStart(value: string, maxLength: number): string {
  if (value.length <= maxLength) return value
  return value.slice(value.length - maxLength).trimStart()
}

function createTreeAuthorityBinding(): AgentAuthorityBinding {
  return {
    mode: 'tree-authority',
    providerOwner: 'tree',
    modelOwner: 'tree',
    helperCarrierEnabled: false,
  }
}

const AUTHORIZATION_CODE_CAPABILITIES: SupervisorCapability[] = [
  'view',
  'pause',
  'resume',
  'revise-goal',
  'update-grant',
  'recycle',
  'user-authorize',
  'node-authorize',
  'approve',
]

const NODE_AGENT_PERMISSION_TOOLS = ['bash', 'file_write', 'web_fetch'] as const

interface StoredNodeAgentPermissionPolicy {
  deniedTools?: string[]
  canCreateChild?: boolean
  approvalPolicy?: PepaNodeApprovalPolicy
}

interface AuthorizationCodePayload {
  version: number
  permissionNodeId: string
  allowedInterventions: SupervisorCapability[]
  issuedAt: string
  issuedBy: string
}

function createUnauthorizedCliAuthorization(
  accountId: string,
  accountLabel: string,
  role: string | null,
  source: CliProjectAuthorization['source'],
  reason: string,
): CliProjectAuthorization {
  return {
    accountId,
    accountLabel,
    role,
    authorized: false,
    source,
    permissionNodeId: null,
    permissionNodeLabel: '未授权',
    allowedInterventions: [],
    reason,
  }
}

function resolveProjectAuthorizationNodeId(rawNodeId: string): string | null {
  if (!session) return null
  const normalized = rawNodeId.trim().toLowerCase()
  if (!normalized) return null
  if (normalized === 'root' || normalized === '/') return session.workTreeKernel.getRootNode().id
  return session.workTreeKernel.getNode(rawNodeId.trim())?.id ?? null
}

function buildCliAuthorizationFromBinding(
  source: CliProjectAuthorization['source'],
  binding: Pick<ProjectAuthorizationBinding, 'permissionNodeId' | 'allowedInterventions' | 'accountLabel'>,
  accountId: string,
  accountLabel: string,
  role: string | null,
): CliProjectAuthorization {
  const resolvedNodeId = resolveProjectAuthorizationNodeId(binding.permissionNodeId)
  if (!session || !resolvedNodeId) {
    return createUnauthorizedCliAuthorization(
      accountId,
      binding.accountLabel ?? accountLabel,
      role,
      'invalid-binding',
      `项目授权引用了不存在的节点: ${binding.permissionNodeId}`,
    )
  }

  const permissionNode = session.workTreeKernel.getNode(resolvedNodeId)
  if (!permissionNode) {
    return createUnauthorizedCliAuthorization(
      accountId,
      binding.accountLabel ?? accountLabel,
      role,
      'invalid-binding',
      `项目授权引用了不存在的节点: ${binding.permissionNodeId}`,
    )
  }

  const isFullAuthority = isFullAuthorityNode(session.workTreeKernel, permissionNode)
  return {
    accountId,
    accountLabel: binding.accountLabel ?? accountLabel,
    role,
    authorized: true,
    source,
    permissionNodeId: permissionNode.id,
    permissionNodeLabel: isFullAuthority ? 'root' : getWorkNodeLabel(permissionNode),
    allowedInterventions: isFullAuthority
      ? [...AUTHORIZATION_CODE_CAPABILITIES]
      : [...(binding.allowedInterventions ?? ['view'])],
  }
}

function matchProjectAuthorizationBinding(
  config: ProjectAuthorizationConfig,
  user: AuthUser,
): ProjectAuthorizationBinding | null {
  const userIdMatch = config.bindings.find((binding) => binding.userId === user.id)
  if (userIdMatch) return userIdMatch
  const normalizedEmail = user.email.trim().toLowerCase()
  return config.bindings.find((binding) => binding.email === normalizedEmail) ?? null
}

function isCliAuthorizationFullAuthority(authorization: CliProjectAuthorization | null | undefined): boolean {
  if (!session || !authorization?.authorized || !authorization.permissionNodeId) return false
  const permissionNode = session.workTreeKernel.getNode(authorization.permissionNodeId)
  return !!permissionNode && isFullAuthorityNode(session.workTreeKernel, permissionNode)
}

function canCliAuthorizationProvideCodes(authorization: CliProjectAuthorization | null | undefined): boolean {
  if (!authorization?.authorized) return false
  return isCliAuthorizationFullAuthority(authorization) || authorization.allowedInterventions.includes('user-authorize')
}

function canCliAuthorizationRefreshCodes(authorization: CliProjectAuthorization | null | undefined): boolean {
  return isCliAuthorizationFullAuthority(authorization)
}

function normalizeAuthorizationCodeInterventions(
  requested: SupervisorCapability[] | undefined,
  authorization: CliProjectAuthorization,
): SupervisorCapability[] {
  const available = isCliAuthorizationFullAuthority(authorization)
    ? AUTHORIZATION_CODE_CAPABILITIES
    : AUTHORIZATION_CODE_CAPABILITIES.filter((capability) => authorization.allowedInterventions.includes(capability))
  const requestedSet = new Set(requested ?? ['view'])
  const normalized = available.filter((capability) => requestedSet.has(capability))
  return normalized.length > 0 ? normalized : ['view']
}

function signAuthorizationCodePayload(payloadEncoded: string, secret: string): string {
  return createHash('sha256')
    .update(`${secret}:${payloadEncoded}`)
    .digest('hex')
}

function encodeAuthorizationCode(payload: AuthorizationCodePayload, secret: string): string {
  const payloadEncoded = Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64url')
  const signature = signAuthorizationCodePayload(payloadEncoded, secret)
  return `pepa-auth.${payload.version}.${payloadEncoded}.${signature}`
}

function decodeAuthorizationCode(code: string, secret: string, expectedVersion: number): AuthorizationCodePayload {
  const trimmed = code.trim()
  const parts = trimmed.split('.')
  if (parts.length !== 4 || parts[0] !== 'pepa-auth') throw new Error('授权码格式无效')
  const version = Number.parseInt(parts[1] ?? '', 10)
  if (!Number.isInteger(version) || version <= 0) throw new Error('授权码版本无效')
  if (version !== expectedVersion) throw new Error('授权码已过期，请让 root 用户刷新后重新签发')
  const payloadEncoded = parts[2] ?? ''
  const signature = parts[3] ?? ''
  if (signAuthorizationCodePayload(payloadEncoded, secret) !== signature) throw new Error('授权码签名无效')
  let payload: AuthorizationCodePayload
  try {
    payload = JSON.parse(Buffer.from(payloadEncoded, 'base64url').toString('utf-8')) as AuthorizationCodePayload
  } catch {
    throw new Error('授权码内容损坏')
  }
  if (payload.version !== expectedVersion) throw new Error('授权码版本不匹配')
  const resolvedNodeId = resolveProjectAuthorizationNodeId(payload.permissionNodeId)
  if (!resolvedNodeId) throw new Error(`授权码引用了不存在的节点: ${payload.permissionNodeId}`)
  return {
    ...payload,
    permissionNodeId: resolvedNodeId,
    allowedInterventions: normalizeAuthorizationCodeInterventions(payload.allowedInterventions, {
      accountId: 'code',
      accountLabel: 'code',
      role: null,
      authorized: true,
      source: 'project-binding',
      permissionNodeId: resolvedNodeId,
      permissionNodeLabel: resolvedNodeId,
      allowedInterventions: AUTHORIZATION_CODE_CAPABILITIES,
    }),
  }
}

function buildNodeAuthorizationStatus(targetNode: WorkNode): PepaNodeAuthorizationStatus {
  if (!session) throw new Error('无活跃 PepaPico runtime session')
  const authorization = getCurrentCliAuthorization() ?? resolveCurrentCliProjectAuthorization()
  const config = session.ws.getProjectAuthorizationConfig()
  return {
    nodeId: targetNode.id,
    nodeName: targetNode.name,
    accountId: authorization.accountId,
    accountLabel: authorization.accountLabel,
    permissionNodeId: authorization.permissionNodeId,
    permissionNodeLabel: authorization.permissionNodeLabel,
    accountAuthorized: authorization.authorized,
    accountAuthorizationReason: authorization.reason ?? null,
    canApplyCode: !isCliAuthorizationFullAuthority(authorization),
    canGenerateCode: canCliAuthorizationProvideCodes(authorization)
      && !!authorization.permissionNodeId
      && isNodeSelfOrDescendantOf(targetNode.id, authorization.permissionNodeId),
    canRefreshCodes: canCliAuthorizationRefreshCodes(authorization),
    canSelectModel: canCliPermissionNodeSelectModelForNode(targetNode),
    codeVersion: config.codeState.version,
    availableInterventions: isCliAuthorizationFullAuthority(authorization)
      ? [...AUTHORIZATION_CODE_CAPABILITIES]
      : AUTHORIZATION_CODE_CAPABILITIES.filter((capability) => authorization.allowedInterventions.includes(capability)),
  }
}

export function managePepaPicoNodeAuthorization(input: {
  action: 'describe' | 'apply-code' | 'generate-code' | 'refresh-codes'
  nodeId: string
  code?: string
  allowedInterventions?: SupervisorCapability[]
}): PepaNodeAuthorizationResult {
  if (!session) throw new Error('无活跃 PepaPico runtime session')
  const targetNode = session.workTreeKernel.getNode(input.nodeId)
  if (!targetNode) throw new Error(`目标节点不存在: ${input.nodeId}`)
  const authorization = getCurrentCliAuthorization() ?? resolveCurrentCliProjectAuthorization()
  const config = session.ws.getProjectAuthorizationConfig()

  if (input.action === 'describe') {
    return {
      snapshot: createPepaPicoRuntimeSnapshot(),
      status: buildNodeAuthorizationStatus(targetNode),
    }
  }

  if (input.action === 'refresh-codes') {
    if (!canCliAuthorizationRefreshCodes(authorization)) {
      throw new Error('只有 root 权限账号可以刷新授权码')
    }
    const nextConfig: ProjectAuthorizationConfig = {
      ...config,
      codeState: {
        version: config.codeState.version + 1,
        secret: randomBytes(24).toString('hex'),
        updatedAt: new Date().toISOString(),
      },
    }
    session.ws.saveProjectAuthorizationConfig(nextConfig)
    currentCliAuthorization = null
    syncSessionRuntimeIdentity()
    return {
      snapshot: createPepaPicoRuntimeSnapshot(),
      status: buildNodeAuthorizationStatus(targetNode),
      message: `已刷新项目授权码到 v${nextConfig.codeState.version}，旧授权码立即失效`,
    }
  }

  if (input.action === 'generate-code') {
    if (!canCliAuthorizationProvideCodes(authorization)) {
      throw new Error('当前账号没有提供授权码的权限')
    }
    if (!authorization.permissionNodeId || !isNodeSelfOrDescendantOf(targetNode.id, authorization.permissionNodeId)) {
      throw new Error('当前账号不能为超出自身权限范围的节点签发授权码')
    }
    const allowedInterventions = normalizeAuthorizationCodeInterventions(input.allowedInterventions, authorization)
    const payload: AuthorizationCodePayload = {
      version: config.codeState.version,
      permissionNodeId: targetNode.id,
      allowedInterventions,
      issuedAt: new Date().toISOString(),
      issuedBy: authorization.accountId,
    }
    return {
      snapshot: createPepaPicoRuntimeSnapshot(),
      status: buildNodeAuthorizationStatus(targetNode),
      message: `已为节点 ${targetNode.name} 生成授权码`,
      generatedCode: encodeAuthorizationCode(payload, config.codeState.secret),
    }
  }

  if (input.action === 'apply-code') {
    if (isCliAuthorizationFullAuthority(authorization)) {
      return {
        snapshot: createPepaPicoRuntimeSnapshot(),
        status: buildNodeAuthorizationStatus(targetNode),
        message: 'root 权限账号本身已全权，授权码不会改变其现有权限',
      }
    }
    const user = getCurrentRuntimeUser()
    if (!user) throw new Error('请先登录账号再输入授权码')
    const code = input.code?.trim()
    if (!code) throw new Error('请输入授权码')
    const payload = decodeAuthorizationCode(code, config.codeState.secret, config.codeState.version)
    const bindings = config.bindings.filter((binding) => binding.userId !== user.id && binding.email !== user.email.trim().toLowerCase())
    bindings.push({
      userId: user.id,
      email: user.email,
      accountLabel: user.displayName,
      permissionNodeId: payload.permissionNodeId,
      allowedInterventions: payload.allowedInterventions,
      note: `通过授权码绑定于 ${payload.issuedAt}`,
    })
    session.ws.saveProjectAuthorizationConfig({
      ...config,
      bindings,
    })
    currentCliAuthorization = null
    syncSessionRuntimeIdentity()
    saveCurrentSessionSnapshot()
    const reboundNode = session.workTreeKernel.getNode(payload.permissionNodeId) ?? targetNode
    return {
      snapshot: createPepaPicoRuntimeSnapshot(),
      status: buildNodeAuthorizationStatus(reboundNode),
      message: `已保存授权码对应的权限，当前账号现绑定到节点 ${reboundNode.name}`,
    }
  }

  throw new Error(`未知授权动作: ${input.action}`)
}

export async function managePepaPicoNodeEditor(input: {
  action: 'describe-node' | 'describe-create-child' | 'apply-node' | 'create-child' | 'add-work-area' | 'portal-handshake-start' | 'portal-handshake-response' | 'portal-handshake-verify'
  nodeId: string
  name?: string
  goal?: string
  modelId?: string
  agentName?: string
  workAreaId?: string
  workAreaIds?: string[]
  workAreaPath?: string
  capabilities?: Capability[]
  allowBash?: boolean
  allowFileWrite?: boolean
  allowWebFetch?: boolean
  canCreateChild?: boolean
  approvalPolicy?: PepaNodeApprovalPolicy
  portalEnabled?: boolean
  portalIp?: string
  portalPort?: number | null
  portalHandshakeId?: string
  portalHandshakeMinutes?: number
  portalHandshakeLinkId?: string
  portalHandshakeChallenge?: string
  portalHandshakeResponse?: string
  portalSharedSecret?: string
  portalAuthorizationCode?: string
  portalMailboxSize?: number
  portalLocalRole?: PortalNodeRole
}): Promise<PepaNodeEditorResult> {
  if (!session) throw new Error('无活跃 PepaPico runtime session')
  const targetNode = session.workTreeKernel.getNode(input.nodeId)
  if (!targetNode) throw new Error(`目标节点不存在: ${input.nodeId}`)

  if (input.action === 'describe-node') {
    return {
      snapshot: createPepaPicoRuntimeSnapshot(),
      status: buildNodeEditorStatus(targetNode, 'modify'),
    }
  }

  if (input.action === 'describe-create-child') {
    return {
      snapshot: createPepaPicoRuntimeSnapshot(),
      status: buildNodeEditorStatus(targetNode, 'create-child'),
    }
  }

  if (input.action === 'create-child') {
    if (!canCliPermissionNodeCreateChildForNode(targetNode)) {
      throw new Error(`当前用户没有在节点 ${targetNode.name} 下创建子节点的权限`)
    }
    const name = normalizeNodeEditorNameToken(input.name ?? '')
    const goal = String(input.goal ?? '').trim()
    if (!name || !goal) throw new Error('创建子节点需要名称和目标')
    const requestedAreaIds = uniqueStringValues([
      ...(Array.isArray(input.workAreaIds) ? input.workAreaIds : []),
      ...(input.workAreaId ? [input.workAreaId] : []),
    ])
    const editableAreas = resolveEditableAreasForNode(targetNode)
    const selectedAreas = requestedAreaIds.length > 0
      ? editableAreas.filter((area) => requestedAreaIds.includes(area.id))
      : []
    const activeArea = selectedAreas[0] ?? resolveEditableWorkAreaForNode(targetNode, input.workAreaId)
    if (!activeArea) throw new Error(`当前用户无法在节点 ${targetNode.name} 下选择可用工作区`)
    const portal = normalizeNodePortalPropertiesInput(input, null)
    const created = await createChildNodeUnderParent({
      parentNode: targetNode,
      activeArea,
      grantedAreas: selectedAreas,
      name,
      goal,
      agentName: input.agentName,
      modelId: input.modelId,
      portal: portal.enabled ? portal : undefined,
    })
    return {
      snapshot: createPepaPicoRuntimeSnapshot(),
      status: buildNodeEditorStatus(created, 'modify'),
      message: `已创建子节点 ${created.name}`,
    }
  }

  if (input.action === 'add-work-area') {
    if (!canCliPermissionNodeAddWorkAreaForNode(targetNode)) {
      throw new Error(`当前用户没有为节点 ${targetNode.name} 增加本地工作区的权限`)
    }
    const requestedPath = String(input.workAreaPath ?? '').trim()
    if (!requestedPath) throw new Error('增加工作区需要提供本地目录路径')
    const addedArea = addLocalWorkAreaToNodeFromEditor(targetNode, requestedPath)
    return {
      snapshot: createPepaPicoRuntimeSnapshot(),
      status: buildNodeEditorStatus(session.workTreeKernel.getNode(targetNode.id) ?? targetNode, 'modify'),
      message: `已把目录 ${addedArea.name} 加入节点 ${targetNode.name} 的工作区授权`,
    }
  }

  if (input.action === 'portal-handshake-start') {
    if (!canCliPermissionNodeAuthorizeAgentForNode(targetNode)) {
      throw new Error(`当前用户没有修改节点 ${targetNode.name} Portal 属性的权限`)
    }
    const link = resolveNodePortalLinkForHandshake(targetNode)
    const minutes = input.portalHandshakeMinutes ?? 10
    if (!Number.isInteger(minutes) || minutes <= 0 || minutes > 24 * 60) {
      throw new Error('握手有效期必须是 1-1440 分钟')
    }
    const handshake = session.workTreeKernel.startPortalHandshake(link.id, { ttlMs: minutes * 60 * 1000 })
    return {
      snapshot: createPepaPicoRuntimeSnapshot(),
      status: buildNodeEditorStatus(session.workTreeKernel.getNode(targetNode.id) ?? targetNode, 'modify'),
      message: `已启动 Portal 握手 ${handshake.id}`,
      portalHandshake: {
        action: 'start',
        linkId: link.id,
        challenge: handshake.challenge,
        expiresAt: handshake.expiresAt,
        status: handshake.status,
      },
    }
  }

  if (input.action === 'portal-handshake-response') {
    const linkId = String(input.portalHandshakeLinkId ?? '').trim()
    const challenge = String(input.portalHandshakeChallenge ?? '').trim()
    const sharedSecret = String(input.portalSharedSecret ?? '').trim()
    if (!linkId) throw new Error('生成 response 需要提供对端 Link ID')
    if (!challenge) throw new Error('生成 response 需要提供 challenge')
    if (!sharedSecret) throw new Error('生成 response 需要输入共享口令')
    const response = createPortalHandshakeResponse(linkId, challenge, sharedSecret)
    return {
      snapshot: createPepaPicoRuntimeSnapshot(),
      status: buildNodeEditorStatus(session.workTreeKernel.getNode(targetNode.id) ?? targetNode, 'modify'),
      message: '已生成 Portal 握手 response',
      portalHandshake: {
        action: 'response',
        linkId,
        challenge,
        response,
      },
    }
  }

  if (input.action === 'portal-handshake-verify') {
    if (!canCliPermissionNodeAuthorizeAgentForNode(targetNode)) {
      throw new Error(`当前用户没有修改节点 ${targetNode.name} Portal 属性的权限`)
    }
    const link = resolveNodePortalLinkForHandshake(targetNode)
    const response = String(input.portalHandshakeResponse ?? '').trim()
    const sharedSecret = String(input.portalSharedSecret ?? '').trim()
    if (!response) throw new Error('校验握手需要提供 response')
    if (!sharedSecret) throw new Error('校验握手需要输入共享口令')
    const handshake = session.workTreeKernel.verifyPortalHandshake(link.id, { response, sharedSecret })
    return {
      snapshot: createPepaPicoRuntimeSnapshot(),
      status: buildNodeEditorStatus(session.workTreeKernel.getNode(targetNode.id) ?? targetNode, 'modify'),
      message: handshake.status === 'verified'
        ? `Portal Link ${link.id} 已激活`
        : `Portal 握手未通过: ${handshake.status}${handshake.rejectedReason ? ` (${handshake.rejectedReason})` : ''}`,
      portalHandshake: {
        action: 'verify',
        linkId: link.id,
        status: handshake.status,
        rejectedReason: handshake.rejectedReason,
      },
    }
  }

  let changed = false
  const messages: string[] = []

  const nextGoal = typeof input.goal === 'string' ? input.goal.trim() : undefined
  if (nextGoal !== undefined && nextGoal !== targetNode.goal) {
    if (!canCliPermissionNodeReviseGoalForNode(targetNode)) {
      throw new Error(`当前用户没有修改节点 ${targetNode.name} 目标的权限`)
    }
    if (!nextGoal) throw new Error('节点目标不能为空')
    if (applyNodeGoalRevision(targetNode, nextGoal, '桌面节点配置修改目标')) {
      changed = true
      messages.push('目标')
    }
  }

  const nextModelId = typeof input.modelId === 'string' ? input.modelId.trim() : undefined
  const currentModelId = getStoredNodeModelId(targetNode) ?? getAgentAssignedModelId(resolveAgentForWorkNode(targetNode) ?? session.coordinator)
  if (nextModelId !== undefined && nextModelId && nextModelId !== currentModelId) {
    if (!canCliPermissionNodeSelectModelForNode(targetNode)) {
      throw new Error(`当前用户没有修改节点 ${targetNode.name} 模型的权限`)
    }
    await applyNodeModelChange(targetNode, nextModelId)
    changed = true
    messages.push('模型')
  }

  const wantsNodeAuthorizationChange = input.workAreaIds !== undefined
    || input.capabilities !== undefined
    || input.allowBash !== undefined
    || input.allowFileWrite !== undefined
    || input.allowWebFetch !== undefined
    || input.canCreateChild !== undefined
    || input.approvalPolicy !== undefined
  if (wantsNodeAuthorizationChange) {
    if (!canCliPermissionNodeAuthorizeAgentForNode(targetNode)) {
      throw new Error(`当前用户没有修改节点 ${targetNode.name} 代理权限的权限`)
    }
    applyNodeAuthorizationFromEditor(targetNode, input)
    changed = true
    messages.push('节点授权')
  }

  const wantsPortalChange = input.portalEnabled !== undefined
    || input.portalIp !== undefined
    || input.portalPort !== undefined
    || input.portalHandshakeId !== undefined
    || input.portalAuthorizationCode !== undefined
    || input.portalMailboxSize !== undefined
    || input.portalLocalRole !== undefined
  if (wantsPortalChange) {
    if (!canCliPermissionNodeAuthorizeAgentForNode(targetNode)) {
      throw new Error(`当前用户没有修改节点 ${targetNode.name} Portal 属性的权限`)
    }
    const currentPortal = resolveNodePortalState(targetNode)
    const nextPortal = normalizeNodePortalPropertiesInput(input, currentPortal)
    applyNodePortalState(targetNode, nextPortal)
    changed = true
    messages.push('Portal')
  }

  return {
    snapshot: createPepaPicoRuntimeSnapshot(),
    status: buildNodeEditorStatus(session.workTreeKernel.getNode(targetNode.id) ?? targetNode, 'modify'),
    message: changed ? `已更新${messages.join('、')}` : '没有需要更新的内容',
  }
}

const KNOWLEDGE_GRAPH_SYNC_SOURCE = 'alignment-sync'
const KNOWLEDGE_GRAPH_DEFAULT_VERSION = '0.1.0'

export function managePepaPicoKnowledgeGraph(input: {
  action: 'save-node-alignment' | 'save-root-graph' | 'sync-graph-from-tree'
  nodeId?: string
  alignment?: WorkNodeAlignmentContract | null
  graph?: KnowledgeGraphSnapshot | null
  scenario?: string
}): PepaKnowledgeGraphResult {
  if (!session) throw new Error('无活跃 PepaPico runtime session')
  const rootNode = session.workTreeKernel.getRootNode()

  if (input.action === 'save-node-alignment') {
    const nodeId = typeof input.nodeId === 'string' ? input.nodeId.trim() : ''
    if (!nodeId) throw new Error('保存节点对齐需要 nodeId')
    const targetNode = session.workTreeKernel.getNode(nodeId)
    if (!targetNode) throw new Error(`目标节点不存在: ${nodeId}`)
    if (!canCliPermissionNodeReviseGoalForNode(targetNode) && !canCliPermissionNodeAuthorizeAgentForNode(targetNode)) {
      throw new Error(`当前用户没有修改节点 ${targetNode.name} 对齐契约的权限`)
    }
    const alignment = normalizeKnowledgeAlignmentInput(targetNode, input.alignment ?? null)
    const metadata = writeWorkNodeAlignmentMetadata(targetNode.metadata, alignment)
    session.workTreeKernel.replaceNodeMetadata(targetNode.id, metadata)
    saveCurrentSessionSnapshot()
    return {
      snapshot: createPepaPicoRuntimeSnapshot(),
      message: alignment
        ? `已保存节点 ${targetNode.name} 的 alignmentContract`
        : `已清空节点 ${targetNode.name} 的 alignmentContract`,
    }
  }

  if (!canCliPermissionNodeReviseGoalForNode(rootNode) && !canCliPermissionNodeAuthorizeAgentForNode(rootNode)) {
    throw new Error('当前用户没有修改 root 知识图谱的权限')
  }

  if (input.action === 'save-root-graph') {
    const graph = normalizeKnowledgeGraphInput(rootNode, input.graph ?? null)
    const metadata = writeKnowledgeGraphMetadata(rootNode.metadata, graph)
    session.workTreeKernel.replaceNodeMetadata(rootNode.id, metadata)
    saveCurrentSessionSnapshot()
    return {
      snapshot: createPepaPicoRuntimeSnapshot(),
      message: graph
        ? `已保存 root 节点的 knowledgeGraph，包含 ${graph.nodes.length} 个节点 / ${graph.edges.length} 条边`
        : '已清空 root 节点的 knowledgeGraph',
    }
  }

  if (input.action === 'sync-graph-from-tree') {
    const graph = buildKnowledgeGraphFromWorkTree(rootNode, input.scenario)
    const metadata = writeKnowledgeGraphMetadata(rootNode.metadata, graph)
    session.workTreeKernel.replaceNodeMetadata(rootNode.id, metadata)
    saveCurrentSessionSnapshot()
    return {
      snapshot: createPepaPicoRuntimeSnapshot(),
      message: `已按当前 WorkTree 同步知识图谱：${graph.nodes.length} 个节点 / ${graph.edges.length} 条边`,
    }
  }

  throw new Error(`未知知识图谱动作: ${input.action}`)
}

function normalizeKnowledgeAlignmentInput(
  targetNode: WorkNode,
  alignment: WorkNodeAlignmentContract | null,
): WorkNodeAlignmentContract | null {
  if (alignment === null) return null
  if (!isPlainRecord(alignment)) throw new Error('alignmentContract 必须是 JSON object 或 null')

  const taskInput: Record<string, unknown> = isPlainRecord(alignment.task) ? alignment.task : {}
  const nextAlignment: WorkNodeAlignmentContract = {
    version: normalizeFilledString(alignment.version, KNOWLEDGE_GRAPH_DEFAULT_VERSION),
    scenario: normalizeFilledString(alignment.scenario, targetNode.goal || targetNode.name),
    nodeId: targetNode.id,
    objective: normalizeFilledString(alignment.objective, targetNode.goal || targetNode.name),
    task: {
      summary: normalizeFilledString(taskInput.summary, targetNode.goal || targetNode.name),
      deliverables: pickStringList(taskInput.deliverables),
      upstreamInputs: pickStringList(taskInput.upstreamInputs),
      downstreamConsumers: pickStringList(taskInput.downstreamConsumers),
      definitionOfDone: pickOptionalStringList(taskInput.definitionOfDone),
      relatedGraphNodeIds: pickOptionalStringList(taskInput.relatedGraphNodeIds),
      metadata: cloneOptionalRecord(taskInput.metadata),
    },
    attentionPoints: Array.isArray(alignment.attentionPoints)
      ? alignment.attentionPoints.map((entry, index) => normalizeKnowledgeAttentionPoint(entry, index))
      : [],
    checkpoints: Array.isArray(alignment.checkpoints)
      ? alignment.checkpoints.map((entry, index) => normalizeKnowledgeCheckpoint(entry, index, targetNode.id))
      : [],
    updatedAt: new Date().toISOString(),
    metadata: cloneOptionalRecord(alignment.metadata),
  }

  if (!isWorkNodeAlignmentContract(nextAlignment)) {
    throw new Error('alignmentContract 结构无效，请至少提供 objective、task、attentionPoints、checkpoints')
  }
  return nextAlignment
}

function normalizeKnowledgeAttentionPoint(
  value: WorkNodeAlignmentContract['attentionPoints'][number],
  index: number,
): WorkNodeAlignmentContract['attentionPoints'][number] {
  if (!isPlainRecord(value)) throw new Error(`attentionPoints[${index}] 必须是 object`)
  const severity = value.severity === 'info' || value.severity === 'watch' || value.severity === 'risk' || value.severity === 'blocker'
    ? value.severity
    : 'watch'
  return {
    id: normalizeFilledString(value.id, `attention-${index + 1}`),
    title: normalizeFilledString(value.title, `Attention ${index + 1}`),
    severity,
    summary: normalizeOptionalString(value.summary),
    triggers: pickOptionalStringList(value.triggers),
    requiredActions: pickOptionalStringList(value.requiredActions),
    relatedNodeIds: pickOptionalStringList(value.relatedNodeIds),
    relatedAreaIds: pickOptionalStringList(value.relatedAreaIds),
    evidenceRefs: pickOptionalEvidenceRefs(value.evidenceRefs),
    metadata: cloneOptionalRecord(value.metadata),
  }
}

function normalizeKnowledgeCheckpoint(
  value: WorkNodeAlignmentContract['checkpoints'][number],
  index: number,
  fallbackProducerNodeId: string,
): WorkNodeAlignmentContract['checkpoints'][number] {
  if (!isPlainRecord(value)) throw new Error(`checkpoints[${index}] 必须是 object`)
  const cadence = value.cadence === 'manual' || value.cadence === 'event' || value.cadence === 'daily' || value.cadence === 'weekly'
    ? value.cadence
    : 'manual'
  return {
    id: normalizeFilledString(value.id, `checkpoint-${index + 1}`),
    title: normalizeFilledString(value.title, `Checkpoint ${index + 1}`),
    cadence,
    producerNodeId: normalizeFilledString(value.producerNodeId, fallbackProducerNodeId),
    consumerNodeIds: pickStringList(value.consumerNodeIds),
    requiredArtifacts: pickOptionalStringList(value.requiredArtifacts),
    blockedByAttentionIds: pickOptionalStringList(value.blockedByAttentionIds),
    metadata: cloneOptionalRecord(value.metadata),
  }
}

function normalizeKnowledgeGraphInput(
  rootNode: WorkNode,
  graph: KnowledgeGraphSnapshot | null,
): KnowledgeGraphSnapshot | null {
  if (graph === null) return null
  if (!isPlainRecord(graph)) throw new Error('knowledgeGraph 必须是 JSON object 或 null')
  const nextGraph: KnowledgeGraphSnapshot = {
    version: normalizeFilledString(graph.version, KNOWLEDGE_GRAPH_DEFAULT_VERSION),
    scenario: normalizeFilledString(graph.scenario, rootNode.goal || rootNode.name),
    nodes: Array.isArray(graph.nodes)
      ? graph.nodes.map((entry, index) => normalizeKnowledgeGraphNodeInput(entry, index))
      : [],
    edges: Array.isArray(graph.edges)
      ? graph.edges.map((entry, index) => normalizeKnowledgeGraphEdgeInput(entry, index))
      : [],
    updatedAt: new Date().toISOString(),
    metadata: cloneOptionalRecord(graph.metadata),
  }

  if (!isKnowledgeGraphSnapshot(nextGraph)) {
    throw new Error('knowledgeGraph 结构无效，请检查 nodes/edges 字段')
  }
  return nextGraph
}

function normalizeKnowledgeGraphNodeInput(
  value: KnowledgeGraphNode,
  index: number,
): KnowledgeGraphNode {
  if (!isPlainRecord(value)) throw new Error(`knowledgeGraph.nodes[${index}] 必须是 object`)
  const kind = isKnowledgeGraphNodeKind(value.kind) ? value.kind : 'task'
  return {
    id: normalizeFilledString(value.id, `graph-node-${index + 1}`),
    kind,
    title: normalizeFilledString(value.title, `Graph Node ${index + 1}`),
    summary: normalizeOptionalString(value.summary),
    status: normalizeKnowledgeGraphStatus(value.status),
    sourceNodeId: normalizeOptionalString(value.sourceNodeId),
    sourceAreaId: normalizeOptionalString(value.sourceAreaId),
    evidenceRefs: pickOptionalEvidenceRefs(value.evidenceRefs),
    tags: pickOptionalStringList(value.tags),
    metadata: cloneOptionalRecord(value.metadata),
  }
}

function normalizeKnowledgeGraphEdgeInput(
  value: KnowledgeGraphEdge,
  index: number,
): KnowledgeGraphEdge {
  if (!isPlainRecord(value)) throw new Error(`knowledgeGraph.edges[${index}] 必须是 object`)
  const fromId = normalizeFilledString(value.fromId)
  const toId = normalizeFilledString(value.toId)
  if (!fromId) throw new Error(`knowledgeGraph.edges[${index}] 缺少 fromId`)
  if (!toId) throw new Error(`knowledgeGraph.edges[${index}] 缺少 toId`)
  return {
    id: normalizeFilledString(value.id, `graph-edge-${index + 1}`),
    kind: isKnowledgeGraphEdgeKind(value.kind) ? value.kind : 'depends-on',
    fromId,
    toId,
    summary: normalizeOptionalString(value.summary),
    weight: typeof value.weight === 'number' && Number.isFinite(value.weight) ? value.weight : undefined,
    metadata: cloneOptionalRecord(value.metadata),
  }
}

function buildKnowledgeGraphFromWorkTree(rootNode: WorkNode, scenarioOverride?: string): KnowledgeGraphSnapshot {
  if (!session) throw new Error('无活跃 PepaPico runtime session')
  const tree = session.workTreeKernel.snapshot()
  const now = new Date().toISOString()
  const existingGraph = readKnowledgeGraphSnapshot(rootNode)
  const generated = synthesizeKnowledgeGraphFromTree(tree)
  const preservedNodes = (existingGraph?.nodes ?? []).filter((entry) => entry.metadata?.generatedBy !== KNOWLEDGE_GRAPH_SYNC_SOURCE)
  const preservedEdges = (existingGraph?.edges ?? []).filter((entry) => entry.metadata?.generatedBy !== KNOWLEDGE_GRAPH_SYNC_SOURCE)
  return {
    version: normalizeFilledString(existingGraph?.version, KNOWLEDGE_GRAPH_DEFAULT_VERSION),
    scenario: normalizeFilledString(scenarioOverride, existingGraph?.scenario || rootNode.goal || rootNode.name),
    nodes: dedupeKnowledgeGraphNodes([...preservedNodes, ...generated.nodes]),
    edges: dedupeKnowledgeGraphEdges([...preservedEdges, ...generated.edges]),
    updatedAt: now,
    metadata: {
      ...(existingGraph?.metadata ?? {}),
      generatedBy: KNOWLEDGE_GRAPH_SYNC_SOURCE,
      distributionModel: 'local-first-control-plane',
      syncModel: 'append-only-portal-mailbox',
      providerMesh: true,
      presenceModel: 'ephemeral-awareness',
      lastSyncedAt: now,
    },
  }
}

function synthesizeKnowledgeGraphFromTree(tree: WorkTreeState): { nodes: KnowledgeGraphNode[]; edges: KnowledgeGraphEdge[] } {
  const nodes: KnowledgeGraphNode[] = []
  const edges: KnowledgeGraphEdge[] = []
  for (const workNode of Object.values(tree.nodes)) {
    const alignment = readWorkNodeAlignment(workNode)
    const nodeStatus = normalizeKnowledgeGraphStatus(workNode.progress?.status)
    const objectiveId = `sync:objective:${workNode.id}`
    const taskId = `sync:task:${workNode.id}`
    const objectiveTitle = alignment?.objective || workNode.goal || workNode.name
    const taskSummary = alignment?.task.summary || workNode.progress?.summary || workNode.goal || objectiveTitle

    nodes.push({
      id: objectiveId,
      kind: 'objective',
      title: objectiveTitle,
      summary: workNode.progress?.summary || undefined,
      status: nodeStatus,
      sourceNodeId: workNode.id,
      tags: uniqueStringValues(['worktree-node', 'objective', workNode.name]),
      metadata: createGeneratedGraphMetadata(workNode.id, 'objective'),
    })
    nodes.push({
      id: taskId,
      kind: 'task',
      title: `${workNode.name} 执行项`,
      summary: taskSummary,
      status: nodeStatus,
      sourceNodeId: workNode.id,
      tags: uniqueStringValues(['worktree-node', 'task', workNode.name]),
      metadata: createGeneratedGraphMetadata(workNode.id, 'task'),
    })
    edges.push({
      id: `sync:edge:task-belongs:${workNode.id}`,
      kind: 'belongs-to',
      fromId: taskId,
      toId: objectiveId,
      summary: '节点执行项归属于该节点目标',
      metadata: createGeneratedGraphMetadata(workNode.id, 'task-belongs'),
    })

    if (workNode.parentId && tree.nodes[workNode.parentId]) {
      edges.push({
        id: `sync:edge:objective-parent:${workNode.id}`,
        kind: 'belongs-to',
        fromId: objectiveId,
        toId: `sync:objective:${workNode.parentId}`,
        summary: '节点目标挂接到父节点目标',
        metadata: createGeneratedGraphMetadata(workNode.id, 'objective-parent'),
      })
    }

    for (const [index, label] of (alignment?.task.upstreamInputs ?? []).entries()) {
      const slug = slugifyKnowledgeToken(label, index)
      const sourceId = `sync:source:${workNode.id}:${slug}`
      nodes.push({
        id: sourceId,
        kind: 'source',
        title: label,
        summary: `${workNode.name} 的上游输入`,
        status: 'active',
        sourceNodeId: workNode.id,
        tags: ['alignment-upstream'],
        metadata: createGeneratedGraphMetadata(workNode.id, 'upstream', { sourceIndex: index }),
      })
      edges.push({
        id: `sync:edge:depends:${workNode.id}:${slug}`,
        kind: 'depends-on',
        fromId: taskId,
        toId: sourceId,
        summary: `依赖输入: ${label}`,
        metadata: createGeneratedGraphMetadata(workNode.id, 'depends-on'),
      })
    }

    for (const [index, label] of (alignment?.task.downstreamConsumers ?? []).entries()) {
      const slug = slugifyKnowledgeToken(label, index)
      const deliveryId = `sync:delivery:${workNode.id}:${slug}`
      nodes.push({
        id: deliveryId,
        kind: 'delivery',
        title: label,
        summary: `${workNode.name} 的下游消费者`,
        status: 'active',
        sourceNodeId: workNode.id,
        tags: ['alignment-downstream'],
        metadata: createGeneratedGraphMetadata(workNode.id, 'downstream', { consumerIndex: index }),
      })
      edges.push({
        id: `sync:edge:deliver:${workNode.id}:${slug}`,
        kind: 'delivers-to',
        fromId: taskId,
        toId: deliveryId,
        summary: `输出给 ${label}`,
        metadata: createGeneratedGraphMetadata(workNode.id, 'delivers-to'),
      })
    }

    for (const [index, attention] of (alignment?.attentionPoints ?? []).entries()) {
      const slug = slugifyKnowledgeToken(attention.id || attention.title, index)
      const attentionId = `sync:attention:${workNode.id}:${slug}`
      const isBlockingAttention = attention.severity === 'risk' || attention.severity === 'blocker'
      nodes.push({
        id: attentionId,
        kind: isBlockingAttention ? 'risk' : 'attention',
        title: attention.title,
        summary: attention.summary,
        status: isBlockingAttention ? 'blocked' : 'active',
        sourceNodeId: workNode.id,
        evidenceRefs: attention.evidenceRefs,
        tags: uniqueStringValues(['alignment-attention', attention.severity]),
        metadata: createGeneratedGraphMetadata(workNode.id, 'attention', { severity: attention.severity }),
      })
      edges.push({
        id: `sync:edge:attention-belongs:${workNode.id}:${slug}`,
        kind: 'belongs-to',
        fromId: attentionId,
        toId: taskId,
        summary: '注意点附着在节点执行项上',
        metadata: createGeneratedGraphMetadata(workNode.id, 'attention-belongs'),
      })
      if (isBlockingAttention) {
        edges.push({
          id: `sync:edge:attention-blocks:${workNode.id}:${slug}`,
          kind: 'blocks',
          fromId: attentionId,
          toId: taskId,
          summary: '风险或阻塞影响当前执行项',
          metadata: createGeneratedGraphMetadata(workNode.id, 'attention-blocks'),
        })
      }
    }

    for (const [index, checkpoint] of (alignment?.checkpoints ?? []).entries()) {
      const slug = slugifyKnowledgeToken(checkpoint.id || checkpoint.title, index)
      const checkpointId = `sync:checkpoint:${workNode.id}:${slug}`
      nodes.push({
        id: checkpointId,
        kind: 'delivery',
        title: checkpoint.title,
        summary: `${checkpoint.cadence} checkpoint`,
        status: 'active',
        sourceNodeId: checkpoint.producerNodeId || workNode.id,
        tags: uniqueStringValues(['alignment-checkpoint', checkpoint.cadence]),
        metadata: createGeneratedGraphMetadata(workNode.id, 'checkpoint', { cadence: checkpoint.cadence }),
      })
      edges.push({
        id: `sync:edge:checkpoint-feed:${workNode.id}:${slug}`,
        kind: 'feeds',
        fromId: taskId,
        toId: checkpointId,
        summary: '节点执行结果汇入 checkpoint',
        metadata: createGeneratedGraphMetadata(workNode.id, 'checkpoint-feed'),
      })
      checkpoint.consumerNodeIds.forEach((consumerNodeId, consumerIndex) => {
        if (!tree.nodes[consumerNodeId]) return
        edges.push({
          id: `sync:edge:checkpoint-deliver:${workNode.id}:${slug}:${consumerIndex}`,
          kind: 'delivers-to',
          fromId: checkpointId,
          toId: `sync:objective:${consumerNodeId}`,
          summary: 'checkpoint 面向消费者节点目标',
          metadata: createGeneratedGraphMetadata(workNode.id, 'checkpoint-delivers'),
        })
      })
    }
  }

  return {
    nodes: dedupeKnowledgeGraphNodes(nodes),
    edges: dedupeKnowledgeGraphEdges(edges),
  }
}

function dedupeKnowledgeGraphNodes(nodes: KnowledgeGraphNode[]): KnowledgeGraphNode[] {
  const bucket = new Map<string, KnowledgeGraphNode>()
  for (const node of nodes) bucket.set(node.id, node)
  return [...bucket.values()]
}

function dedupeKnowledgeGraphEdges(edges: KnowledgeGraphEdge[]): KnowledgeGraphEdge[] {
  const bucket = new Map<string, KnowledgeGraphEdge>()
  for (const edge of edges) bucket.set(edge.id, edge)
  return [...bucket.values()]
}

function createGeneratedGraphMetadata(nodeId: string, kind: string, extra?: Record<string, unknown>): Record<string, unknown> {
  return {
    generatedBy: KNOWLEDGE_GRAPH_SYNC_SOURCE,
    sourceNodeId: nodeId,
    kind,
    ...(extra ?? {}),
  }
}

function slugifyKnowledgeToken(value: string, fallbackIndex: number): string {
  const normalized = value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return normalized || `item-${fallbackIndex + 1}`
}

function normalizeKnowledgeGraphStatus(status: KnowledgeGraphNode['status'] | null | undefined): KnowledgeGraphNode['status'] | undefined {
  return status === 'pending'
    || status === 'active'
    || status === 'blocked'
    || status === 'completed'
    || status === 'failed'
    || status === 'suspended'
    || status === 'revised'
    || status === 'recycled'
    || status === 'draft'
    || status === 'archived'
    ? status
    : undefined
}

function isKnowledgeGraphNodeKind(value: unknown): value is KnowledgeGraphNode['kind'] {
  return value === 'objective'
    || value === 'source'
    || value === 'decision'
    || value === 'constraint'
    || value === 'risk'
    || value === 'attention'
    || value === 'task'
    || value === 'owner'
    || value === 'delivery'
    || value === 'metric'
}

function isKnowledgeGraphEdgeKind(value: unknown): value is KnowledgeGraphEdge['kind'] {
  return value === 'depends-on'
    || value === 'derived-from'
    || value === 'evidenced-by'
    || value === 'assigned-to'
    || value === 'blocks'
    || value === 'feeds'
    || value === 'delivers-to'
    || value === 'measures'
    || value === 'mitigates'
    || value === 'supersedes'
    || value === 'belongs-to'
}

function pickOptionalEvidenceRefs(value: unknown): Array<{
  resourceId: string
  locator?: string
  excerpt?: string
  confidence?: number
}> | undefined {
  if (!Array.isArray(value)) return undefined
  const refs = value
    .map((entry) => normalizeEvidenceRef(entry))
    .filter((entry): entry is NonNullable<ReturnType<typeof normalizeEvidenceRef>> => Boolean(entry))
  return refs.length > 0 ? refs : undefined
}

function normalizeEvidenceRef(value: unknown): {
  resourceId: string
  locator?: string
  excerpt?: string
  confidence?: number
} | null {
  if (!isPlainRecord(value)) return null
  const resourceId = normalizeFilledString(value.resourceId)
  if (!resourceId) return null
  return {
    resourceId,
    locator: normalizeOptionalString(value.locator),
    excerpt: normalizeOptionalString(value.excerpt),
    confidence: typeof value.confidence === 'number' && Number.isFinite(value.confidence) ? value.confidence : undefined,
  }
}

function pickStringList(value: unknown): string[] {
  return Array.isArray(value)
    ? uniqueStringValues(value.filter((entry): entry is string => typeof entry === 'string').map((entry) => entry.trim()).filter(Boolean))
    : []
}

function pickOptionalStringList(value: unknown): string[] | undefined {
  const items = pickStringList(value)
  return items.length > 0 ? items : undefined
}

function handleKnowledgeGraphCommand(args: string[]): void {
  if (!session) {
    warn('当前不在任何项目环境中')
    return
  }

  const sub = (args[0] ?? 'status').toLowerCase()
  if (sub === 'help' || sub === '?') {
    printKnowledgeGraphUsage()
    return
  }

  if (sub === 'status' || sub === 'list') {
    printKnowledgeGraphStatus()
    return
  }

  if (sub === 'explain' || sub === 'why') {
    printKnowledgeGraphExplanation()
    return
  }

  if (sub === 'sync') {
    const scenario = args.slice(1).join(' ').trim() || undefined
    const result = managePepaPicoKnowledgeGraph({ action: 'sync-graph-from-tree', scenario })
    ok(result.message ?? '已同步知识图谱')
    printKnowledgeGraphStatus()
    return
  }

  if (sub === 'node') {
    const targetNode = resolveKnowledgeNodeTarget(args[1] || '.')
    if (targetNode) printNodeAlignmentSummary(targetNode)
    return
  }

  if (sub === 'show') {
    printKnowledgeJson(args[1] || 'root')
    return
  }

  if (sub === 'scaffold') {
    const parsedTarget = parseOptionalNodeTargetArgs(args.slice(1))
    if (!parsedTarget.node) return
    const objective = parsedTarget.rest.join(' ').trim()
    const alignment = buildDefaultNodeAlignmentContract(parsedTarget.node, objective || undefined)
    const result = managePepaPicoKnowledgeGraph({ action: 'save-node-alignment', nodeId: parsedTarget.node.id, alignment })
    ok(result.message ?? `已为节点 ${parsedTarget.node.name} 创建 alignmentContract`)
    printNodeAlignmentSummary(parsedTarget.node)
    return
  }

  if (sub === 'scaffold-all') {
    const force = args.includes('--force')
    let created = 0
    let skipped = 0
    for (const snapshotNode of Object.values(session.workTreeKernel.snapshot().nodes)) {
      const node = session.workTreeKernel.getNode(snapshotNode.id)
      if (!node) continue
      if (!force && readWorkNodeAlignment(node)) {
        skipped += 1
        continue
      }
      const alignment = buildDefaultNodeAlignmentContract(node)
      managePepaPicoKnowledgeGraph({ action: 'save-node-alignment', nodeId: node.id, alignment })
      created += 1
    }
    ok(`已初始化 ${created} 个节点 alignmentContract${skipped ? `，跳过已有 ${skipped} 个` : ''}`)
    info('继续执行 /kg sync 可把这些节点对齐契约同步进 root knowledgeGraph。')
    return
  }

  if (sub === 'clear-node') {
    const targetNode = resolveKnowledgeNodeTarget(args[1] || '.')
    if (!targetNode) return
    const result = managePepaPicoKnowledgeGraph({ action: 'save-node-alignment', nodeId: targetNode.id, alignment: null })
    ok(result.message ?? `已清空节点 ${targetNode.name} 的 alignmentContract`)
    return
  }

  if (sub === 'clear-root') {
    const result = managePepaPicoKnowledgeGraph({ action: 'save-root-graph', graph: null })
    ok(result.message ?? '已清空 root knowledgeGraph')
    return
  }

  printKnowledgeGraphUsage()
}

function printKnowledgeGraphUsage(): void {
  log('  /kg status                              查看 root knowledgeGraph 与节点对齐覆盖')
  log('  /kg explain                             解释 KG 在 WorkTree/Portal 中的用途')
  log('  /kg sync [scenario]                     从当前 WorkTree + alignmentContract 同步 root 图谱')
  log('  /kg node [nodeId|.|/|..]                查看某个节点的 alignmentContract 摘要')
  log('  /kg scaffold [nodeId|.|/|..] [objective] 为节点生成可编辑的 alignmentContract 草案')
  log('  /kg scaffold-all [--force]              给所有节点补 alignmentContract 草案')
  log('  /kg show [root|nodeId|.|/|..]           输出 root knowledgeGraph 或节点 alignmentContract JSON')
  log('  /kg clear-node [nodeId|.|/|..]          清空节点 alignmentContract')
  log('  /kg clear-root                          清空 root knowledgeGraph')
}

function printKnowledgeGraphStatus(): void {
  if (!session) return
  const rootNode = session.workTreeKernel.getRootNode()
  const graph = readKnowledgeGraphSnapshot(rootNode)
  const allNodes = Object.values(session.workTreeKernel.snapshot().nodes)
  const alignedNodes = allNodes.filter((node) => !!readWorkNodeAlignment(node))

  log(`${C.bold}Knowledge Graph${C.reset}`)
  divider()
  log(`  Root: ${rootNode.name} (${rootNode.id})`)
  log(`  Scenario: ${graph?.scenario ?? rootNode.goal ?? session.ws.getMeta().projectName}`)
  log(`  Root graph: ${graph ? `${graph.nodes.length} nodes / ${graph.edges.length} edges` : '未生成'}`)
  log(`  Node alignment: ${alignedNodes.length}/${allNodes.length}`)
  if (graph) {
    log(`  Updated: ${graph.updatedAt}`)
    log(`  Node kinds: ${formatKnowledgeCountMap(graph.nodes.map((node) => node.kind))}`)
    log(`  Edge kinds: ${formatKnowledgeCountMap(graph.edges.map((edge) => edge.kind))}`)
    const generatedNodes = graph.nodes.filter((node) => node.metadata?.generatedBy === KNOWLEDGE_GRAPH_SYNC_SOURCE).length
    const generatedEdges = graph.edges.filter((edge) => edge.metadata?.generatedBy === KNOWLEDGE_GRAPH_SYNC_SOURCE).length
    log(`  Generated sync:*: ${generatedNodes} nodes / ${generatedEdges} edges`)

    if (graph.nodes.length > 0) {
      log('')
      log('  Nodes sample:')
      for (const graphNode of graph.nodes.slice(0, 8)) {
        log(`    - ${graphNode.id} kind=${graphNode.kind} status=${graphNode.status ?? 'draft'} source=${graphNode.sourceNodeId ?? '-'} title=${graphNode.title}`)
      }
    }
    if (graph.edges.length > 0) {
      log('')
      log('  Edges sample:')
      for (const edge of graph.edges.slice(0, 8)) {
        log(`    - ${edge.id} ${edge.fromId} --${edge.kind}--> ${edge.toId}`)
      }
    }
  } else {
    info('执行 /kg sync 可按当前 WorkTree 自动生成 root knowledgeGraph。')
  }
}

function printKnowledgeGraphExplanation(): void {
  log(`${C.bold}KG 怎么用${C.reset}`)
  divider()
  log('  1. 每个 WorkNode 有一份 alignmentContract：目标、交付物、上游输入、下游消费者、注意点、checkpoint。')
  log('  2. root 节点有一份 knowledgeGraph：把所有节点契约同步成 graph node / edge，用来回答依赖、阻塞、交付与证据链问题。')
  log('  3. /kg scaffold . 先给当前节点补契约；/kg scaffold-all 给全树补草案；/kg sync 把契约同步成完整 root 图谱。')
  log('  4. 自动同步只覆盖 metadata.generatedBy=alignment-sync 的 sync:* 节点/边，人工添加的非 sync:* 图谱项会保留。')
  log('  5. Portal mailbox 是异步传输层，presence/在线状态只是临时 awareness；它们不直接写成 evidence 或 KG 节点。')
  log('  6. Agent 在 agent 模式下可以通过 pepa_control 执行 /kg status、/kg scaffold、/kg sync 来自动操作 KG。')
}

function printKnowledgeJson(targetArg: string): void {
  if (!session) return
  const normalized = targetArg.trim().toLowerCase()
  if (!normalized || normalized === 'root' || normalized === '/' || normalized === 'graph') {
    const rootGraph = readKnowledgeGraphSnapshot(session.workTreeKernel.getRootNode())
    log(JSON.stringify(rootGraph ?? null, null, 2))
    return
  }
  const targetNode = resolveKnowledgeNodeTarget(targetArg)
  if (!targetNode) return
  log(JSON.stringify(readWorkNodeAlignment(targetNode) ?? null, null, 2))
}

function resolveKnowledgeNodeTarget(targetArg: string): WorkNode | null {
  if (!session) return null
  const nodeId = resolveNodeTargetArg(targetArg)
  if (!nodeId) {
    warn(`无法解析节点: ${targetArg}`)
    return null
  }
  const node = session.workTreeKernel.getNode(nodeId)
  if (!node) warn(`目标节点不存在: ${nodeId}`)
  return node
}

function printNodeAlignmentSummary(node: WorkNode): void {
  const alignment = readWorkNodeAlignment(node)
  log(`${C.bold}Node Alignment${C.reset}`)
  divider()
  log(`  Node: ${node.name} (${node.id})`)
  log(`  Goal: ${node.goal}`)
  if (!alignment) {
    info('当前节点还没有 alignmentContract。执行 /kg scaffold . 可生成草案。')
    return
  }
  log(`  Scenario: ${alignment.scenario}`)
  log(`  Objective: ${alignment.objective}`)
  log(`  Summary: ${alignment.task.summary}`)
  log(`  Deliverables: ${alignment.task.deliverables.join(', ') || '-'}`)
  log(`  Upstream: ${alignment.task.upstreamInputs.join(', ') || '-'}`)
  log(`  Downstream: ${alignment.task.downstreamConsumers.join(', ') || '-'}`)
  log(`  Attention: ${alignment.attentionPoints.length}`)
  for (const attention of alignment.attentionPoints.slice(0, 6)) {
    log(`    - [${attention.severity}] ${attention.title}${attention.summary ? ` - ${attention.summary}` : ''}`)
  }
  log(`  Checkpoints: ${alignment.checkpoints.length}`)
  for (const checkpoint of alignment.checkpoints.slice(0, 6)) {
    log(`    - [${checkpoint.cadence}] ${checkpoint.title} -> ${checkpoint.consumerNodeIds.join(', ') || '-'}`)
  }
}

function buildDefaultNodeAlignmentContract(node: WorkNode, objectiveOverride?: string): WorkNodeAlignmentContract {
  const status = normalizeKnowledgeGraphStatus(node.progress?.status)
  const objective = objectiveOverride?.trim() || node.goal || node.name || node.id
  return {
    version: KNOWLEDGE_GRAPH_DEFAULT_VERSION,
    scenario: session?.ws.getMeta().projectName ?? 'knowledge-graph',
    nodeId: node.id,
    objective,
    task: {
      summary: node.progress?.summary || node.goal || objective,
      deliverables: [],
      upstreamInputs: [],
      downstreamConsumers: [],
      definitionOfDone: [],
      relatedGraphNodeIds: [],
    },
    attentionPoints: status === 'blocked' || status === 'failed'
      ? [{
        id: 'node-status-risk',
        title: `节点状态为 ${status}`,
        severity: 'risk',
        summary: node.progress?.summary || '该节点当前状态会影响下游同步。',
        relatedNodeIds: [node.id],
      }]
      : [],
    checkpoints: [],
    updatedAt: new Date().toISOString(),
    metadata: { source: 'cli-scaffold' },
  }
}

function formatKnowledgeCountMap(values: string[]): string {
  if (values.length === 0) return '-'
  const counts = new Map<string, number>()
  for (const value of values) counts.set(value, (counts.get(value) ?? 0) + 1)
  return [...counts.entries()]
    .sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]))
    .map(([key, count]) => `${key}=${count}`)
    .join(' ')
}

function cloneOptionalRecord(value: unknown): Record<string, unknown> | undefined {
  return isPlainRecord(value) ? cloneKnowledgeValue(value) : undefined
}

function normalizeFilledString(value: unknown, fallback = ''): string {
  return typeof value === 'string' && value.trim() ? value.trim() : fallback
}

function normalizeOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function cloneKnowledgeValue<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function resolveCurrentCliProjectAuthorization(): CliProjectAuthorization {
  if (!session) {
    return createUnauthorizedCliAuthorization(
      LOCAL_ROOT_CLIENT_ACCOUNT_ID,
      'local-root-client',
      null,
      'unbound-user',
      '当前运行时尚未初始化项目授权上下文',
    )
  }

  const config = session.ws.getProjectAuthorizationConfig()
  const user = getCurrentRuntimeUser()
  if (!user) {
    return buildCliAuthorizationFromBinding(
      'local-root-client',
      config.defaults.localRootClient,
      LOCAL_ROOT_CLIENT_ACCOUNT_ID,
      'local-root-client',
      null,
    )
  }

  const explicitBinding = matchProjectAuthorizationBinding(config, user)
  if (explicitBinding) {
    return buildCliAuthorizationFromBinding(
      'project-binding',
      explicitBinding,
      user.id,
      user.displayName || user.email,
      user.role,
    )
  }

  if (user.role === 'admin') {
    return buildCliAuthorizationFromBinding(
      'admin-default',
      config.defaults.admin,
      user.id,
      user.displayName || user.email,
      user.role,
    )
  }

  return createUnauthorizedCliAuthorization(
    user.id,
    user.displayName || user.email,
    user.role,
    'unbound-user',
    `当前账号 ${user.email} 尚未在 .pepapico/authorization.json 中绑定任何节点权限`,
  )
}

function getCurrentCliAuthorization(): CliProjectAuthorization | null {
  if (!session) return null
  if (!currentCliAuthorization) currentCliAuthorization = resolveCurrentCliProjectAuthorization()
  return currentCliAuthorization
}

function syncCurrentCliAuthorizationBinding(authorization: CliProjectAuthorization): void {
  if (!session) return
  const runtimeSession = session
  const binding = runtimeSession.coordinator.runtimeBinding?.worktree
  if (!binding) return

  if (authorization.permissionNodeId) {
    binding.nodeId = authorization.permissionNodeId
    const defaultArea = listReadableAreasForNode(authorization.permissionNodeId, authorization.permissionNodeId)[0]
    if (defaultArea) binding.defaultWorkAreaId = defaultArea.id
  }

  if (!authorization.authorized || !authorization.permissionNodeId) return

  const focusedNode = getCliFocusedNode()
  const focusedReadableAreas = focusedNode
    ? listReadableAreasForNode(authorization.permissionNodeId, focusedNode.id)
    : []
  if (focusedNode && focusedReadableAreas.length > 0) {
    if (!focusedReadableAreas.some((area) => area.id === runtimeSession.cliView.activeWorkAreaId)) {
      runtimeSession.cliView.activeWorkAreaId = focusedReadableAreas[0].id
    }
    return
  }

  const permissionAreas = listReadableAreasForNode(authorization.permissionNodeId, authorization.permissionNodeId)
  runtimeSession.cliView.focusedNodeId = authorization.permissionNodeId
  if (permissionAreas[0]) runtimeSession.cliView.activeWorkAreaId = permissionAreas[0].id
}

function getCliAuthorizationBlockReason(): string | null {
  const authorization = getCurrentCliAuthorization()
  if (!authorization?.authorized || !authorization.permissionNodeId) {
    return authorization?.reason ?? '当前账号尚未绑定项目权限'
  }
  return null
}

function isAuthorizationFreeCommand(command: string): boolean {
  return [
    'help', 'h', '?',
    'exit', 'quit', 'q',
    'restart', 'reload',
    'launcher', 'home', 'worlds', 'leave',
    'project', 'cd', 'open', 'switch',
    'user', 'account',
    'server', 'join', 'collab',
  ].includes(command)
}

function getCurrentRuntimeUser(): AuthUser | null {
  return picoUserState?.context.user ?? externalUserContext?.user ?? null
}

function createCurrentCliActorBinding(): AgentActorBinding {
  const user = getCurrentRuntimeUser()
  const subject: ClientSubject = user
    ? {
      id: user.id,
      type: 'user',
      displayName: user.displayName,
    }
    : {
      id: LOCAL_ROOT_CLIENT_ACCOUNT_ID,
      type: 'service',
      displayName: 'local-root-client',
    }

  return {
    source: 'local-cli',
    subject,
    role: user?.role,
    email: user?.email,
  }
}

function formatCliUserMessageForAgent(message: string): string {
  const trimmed = message.trim()
  if (!trimmed) return message
  const authorization = getCurrentCliAuthorization() ?? resolveCurrentCliProjectAuthorization()
  const user = getCurrentRuntimeUser()
  const accountId = authorization.accountId || user?.id || LOCAL_ROOT_CLIENT_ACCOUNT_ID
  const accountLabel = authorization.accountLabel || user?.displayName || user?.email || 'local-root-client'
  const parts = [
    `account=${accountLabel}`,
    `accountId=${accountId}`,
  ]
  if (user?.email) parts.push(`email=${user.email}`)
  if (authorization.role) parts.push(`role=${authorization.role}`)
  if (authorization.permissionNodeLabel) parts.push(`scope=${authorization.permissionNodeLabel}`)
  return [`[当前提问账号 ${parts.join(' ')}]`, trimmed].join('\n')
}

export function setPepaPicoRuntimeUserContext(context: UserSessionContext | null): PepaPicoRuntimeSnapshot | null {
  externalUserContext = context
  syncSessionRuntimeIdentity()
  syncRuntimeServiceAttachment()
  return session ? createPepaPicoRuntimeSnapshot() : null
}

function syncSessionRuntimeIdentity(): void {
  if (!session) return
  currentCliAuthorization = resolveCurrentCliProjectAuthorization()
  syncCurrentCliAuthorizationBinding(currentCliAuthorization)
  const authority = createTreeAuthorityBinding()
  const actor = createCurrentCliActorBinding()
  syncAgentTreeRuntimeIdentity(session.coordinator, authority, actor)
  syncStoredNodeAgentPermissionPolicies()
  syncRuntimeServiceAttachment()
}

function syncAgentTreeRuntimeIdentity(
  agent: Agent,
  authority: AgentAuthorityBinding,
  actor: AgentActorBinding,
): void {
  agent.setRuntimeBinding({
    ...(agent.runtimeBinding ?? {}),
    authority,
    actor,
  })
  for (const child of agent.children) {
    syncAgentTreeRuntimeIdentity(child, authority, actor)
  }
}

async function handleMemoryCommand(args: string[]): Promise<void> {
  if (!session) return
  const ws = session.ws
  const instructionSources = loadPersistentInstructionSources(ws.projectPath)
  const autoMemory = ws.loadAutoMemory()
  const sub = args[0]?.toLowerCase()

  if (!sub) {
    log(`  Auto memory entrypoint: ${relative(ws.projectPath, autoMemory.entrypointPath) || autoMemory.entrypointPath}`)
    log(`  Auto memory topics: ${autoMemory.topicFiles.length ? autoMemory.topicFiles.join(', ') : '(none)'}`)
    if (instructionSources.length > 0) {
      log('  Persistent instructions:')
      for (const source of instructionSources) {
        log(`    - ${relative(ws.projectPath, source.path) || source.path}`)
      }
    } else {
      log('  Persistent instructions: (none)')
    }
    log('  用法: /memory show|edit|set|append|topic|archive ...')
    return
  }

  if (sub === 'show') {
    const target = args[1] ?? 'MEMORY.md'
    const autoMemoryContent = readMemoryTarget(ws, target)
    if (autoMemoryContent !== null) {
      divider()
      log(`${C.bold}${target}${C.reset}`)
      log(autoMemoryContent)
      return
    }

    const instruction = instructionSources.find((source) => source.label === target || relative(ws.projectPath, source.path) === target)
    if (instruction) {
      divider()
      log(`${C.bold}${instruction.label}${C.reset}`)
      log(instruction.content)
      return
    }

    warn(`未找到 memory 文件: ${target}`)
    return
  }

  if (sub === 'edit') {
    const target = args[1] ?? 'MEMORY.md'
    const current = readMemoryTarget(ws, target) ?? ''
    divider()
    log(`${C.bold}${target}${C.reset}`)
    if (current.trim()) log(current)
    log(`${C.dim}输入新内容，单独一行 /done 保存，/abort 取消。留空并 /done 会保存为空文件。${C.reset}`)
    const next = await readMultilineInput()
    if (next === null) {
      info('已取消 memory 编辑')
      return
    }
    writeMemoryTarget(ws, target, next.endsWith('\n') ? next : `${next}\n`)
    ok(`已更新 memory 文件: ${normalizeDisplayedMemoryTarget(target)}`)
    return
  }

  if (sub === 'set') {
    const target = args[1]
    const content = args.slice(2).join(' ')
    if (!target || !content) {
      warn('用法: /memory set <file> <content...>')
      return
    }
    writeMemoryTarget(ws, target, `${content}\n`)
    ok(`已覆盖 memory 文件: ${normalizeDisplayedMemoryTarget(target)}`)
    return
  }

  if (sub === 'append') {
    const target = args[1]
    let content = args.slice(2).join(' ')
    if (!target) {
      warn('用法: /memory append <file> <content...>')
      return
    }
    if (!content) {
      log(`${C.dim}输入要追加的内容，单独一行 /done 保存，/abort 取消。${C.reset}`)
      const block = await readMultilineInput()
      if (block === null) { info('已取消追加'); return }
      content = block
    }
    appendMemoryTarget(ws, target, content.endsWith('\n') ? content : `${content}\n`)
    ok(`已追加 memory 文件: ${normalizeDisplayedMemoryTarget(target)}`)
    return
  }

  if (sub === 'topic') {
    const topic = args[1]
    const description = args.slice(2).join(' ').trim() || '主题记忆归档。'
    if (!topic) {
      warn('用法: /memory topic <topic-name> [description]')
      return
    }
    const topicFile = normalizeMemoryTopicFilename(topic)
    if (ws.readAutoMemoryFile(topicFile) === null) {
      ws.writeAutoMemoryFile(topicFile, `# ${topicFile.replace(/\.md$/i, '')}\n\n`)
    }
    ensureMemoryTopicIndex(ws, topicFile, description)
    ok(`已准备 topic: ${topicFile}`)
    return
  }

  if (sub === 'archive') {
    const topic = args[1]
    let note = args.slice(2).join(' ')
    if (!topic) {
      warn('用法: /memory archive <topic-name> <note...>')
      return
    }
    if (!note) {
      log(`${C.dim}输入要归档到 topic 的内容，单独一行 /done 保存，/abort 取消。${C.reset}`)
      const block = await readMultilineInput()
      if (block === null) { info('已取消归档'); return }
      note = block
    }
    const topicFile = normalizeMemoryTopicFilename(topic)
    ensureMemoryTopicIndex(ws, topicFile, '主题记忆归档。')
    const title = new Date().toISOString()
    ws.appendAutoMemoryFile(topicFile, `\n## ${title}\n\n${note.trim()}\n`)
    ok(`已归档到 topic: ${topicFile}`)
    return
  }

  log('  /memory                 查看当前加载的 instructions 与 auto memory')
  log('  /memory show [file]     展示 MEMORY.md、topic file 或 CLAUDE 指令文件')
  log('  /memory edit [file]     交互式覆盖编辑 MEMORY.md 或 topic file')
  log('  /memory set <file> <content...>      覆盖写入一行内容')
  log('  /memory append <file> <content...>   追加内容')
  log('  /memory topic <name> [desc]          创建 topic file 并登记到 MEMORY.md')
  log('  /memory archive <topic> <note...>    把一条长期记忆归档到 topic file')
}

function readMemoryTarget(ws: PepacooWorkspace, target: string): string | null {
  if (target === 'MEMORY.md' || target.toLowerCase() === 'memory.md') {
    return ws.loadAutoMemory().entrypointContent
  }
  return ws.readAutoMemoryFile(target)
}

function writeMemoryTarget(ws: PepacooWorkspace, target: string, content: string): void {
  if (target === 'MEMORY.md' || target.toLowerCase() === 'memory.md') {
    ws.saveAutoMemoryIndex(content)
    return
  }
  ws.writeAutoMemoryFile(target, content)
}

function appendMemoryTarget(ws: PepacooWorkspace, target: string, content: string): void {
  if (target === 'MEMORY.md' || target.toLowerCase() === 'memory.md') {
    ws.saveAutoMemoryIndex(`${ws.loadAutoMemory().entrypointContent.trimEnd()}\n${content}`)
    return
  }
  ws.appendAutoMemoryFile(target, content)
}

function normalizeDisplayedMemoryTarget(target: string): string {
  return target.toLowerCase() === 'memory.md' ? 'MEMORY.md' : normalizeMemoryTopicFilename(target)
}

function normalizeMemoryTopicFilename(topic: string): string {
  const cleaned = topic.trim().replace(/\\/g, '/').replace(/^\/+/, '')
  const base = cleaned.toLowerCase().endsWith('.md') ? cleaned : `${cleaned}.md`
  return base.replace(/\s+/g, '-')
}

function ensureMemoryTopicIndex(ws: PepacooWorkspace, topicFile: string, description: string): void {
  const memory = ws.loadAutoMemory().entrypointContent
  if (memory.split(/\r?\n/).some((line) => line.trim().startsWith(`- ${topicFile}:`))) return

  const lines = memory.split(/\r?\n/)
  const topicHeaderIndex = lines.findIndex((line) => line.trim().toLowerCase() === '## topics')
  const entry = `- ${topicFile}: ${description}`
  if (topicHeaderIndex === -1) {
    ws.saveAutoMemoryIndex(`${memory.trimEnd()}\n\n## Topics\n${entry}\n`)
    return
  }
  lines.splice(topicHeaderIndex + 1, 0, entry)
  ws.saveAutoMemoryIndex(`${lines.join('\n').trimEnd()}\n`)
}

async function readMultilineInput(): Promise<string | null> {
  const lines: string[] = []
  while (true) {
    const line = await askRaw('')
    if (line.trim() === '/abort') return null
    if (line.trim() === '/done') return lines.join('\n')
    lines.push(line)
  }
}

function setChatMode(mode: ChatMode): void {
  if (!session) return
  session.chatMode = mode
  ok(`当前对话模式: ${mode}`)
  if (mode === 'ask') info('ask 模式不会向模型提供工具，适合纯问答。')
  if (mode === 'plan') info('plan 模式只提供只读工具，适合先出方案再执行。')
}

function printChatModeHelp(): void {
  log(`  当前模式: ${session?.chatMode ?? 'agent'}`)
  log('  /mode agent   权威 agent 执行，可按当前权限调用工具')
  log('  /mode ask     纯问答，不提供工具')
  log('  /mode plan    规划模式，只提供只读工具')
  log('  快捷命令: /agent /ask /plan')
}

function getModeScopedTools(agent: Agent, mode: ChatMode): Tool[] {
  if (mode === 'agent') return [...agent.tools]
  if (mode === 'ask') return []
  return agent.tools.filter((tool) => tool.readOnly && tool.name !== 'sub_agent')
}

async function runAuthorityAgentTurn(
  os: ByteOS,
  agent: Agent,
  message: string,
  options: { context: string; mode: ChatMode; signal?: AbortSignal },
): Promise<AgentLoopResult> {
  attachPepaControlTool(agent)
  const originalTools = [...agent.tools]
  const scopedTools = getModeScopedTools(agent, options.mode)
  agent.tools.splice(0, agent.tools.length, ...scopedTools)
  try {
    return await runWithRetry(os, agent, message, {
      context: options.context,
      interactiveRecovery: !embeddedRuntimeMode,
      signal: options.signal,
    })
  } finally {
    agent.tools.splice(0, agent.tools.length, ...originalTools)
  }
}

function resolveFocusedAuthorityAgent(): { node: WorkNode; agent: Agent; fallback: boolean } | null {
  if (!session) return null
  const node = getCliFocusedNode() ?? session.workTreeKernel.getRootNode()
  const agent = resolveAgentForWorkNode(node)
  if (agent) return { node, agent, fallback: false }
  return { node, agent: session.coordinator, fallback: true }
}

function resolveAuthorityAgentForNode(node: WorkNode): { node: WorkNode; agent: Agent; fallback: boolean } | null {
  if (!session) return null
  const agent = resolveAgentForWorkNode(node)
  if (agent) return { node, agent, fallback: false }
  return { node, agent: session.coordinator, fallback: true }
}

function inferAttachmentKind(pathValue: string): ConversationAttachment['kind'] {
  return inferReadableAttachmentKind(pathValue)
}

function inferAttachmentMime(pathValue: string): string {
  return inferReadableAttachmentMime(pathValue)
}

function createAttachment(pathInput: string): ConversationAttachment {
  if (!session) throw new Error('当前不在项目环境中')
  const absPath = isAbsolute(pathInput) ? pathInput : resolve(session.ws.projectPath, pathInput)
  if (!existsSync(absPath)) throw new Error(`附件不存在: ${pathInput}`)
  const stat = statSync(absPath)
  if (!stat.isFile()) throw new Error(`附件必须是文件: ${pathInput}`)
  return {
    id: randomUUID(),
    path: absPath,
    name: basename(absPath),
    size: stat.size,
    kind: inferAttachmentKind(absPath),
    mime: inferAttachmentMime(absPath),
    addedAt: new Date().toISOString(),
  }
}

async function formatAttachmentsForContext(attachments: ConversationAttachment[]): Promise<string> {
  if (attachments.length === 0) return ''
  const lines = ['## User Attachments']
  for (const attachment of attachments) {
    lines.push(`- ${attachment.name}: kind=${attachment.kind} mime=${attachment.mime} size=${attachment.size} path=${attachment.path}`)
    if (attachment.kind === 'text' || attachment.kind === 'document') {
      try {
        const extracted = await extractReadableFileText(attachment.path)
        if (extracted.source === 'officeparser') {
          lines.push(`  extractedBy=officeparser fileType=${extracted.fileType ?? 'document'}`)
        }
        const excerpt = extracted.content.length > 0
          ? truncatePromptText(extracted.content, ATTACHMENT_TEXT_MAX_CHARS)
          : '(未抽取到文本内容)'
        lines.push('', `### ${attachment.name}`, '```text', excerpt, '```')
      } catch (error) {
        lines.push(`  读取失败: ${error instanceof Error ? error.message : String(error)}`)
      }
    }
  }
  return lines.join('\n')
}

function handleAttachCommand(args: string[]): void {
  if (!session) return
  const sub = args[0]?.toLowerCase()
  if (!sub || sub === 'list') {
    if (session.pendingAttachments.length === 0) {
      info('当前没有待发送附件')
    } else {
      log(`${C.bold}待发送附件${C.reset}`)
      for (const attachment of session.pendingAttachments) {
        log(`  - ${attachment.name} ${C.dim}${attachment.kind} ${attachment.size}B ${attachment.path}${C.reset}`)
      }
    }
    log('  /attach <path>      添加文件到下一轮对话')
    log('  /attach remove <id|name|path> 删除某个待发送附件')
    log('  /attach clear       清空待发送附件')
    return
  }
  if (sub === 'clear') {
    session.pendingAttachments = []
    ok('已清空待发送附件')
    return
  }

  if (sub === 'remove' || sub === 'delete' || sub === 'rm') {
    const target = args.slice(1).join(' ').trim()
    if (!target) {
      warn('用法: /attach remove <id|name|path>')
      return
    }
    const index = session.pendingAttachments.findIndex((attachment) => {
      return attachment.id === target || attachment.name === target || attachment.path === target || basename(attachment.path) === target
    })
    if (index < 0) {
      warn(`未找到待删除附件: ${target}`)
      return
    }
    const [removed] = session.pendingAttachments.splice(index, 1)
    ok(`已删除附件: ${removed.name}`)
    return
  }

  const pathInput = args.join(' ')
  try {
    const attachment = createAttachment(pathInput)
    session.pendingAttachments.push(attachment)
    ok(`已添加附件: ${attachment.name}`)
    if (attachment.kind === 'image') {
      info('当前会把图片作为附件路径和元数据传入上下文；视觉模型直传还未接入。')
    } else if (attachment.kind === 'document') {
      info('当前会自动解析 PDF/Word/Excel/PPT 等文档文本，并把抽取结果带入下一轮上下文。')
    }
  } catch (error) {
    err(error instanceof Error ? error.message : String(error))
  }
}

function getCliWorkTreeBinding(): WorkTreeAgentBinding | null {
  return session?.coordinator.runtimeBinding?.worktree ?? null
}

function getCliPermissionNode(): WorkNode | null {
  if (!session) return null
  const authorization = getCurrentCliAuthorization()
  if (!authorization?.permissionNodeId) return null
  return session.workTreeKernel.getNode(authorization.permissionNodeId)
}

function getProjectRootWorkArea(kernel: WorkTreeServerKernel): WorkArea | null {
  const rootNode = kernel.getRootNode()
  return kernel.listAreasForNode(rootNode.id)
    .find((area) => area.metadata?.kind === 'project-root-workspace')
    ?? kernel.listAreasForNode(rootNode.id)[0]
    ?? null
}

function isFullAuthorityNode(kernel: WorkTreeServerKernel, node: WorkNode): boolean {
  const snapshot = kernel.snapshot()
  if (node.id === snapshot.rootNodeId || node.parentId === null) return true
  const allAreaIds = Object.keys(snapshot.areas)
  return node.grant.resourceIds === undefined
    && WORKTREE_CAPABILITIES.every((capability) => node.grant.capabilities.includes(capability))
    && allAreaIds.every((areaId) => node.grant.workAreaIds.includes(areaId))
}

function getWorkNodeLabel(node: WorkNode | null | undefined): string {
  if (!node) return 'unknown'
  return node.name?.trim() || node.id
}

function getCliPermissionNodeLabel(): string {
  if (!session) return '未授权'
  return getCurrentCliAuthorization()?.permissionNodeLabel ?? '未授权'
}

function isNodeSelfOrDescendantOf(targetNodeId: string, ancestorNodeId: string): boolean {
  if (!session) return false
  if (targetNodeId === ancestorNodeId) return true
  let current = session.workTreeKernel.getNode(targetNodeId)
  while (current?.parentId) {
    if (current.parentId === ancestorNodeId) return true
    current = session.workTreeKernel.getNode(current.parentId)
  }
  return false
}

function canCliPermissionNodeSelectModelForNode(targetNode: WorkNode): boolean {
  if (!session) return false
  const permissionNode = getCliPermissionNode()
  if (!permissionNode) return false
  if (isFullAuthorityNode(session.workTreeKernel, permissionNode)) {
    return isNodeSelfOrDescendantOf(targetNode.id, permissionNode.id)
  }
  if (!permissionNode.grant.capabilities.includes('select-model')) return false
  return isNodeSelfOrDescendantOf(targetNode.id, permissionNode.id)
}

function canCliAuthorizationInterveneOnNode(targetNode: WorkNode, capability: SupervisorCapability): boolean {
  const authorization = getCurrentCliAuthorization()
  if (!session || !authorization?.authorized || !authorization.permissionNodeId) return false
  if (!isNodeSelfOrDescendantOf(targetNode.id, authorization.permissionNodeId)) return false
  return isCliAuthorizationFullAuthority(authorization) || authorization.allowedInterventions.includes(capability)
}

function canCliPermissionNodeReviseGoalForNode(targetNode: WorkNode): boolean {
  return canCliAuthorizationInterveneOnNode(targetNode, 'revise-goal')
}

function canCliPermissionNodeAuthorizeAgentForNode(targetNode: WorkNode): boolean {
  return canCliAuthorizationInterveneOnNode(targetNode, 'node-authorize')
}

function canCliPermissionNodeAddWorkAreaForNode(targetNode: WorkNode): boolean {
  if (!session || !canCliPermissionNodeAuthorizeAgentForNode(targetNode)) return false
  const permissionNode = getCliPermissionNode()
  if (!permissionNode) return false
  return permissionNode.id === session.workTreeKernel.getRootNode().id
    || permissionNode.grant.capabilities.includes('intervene')
}

function canCliPermissionNodeCreateChildForNode(targetNode: WorkNode): boolean {
  const authorization = getCurrentCliAuthorization()
  if (!session || !authorization?.authorized || !authorization.permissionNodeId) return false
  return isNodeSelfOrDescendantOf(targetNode.id, authorization.permissionNodeId)
    && resolveEditableAreasForNode(targetNode).length > 0
}

function resolveEditableAreasForNode(targetNode: WorkNode): WorkArea[] {
  const permissionNode = getCliPermissionNode()
  if (!session || !permissionNode) return []
  return listReadableAreasForNode(permissionNode.id, targetNode.id)
}

function resolveEditableWorkAreaForNode(targetNode: WorkNode, requestedAreaId?: string): WorkArea | null {
  const areas = resolveEditableAreasForNode(targetNode)
  if (!requestedAreaId) return areas[0] ?? null
  return areas.find((area) => area.id === requestedAreaId) ?? null
}

function normalizeNodeEditorNameToken(value: string): string {
  return String(value || '').trim().replace(/\s+/g, '-').replace(/[^\w.-]/g, '').slice(0, 48)
}

function normalizeNodeApprovalPolicy(value: unknown): PepaNodeApprovalPolicy {
  return value === 'parent-agent' || value === 'human' ? value : 'inherit'
}

function normalizePortalLocalRole(value: unknown): PortalNodeRole {
  if (value === 'parent' || value === 'child' || value === 'parallel') return value
  return 'parallel'
}

function normalizePortalMailboxSize(value: unknown, fallback = 100): number {
  const raw = typeof value === 'number' ? value : Number.parseInt(String(value ?? ''), 10)
  if (!Number.isFinite(raw) || raw <= 0) return fallback
  return Math.min(Math.max(Math.trunc(raw), 1), 10000)
}

function normalizePortalPort(value: unknown, fallback: number | null = null): number | undefined {
  if (value === null || value === '') return undefined
  const raw = typeof value === 'number' ? value : Number.parseInt(String(value ?? ''), 10)
  if (!Number.isInteger(raw) || raw <= 0 || raw > 65535) return fallback ?? undefined
  return raw
}

function buildPortalEndpoint(portal: Pick<PortalNodeProperties, 'ip' | 'port'>): string | undefined {
  const ip = String(portal.ip ?? '').trim()
  if (!ip) return undefined
  return portal.port ? `${ip}:${portal.port}` : ip
}

function normalizeNodePortalPropertiesInput(
  input: {
    portalEnabled?: boolean
    portalIp?: string
    portalPort?: number | null
    portalHandshakeId?: string
    portalAuthorizationCode?: string
    portalMailboxSize?: number
    portalLocalRole?: PortalNodeRole
  },
  current: PepaNodePortalState | null,
): PortalNodeProperties {
  const enabled = input.portalEnabled ?? current?.enabled ?? false
  const ip = typeof input.portalIp === 'string' ? input.portalIp.trim() : current?.ip || ''
  const port = input.portalPort !== undefined ? normalizePortalPort(input.portalPort) : current?.port ?? undefined
  const handshakeId = String(input.portalHandshakeId ?? current?.handshakeId ?? '').trim() || `portal-${randomUUID()}`
  const userAuthorizationCode = String(input.portalAuthorizationCode ?? current?.userAuthorizationCode ?? '').trim() || undefined
  const mailboxSize = normalizePortalMailboxSize(input.portalMailboxSize, current?.mailboxSize ?? 100)
  const localRole = normalizePortalLocalRole(input.portalLocalRole ?? current?.localRole)
  return {
    enabled,
    ip: ip || undefined,
    port,
    endpoint: buildPortalEndpoint({ ip, port }),
    handshakeId,
    userAuthorizationCode,
    mailboxSize,
    localRole,
    linkId: current?.linkId ?? undefined,
    status: current?.status ?? undefined,
  }
}

function readStoredNodePortalProperties(node: WorkNode): PortalNodeProperties | null {
  const raw = node.metadata?.portal
  if (raw && typeof raw === 'object') {
    const value = raw as Record<string, unknown>
    return {
      enabled: value.enabled !== false,
      ip: typeof value.ip === 'string' ? value.ip : undefined,
      port: normalizePortalPort(value.port),
      endpoint: typeof value.endpoint === 'string' ? value.endpoint : undefined,
      handshakeId: typeof value.handshakeId === 'string' && value.handshakeId.trim() ? value.handshakeId : `portal-${randomUUID()}`,
      userAuthorizationCode: typeof value.userAuthorizationCode === 'string' ? value.userAuthorizationCode : undefined,
      mailboxSize: normalizePortalMailboxSize(value.mailboxSize),
      localRole: normalizePortalLocalRole(value.localRole),
      linkId: typeof value.linkId === 'string' ? value.linkId : undefined,
      status: typeof value.status === 'string' ? value.status as PortalLink['status'] : undefined,
    }
  }
  if (typeof node.metadata?.portalLinkId === 'string' || node.metadata?.kind === 'portal-node') {
    return {
      enabled: true,
      handshakeId: `portal-${randomUUID()}`,
      mailboxSize: 100,
      localRole: 'parallel',
      linkId: typeof node.metadata.portalLinkId === 'string' ? node.metadata.portalLinkId : undefined,
    }
  }
  return null
}

function resolveNodePortalState(node: WorkNode): PepaNodePortalState {
  const stored = readStoredNodePortalProperties(node)
  const link = stored?.linkId && session ? session.workTreeKernel.getPortalLink(stored.linkId) : null
  const enabled = stored?.enabled ?? false
  const endpoint = stored?.endpoint || link?.endpoint || buildPortalEndpoint({ ip: stored?.ip, port: stored?.port }) || ''
  return {
    enabled,
    ip: stored?.ip ?? parsePortalEndpointIp(endpoint),
    port: stored?.port ?? parsePortalEndpointPort(endpoint),
    endpoint,
    handshakeId: stored?.handshakeId || link?.handshakeId || '',
    handshake: link?.handshake ?? null,
    userAuthorizationCode: stored?.userAuthorizationCode || link?.userAuthorizationCode || '',
    mailboxSize: stored?.mailboxSize ?? link?.mailboxSize ?? 100,
    localRole: stored?.localRole ?? link?.localRole ?? 'parallel',
    linkId: stored?.linkId ?? link?.id ?? null,
    status: link?.status ?? stored?.status ?? null,
  }
}

function resolveNodePortalLinkForHandshake(node: WorkNode): PortalLink {
  if (!session) throw new Error('无活跃 PepaPico runtime session')
  const portal = resolveNodePortalState(node)
  if (!portal.enabled) throw new Error('当前节点尚未启用 Portal')
  if (!portal.linkId) throw new Error('当前 Portal 还没有 Link ID，请先保存 Portal 配置')
  const link = session.workTreeKernel.getPortalLink(portal.linkId)
  if (!link) throw new Error(`Portal Link 不存在: ${portal.linkId}`)
  return link
}

function parsePortalEndpointIp(endpoint: string): string {
  const trimmed = endpoint.trim()
  if (!trimmed) return ''
  const index = trimmed.lastIndexOf(':')
  return index > 0 ? trimmed.slice(0, index) : trimmed
}

function parsePortalEndpointPort(endpoint: string): number | undefined {
  const trimmed = endpoint.trim()
  const index = trimmed.lastIndexOf(':')
  if (index <= 0) return undefined
  return normalizePortalPort(trimmed.slice(index + 1))
}

function applyNodePortalState(node: WorkNode, portal: PortalNodeProperties): void {
  if (!session) return
  if (!portal.enabled) {
    session.workTreeKernel.patchNodeMetadata(node.id, {
      portal: {
        ...portal,
        enabled: false,
      },
    })
    saveCurrentSessionSnapshot()
    return
  }

  const endpoint = buildPortalEndpoint(portal)
  const existingLink = portal.linkId ? session.workTreeKernel.getPortalLink(portal.linkId) : null
  const link = existingLink
    ? session.workTreeKernel.updatePortalLink(existingLink.id, {
      endpoint,
      handshakeId: portal.handshakeId,
      userAuthorizationCode: portal.userAuthorizationCode,
      mailboxSize: portal.mailboxSize,
      localRole: portal.localRole,
      visibility: 'black-box',
      metadata: {
        ...(existingLink.metadata ?? {}),
        kind: 'node-attached-portal',
      },
    })
    : session.workTreeKernel.createPortalLink({
      localNodeId: node.id,
      endpoint,
      handshakeId: portal.handshakeId,
      userAuthorizationCode: portal.userAuthorizationCode,
      mailboxSize: portal.mailboxSize,
      localRole: portal.localRole,
      visibility: 'black-box',
      metadata: { kind: 'node-attached-portal' },
    })

  const storedPortal: PortalNodeProperties = {
    ...portal,
    endpoint,
    linkId: link.id,
    status: link.status,
  }
  session.workTreeKernel.patchNodeMetadata(node.id, {
    kind: 'portal-node',
    portalLinkId: link.id,
    portalRole: portal.localRole,
    portal: storedPortal,
  })

  const currentAgentState = resolveNodeAgentPermissionState(node)
  applyNodeAgentPermissionState(node, {
    ...currentAgentState,
    allowBash: false,
    allowFileWrite: false,
    canCreateChild: false,
  })
  saveCurrentSessionSnapshot()
}

function buildPortalAgentGuidance(portal: PortalNodeProperties): string {
  return [
    'Portal 节点职责:',
    '- 你是挂在 WorkNode 上的 Portal 代理，不负责直接修改本地文件。',
    '- 你的主要职责是总结 portal 另一端的报告、跟进远端进展、回答对齐问题，并把需要监督或授权的事项上报给本端。',
    `- 本端地位: ${portal.localRole}。parent 表示可向远端 child 下达任务并监督；child 表示响应远端 parent 的任务；parallel 表示只做平行对接与信息对齐。`,
    `- Portal mailbox 上限: ${portal.mailboxSize}。`,
  ].join('\n')
}

function readStoredNodeAgentPermissionPolicy(node: WorkNode): StoredNodeAgentPermissionPolicy | null {
  const raw = node.metadata?.agentPermissionPolicy
  if (!raw || typeof raw !== 'object') return null
  const value = raw as Record<string, unknown>
  return {
    deniedTools: Array.isArray(value.deniedTools)
      ? value.deniedTools.filter((entry): entry is string => typeof entry === 'string')
      : undefined,
    canCreateChild: typeof value.canCreateChild === 'boolean' ? value.canCreateChild : undefined,
    approvalPolicy: normalizeNodeApprovalPolicy(value.approvalPolicy),
  }
}

function resolveNodeAgentPermissionState(node: WorkNode): PepaNodeAgentPermissionState {
  const stored = readStoredNodeAgentPermissionPolicy(node)
  const agent = resolveAgentForWorkNode(node)
  const effective = agent && session
    ? session.os.manager.getEffectivePermission(agent.id, agent.role, agent.getDepth())
    : null
  const deniedTools = new Set<string>([
    ...(effective?.deniedTools ?? []),
    ...(stored?.deniedTools ?? []),
  ])
  return {
    allowBash: !deniedTools.has('bash'),
    allowFileWrite: !deniedTools.has('file_write'),
    allowWebFetch: !deniedTools.has('web_fetch'),
    canCreateChild: stored?.canCreateChild ?? effective?.canCreateChild ?? false,
    approvalPolicy: normalizeNodeApprovalPolicy(stored?.approvalPolicy),
  }
}

function buildStoredNodeAgentPermissionPolicy(state: PepaNodeAgentPermissionState): StoredNodeAgentPermissionPolicy {
  const deniedTools: string[] = []
  if (!state.allowBash) deniedTools.push('bash')
  if (!state.allowFileWrite) deniedTools.push('file_write')
  if (!state.allowWebFetch) deniedTools.push('web_fetch')
  return {
    deniedTools,
    canCreateChild: state.canCreateChild,
    approvalPolicy: state.approvalPolicy,
  }
}

function buildNodeAgentPermissionOverride(agent: Agent, state: PepaNodeAgentPermissionState): Partial<RolePermission> {
  if (!session) return {}
  const effective = session.os.manager.getEffectivePermission(agent.id, agent.role, agent.getDepth())
  const preservedDeniedTools = effective.deniedTools.filter(
    (tool) => !NODE_AGENT_PERMISSION_TOOLS.includes(tool as (typeof NODE_AGENT_PERMISSION_TOOLS)[number]),
  )
  if (!state.allowBash) preservedDeniedTools.push('bash')
  if (!state.allowFileWrite) preservedDeniedTools.push('file_write')
  if (!state.allowWebFetch) preservedDeniedTools.push('web_fetch')
  return {
    ...(session.os.manager.policy.overrides.get(agent.id) ?? {}),
    deniedTools: uniqueStringValues(preservedDeniedTools),
    canCreateChild: state.canCreateChild,
  }
}

function applyNodeAgentPermissionState(node: WorkNode, state: PepaNodeAgentPermissionState): void {
  if (!session) return
  session.workTreeKernel.patchNodeMetadata(node.id, {
    agentPermissionPolicy: buildStoredNodeAgentPermissionPolicy(state),
  })
  const agent = resolveAgentForWorkNode(node)
  if (!agent) return
  const overrides = new Map(session.os.manager.policy.overrides)
  overrides.set(agent.id, buildNodeAgentPermissionOverride(agent, state))
  session.os.manager.setPolicy({ overrides })
}

function syncStoredNodeAgentPermissionPolicies(): void {
  if (!session) return
  const overrides = new Map(session.os.manager.policy.overrides)
  let touched = false
  for (const node of Object.values(session.workTreeKernel.snapshot().nodes)) {
    const stored = readStoredNodeAgentPermissionPolicy(node)
    const agent = resolveAgentForWorkNode(node)
    if (!stored || !agent) continue
    overrides.set(agent.id, buildNodeAgentPermissionOverride(agent, resolveNodeAgentPermissionState(node)))
    touched = true
  }
  if (touched) session.os.manager.setPolicy({ overrides })
}

function buildNodeEditorModelOptions(): PepaNodeEditorModelOption[] {
  if (!session) return []
  return Object.entries(session.ws.getModels().models)
    .map(([id, definition]) => ({
      id,
      label: definition.name || id,
      provider: definition.provider,
    }))
    .sort((left, right) => left.id.localeCompare(right.id))
}

function buildNodeEditorStatus(targetNode: WorkNode, mode: 'modify' | 'create-child'): PepaNodeEditorStatus {
  if (!session) throw new Error('无活跃 PepaPico runtime session')
  const parentNode = targetNode.parentId ? session.workTreeKernel.getNode(targetNode.parentId) : null
  const editableAreas = resolveEditableAreasForNode(targetNode)
  const currentModelId = mode === 'create-child'
    ? session.ws.getModels().worker.modelId
    : getStoredNodeModelId(targetNode) ?? getAgentAssignedModelId(resolveAgentForWorkNode(targetNode) ?? session.coordinator)
  const currentModelName = currentModelId
    ? (session.ws.getModels().models[currentModelId]?.name ?? currentModelId)
    : ''
  return {
    mode,
    nodeId: targetNode.id,
    nodeName: targetNode.name,
    parentNodeId: parentNode?.id ?? null,
    parentNodeName: parentNode?.name ?? null,
    goal: mode === 'create-child' ? '' : targetNode.goal,
    modelId: currentModelId ?? null,
    modelName: currentModelName,
    availableModels: buildNodeEditorModelOptions(),
    availableWorkAreas: editableAreas.map((area) => ({ id: area.id, name: area.name, localPath: getLocalFileRoot(area) ?? undefined })),
    selectedWorkAreaIds: mode === 'create-child'
      ? (editableAreas[0] ? [editableAreas[0].id] : [])
      : targetNode.grant.workAreaIds.filter((areaId) => editableAreas.some((area) => area.id === areaId)),
    availableCapabilities: [...WORKTREE_CAPABILITIES],
    selectedCapabilities: [...targetNode.grant.capabilities],
    agentPermissions: resolveNodeAgentPermissionState(targetNode),
    portal: resolveNodePortalState(targetNode),
    canEditGoal: canCliPermissionNodeReviseGoalForNode(targetNode),
    canEditModel: canCliPermissionNodeSelectModelForNode(targetNode),
    canCreateChild: canCliPermissionNodeCreateChildForNode(targetNode),
    canAuthorizeNode: canCliPermissionNodeAuthorizeAgentForNode(targetNode),
    canAddWorkArea: canCliPermissionNodeAddWorkAreaForNode(targetNode),
  }
}

function normalizeNodeEditorCapabilities(values: Capability[] | undefined, fallback: Capability[]): Capability[] {
  if (!values) return [...fallback]
  return uniqueStringValues(values.filter((value) => WORKTREE_CAPABILITIES.includes(value)))
}

function applyNodeAuthorizationFromEditor(
  targetNode: WorkNode,
  input: {
    workAreaIds?: string[]
    capabilities?: Capability[]
    allowBash?: boolean
    allowFileWrite?: boolean
    allowWebFetch?: boolean
    canCreateChild?: boolean
    approvalPolicy?: PepaNodeApprovalPolicy
  },
): void {
  if (!session) return
  const sourceNodeId = getCliPermissionNode()?.id ?? getCliWorkTreeBinding()?.nodeId
  if (!sourceNodeId) throw new Error('当前无法解析用于更新节点授权的权限节点')
  const editableAreas = resolveEditableAreasForNode(targetNode)
  const editableAreaIds = new Set(editableAreas.map((area) => area.id))
  const nextWorkAreaIds = input.workAreaIds
    ? uniqueStringValues(input.workAreaIds.filter((areaId) => editableAreaIds.has(areaId)))
    : [...targetNode.grant.workAreaIds]
  const nextCapabilities = normalizeNodeEditorCapabilities(input.capabilities, targetNode.grant.capabilities)
  session.workTreeKernel.applyNodeDirective(sourceNodeId, targetNode.id, {
    type: 'update-grant',
    grant: {
      workAreaIds: nextWorkAreaIds,
      capabilities: nextCapabilities,
      resourceIds: targetNode.grant.resourceIds,
      delegateScopes: uniqueStringValues(nextWorkAreaIds),
    },
    reason: '桌面节点授权修改',
  })

  const currentState = resolveNodeAgentPermissionState(targetNode)
  applyNodeAgentPermissionState(targetNode, {
    allowBash: input.allowBash ?? currentState.allowBash,
    allowFileWrite: input.allowFileWrite ?? currentState.allowFileWrite,
    allowWebFetch: input.allowWebFetch ?? currentState.allowWebFetch,
    canCreateChild: input.canCreateChild ?? currentState.canCreateChild,
    approvalPolicy: input.approvalPolicy ?? currentState.approvalPolicy,
  })
  saveCurrentSessionSnapshot()
}

function addLocalWorkAreaToNodeFromEditor(targetNode: WorkNode, pathValue: string): WorkArea {
  if (!session) throw new Error('无活跃 PepaPico runtime session')
  const permissionNode = getCliPermissionNode()
  if (!permissionNode) throw new Error('当前无法解析用于增加工作区的权限节点')
  if (permissionNode.id !== session.workTreeKernel.getRootNode().id && !permissionNode.grant.capabilities.includes('intervene')) {
    throw new Error(`当前最高权限节点 ${permissionNode.id} 缺少 intervene 能力，无法授权新的工作路径`)
  }

  const absPath = resolve(pathValue)
  if (!existsSync(absPath)) throw new Error(`本地路径不存在: ${absPath}`)

  const area = findWorkAreaByLocalPath(absPath) ?? session.workTreeKernel.createWorkArea({
    name: basename(absPath) || absPath,
    ownerNodeId: permissionNode.id,
    goal: `授权工作路径 ${absPath} 给节点 ${targetNode.name}`,
    resources: [{
      type: 'local-file',
      title: basename(absPath) || absPath,
      uri: absPath,
      metadata: { scope: 'node-editor-grant', targetNodeId: targetNode.id },
    }],
    metadata: {
      kind: 'node-editor-workspace',
      grantedByNodeId: permissionNode.id,
      targetNodeId: targetNode.id,
    },
  })

  if (!targetNode.grant.workAreaIds.includes(area.id)) {
    const nextWorkAreaIds = uniqueStringValues([...targetNode.grant.workAreaIds, area.id])
    const nextDelegateScopes = targetNode.grant.delegateScopes
      ? uniqueStringValues([...targetNode.grant.delegateScopes, area.id])
      : undefined
    session.workTreeKernel.applyNodeDirective(permissionNode.id, targetNode.id, {
      type: 'update-grant',
      grant: {
        workAreaIds: nextWorkAreaIds,
        capabilities: [...targetNode.grant.capabilities],
        resourceIds: targetNode.grant.resourceIds,
        delegateScopes: nextDelegateScopes,
      },
      reason: `桌面节点授权增加工作路径 ${absPath}`,
    })
    saveCurrentSessionSnapshot()
  }

  return area
}

function getCliFocusedNode(): WorkNode | null {
  if (!session) return null
  return session.workTreeKernel.getNode(session.cliView.focusedNodeId)
}

function getCliActiveWorkArea(): WorkArea | null {
  if (!session) return null
  return session.workTreeKernel.getArea(session.cliView.activeWorkAreaId)
}

function listReadableAreasForNode(permissionNodeId: string, nodeId: string): WorkArea[] {
  if (!session) return []
  return session.workTreeKernel.listAreasForNode(nodeId)
    .filter((area) => session!.workTreeKernel.checkAccess({
      nodeId: permissionNodeId,
      workAreaId: area.id,
      capability: 'read',
    }).allowed)
}

function setCliFocusedWorkspace(nodeId: string, areaId: string): void {
  if (!session) return
  const binding = getCliWorkTreeBinding()
  if (!binding) return
  session.cliView.focusedNodeId = nodeId
  session.cliView.activeWorkAreaId = areaId
  session.coordinator.setRuntimeBinding({
    ...(session.coordinator.runtimeBinding ?? {}),
    worktree: {
      ...binding,
      defaultWorkAreaId: areaId,
    },
  })
}

function uniqueStringValues<T extends string>(values: T[]): T[] {
  return [...new Set(values)]
}

function getLocalFileRoot(area: WorkArea): string | null {
  return area.resources.find((resource) => resource.type === 'local-file' && typeof resource.uri === 'string')?.uri ?? null
}

function findWorkAreaByLocalPath(pathValue: string): WorkArea | null {
  if (!session) return null
  return Object.values(session.workTreeKernel.snapshot().areas)
    .find((area) => area.resources.some((resource) => resource.type === 'local-file' && resource.uri === pathValue))
    ?? null
}

function parseCapabilityArgs(values: string[]): Capability[] | null {
  const requested = values
    .flatMap((value) => value.split(','))
    .map((value) => value.trim().toLowerCase())
    .filter(Boolean)

  if (requested.length === 0) return []

  const invalid = requested.filter((value) => !WORKTREE_CAPABILITIES.includes(value as Capability))
  if (invalid.length > 0) {
    warn(`未知能力: ${invalid.join(', ')}`)
    info(`可选能力: ${WORKTREE_CAPABILITIES.join(', ')}`)
    return null
  }

  return uniqueStringValues(requested as Capability[])
}

function extractMessageText(content: string | Array<{ type: string; text?: string }>): string {
  if (typeof content === 'string') return content
  return content
    .filter((part) => part.type === 'text' && typeof part.text === 'string')
    .map((part) => part.text ?? '')
    .join('\n')
}

function extractFirstJsonObject(text: string): Record<string, unknown> | null {
  const trimmed = text.trim()
  const directStart = trimmed.indexOf('{')
  const directEnd = trimmed.lastIndexOf('}')
  if (directStart === -1 || directEnd === -1 || directEnd <= directStart) return null
  const raw = trimmed.slice(directStart, directEnd + 1)
  try {
    return JSON.parse(raw) as Record<string, unknown>
  } catch {
    return null
  }
}

function getFocusedNodeOrWarn(): WorkNode | null {
  const focusedNode = getCliFocusedNode()
  if (!focusedNode) {
    warn('当前没有聚焦节点')
    return null
  }
  return focusedNode
}

function resolveNodeTargetArg(targetNodeArg: string): string | null {
  if (!session) return null
  if (targetNodeArg === '.' || targetNodeArg === 'current' || targetNodeArg === 'focused' || targetNodeArg === 'here' || targetNodeArg === '当前' || targetNodeArg === '这里') {
    return getCliFocusedNode()?.id ?? session.workTreeKernel.getRootNode().id
  }
  if (targetNodeArg === '..' || targetNodeArg === 'parent') {
    const focusedNode = getCliFocusedNode()
    return focusedNode?.parentId ?? null
  }
  if (targetNodeArg === '/' || targetNodeArg === 'root') {
    return session.workTreeKernel.getRootNode().id
  }
  return targetNodeArg
}

type ParsedNodeCreateArgs =
  | {
    ok: true
    name: string
    goal: string
    agentName?: string
    modelId?: string
  }
  | {
    ok: false
    error: string
  }

function parseNodeCreateArgs(args: string[], availableModelIds: Set<string>): ParsedNodeCreateArgs {
  const usage = '用法: /node create <name> [--agent <agentName>] [--model <modelId>] <goal>'
  const name = args[0]?.trim()
  if (!name) return { ok: false, error: usage }

  let agentName: string | undefined
  let modelId: string | undefined
  let goalTokens: string[] = []

  const hasExplicitFlags = args.some((token) => token === '--agent' || token === '-a' || token === '--model' || token === '-m')
  if (!hasExplicitFlags && args.length >= 3 && availableModelIds.has(args[1])) {
    modelId = args[1]
    goalTokens = args.slice(2)
  } else {
    for (let index = 1; index < args.length; index += 1) {
      const token = args[index]
      if (token === '--agent' || token === '-a') {
        const value = args[index + 1]?.trim()
        if (!value) return { ok: false, error: `${usage}；--agent 之后缺少 agentName` }
        agentName = value
        index += 1
        continue
      }
      if (token === '--model' || token === '-m') {
        const value = args[index + 1]?.trim()
        if (!value) return { ok: false, error: `${usage}；--model 之后缺少 modelId` }
        modelId = value
        index += 1
        continue
      }
      goalTokens.push(token)
    }
  }

  const goal = goalTokens.join(' ').trim()
  if (!goal) return { ok: false, error: usage }
  return {
    ok: true,
    name,
    goal,
    agentName,
    modelId,
  }
}

function buildNodeCreateAgentName(name: string, explicitAgentName?: string): string {
  return explicitAgentName?.trim() || `${name}-agent`
}

function buildNodeCreateAreaAgentId(agentName: string): string {
  const normalized = normalizeCommandLookup(agentName).slice(0, 40)
  return normalized || 'worker'
}

async function createFocusedChildNode(args: string[]): Promise<void> {
  if (!session) {
    warn('当前不在任何项目环境中')
    return
  }

  const parentNode = getFocusedNodeOrWarn()
  const activeArea = getCliActiveWorkArea()
  const authority = resolveFocusedAuthorityAgent()
  if (!parentNode || !activeArea || !authority) {
    warn('当前没有可用于创建子节点的聚焦节点或工作区')
    return
  }

  const modelsCfg = session.ws.getModels()
  const parsed = parseNodeCreateArgs(args, new Set(Object.keys(modelsCfg.models)))
  if (!parsed.ok) {
    warn(parsed.error)
    return
  }

  const modelId = parsed.modelId ?? modelsCfg.worker.modelId
  if (!modelsCfg.models[modelId]) {
    warn(`模型不存在: ${modelId}`)
    return
  }

  try {
    const childNode = await createChildNodeUnderParent({
      parentNode,
      activeArea,
      name: parsed.name,
      goal: parsed.goal,
      agentName: parsed.agentName,
      modelId,
    })
    ok(`已创建子节点 ${childNode.name}`)
    info(`父节点: ${parentNode.name} · 工作区: ${activeArea.name}`)
    if (authority.fallback && authority.node.id !== session.workTreeKernel.getRootNode().id) {
      info(`当前聚焦节点尚无本地 authority agent；新 agent 已挂到 ${authority.agent.name} 下管理`)
    }
  } catch (error) {
    warn(`创建子节点失败: ${error instanceof Error ? error.message : String(error)}`)
  }
}

async function createChildNodeUnderParent(input: {
  parentNode: WorkNode
  activeArea: WorkArea
  grantedAreas?: WorkArea[]
  name: string
  goal: string
  agentName?: string
  modelId?: string
  portal?: PortalNodeProperties
}): Promise<WorkNode> {
  if (!session) throw new Error('当前不在任何项目环境中')
  const authority = resolveAuthorityAgentForNode(input.parentNode)
  if (!authority) throw new Error('当前没有可用于创建子节点的 authority agent')

  const modelsCfg = session.ws.getModels()
  const modelId = input.modelId ?? modelsCfg.worker.modelId
  if (!modelsCfg.models[modelId]) throw new Error(`模型不存在: ${modelId}`)

  const agentsCfg = session.ws.getAgentsConfig()
  const resolvedModel = await ensureModelProviderReady(session.ws, modelId)
  const assignedBy: ModelAssignmentSource = input.modelId ? 'manual' : 'worker'
  const childAgentName = buildNodeCreateAgentName(input.name, input.agentName)

  let runtimeBinding = authority.agent.runtimeBinding
  if (runtimeBinding) {
    runtimeBinding = {
      ...runtimeBinding,
      modelSelection: {
        modelId,
        assignedBy,
      },
      providerDeployment: runtimeBinding.providerDeployment?.providerKey === resolvedModel.definition.provider
        ? runtimeBinding.providerDeployment
        : undefined,
    }
  }

  const runtimeBindingPrompt = formatAgentRuntimeBindingForPrompt(runtimeBinding)
  const child = authority.agent.createChild({
    name: childAgentName,
    role: 'worker',
    systemPrompt: [
      agentsCfg.workerPromptTemplate
        .replace('{{name}}', childAgentName)
        .replace('{{task}}', input.goal)
        + `\n\n${buildActualCliCommandGuidance()}`,
      `项目路径: ${session.ws.projectPath}`,
      runtimeBindingPrompt,
      input.portal?.enabled ? buildPortalAgentGuidance(input.portal) : '',
    ].filter(Boolean).join('\n\n'),
    provider: resolvedModel.provider,
    model: resolvedModel.definition.name,
    tools: authority.agent.tools.filter((tool) => tool.name !== 'sub_agent'),
    watchTags: [...agentsCfg.defaultWatchTags],
    autonomous: agentsCfg.autonomousDefaults,
    driftGuard: getDriftGuardSetupForGoal(agentsCfg, input.goal),
  })
  session.os.runtime.registerAgent(child)
  session.os.manager.register(child.id, child.role, child.getDepth())
  const childGoal = session.os.manager.createGoal(child.id, input.goal, [], authority.agent.id)
  const grantedAreaIds = uniqueStringValues((input.grantedAreas?.length ? input.grantedAreas : [input.activeArea]).map((area) => area.id))

  const childNode = session.workTreeKernel.delegateNode(input.parentNode.id, {
    name: input.name,
    areaAgentId: buildNodeCreateAreaAgentId(childAgentName),
    goal: input.goal,
    grant: {
      workAreaIds: grantedAreaIds,
      capabilities: uniqueStringValues([...input.parentNode.grant.capabilities]),
      resourceIds: input.parentNode.grant.resourceIds,
      delegateScopes: grantedAreaIds,
    },
    metadata: {
      origin: 'cli-node-create',
      parentAgentId: authority.agent.id,
      parentNodeId: input.parentNode.id,
      requestedBy: createCurrentCliActorBinding().subject.id,
      goalNodeId: childGoal.id,
      agentId: child.id,
      agentName: child.name,
    },
  })

  child.setRuntimeBinding({
    ...(runtimeBinding ?? {}),
    worktree: createWorkTreeBinding(session.workTreeKernel, childNode.id, input.activeArea.id),
    modelSelection: {
      modelId,
      assignedBy,
    },
    providerDeployment: ensureNodeProviderDeploymentBinding(
      session.ws,
      session.workTreeKernel,
      childNode.id,
      resolvedModel.definition.provider,
      resolvedModel.definition.name,
    ),
  })

  if (input.portal?.enabled) {
    applyNodePortalState(childNode, input.portal)
  }

  syncSessionRuntimeIdentity()
  setCliFocusedWorkspace(childNode.id, input.activeArea.id)
  saveCurrentSessionSnapshot()
  return session.workTreeKernel.getNode(childNode.id) ?? childNode
}

function parsePortalMessageDirection(value: string | undefined): PortalMessageDirection | null {
  return value === 'downlink' || value === 'uplink' ? value : null
}

function parsePortalMessageType(value: string | undefined): PortalMessageType | null {
  const allowed: PortalMessageType[] = [
    'directive',
    'query',
    'answer',
    'report',
    'summary',
    'evidence-request',
    'access-request',
    'access-decision',
    'heartbeat',
    'sync-ack',
  ]
  return allowed.includes(value as PortalMessageType) ? value as PortalMessageType : null
}

function parsePortalMessageStatus(value: string | undefined): PortalMessageStatus | null {
  const allowed: PortalMessageStatus[] = ['queued', 'sent', 'acked', 'applied', 'rejected', 'expired']
  return allowed.includes(value as PortalMessageStatus) ? value as PortalMessageStatus : null
}

function printPortalLink(link: PortalLink, messages: PortalMessage[] = []): void {
  const handshake = link.handshake
  const counters = messages
    .filter((message) => message.linkId === link.id)
    .reduce<Record<string, number>>((acc, message) => {
      const key = `${message.direction}:${message.status}`
      acc[key] = (acc[key] ?? 0) + 1
      return acc
    }, {})
  const messageLabel = Object.entries(counters).map(([key, count]) => `${key}=${count}`).join(' ') || 'messages=0'
  log(`  - ${C.bold}${link.id}${C.reset} node=${link.localNodeId} status=${link.status} visibility=${link.visibility}`)
  if (link.endpoint || link.remoteNodeId || link.remoteTreeId) {
    log(`      remote=${link.remoteNodeId ?? '(node?)'} tree=${link.remoteTreeId ?? '(tree?)'} endpoint=${link.endpoint ?? '(none)'}`)
  }
  log(`      handshake=${handshake?.status ?? 'none'}${handshake?.expiresAt ? ` expires=${handshake.expiresAt}` : ''} ${C.dim}${messageLabel}${C.reset}`)
}

function printPortalMessages(messages: PortalMessage[]): void {
  if (messages.length === 0) {
    info('Portal mailbox 为空')
    return
  }
  for (const message of messages) {
    log(`  - ${C.bold}${message.id}${C.reset} link=${message.linkId} ${message.direction}/${message.type}/${message.status}`)
    if (message.subject) log(`      subject: ${message.subject}`)
    log(`      ${message.body.slice(0, 160)}`)
  }
}

async function handlePortalCommand(args: string[]): Promise<void> {
  if (!session) {
    warn('当前不在任何项目环境中')
    return
  }

  const sub = (args[0] ?? 'list').toLowerCase()
  const kernel = session.workTreeKernel

  if (sub === 'list' || sub === 'status') {
    const links = kernel.listPortalLinks()
    const messages = kernel.listPortalMessages()
    log(`${C.bold}Portal Links${C.reset}`)
    divider()
    if (links.length === 0) {
      info('当前没有 Portal Link')
      return
    }
    for (const link of links) printPortalLink(link, messages)
    return
  }

  if (sub === 'create') {
    const parentArg = args[1]
    const name = args[2]
    const goal = args.slice(3).join(' ').trim()
    if (!parentArg || !name || !goal) {
      warn('用法: /portal create <parentNodeId> <name> <goal>')
      return
    }
    const parentNodeId = resolveNodeTargetArg(parentArg)
    if (!parentNodeId || !kernel.getNode(parentNodeId)) {
      warn(`无法解析父节点: ${parentArg}`)
      return
    }

    try {
      const { node, link } = kernel.createPortalNode({
        parentNodeId,
        name,
        goal,
        visibility: 'black-box',
      })
      ok(`已创建 Portal Node ${node.name} (${node.id})`)
      info(`Portal Link: ${link.id}，状态 ${link.status}`)
    } catch (error) {
      warn(`创建 Portal Node 失败: ${error instanceof Error ? error.message : String(error)}`)
    }
    return
  }

  if (sub === 'link') {
    const nodeArg = args[1]
    if (!nodeArg) {
      warn('用法: /portal link <nodeId> [endpoint] [remoteNodeId]')
      return
    }
    const nodeId = resolveNodeTargetArg(nodeArg)
    if (!nodeId || !kernel.getNode(nodeId)) {
      warn(`无法解析节点: ${nodeArg}`)
      return
    }
    const link = kernel.createPortalLink({
      localNodeId: nodeId,
      endpoint: args[2],
      remoteNodeId: args[3],
      visibility: 'black-box',
    })
    ok(`已建立 Portal Link ${link.id}`)
    return
  }

  if (sub === 'handshake') {
    const action = (args[1] ?? '').toLowerCase()
    const linkId = args[2]
    if (!action || !linkId) {
      warn('用法: /portal handshake <start|response|verify> <linkId> ...')
      return
    }

    if (action === 'start') {
      const minutes = args[3] ? Number.parseInt(args[3], 10) : 10
      if (!Number.isInteger(minutes) || minutes <= 0 || minutes > 24 * 60) {
        warn('握手有效期必须是 1-1440 分钟')
        return
      }
      try {
        const handshake = kernel.startPortalHandshake(linkId, { ttlMs: minutes * 60 * 1000 })
        ok(`已启动 Portal 握手 ${handshake.id}`)
        log(`  Link: ${linkId}`)
        log(`  Challenge: ${handshake.challenge}`)
        log(`  Expires: ${handshake.expiresAt}`)
        info('把 linkId 和 challenge 发给对端；对端执行 /portal handshake response <linkId> <challenge> 生成 response。')
      } catch (error) {
        warn(error instanceof Error ? error.message : String(error))
      }
      return
    }

    if (action === 'response') {
      const challenge = args[3]
      if (!challenge) {
        warn('用法: /portal handshake response <linkId> <challenge>')
        return
      }
      const sharedSecret = await askHidden('Portal 共享口令: ')
      const response = createPortalHandshakeResponse(linkId, challenge, sharedSecret)
      ok('已生成 Portal 握手 response')
      log(`  Response: ${response}`)
      return
    }

    if (action === 'verify') {
      const response = args[3]
      if (!response) {
        warn('用法: /portal handshake verify <linkId> <response>')
        return
      }
      const sharedSecret = await askHidden('Portal 共享口令: ')
      try {
        const handshake = kernel.verifyPortalHandshake(linkId, { response, sharedSecret })
        if (handshake.status === 'verified') ok(`Portal Link ${linkId} 已激活`)
        else warn(`Portal 握手未通过: ${handshake.status}${handshake.rejectedReason ? ` (${handshake.rejectedReason})` : ''}`)
      } catch (error) {
        warn(error instanceof Error ? error.message : String(error))
      }
      return
    }
  }

  if (sub === 'send') {
    const linkId = args[1]
    const direction = parsePortalMessageDirection(args[2])
    const type = parsePortalMessageType(args[3])
    const body = args.slice(4).join(' ').trim()
    if (!linkId || !direction || !type || !body) {
      warn('用法: /portal send <linkId> <downlink|uplink> <type> <body>')
      return
    }
    try {
      const message = kernel.queuePortalMessage({ linkId, direction, type, body })
      ok(`已写入 Portal ${direction} 消息 ${message.id}`)
    } catch (error) {
      warn(error instanceof Error ? error.message : String(error))
    }
    return
  }

  if (sub === 'messages' || sub === 'mail') {
    const linkId = args[1]
    const direction = parsePortalMessageDirection(args[2]) ?? undefined
    const messages = kernel.listPortalMessages({ linkId, direction })
    printPortalMessages(messages)
    return
  }

  if (sub === 'mark') {
    const messageId = args[1]
    const status = parsePortalMessageStatus(args[2])
    if (!messageId || !status) {
      warn('用法: /portal mark <messageId> <queued|sent|acked|applied|rejected|expired>')
      return
    }
    try {
      const message = kernel.markPortalMessage(messageId, status)
      ok(`Portal 消息 ${message.id} 已标记为 ${message.status}`)
    } catch (error) {
      warn(error instanceof Error ? error.message : String(error))
    }
    return
  }

  log('  /portal list')
  log('  /portal create <parentNodeId> <name> <goal>')
  log('  /portal link <nodeId> [endpoint] [remoteNodeId]')
  log('  /portal handshake start <linkId> [minutes]')
  log('  /portal handshake response <linkId> <challenge>')
  log('  /portal handshake verify <linkId> <response>')
  log('  /portal send <linkId> <downlink|uplink> <type> <body>')
  log('  /portal messages [linkId] [downlink|uplink]')
  log('  /portal mark <messageId> <status>')
}

function applyNodeGoalRevision(targetNode: WorkNode, newGoal: string, reason: string): boolean {
  if (!session) return false
  const binding = getCliWorkTreeBinding()
  if (!binding) return false

  try {
    session.workTreeKernel.applyNodeDirective(binding.nodeId, targetNode.id, {
      type: 'revise-goal',
      goal: newGoal,
      reason,
    })
  } catch (error) {
    warn(`节点目标修改失败: ${error instanceof Error ? error.message : String(error)}`)
    return false
  }

  const goalNode = resolveGoalNodeForWorkNode(targetNode)
  if (goalNode) {
    const revision = session.os.manager.forceReviseGoal(goalNode.agentId, newGoal, {
      reason,
      source: 'human',
    })
    if (revision.affectedAncestors.length > 0) {
      info(`已向上标记 ${revision.affectedAncestors.length} 个祖先目标`)
    }
  } else {
    warn('当前节点未找到对应 goal tree 节点，本次只更新了 worktree 目标')
  }

  saveCurrentSessionSnapshot()
  return true
}

async function requestAiGoalRevision(targetNode: WorkNode, draftGoal: string, instruction: string): Promise<{ goal: string; rationale: string } | null> {
  if (!session) return null
  const provider = session.coordinator.provider
  const model = session.coordinator.model
  if (!provider || !model) {
    warn('当前协调者尚未绑定可用模型，无法进入 AI 目标修订')
    return null
  }

  const response = await provider.chat({
    model,
    temperature: 0.2,
    max_tokens: 500,
    messages: [
      {
        role: 'system',
        content: [
          '你是 PepaPico 的节点目标修订助手。',
          '你只做一件事：根据当前节点目标和用户指示，提出一版更清晰、更可执行的新目标。',
          '严格只输出 JSON，对象结构为 {"goal":"...","rationale":"..."}。',
          'goal 必须是一句中文目标，不能输出 markdown、代码块或额外说明。',
        ].join('\n'),
      },
      {
        role: 'user',
        content: [
          `节点名称: ${targetNode.name}`,
          `当前节点目标: ${targetNode.goal}`,
          `当前候选目标: ${draftGoal}`,
          `用户修订指示: ${instruction}`,
        ].join('\n'),
      },
    ],
  })

  const message = response.choices[0]?.message
  if (!message) return null
  const parsed = extractFirstJsonObject(extractMessageText(message.content as string | Array<{ type: string; text?: string }>))
  if (!parsed) return null

  const goal = typeof parsed.goal === 'string' ? parsed.goal.trim() : ''
  const rationale = typeof parsed.rationale === 'string' ? parsed.rationale.trim() : ''
  if (!goal) return null
  return { goal, rationale }
}

async function runNodeGoalAiSession(): Promise<void> {
  if (!session) return
  const targetNode = getFocusedNodeOrWarn()
  if (!targetNode) return

  let draftGoal = targetNode.goal
  log(`${C.bold}节点目标 AI 修订${C.reset}`)
  divider()
  log(`  节点: ${targetNode.name} (${targetNode.id})`)
  log(`  当前目标: ${targetNode.goal}`)
  log(`  ${C.dim}输入修订指示；/done 应用当前候选目标，/abort 退出不保存。${C.reset}`)

  while (true) {
    const instruction = await ask('节点修订指示: ')
    const normalized = instruction.trim().toLowerCase()
    if (!instruction) continue
    if (normalized === '/abort' || normalized === 'abort' || normalized === '/exit') {
      info('已退出节点目标 AI 修订，不保存变更')
      return
    }
    if (normalized === '/done' || normalized === 'done') {
      if (applyNodeGoalRevision(targetNode, draftGoal, 'CLI AI 交互式目标修订')) {
        ok(`已应用节点新目标: ${draftGoal}`)
      }
      return
    }

    try {
      const proposal = await requestAiGoalRevision(targetNode, draftGoal, instruction)
      if (!proposal) {
        warn('AI 未返回可解析的新目标，请换一种表述再试')
        continue
      }
      draftGoal = proposal.goal
      divider()
      log(`  ${C.green}候选目标${C.reset}: ${proposal.goal}`)
      if (proposal.rationale) log(`  ${C.dim}理由: ${proposal.rationale}${C.reset}`)
      log(`  ${C.dim}继续输入修订意见，或输入 /done 应用${C.reset}`)
    } catch (error) {
      warn(`目标修订失败: ${error instanceof Error ? error.message : String(error)}`)
      return
    }
  }
}

function grantNodeWorkspace(nodeId: string, pathArg: string, capabilityArgs: string[]): void {
  if (!session) return
  const binding = getCliWorkTreeBinding()
  if (!binding) return

  const permissionNode = getCliPermissionNode()
  if (!permissionNode) {
    warn('当前无法解析最高权限节点')
    return
  }

  if (permissionNode.id !== session.workTreeKernel.getRootNode().id && !permissionNode.grant.capabilities.includes('intervene')) {
    warn(`当前最高权限节点 ${permissionNode.id} 缺少 intervene 能力，无法授权新的工作路径`)
    return
  }

  const targetNode = session.workTreeKernel.getNode(nodeId)
  if (!targetNode) {
    warn(`目标节点不存在: ${nodeId}`)
    return
  }

  const requestedCapabilities = parseCapabilityArgs(capabilityArgs)
  if (requestedCapabilities === null) return

  const absPath = resolve(pathArg)
  if (!existsSync(absPath)) {
    warn(`本地路径不存在: ${absPath}`)
    return
  }

  const existingArea = findWorkAreaByLocalPath(absPath)
  const area = existingArea ?? session.workTreeKernel.createWorkArea({
    name: basename(absPath) || absPath,
    ownerNodeId: permissionNode.id,
    goal: `授权工作路径 ${absPath} 给节点 ${targetNode.name}`,
    resources: [{
      type: 'local-file',
      title: basename(absPath) || absPath,
      uri: absPath,
      metadata: { scope: 'node-grant', targetNodeId: targetNode.id },
    }],
    metadata: {
      kind: 'delegated-node-workspace',
      grantedByNodeId: permissionNode.id,
      targetNodeId: targetNode.id,
    },
  })

  const nextWorkAreaIds = uniqueStringValues([...targetNode.grant.workAreaIds, area.id])
  const nextCapabilities = requestedCapabilities.length > 0
    ? uniqueStringValues([...targetNode.grant.capabilities, ...requestedCapabilities])
    : targetNode.grant.capabilities
  const nextDelegateScopes = targetNode.grant.delegateScopes
    ? uniqueStringValues([...targetNode.grant.delegateScopes, area.id])
    : undefined

  try {
    session.workTreeKernel.applyNodeDirective(binding.nodeId, targetNode.id, {
      type: 'update-grant',
      grant: {
        workAreaIds: nextWorkAreaIds,
        capabilities: nextCapabilities,
        delegateScopes: nextDelegateScopes,
      },
      reason: `CLI 授权工作路径 ${absPath}`,
    })
  } catch (error) {
    warn(`授权失败: ${error instanceof Error ? error.message : String(error)}`)
    return
  }

  if (session.cliView.focusedNodeId === targetNode.id) {
    setCliFocusedWorkspace(targetNode.id, area.id)
  }

  saveCurrentSessionSnapshot()
  ok(`已为节点 ${targetNode.name} 授权工作路径: ${absPath}`)
  info(`有效能力: ${nextCapabilities.join(', ')}`)
}

function formatPromptWorkspacePath(ws: PepacooWorkspace): string {
  const activeArea = getCliActiveWorkArea()
  const focusedNode = getCliFocusedNode()
  if (session && activeArea && focusedNode) {
    const isProjectRootArea = activeArea.metadata?.kind === 'project-root-workspace'
    const rootNodeId = session.workTreeKernel.getRootNode().id
    if (!isProjectRootArea || focusedNode.id !== rootNodeId) {
      const localRoot = activeArea.resources.find((resource) => resource.type === 'local-file' && typeof resource.uri === 'string')
      if (localRoot?.uri) {
        const rel = relative(localRoot.uri, process.cwd())
        const normalizedRel = rel.replace(/[\\/]+/g, '/').replace(/^\.\/?/, '')
        if (rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))) {
          return normalizedRel
            ? `${getWorkNodeLabel(focusedNode)}/${activeArea.name}/${normalizedRel}`
            : `${getWorkNodeLabel(focusedNode)}/${activeArea.name}`
        }
      }
      return `${getWorkNodeLabel(focusedNode)}/${activeArea.name}`
    }
  }

  const projectName = basename(ws.projectPath) || ws.getMeta().projectName
  const current = process.cwd()
  const rel = relative(ws.projectPath, current)
  const isInsideProject = rel === '' || (!rel.startsWith('..') && !isAbsolute(rel))
  if (!isInsideProject) return projectName

  const normalizedRel = rel.replace(/[\\/]+/g, '/').replace(/^\.\/?/, '')
  return normalizedRel ? `${projectName}/${normalizedRel}` : projectName
}

function formatReplPrompt(ws: PepacooWorkspace): string {
  const account = getPromptAccountLabel()
  const projectName = basename(ws.projectPath) || ws.getMeta().projectName
  const permissionNodeLabel = getCliPermissionNodeLabel()
  const workspacePath = formatPromptWorkspacePath(ws)
  const mode = session?.chatMode ?? 'agent'
  return `${C.hotpink}${account}${C.reset} ${C.bold}(${projectName})${C.reset}${C.cyan}[${permissionNodeLabel}]${C.reset}${C.yellow}{${mode}}${C.reset} ${C.dim}${workspacePath}${C.reset} ${C.dim}>${C.reset} `
}

function printLauncherHeader(): void {
  log(`\n${C.bold}${C.hotpink}PepaPico 项目启动页${C.reset}`)
  divider()
  log(`  ${C.dim}本地项目:${C.reset} 读取或创建本机项目 WorkTree，并以 root 节点进入`)
  log(`  ${C.dim}协作项目:${C.reset} 进入他人项目时先落到 visitor 节点，再由对方 root server 分流`)
  log(`  ${C.dim}Demo:${C.reset} 当前演示默认只承诺 127.0.0.1 / 本机环境`)
}

function printCurrentWorldSummary(): void {
  if (!session) {
    info('当前不在任何项目环境中')
    return
  }

  const rootNode = session.workTreeKernel.getRootNode()
  const permissionNode = getCliPermissionNode()
  const focusedNode = getCliFocusedNode()
  const activeArea = getCliActiveWorkArea()
  log(`${C.bold}当前项目环境${C.reset}`)
  divider()
  log(`  模式: ${session.environment.mode}`)
  log(`  名称: ${session.environment.label}`)
  log(`  入口: ${session.environment.entry}`)
  log(`  最高权限节点: ${getCliPermissionNodeLabel()} / ${permissionNode?.id ?? rootNode.id}`)
  log(`  当前聚焦节点: ${getWorkNodeLabel(focusedNode)} / ${focusedNode?.id ?? rootNode.id}`)
  log(`  当前工作区: ${activeArea?.name ?? '(未选择)'} / ${activeArea?.id ?? '(none)'}`)
  log(`  WorkTree Root: ${session.workTreeRootDir}`)
  log(`  项目路径: ${session.ws.projectPath}`)
}

function printNodeWorkspaceSummary(): void {
  if (!session) {
    info('当前不在任何项目环境中')
    return
  }

  const permissionNode = getCliPermissionNode()
  const focusedNode = getCliFocusedNode()
  const activeArea = getCliActiveWorkArea()
  const kernel = session.workTreeKernel
  const rootNode = kernel.getRootNode()
  const permissionNodeId = permissionNode?.id ?? rootNode.id

  log(`${C.bold}当前 CLI 节点 / 工作区${C.reset}`)
  divider()
  log(`  最高权限节点: ${getCliPermissionNodeLabel()} / ${permissionNodeId}`)
  log(`  当前聚焦节点: ${getWorkNodeLabel(focusedNode)} / ${focusedNode?.id ?? rootNode.id}`)
  log(`  当前工作区: ${activeArea?.name ?? '(未选择)'} / ${activeArea?.id ?? '(none)'}`)
  divider()

  const printBranch = (nodeId: string, depth: number): void => {
    const node = kernel.getNode(nodeId)
    if (!node) return
    const indent = '  '.repeat(depth)
    const markers = [
      node.id === permissionNodeId ? `${C.cyan}perm${C.reset}` : '',
      node.id === session!.cliView.focusedNodeId ? `${C.green}focus${C.reset}` : '',
    ].filter(Boolean).join(', ')
    const suffix = markers ? ` ${C.dim}[${markers}]${C.reset}` : ''
    log(`${indent}- ${node.name} ${C.dim}(${node.id})${C.reset}${suffix}`)

    const areas = listReadableAreasForNode(permissionNodeId, node.id)
    for (const area of areas) {
      const areaMarker = area.id === session!.cliView.activeWorkAreaId ? ` ${C.green}<current>${C.reset}` : ''
      log(`${indent}    • ${area.name} ${C.dim}(${area.id})${C.reset}${areaMarker}`)
    }

    for (const child of kernel.listChildren(node.id)) {
      printBranch(child.id, depth + 1)
    }
  }

  printBranch(rootNode.id, 0)
  divider()
  log(`  ${C.dim}/node list${C.reset} 查看当前 CLI 的权限节点、聚焦节点与可操作工作区`)
  log(`  ${C.dim}/node enter <nodeId> [areaId]${C.reset} 切换当前 CLI 的操作工作区`)
  log(`  ${C.dim}/node enter ..${C.reset} 回到最近父节点`)
  log(`  ${C.dim}/node enter /${C.reset} 回到 root 工作区`)
  log(`  ${C.dim}/node create <name> [--agent <agentName>] [--model <modelId>] <goal>${C.reset} 创建子节点并绑定独立 agent`)
  log(`  ${C.dim}/node model <modelId>${C.reset} 修改当前聚焦节点 authority agent 的模型`)
  log(`  ${C.dim}/node freeze [reason]${C.reset} 冻结当前聚焦节点`)
  log(`  ${C.dim}/node resume [reason]${C.reset} 恢复当前聚焦节点`)
  log(`  ${C.dim}/node grant <nodeId> <path> [capability...]${C.reset} 授权新的本地工作路径与能力`)
  log(`  ${C.dim}/node goal ai${C.reset} 进入当前聚焦节点的 AI 目标修订会话`)
  log(`  ${C.dim}/node goal force <newGoal>${C.reset} 直接强制修改当前聚焦节点目标`)
}

function parseOptionalNodeTargetArgs(args: string[]): { node: WorkNode | null; rest: string[] } {
  if (!session) return { node: null, rest: args }
  const first = args[0]
  if (first) {
    const resolvedNodeId = resolveNodeTargetArg(first)
    const resolvedNode = resolvedNodeId ? session.workTreeKernel.getNode(resolvedNodeId) : null
    if (resolvedNode) return { node: resolvedNode, rest: args.slice(1) }
  }
  return { node: getFocusedNodeOrWarn(), rest: args }
}

async function applyNodeModelChange(targetNode: WorkNode, modelId: string): Promise<void> {
  if (!session) return
  if (!canCliPermissionNodeSelectModelForNode(targetNode)) {
    warn(`当前用户没有修改节点 ${targetNode.name} 模型的权限`)
    return
  }
  const modelsCfg = session.ws.getModels()
  if (!modelsCfg.models[modelId]) {
    warn(`模型不存在: ${modelId}`)
    info(`可用模型: ${Object.keys(modelsCfg.models).join(', ')}`)
    return
  }

  const resolvedModel = await ensureModelProviderReady(session.ws, modelId)
  session.workTreeKernel.patchNodeMetadata(targetNode.id, {
    agentModelId: modelId,
    agentModelName: resolvedModel.definition.name,
    agentProvider: resolvedModel.definition.provider,
  })
  ensureNodeProviderDeploymentBinding(
    session.ws,
    session.workTreeKernel,
    targetNode.id,
    resolvedModel.definition.provider,
    resolvedModel.definition.name,
  )

  const agent = resolveAgentForWorkNode(targetNode)
  if (agent) {
    applyAgentModelRuntimeBinding(agent, session.ws, session.workTreeKernel, modelId, 'manual')
    if (agent.role === 'coordinator') attachSubAgentTool(agent, session.ws, session.os)
    ok(`节点 ${targetNode.name} 的 authority agent 已切换到模型 ${modelId}`)
  } else {
    info(`节点 ${targetNode.name} 当前没有常驻本地 authority agent；已保存模型 ${modelId}，后续节点 agent 启动时沿用该配置`)
  }
  syncSessionRuntimeIdentity()
  saveCurrentSessionSnapshot()
}

function applyNodeLifecycleDirective(targetNode: WorkNode, type: 'pause' | 'resume', reason: string): void {
  if (!session) return
  const sourceNodeId = getCliWorkTreeBinding()?.nodeId ?? session.workTreeKernel.getRootNode().id
  try {
    const updated = session.workTreeKernel.applyNodeDirective(sourceNodeId, targetNode.id, {
      type,
      reason: reason || (type === 'pause' ? 'CLI 冻结节点' : 'CLI 恢复节点'),
    })
    syncSessionRuntimeIdentity()
    saveCurrentSessionSnapshot()
    ok(`${type === 'pause' ? '已冻结' : '已恢复'}节点 ${updated.name}`)
  } catch (error) {
    warn(`节点状态修改失败: ${error instanceof Error ? error.message : String(error)}`)
  }
}

async function handleNodeCommand(args: string[]): Promise<void> {
  if (!session) {
    warn('当前不在任何项目环境中')
    return
  }

  const sub = (args[0] ?? 'list').toLowerCase()
  const binding = getCliWorkTreeBinding()
  if (!binding) {
    warn('当前会话未绑定 WorkTree')
    return
  }

  if (sub === 'list' || sub === 'status') {
    printNodeWorkspaceSummary()
    return
  }

  if (sub === 'enter') {
    const targetNodeArg = args[1]
    const requestedAreaId = args[2]
    if (!targetNodeArg) {
      warn('用法: /node enter <nodeId> [areaId]')
      return
    }

    const targetNodeId = resolveNodeTargetArg(targetNodeArg)
    if (!targetNodeId) {
      if (targetNodeArg === '..' || targetNodeArg === 'parent') {
        warn('当前已经在 root 节点，没有更近的父节点')
      } else {
        warn(`无法解析目标节点: ${targetNodeArg}`)
      }
      return
    }

    const targetNode = session.workTreeKernel.getNode(targetNodeId)
    if (!targetNode) {
      warn(`目标节点不存在: ${targetNodeId}`)
      return
    }

    const readableAreas = listReadableAreasForNode(binding.nodeId, targetNode.id)
    if (readableAreas.length === 0) {
      warn(`当前权限节点无法直接操作 ${targetNode.id} 的任何工作区`)
      return
    }

    let targetArea = requestedAreaId
      ? readableAreas.find((area) => area.id === requestedAreaId)
      : undefined

    if (!targetArea && requestedAreaId) {
      warn(`节点 ${targetNode.id} 下不存在可读工作区: ${requestedAreaId}`)
      return
    }

    if (!targetArea) {
      if (readableAreas.length === 1) {
        targetArea = readableAreas[0]
      } else {
        warn(`节点 ${targetNode.id} 有多个可读工作区，请显式指定 areaId:`)
        for (const area of readableAreas) {
          log(`  - ${area.name} (${area.id})`)
        }
        return
      }
    }

    setCliFocusedWorkspace(targetNode.id, targetArea.id)
    ok(`当前 CLI 已切换到节点 ${targetNode.name} 的工作区 ${targetArea.name}`)
    info(`最高权限节点保持为: ${getCliPermissionNodeLabel()}`)
    return
  }

  if (sub === 'create') {
    await createFocusedChildNode(args.slice(1))
    return
  }

  if (sub === 'model') {
    const parsedTarget = args[2]
      ? parseOptionalNodeTargetArgs(args.slice(1))
      : { node: getFocusedNodeOrWarn(), rest: args.slice(1) }
    const targetNode = parsedTarget.node
    const modelId = parsedTarget.rest[0]
    if (!targetNode || !modelId) {
      warn('用法: /node model [nodeId|.|/|..] <modelId>')
      return
    }
    await applyNodeModelChange(targetNode, modelId)
    return
  }

  if (sub === 'freeze' || sub === 'pause') {
    const parsedTarget = parseOptionalNodeTargetArgs(args.slice(1))
    if (!parsedTarget.node) return
    applyNodeLifecycleDirective(parsedTarget.node, 'pause', parsedTarget.rest.join(' ').trim())
    return
  }

  if (sub === 'resume' || sub === 'unfreeze') {
    const parsedTarget = parseOptionalNodeTargetArgs(args.slice(1))
    if (!parsedTarget.node) return
    applyNodeLifecycleDirective(parsedTarget.node, 'resume', parsedTarget.rest.join(' ').trim())
    return
  }

  if (sub === 'grant') {
    const targetNodeId = args[1]
    const pathArg = args[2]
    if (!targetNodeId || !pathArg) {
      warn('用法: /node grant <nodeId> <path> [capability...]')
      info(`可选能力: ${WORKTREE_CAPABILITIES.join(', ')}`)
      return
    }
    const resolvedTargetNodeId = resolveNodeTargetArg(targetNodeId)
    if (!resolvedTargetNodeId) {
      warn(`无法解析目标节点: ${targetNodeId}`)
      return
    }
    grantNodeWorkspace(resolvedTargetNodeId, pathArg, args.slice(3))
    return
  }

  if (sub === 'goal') {
    const mode = (args[1] ?? '').toLowerCase()
    if (mode === 'ai') {
      await runNodeGoalAiSession()
      return
    }
    if (mode === 'force') {
      const parsedTarget = parseOptionalNodeTargetArgs(args.slice(2))
      const targetNode = parsedTarget.node
      const nextGoal = parsedTarget.rest.join(' ').trim()
      if (!targetNode || !nextGoal) {
        warn('用法: /node goal force [nodeId|.|/|..] <newGoal>')
        return
      }
      if (applyNodeGoalRevision(targetNode, nextGoal, 'CLI 强制修改节点目标')) {
        ok(`已强制修改节点目标: ${nextGoal}`)
      }
      return
    }

    log('  /node goal ai           进入当前聚焦节点的 AI 目标修订会话')
    log('  /node goal force [nodeId|.|/|..] <newGoal>   直接强制修改节点目标')
    return
  }

  log('  /node list              查看当前 CLI 的权限节点、聚焦节点与可操作工作区')
  log('  /node enter <nodeId> [areaId]   切换当前 CLI 的操作工作区（权限节点不变）')
  log('  /node enter ..          回到最近父节点')
  log('  /node enter /           回到 root 工作区')
  log('  /node create <name> [--agent <agentName>] [--model <modelId>] <goal>   创建子节点并绑定独立 agent')
  log('  /node model [nodeId|.|/|..] <modelId>   修改节点 authority agent 的模型')
  log('  /node freeze [nodeId|.|/|..] [reason]   冻结节点')
  log('  /node resume [nodeId|.|/|..] [reason]   恢复节点')
  log('  /node grant <nodeId> <path> [capability...]   授权新的本地工作路径与能力')
  log('  /node goal ai           进入当前聚焦节点的 AI 目标修订会话')
  log('  /node goal force [nodeId|.|/|..] <newGoal>   直接强制修改节点目标')
}

function saveCurrentSessionSnapshot(): void {
  if (!session) return
  session.ws.updateMeta({ lastActiveAt: new Date().toISOString() })
  session.ws.saveGoalTreeSnapshot(serializeGoalTree(session.coordinator, session.os))
  saveCoordinatorConversationMemory(session.ws, session.coordinator)
}

async function openLocalProjectEnvironment(projectPath: string): Promise<void> {
  const absProjectPath = resolve(projectPath)
  if (!existsSync(absProjectPath)) {
    const shouldCreate = await confirm(`项目路径不存在，是否创建项目目录: ${absProjectPath}？`)
    if (!shouldCreate) return
    mkdirSync(absProjectPath, { recursive: true })
  }

  const ws = new PepacooWorkspace(absProjectPath)
  if (ws.isInitialized()) {
    await resumeProject(absProjectPath)
  } else {
    await fullStart(absProjectPath)
  }
}

function getRecentLocalProjects(): Array<{ path: string; name: string; lastOpened: string }> {
  try {
    return readGlobalConfig().recentProjects
      .filter((project) => existsSync(project.path))
      .slice(0, 9)
  } catch {
    return []
  }
}

async function chooseRecentLocalProject(): Promise<string | null> {
  const recent = getRecentLocalProjects()
  if (recent.length === 0) {
    info('暂无最近打开的本地项目')
    return null
  }

  log(`${C.bold}最近本地项目${C.reset}`)
  for (let i = 0; i < recent.length; i++) {
    const item = recent[i]
    log(`  ${i + 1}. ${C.bold}${item.name}${C.reset} ${C.dim}${item.path}${C.reset}`)
  }
  const choice = await ask('选择项目 [编号/路径, 回车取消]: ')
  if (!choice) return null
  const index = Number.parseInt(choice, 10)
  if (Number.isInteger(index) && index >= 1 && index <= recent.length) return recent[index - 1].path
  return choice
}

function isLocalDemoCollaborationTarget(value: string): boolean {
  const normalized = value.toLowerCase()
  return normalized.includes('127.0.0.1') || normalized.includes('localhost') || normalized.includes('[::1]')
}

interface DecodedLanInviteCapsule {
  v: number
  kind: string
  inviteId: string
  token: string
  endpoint?: string
  fingerprint?: string
  expiresAt?: string
}

function stripJoinTargetQuotes(value: string): string {
  const trimmed = value.trim()
  if (trimmed.length >= 2) {
    const first = trimmed[0]
    const last = trimmed[trimmed.length - 1]
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) return trimmed.slice(1, -1).trim()
  }
  return trimmed
}

function decodeLanInviteCapsule(target: string): DecodedLanInviteCapsule | null {
  const normalized = stripJoinTargetQuotes(target)
  if (!normalized.startsWith('pico-lan:')) return null
  try {
    const raw = Buffer.from(normalized.slice('pico-lan:'.length), 'base64url').toString('utf-8')
    const parsed = JSON.parse(raw) as Partial<DecodedLanInviteCapsule>
    if (parsed.v !== 1 || parsed.kind !== 'pepapico-lan-invite') return null
    if (typeof parsed.inviteId !== 'string' || typeof parsed.token !== 'string') return null
    return {
      v: parsed.v,
      kind: parsed.kind,
      inviteId: parsed.inviteId,
      token: parsed.token,
      endpoint: typeof parsed.endpoint === 'string' ? parsed.endpoint : undefined,
      fingerprint: typeof parsed.fingerprint === 'string' ? parsed.fingerprint : undefined,
      expiresAt: typeof parsed.expiresAt === 'string' ? parsed.expiresAt : undefined,
    }
  } catch {
    return null
  }
}

function isInviteExpired(expiresAt?: string): boolean {
  if (!expiresAt) return false
  const timestamp = Date.parse(expiresAt)
  return Number.isFinite(timestamp) && timestamp <= Date.now()
}

function acceptLocalDemoInvite(target: string): boolean {
  if (!session) return false
  const capsule = decodeLanInviteCapsule(target)
  if (!capsule) return false
  const currentUser = getCurrentRuntimeUser()
  if (!currentUser) {
    warn('请先执行 /user switch 登录协作者账号，再使用该分享 capsule。')
    return true
  }
  const configInvite = session.ws.getCollaborationConfig().invites.find((invite) => invite.id === capsule.inviteId)
  const secretInvite = loadCollaborationSecrets(session.ws).invites.find((invite) => invite.id === capsule.inviteId)
  if (!configInvite || !secretInvite || secretInvite.token !== capsule.token) {
    warn('当前项目无法验证这个分享 capsule；请确认 shell2/3 打开的是 host 输出 capsule 的同一个项目。')
    return true
  }
  if (configInvite.status !== 'active' || secretInvite.status !== 'active' || isInviteExpired(configInvite.expiresAt) || isInviteExpired(capsule.expiresAt)) {
    warn('这个分享 capsule 已过期或已撤销。')
    return true
  }
  const allowedInterventions: SupervisorCapability[] = configInvite.role === 'viewer'
    ? ['view']
    : [...AUTHORIZATION_CODE_CAPABILITIES]
  const rootNodeId = getProjectAdminRootNodeId()
  const config = session.ws.getProjectAuthorizationConfig()
  const normalizedEmail = normalizeDemoEmail(currentUser.email)
  const binding: ProjectAuthorizationBinding = {
    userId: currentUser.id,
    email: normalizedEmail,
    accountLabel: currentUser.displayName || normalizedEmail,
    permissionNodeId: rootNodeId,
    allowedInterventions,
    note: `accepted ${configInvite.role} collaboration invite ${configInvite.id}`,
  }
  const bindings = config.bindings.filter((entry) => entry.userId !== currentUser.id && entry.email !== normalizedEmail)
  session.ws.saveProjectAuthorizationConfig({
    ...config,
    bindings: [binding, ...bindings],
  })
  currentCliAuthorization = null
  syncSessionRuntimeIdentity()
  saveCurrentSessionSnapshot()
  ok(`已接受分享 capsule，并为 ${binding.accountLabel} 绑定 ${configInvite.role === 'viewer' ? 'viewer' : 'operator/admin'} 权限。`)
  return true
}

async function enterCollaborationProject(targetArg?: string): Promise<void> {
  const target = stripJoinTargetQuotes(targetArg?.trim() || await ask('协作项目地址 / 邀请 capsule: '))
  if (!target) {
    info('已取消加入协作项目')
    return
  }

  header('协作项目入口')
  const localDemo = isLocalDemoCollaborationTarget(target)
  log(`  目标: ${target}`)
  log(`  分配: visitor 节点 -> 由远端 root server 分流`)
  log(`  握手: RSA-4096 required`)
  log(`  通信: end-to-end encrypted channel required`)
  log(`  Demo: ${localDemo ? '127.0.0.1 可作为本机协作演示目标' : '当前不会发起公网连接'}`)
  acceptLocalDemoInvite(target)
  warn('协作数据平面尚未接通；此入口目前只固定项目入口形态、visitor 语义和安全边界。')
}

async function launcherLoop(): Promise<void> {
  while (true) {
    printLauncherHeader()
    const recent = getRecentLocalProjects()
    if (recent.length > 0) {
      log(`\n${C.bold}最近项目${C.reset}`)
      for (let i = 0; i < Math.min(5, recent.length); i++) {
        log(`  ${i + 1}. ${recent[i].name} ${C.dim}${recent[i].path}${C.reset}`)
      }
    }

    log(`\n${C.bold}选择${C.reset}`)
    log(`  1. 本地项目: 当前目录`)
    log(`  2. 本地项目: 最近打开`)
    log(`  3. 本地项目: 打开或创建目录`)
    log(`  4. 协作项目: 加入公共/邀请项目`)
    log(`  5. 设置与教程`)
    log(`  0. 退出`)

    const choice = (await ask('选择 [1/2/3/4/5/0]: ')).trim().toLowerCase()
    if (!choice || choice === '1') {
      await openLocalProjectEnvironment('.')
      return
    }
    if (choice === '2') {
      const selectedPath = await chooseRecentLocalProject()
      if (selectedPath) {
        await openLocalProjectEnvironment(selectedPath)
        return
      }
      continue
    }
    if (choice === '3') {
      const inputPath = await ask('项目目录路径 [当前目录]: ')
      await openLocalProjectEnvironment(inputPath || '.')
      return
    }
    if (choice === '4' || choice === 'collab' || choice === 'join') {
      await enterCollaborationProject()
      continue
    }
    if (choice === '5' || choice === 'help') {
      showTutorial()
      continue
    }
    if (choice === '0' || choice === 'exit' || choice === 'quit' || choice === 'q') {
      rl.close()
      process.exit(0)
    }
    warn('未知启动器选项')
  }
}

// ============================================================
//  Provider 创建助手
// ============================================================

function createProvider(
  providersCfg: ProvidersConfig,
  name: string,
): ModelProvider {
  const cfg = providersCfg.providers[name]
  if (!cfg) throw new Error(`Provider "${name}" 未在配置中`)

  switch (cfg.type) {
    case 'openrouter': {
      const apiKey = resolveEnvVar(cfg.apiKey ?? '')
      if (!apiKey) throw new Error(`Provider "${name}" 缺少 apiKey`)
      return createOpenRouter(apiKey)
    }
    case 'openai-compatible': {
      const apiKey = resolveEnvVar(cfg.apiKey ?? '')
      if (!apiKey) throw new Error(`Provider "${name}" 缺少 apiKey`)
      if (!cfg.baseUrl) throw new Error(`Provider "${name}" 缺少 baseUrl`)
      return registerProvider(name, { apiKey, baseURL: cfg.baseUrl })
    }
    case 'anthropic-compatible': {
      const apiKey = resolveEnvVar(cfg.apiKey ?? '')
      if (!apiKey) throw new Error(`Provider "${name}" 缺少 apiKey`)
      if (!cfg.baseUrl) throw new Error(`Provider "${name}" 缺少 baseUrl`)
      return registerAnthropicProvider(name, { apiKey, baseURL: cfg.baseUrl })
    }
    case 'copilot': {
      const token = resolveEnvVar(cfg.token ?? cfg.apiKey ?? '')
      if (!token) throw new Error(`Provider "${name}" 缺少 token`)
      return createCopilot(token)
    }
    default:
      throw new Error(`不支持的 provider 类型: ${cfg.type}`)
  }
}

function resolveEnvVar(value: string): string {
  if (value.startsWith('${') && value.endsWith('}')) {
    const envName = value.slice(2, -1)
    return process.env[envName] ?? ''
  }
  return value
}

const providerCache = new Map<string, ModelProvider>()

type ModelAssignmentSource = 'coordinator' | 'worker' | 'scanner' | 'depth-override' | 'tag-override' | 'manual'

interface ResolvedWorkspaceModel {
  modelId: string
  definition: WorkspaceModelDefinition
  provider: ModelProvider
}

function createProviderByName(ws: PepacooWorkspace, name: string): ModelProvider {
  if (providerCache.has(name)) return providerCache.get(name)!
  const providersCfg = ws.getProviders()
  const p = createProvider(providersCfg, name)
  providerCache.set(name, p)
  return p
}

function getProviderCandidateNames(providersCfg: ProvidersConfig): string[] {
  const names = providersCfg.default
    ? [providersCfg.default, ...Object.keys(providersCfg.providers)]
    : Object.keys(providersCfg.providers)
  return [...new Set(names.filter(Boolean))]
}

function resolveProviderFromConfig(providersCfg: ProvidersConfig): { provider: ModelProvider; name: string } {
  for (const name of getProviderCandidateNames(providersCfg)) {
    try {
      const provider = createProvider(providersCfg, name)
      providerCache.set(name, provider)
      return { provider, name }
    } catch {
      // try next configured provider
    }
  }
  throw new Error('所选配置中没有可用的 Provider')
}

function resolveWorkspaceModelRuntime(ws: PepacooWorkspace, modelId: string): ResolvedWorkspaceModel {
  const definition = resolveModelDefinition(ws.getModels(), modelId)
  return {
    modelId,
    definition,
    provider: createProviderByName(ws, definition.provider),
  }
}

async function ensureModelProviderReady(ws: PepacooWorkspace, modelId: string): Promise<ResolvedWorkspaceModel> {
  try {
    return resolveWorkspaceModelRuntime(ws, modelId)
  } catch {
    if (embeddedRuntimeMode) {
      const definition = resolveModelDefinition(ws.getModels(), modelId)
      throw new Error(`模型 ${modelId} 的 Provider ${definition.provider} 尚未配置可用凭证；请先在 .pepapico/providers.json 或 CLI /provider 中配置`)
    }
    const definition = resolveModelDefinition(ws.getModels(), modelId)
    const configured = await setupProviderInteractive(ws, {
      forceInteractive: true,
      preferredProviderName: definition.provider,
    })
    if (configured.name !== definition.provider) {
      throw new Error(`模型 ${modelId} 需要 Provider ${definition.provider}，但当前配置的是 ${configured.name}`)
    }
    return {
      modelId,
      definition,
      provider: configured.provider,
    }
  }
}

function resolveWorkerModelSelection(
  modelsCfg: ModelsConfig,
  goalNode: SerializedGoalNode,
  depth: number,
): { modelId: string; assignedBy: ModelAssignmentSource; tags: string[] } {
  const tags = deriveGoalNodeTags(goalNode)
  for (const tag of tags) {
    const tagOverride = modelsCfg.tagOverrides?.[tag]
    if (tagOverride?.modelId) {
      return { modelId: tagOverride.modelId, assignedBy: 'tag-override', tags }
    }
  }

  const depthOverride = modelsCfg.depthOverrides?.[depth]
  if (depthOverride?.modelId) {
    return { modelId: depthOverride.modelId, assignedBy: 'depth-override', tags }
  }
  return { modelId: modelsCfg.worker.modelId, assignedBy: 'worker', tags }
}

function deriveGoalNodeTags(goalNode: SerializedGoalNode): string[] {
  const explicitTags = (goalNode.tags ?? [])
    .map((tag) => tag.trim().toLowerCase())
    .filter(Boolean)

  const inferredTags = inferGoalTags(goalNode.goal)
  return [...new Set([...explicitTags, ...inferredTags])]
}

function inferGoalTags(goal: string): string[] {
  const taskType = inferTaskType(goal)
  const tags = new Set<string>()

  switch (taskType) {
    case 'code':
      tags.add('code')
      break
    case 'analysis':
      tags.add('analysis')
      break
    case 'search':
      tags.add('search')
      break
    case 'image':
      tags.add('image')
      break
    default:
      tags.add('planning')
      break
  }

  const lower = goal.toLowerCase()
  if (/(test|测试|验证|qa)/i.test(lower)) tags.add('testing')
  if (/(doc|docs|文档|说明|readme|总结)/i.test(lower)) tags.add('docs')
  if (/(deploy|runtime|运行|启动|shell|bash|终端|发布)/i.test(lower)) tags.add('runtime')
  if (/(plan|规划|拆分|协调|coordinator|delegate)/i.test(lower)) tags.add('coordination')
  return [...tags]
}

function getAgentAssignedModelId(
  agent: Agent,
  fallbackTarget: 'coordinator' | 'worker' | 'scanner' = agent.role === 'coordinator' ? 'coordinator' : 'worker',
): string | null {
  if (agent.runtimeBinding?.modelSelection?.modelId) return agent.runtimeBinding.modelSelection.modelId
  if (!session) return null
  return session.ws.getModels()[fallbackTarget].modelId
}

function getStoredNodeModelId(node: WorkNode | null | undefined): string | null {
  return typeof node?.metadata?.agentModelId === 'string' && node.metadata.agentModelId.trim()
    ? node.metadata.agentModelId.trim()
    : null
}

function getStoredNodeModelName(node: WorkNode | null | undefined): string {
  return typeof node?.metadata?.agentModelName === 'string' ? node.metadata.agentModelName : ''
}

function getAgentProviderLabel(agent: Agent): string {
  try {
    if (session) {
      const modelId = getAgentAssignedModelId(agent)
      if (modelId) return resolveModelDefinition(session.ws.getModels(), modelId).provider
    }
  } catch {
    // ignore and fallback below
  }
  return agent.runtimeBinding?.providerDeployment?.providerKey ?? 'unknown'
}

function applyAgentModelRuntimeBinding(
  agent: Agent,
  ws: PepacooWorkspace,
  kernel: WorkTreeServerKernel,
  modelId: string,
  assignedBy: ModelAssignmentSource,
): void {
  const resolved = resolveWorkspaceModelRuntime(ws, modelId)
  const baseBinding = agent.runtimeBinding ?? {}
  const worktree = baseBinding.worktree

  agent.provider = resolved.provider
  agent.model = resolved.definition.name
  agent.setRuntimeBinding({
    ...baseBinding,
    worktree,
    modelSelection: { modelId, assignedBy },
    providerDeployment: worktree
      ? ensureNodeProviderDeploymentBinding(
        ws,
        kernel,
        worktree.nodeId,
        resolved.definition.provider,
        resolved.definition.name,
      )
      : baseBinding.providerDeployment,
  })
}

function refreshSessionCoordinatorModelBinding(): void {
  if (!session) return
  const modelId = getAgentAssignedModelId(session.coordinator, 'coordinator')
  if (!modelId) return
  applyAgentModelRuntimeBinding(
    session.coordinator,
    session.ws,
    session.workTreeKernel,
    modelId,
    session.coordinator.runtimeBinding?.modelSelection?.assignedBy ?? 'coordinator',
  )
  attachSubAgentTool(session.coordinator, session.ws, session.os)
}

function getDefaultWorkTreeToolAccess(): Record<string, WorkTreeToolAccessBinding> {
  return {
    file_read: { capability: 'read' },
    file_write: { capability: 'write' },
    bash: { capability: 'write' },
  }
}

function ensureProjectWorkArea(ws: PepacooWorkspace, kernel: WorkTreeServerKernel): { id: string } {
  const rootNode = kernel.getRootNode()
  const existing = kernel.listAreasForNode(rootNode.id)
    .find((area) => area.metadata?.kind === 'project-root-workspace')
  if (existing) return { id: existing.id }

  const meta = ws.getMeta()
  const created = kernel.createWorkArea({
    name: `${meta.projectName}-workspace`,
    ownerNodeId: rootNode.id,
    goal: `项目工作目录 ${ws.projectPath}`,
    resources: [{
      type: 'local-file',
      title: meta.projectName,
      uri: ws.projectPath,
      metadata: { scope: 'project-root' },
    }],
    metadata: { kind: 'project-root-workspace' },
  })
  return { id: created.id }
}

function ensureNodeProviderDeploymentBinding(
  ws: PepacooWorkspace,
  kernel: WorkTreeServerKernel,
  nodeId: string,
  providerKey: string,
  defaultModel?: string,
): ProviderDeploymentBinding {
  const existing = kernel.listProviderDeployments(nodeId)
    .find((deployment) => deployment.providerKey === providerKey && deployment.status === 'active')
  if (existing) {
    return {
      deploymentId: existing.id,
      providerKey: existing.providerKey,
      defaultModel: existing.defaultModel ?? defaultModel,
    }
  }

  const providersCfg = ws.getProviders()
  const config = providersCfg.providers[providerKey]
  const deployment = kernel.deployApiProvider(nodeId, {
    name: providerKey,
    providerKey,
    providerType: config?.type ?? 'openai-compatible',
    source: 'workspace-config',
    baseUrl: config?.baseUrl,
    defaultModel,
    metadata: { configuredDefault: providersCfg.default === providerKey },
  })

  return {
    deploymentId: deployment.id,
    providerKey: deployment.providerKey,
    defaultModel: deployment.defaultModel,
  }
}

function createWorkTreeBinding(
  kernel: WorkTreeServerKernel,
  nodeId: string,
  defaultWorkAreaId: string,
): WorkTreeAgentBinding {
  return {
    kernel,
    nodeId,
    defaultWorkAreaId,
    toolAccess: getDefaultWorkTreeToolAccess(),
    progressBlockOnToolError: true,
  }
}

function formatProviderProfileProviderList(providers: ProvidersConfig): string {
  return getProviderCandidateNames(providers)
    .map((name) => `${name}${name === providers.default ? '*' : ''}`)
    .join(', ')
}

function printProviderProfileTable(profiles: GlobalProviderProfile[]): void {
  const rows = profiles.map((profile, index) => ({
    idx: String(index + 1),
    name: profile.name,
    providers: formatProviderProfileProviderList(profile.providers),
    updated: profile.updatedAt.slice(0, 16).replace('T', ' '),
    selected: profile.lastSelectedAt ? profile.lastSelectedAt.slice(0, 16).replace('T', ' ') : '-',
    description: profile.description ?? '-',
  }))

  const widths = {
    idx: Math.max(2, ...rows.map((row) => row.idx.length)),
    name: Math.max(4, ...rows.map((row) => row.name.length)),
    providers: Math.max(9, ...rows.map((row) => row.providers.length)),
    updated: Math.max(8, ...rows.map((row) => row.updated.length)),
    selected: Math.max(8, ...rows.map((row) => row.selected.length)),
  }

  log(`${C.bold}${'#'.padEnd(widths.idx)}  ${'名称'.padEnd(widths.name)}  ${'Providers'.padEnd(widths.providers)}  ${'更新'.padEnd(widths.updated)}  ${'最近选择'.padEnd(widths.selected)}  描述${C.reset}`)
  divider()
  for (const row of rows) {
    log(`${row.idx.padEnd(widths.idx)}  ${row.name.padEnd(widths.name)}  ${row.providers.padEnd(widths.providers)}  ${row.updated.padEnd(widths.updated)}  ${row.selected.padEnd(widths.selected)}  ${row.description}`)
  }
}

async function openGlobalProviderRegistry(ws: PepacooWorkspace): Promise<boolean> {
  const profiles = listProviderProfiles()
    .map((name) => getProviderProfile(name))
    .filter((profile): profile is GlobalProviderProfile => profile !== null)

  if (profiles.length === 0) {
    info('当前没有全局 Provider 配置；如需复用请直接编辑对应 JSON 档案')
    return false
  }

  header('全局 Provider 配置表')
  printProviderProfileTable(profiles)
  log('')
  const choice = await ask('选择配置 [编号/名称, 回车取消]: ')
  if (!choice) {
    info('已取消选择')
    return false
  }

  const index = Number.parseInt(choice, 10)
  const profile = Number.isInteger(index)
    ? profiles[index - 1]
    : profiles.find((entry) => entry.name === choice)

  if (!profile) {
    warn('未找到对应的全局 Provider 配置')
    return false
  }

  if (!applyProviderProfileToProject(profile.name, ws.pepacooDir)) {
    err(`应用全局 Provider 配置失败: ${profile.name}`)
    return false
  }

  providerCache.clear()
  refreshSessionCoordinatorModelBinding()
  ok(`已应用全局 Provider 配置 "${profile.name}"`)
  return true
}

// ============================================================
//  模版选择（首次启动时）
// ============================================================

async function pickTemplate(): Promise<string | null> {
  const templates = listTemplates()
  if (templates.length <= 1) return templates[0] ?? null

  log('')
  info('可用的项目配置模版:')
  for (let i = 0; i < templates.length; i++) {
    const t = getTemplate(templates[i])
    const desc = t?.description ? ` — ${t.description}` : ''
    const marker = i === 0 ? ` ${C.dim}(默认)${C.reset}` : ''
    log(`  ${C.dim}${i + 1}${C.reset} ${templates[i]}${desc}${marker}`)
  }
  log(`  ${C.dim}0${C.reset} 不使用模版`)
  log('')
  const choice = await ask('选择模版 [回车=默认]: ')
  if (choice === '0') return null
  const idx = parseInt(choice, 10)
  if (idx >= 1 && idx <= templates.length) return templates[idx - 1]
  return templates[0]
}

/** 将模版 providers 应用到工作区，同时返回是否有有效 key */
function applyTemplateProviders(ws: PepacooWorkspace, template: ProjectTemplate): boolean {
  ws.writeConfig('providers.json', template.providers)
  ws.writeConfig('models.json', template.models)
  if (template.agents) ws.writeConfig('agents.json', template.agents)
  if (template.permissions) ws.writeConfig('permissions.json', template.permissions)
  if (template.scan) ws.writeConfig('scan.json', template.scan)
  // 检查是否有已填入的 key
  for (const [, cfg] of Object.entries(template.providers.providers)) {
    const key = cfg.apiKey || cfg.token || ''
    if (key && !key.startsWith('${')) return true
  }
  return false
}

// ============================================================
//  Session 状态
// ============================================================

export interface PepaPicoRuntimeSession {
  ws: PepacooWorkspace
  os: ByteOS
  coordinator: Agent
  workTreeKernel: WorkTreeServerKernel
  workTreeRootDir: string
  environment: LauncherEnvironmentBinding
  cliView: {
    focusedNodeId: string
    activeWorkAreaId: string
  }
  chatMode: ChatMode
  pendingAttachments: ConversationAttachment[]
}

type Session = PepaPicoRuntimeSession

export interface PepaPicoRuntimeSnapshot {
  projectPath: string
  projectName: string
  chatMode: ChatMode
  accountId: string
  accountLabel: string
  accountRole: string | null
  accountAuthorized: boolean
  accountAuthorizationSource: string
  accountAuthorizationReason: string | null
  allowedInterventions: SupervisorCapability[]
  modelId: string | null
  modelName: string
  focusedNodeModelId: string | null
  focusedNodeModelName: string
  focusedNodeCanSelectModel: boolean
  focusedNodeId: string
  focusedNodeName: string
  permissionNodeId: string | null
  permissionNodeLabel: string
  activeWorkAreaId: string
  pendingAttachments: number
  pendingAttachmentNames: string[]
  pendingAttachmentItems: PepaPicoAttachmentSummary[]
  workTreeState: WorkTreeState
}

export interface PepaPicoRuntimeOpenResult {
  session: PepaPicoRuntimeSession
  snapshot: PepaPicoRuntimeSnapshot
  output: string
}

export interface PepaNodeAuthorizationStatus {
  nodeId: string
  nodeName: string
  accountId: string
  accountLabel: string
  permissionNodeId: string | null
  permissionNodeLabel: string
  accountAuthorized: boolean
  accountAuthorizationReason: string | null
  canApplyCode: boolean
  canGenerateCode: boolean
  canRefreshCodes: boolean
  canSelectModel: boolean
  codeVersion: number
  availableInterventions: SupervisorCapability[]
}

export interface PepaNodeAuthorizationResult {
  snapshot: PepaPicoRuntimeSnapshot
  status: PepaNodeAuthorizationStatus
  message?: string
  generatedCode?: string
}

export type PepaNodeApprovalPolicy = 'inherit' | 'parent-agent' | 'human'

export interface PepaNodeAgentPermissionState {
  allowBash: boolean
  allowFileWrite: boolean
  allowWebFetch: boolean
  canCreateChild: boolean
  approvalPolicy: PepaNodeApprovalPolicy
}

export interface PepaNodePortalState {
  enabled: boolean
  ip: string
  port?: number
  endpoint: string
  handshakeId: string
  handshake: PortalLink['handshake'] | null
  userAuthorizationCode: string
  mailboxSize: number
  localRole: PortalNodeRole
  linkId: string | null
  status: PortalLink['status'] | null
}

export interface PepaNodeEditorModelOption {
  id: string
  label: string
  provider: string
}

export interface PepaNodeEditorWorkAreaOption {
  id: string
  name: string
  localPath?: string
}

export interface PepaNodeEditorStatus {
  mode: 'modify' | 'create-child'
  nodeId: string
  nodeName: string
  parentNodeId: string | null
  parentNodeName: string | null
  goal: string
  modelId: string | null
  modelName: string
  availableModels: PepaNodeEditorModelOption[]
  availableWorkAreas: PepaNodeEditorWorkAreaOption[]
  selectedWorkAreaIds: string[]
  availableCapabilities: Capability[]
  selectedCapabilities: Capability[]
  agentPermissions: PepaNodeAgentPermissionState
  portal: PepaNodePortalState
  canEditGoal: boolean
  canEditModel: boolean
  canCreateChild: boolean
  canAuthorizeNode: boolean
  canAddWorkArea: boolean
}

export interface PepaNodeEditorResult {
  snapshot: PepaPicoRuntimeSnapshot
  status: PepaNodeEditorStatus
  message?: string
  portalHandshake?: {
    action: 'start' | 'response' | 'verify'
    linkId: string
    challenge?: string
    response?: string
    expiresAt?: string
    status?: string
    rejectedReason?: string
  }
}

export interface PepaKnowledgeGraphResult {
  snapshot: PepaPicoRuntimeSnapshot
  message?: string
}

export type PepaPicoTerminalInputKind = 'noop' | 'command' | 'chat' | 'exit' | 'blocked'

export interface PepaPicoTerminalInputResult {
  kind: PepaPicoTerminalInputKind
  output: string
  response?: string
  totalTokens?: number
  turns?: number
  toolUses?: number
  durationMs?: number
  beforeMessages?: ChatMessage[]
  afterMessages?: ChatMessage[]
  agentId?: string
  agentName?: string
  nodeId?: string
  nodeName?: string
  aborted?: boolean
  snapshot: PepaPicoRuntimeSnapshot
}

export interface PepaPicoTerminalInputOptions {
  signal?: AbortSignal
  onOutputChunk?: (chunk: string) => void
}

interface LauncherEnvironmentBinding {
  mode: 'local-project'
  label: string
  entry: string
  nodeRole: 'root'
}

interface PicoUserState {
  store: UserAuthStore
  config: UserAuthConfig
  context: UserSessionContext
}

interface CliProjectAuthorization {
  accountId: string
  accountLabel: string
  role: string | null
  authorized: boolean
  source: 'local-root-client' | 'admin-default' | 'project-binding' | 'invalid-binding' | 'unbound-user'
  permissionNodeId: string | null
  permissionNodeLabel: string
  allowedInterventions: SupervisorCapability[]
  reason?: string
}

interface RuntimeServiceClientDescriptor {
  clientKind?: string
  clientLabel?: string
  processId?: number
}

let session: Session | null = null
let picoUserState: PicoUserState | null = null
let externalUserContext: UserSessionContext | null = null
let currentCliAuthorization: CliProjectAuthorization | null = null
let embeddedRuntimeMode = false
let activeRuntimeServiceAttachment: {
  projectPath: string
  clientId: string
  clientKind: string
  clientLabel: string
} | null = null

const DRIFT_GUARD_NUMERIC_KEYS = {
  threshold: { min: 1, max: 100 },
  preCheckThreshold: { min: 0, max: 100 },
  windowSize: { min: 2, max: 8 },
  consecutiveTurns: { min: 1, max: 4 },
  maxDelegations: { min: 1, max: 10 },
  delegationMaxTurns: { min: 2, max: 20 },
} as const

function resolveRuntimeServiceAccountIdentity(): { accountId: string; accountLabel: string; accountRole: string | null } {
  const authorization = getCurrentCliAuthorization() ?? resolveCurrentCliProjectAuthorization()
  const user = getCurrentRuntimeUser()
  return {
    accountId: authorization?.accountId || user?.id || LOCAL_ROOT_CLIENT_ACCOUNT_ID,
    accountLabel: authorization?.accountLabel || user?.displayName || user?.email || 'local-root-client',
    accountRole: authorization?.role || user?.role || null,
  }
}

function resolveRuntimeServiceClientDefaults(descriptor?: RuntimeServiceClientDescriptor): Required<RuntimeServiceClientDescriptor> {
  const clientKind = descriptor?.clientKind || 'shell-console'
  const clientLabel = descriptor?.clientLabel || (clientKind === 'desktop-ui' ? 'Pepa Desktop' : 'Pepa Shell')
  return {
    clientKind,
    clientLabel,
    processId: descriptor?.processId ?? process.pid,
  }
}

function detachRuntimeServiceAttachment(): void {
  if (!activeRuntimeServiceAttachment) return
  detachLocalRootServiceClient(activeRuntimeServiceAttachment.projectPath, activeRuntimeServiceAttachment.clientId)
  activeRuntimeServiceAttachment = null
}

function syncRuntimeServiceAttachment(): void {
  if (!session || !activeRuntimeServiceAttachment) return
  if (activeRuntimeServiceAttachment.projectPath !== session.ws.projectPath) return
  const rootServer = session.workTreeKernel.snapshot().rootServer
  const existingService = getLocalRootServiceState(session.ws.projectPath)
  const hostProcessId = activeRuntimeServiceAttachment.clientKind === 'server-terminal'
    ? process.pid
    : existingService?.hostProcessId ?? process.pid
  ensureLocalRootService({
    projectPath: session.ws.projectPath,
    projectName: session.ws.getMeta().projectName,
    hostProcessId,
    rootServerId: rootServer.id,
    rootServerName: rootServer.name,
    rootServerMode: rootServer.mode,
    rootServerEndpoint: rootServer.endpoint ?? null,
  })
  updateLocalRootServiceClientIdentity(
    session.ws.projectPath,
    activeRuntimeServiceAttachment.clientId,
    resolveRuntimeServiceAccountIdentity(),
  )
  touchLocalRootServiceClient(session.ws.projectPath, activeRuntimeServiceAttachment.clientId)
}

function attachRuntimeToLocalRootService(descriptor?: RuntimeServiceClientDescriptor): PepaLocalRootServiceState | null {
  if (!session) return null
  const defaults = resolveRuntimeServiceClientDefaults(descriptor)
  const projectPath = session.ws.projectPath
  const projectName = session.ws.getMeta().projectName
  const rootServer = session.workTreeKernel.snapshot().rootServer
  const existingService = getLocalRootServiceState(projectPath)
  const hostProcessId = defaults.clientKind === 'server-terminal'
    ? defaults.processId
    : existingService?.hostProcessId ?? defaults.processId

  if (
    activeRuntimeServiceAttachment
    && (
      activeRuntimeServiceAttachment.projectPath !== projectPath
      || activeRuntimeServiceAttachment.clientKind !== defaults.clientKind
      || activeRuntimeServiceAttachment.clientLabel !== defaults.clientLabel
    )
  ) {
    detachRuntimeServiceAttachment()
  }

  const service = ensureLocalRootService({
    projectPath,
    projectName,
    hostProcessId,
    rootServerId: rootServer.id,
    rootServerName: rootServer.name,
    rootServerMode: rootServer.mode,
    rootServerEndpoint: rootServer.endpoint ?? null,
  })

  if (activeRuntimeServiceAttachment?.projectPath === projectPath) {
    syncRuntimeServiceAttachment()
    return getLocalRootServiceState(projectPath)
  }

  const identity = resolveRuntimeServiceAccountIdentity()
  const client = attachLocalRootServiceClient({
    projectPath,
    clientKind: defaults.clientKind,
    label: defaults.clientLabel,
    processId: defaults.processId,
    accountId: identity.accountId,
    accountLabel: identity.accountLabel,
    accountRole: identity.accountRole,
  })
  activeRuntimeServiceAttachment = {
    projectPath,
    clientId: client.id,
    clientKind: client.clientKind,
    clientLabel: client.label,
  }
  return service
}

function formatRuntimeServiceClient(client: PepaLocalRootServiceClientSession): string {
  const account = client.accountLabel || client.accountId
  const role = client.accountRole ? ` / ${client.accountRole}` : ''
  return `${client.label} (${client.clientKind}) account=${account}${role} pid=${client.processId}`
}

function printLocalRootServiceStatus(service: PepaLocalRootServiceState): void {
  divider()
  log(`${C.bold}Local Root Service${C.reset}`)
  log(`  serverId: ${service.serverId}`)
  log(`  phase: ${service.phase} / status: ${service.status}`)
  log(`  project: ${service.projectName} (${service.projectPath})`)
  log(`  hostPid: ${service.hostProcessId}`)
  log(`  rootServer: ${service.rootServerName ?? '-'} (${service.rootServerId ?? '-'}) / ${service.rootServerMode ?? '-'}`)
  if (service.rootServerEndpoint) log(`  endpoint: ${service.rootServerEndpoint}`)
  if (service.lastCommandAt) log(`  lastCommand: ${service.lastCommand ?? '-'} @ ${service.lastCommandAt}`)
  log(`  onlineClients: ${service.onlineClients.length} / historicalUsers: ${service.historicalUsers.length}`)
}

function printLocalRootServiceClients(service: PepaLocalRootServiceState): void {
  divider()
  log(`${C.bold}Root Service Clients${C.reset}`)
  if (service.onlineClients.length === 0) {
    info('当前没有在线附着客户端')
    return
  }
  for (const client of service.onlineClients) {
    log(`  - ${formatRuntimeServiceClient(client)}`)
    log(`      attached=${client.attachedAt} lastSeen=${client.lastSeenAt}`)
  }
}

function printLocalRootServiceUsers(service: PepaLocalRootServiceState): void {
  divider()
  log(`${C.bold}Root Service Users${C.reset}`)
  if (service.historicalUsers.length === 0) {
    info('当前还没有历史用户记录')
    return
  }
  for (const user of service.historicalUsers) {
    const role = user.accountRole ? ` / ${user.accountRole}` : ''
    log(`  - ${user.accountLabel} (${user.accountId})${role}`)
    log(`      firstSeen=${user.firstSeenAt} lastSeen=${user.lastSeenAt} online=${user.onlineClientCount}`)
  }
}

function normalizeDemoEmail(value: string): string {
  return value.trim().toLowerCase()
}

function labelFromEmail(email: string): string {
  const local = email.split('@')[0]?.trim()
  return local || email
}

function getProjectAdminRootNodeId(): string {
  if (!session) throw new Error('当前不在任何项目环境中')
  return session.workTreeKernel.getRootNode().id
}

function ensureServerAdminManager(action: string, options?: { allowBootstrapSelf?: boolean }): boolean {
  if (!session) {
    warn('当前不在任何项目环境中')
    return false
  }
  const authorization = getCurrentCliAuthorization() ?? resolveCurrentCliProjectAuthorization()
  if (isCliAuthorizationFullAuthority(authorization) || authorization.allowedInterventions.includes('user-authorize')) return true
  const config = session.ws.getProjectAuthorizationConfig()
  if (options?.allowBootstrapSelf && config.bindings.length === 0) return true
  warn(`${action} 需要 root 或 user-authorize 权限；当前账号 ${authorization.accountLabel} 未授权。`)
  return false
}

function upsertProjectAdminBinding(input: {
  email?: string
  userId?: string
  accountLabel?: string
  note?: string
}): ProjectAuthorizationBinding {
  if (!session) throw new Error('当前不在任何项目环境中')
  const config = session.ws.getProjectAuthorizationConfig()
  const rootNodeId = getProjectAdminRootNodeId()
  const normalizedEmail = input.email ? normalizeDemoEmail(input.email) : undefined
  const normalizedUserId = input.userId?.trim() || undefined
  if (!normalizedEmail && !normalizedUserId) throw new Error('需要 email 或 userId')
  const accountLabel = input.accountLabel?.trim() || normalizedEmail || normalizedUserId || 'project-admin'
  const binding: ProjectAuthorizationBinding = {
    ...(normalizedUserId ? { userId: normalizedUserId } : {}),
    ...(normalizedEmail ? { email: normalizedEmail } : {}),
    accountLabel,
    permissionNodeId: rootNodeId,
    allowedInterventions: [...AUTHORIZATION_CODE_CAPABILITIES],
    note: input.note ?? `server admin grant at ${new Date().toISOString()}`,
  }
  const bindings = config.bindings.filter((entry) => {
    if (normalizedUserId && entry.userId === normalizedUserId) return false
    if (normalizedEmail && entry.email === normalizedEmail) return false
    return true
  })
  session.ws.saveProjectAuthorizationConfig({
    ...config,
    bindings: [binding, ...bindings],
  })
  currentCliAuthorization = null
  syncSessionRuntimeIdentity()
  saveCurrentSessionSnapshot()
  return binding
}

function generateProjectAdminCode(): string {
  if (!session) throw new Error('当前不在任何项目环境中')
  const authorization = getCurrentCliAuthorization() ?? resolveCurrentCliProjectAuthorization()
  const config = session.ws.getProjectAuthorizationConfig()
  const payload: AuthorizationCodePayload = {
    version: config.codeState.version,
    permissionNodeId: getProjectAdminRootNodeId(),
    allowedInterventions: [...AUTHORIZATION_CODE_CAPABILITIES],
    issuedAt: new Date().toISOString(),
    issuedBy: authorization.accountId,
  }
  return encodeAuthorizationCode(payload, config.codeState.secret)
}

function printProjectAdminBindings(): void {
  if (!session) return
  const config = session.ws.getProjectAuthorizationConfig()
  divider()
  log(`${C.bold}Project Admin Bindings${C.reset}`)
  if (config.bindings.length === 0) {
    info('当前没有显式账号绑定；admin 角色账号仍会走默认 root 授权。')
    return
  }
  for (const binding of config.bindings) {
    const subject = binding.email ?? binding.userId ?? binding.accountLabel ?? '(unknown)'
    log(`  - ${subject} -> ${binding.permissionNodeId} [${(binding.allowedInterventions ?? []).join(',') || 'view'}]`)
    if (binding.note) log(`      ${C.dim}${binding.note}${C.reset}`)
  }
}

async function ensureDemoLanShare(options?: { port?: number; listenHost?: string }): Promise<void> {
  if (!session) throw new Error('当前不在任何项目环境中')
  const current = session.ws.getCollaborationConfig()
  if (!current.enabled || current.mode !== 'lan') {
    await handleLanCommand(session.ws, ['host', String(options?.port ?? current.port), options?.listenHost ?? current.listenHost])
  }
  const rootNodeId = getProjectAdminRootNodeId()
  const permissions = parseCollaborationPermissions(['view', 'read', 'summarize', 'index', 'write', 'create-task', 'create-agent', 'delegate', 'approve', 'intervene', 'select-model'])
  const mapping = upsertNodeMapping(session.ws, rootNodeId, 'whitelist', permissions)
  ok(`已将整个项目映射到 root 节点 ${mapping.alias ?? rootNodeId}`)
}

function issueDemoShareInvite(label: string, role: CollaborationInviteRole = 'operator', hours = 24): { summary: CollaborationInviteSummary; token: string; capsule: string } {
  if (!session) throw new Error('当前不在任何项目环境中')
  const issued = issueCollaborationInvite(session.ws, label, role, hours)
  ok(`分享链接 ${label}: ${issued.summary.id}`)
  log(`  Capsule: ${issued.capsule}`)
  return issued
}

async function prepareServerDemo(args: string[]): Promise<void> {
  if (!session) {
    warn('当前不在任何项目环境中')
    return
  }
  if (!ensureServerAdminManager('/server demo prepare', { allowBootstrapSelf: true })) return

  const emails = args.map(normalizeDemoEmail).filter(Boolean)
  if (emails.length < 2) {
    warn('用法: /server demo prepare <peer1Email> <peer2Email> [peer3Email...]')
    return
  }

  const currentUser = getCurrentRuntimeUser()
  if (currentUser) {
    upsertProjectAdminBinding({
      userId: currentUser.id,
      email: currentUser.email,
      accountLabel: currentUser.displayName,
      note: 'demo host self admin bootstrap',
    })
    ok(`Host 账号已绑定项目管理员: ${currentUser.displayName} <${currentUser.email}>`)
  } else {
    info('当前为 local-root-client，将使用本地 root client 默认权限完成 demo 准备。')
  }

  openRootServiceTerminal(session.ws.projectPath)
  await ensureDemoLanShare()

  const adminCode = generateProjectAdminCode()
  const issuedInvites = emails.map((email) => {
    const label = labelFromEmail(email)
    const binding = upsertProjectAdminBinding({
      email,
      accountLabel: label,
      note: 'demo peer project admin grant',
    })
    const invite = issueDemoShareInvite(label, 'operator', 24)
    return { email, label, binding, invite }
  })

  divider()
  log(`${C.bold}Demo Ready${C.reset}`)
  log(`  项目: ${session.ws.getMeta().projectName}`)
  log(`  Root node: ${getProjectAdminRootNodeId()}`)
  log(`  管理员授权码备用: ${adminCode}`)
  log('')
  log(`${C.bold}第二、第三个 Pepa Shell 录制命令${C.reset}`)
  issuedInvites.forEach((entry, index) => {
    log(`  # Shell ${index + 2}: ${entry.email}`)
    log(`  npm run pico -- "${session!.ws.projectPath}"`)
    log('  /user switch')
    log(`  /join "${entry.invite.capsule}"`)
    log('  /server status')
    log('  # 如果要展示授权码流程，可在该账号进入项目后执行:')
    log(`  /server admin apply ${adminCode}`)
  })
  log('')
  log(`${C.bold}Host 后续展示命令${C.reset}`)
  log('  /server status')
  log('  /server clients')
  log('  /server users')
  log('  /server admin list')
  log('  /kg scaffold-all --force')
  log('  /kg sync demo-collaboration')
}

function isProcessAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function findActiveServerTerminal(service: PepaLocalRootServiceState): PepaLocalRootServiceClientSession | null {
  return service.onlineClients.find((client) => client.clientKind === 'server-terminal' && isProcessAlive(client.processId)) ?? null
}

function openRootServiceTerminal(projectPath: string): void {
  const service = getLocalRootServiceState(projectPath)
  const activeServerTerminal = service ? findActiveServerTerminal(service) : null
  if (activeServerTerminal) {
    ok(`独立 server terminal 已在运行: PID ${activeServerTerminal.processId}`)
    info('当前阶段无法跨进程把已有系统终端主动置顶；可在终端列表中找到该 Root Service Terminal。')
    return
  }

  openDetachedNodeWindow({
    title: 'PepaPico Root Service Terminal',
    workingDirectory: process.cwd(),
    scriptPath: 'src/pepapico.ts',
    nodeArgs: ['--experimental-strip-types'],
    scriptArgs: ['--server-host', resolve(projectPath)],
  })
  ok('已打开独立 Root Service Terminal')
  info('该终端会成为当前项目的 server 本体；当前 shell / desktop 通过协作面板刷新并可视化管理它。')
}

async function handleServerCommand(args: string[]): Promise<void> {
  if (!session) {
    warn('当前不在任何项目环境中')
    return
  }

  const sub = (args[0] ?? 'status').toLowerCase()
  if (sub === 'open' || sub === 'terminal' || sub === 'console') {
    openRootServiceTerminal(session.ws.projectPath)
    return
  }

  if (sub === 'admin') {
    const action = (args[1] ?? 'list').toLowerCase()

    if (action === 'self') {
      if (!ensureServerAdminManager('/server admin self', { allowBootstrapSelf: true })) return
      const user = getCurrentRuntimeUser()
      if (!user) {
        warn('当前没有登录用户；local-root-client 已默认拥有 root 权限。')
        return
      }
      upsertProjectAdminBinding({
        userId: user.id,
        email: user.email,
        accountLabel: user.displayName,
        note: 'self project admin grant',
      })
      ok(`当前账号已绑定项目管理员: ${user.displayName} <${user.email}>`)
      return
    }

    if (action === 'grant') {
      if (!ensureServerAdminManager('/server admin grant')) return
      const email = normalizeDemoEmail(args[2] ?? '')
      if (!email) {
        warn('用法: /server admin grant <email> [label]')
        return
      }
      const label = args.slice(3).join(' ').trim() || labelFromEmail(email)
      upsertProjectAdminBinding({
        email,
        accountLabel: label,
        note: 'server admin grant',
      })
      ok(`已授予 ${email} 项目管理员权限`)
      return
    }

    if (action === 'code') {
      if (!ensureServerAdminManager('/server admin code')) return
      const code = generateProjectAdminCode()
      ok('已生成项目管理员授权码')
      log(`  ${code}`)
      return
    }

    if (action === 'apply') {
      const code = args.slice(2).join(' ').trim()
      if (!code) {
        warn('用法: /server admin apply <authorizationCode>')
        return
      }
      try {
        const result = managePepaPicoNodeAuthorization({
          action: 'apply-code',
          nodeId: getProjectAdminRootNodeId(),
          code,
        })
        ok(result.message ?? '已应用项目管理员授权码')
      } catch (error) {
        warn(error instanceof Error ? error.message : String(error))
      }
      return
    }

    if (action === 'list' || action === 'status') {
      printProjectAdminBindings()
      return
    }

    log('  /server admin self')
    log('  /server admin grant <email> [label]')
    log('  /server admin code')
    log('  /server admin apply <authorizationCode>')
    log('  /server admin list')
    return
  }

  if (sub === 'share') {
    if (!ensureServerAdminManager('/server share')) return
    const label = args[1] || `peer-${Date.now().toString().slice(-4)}`
    const role: CollaborationInviteRole = args[2] === 'viewer' ? 'viewer' : 'operator'
    const hours = args[3] ? Number.parseInt(args[3], 10) : 24
    if (!Number.isInteger(hours) || hours <= 0 || hours > 24 * 30) {
      warn('邀请有效期必须是 1-720 小时')
      return
    }
    try {
      await ensureDemoLanShare()
      issueDemoShareInvite(label, role, hours)
    } catch (error) {
      warn(error instanceof Error ? error.message : String(error))
    }
    return
  }

  if (sub === 'demo') {
    const action = (args[1] ?? 'prepare').toLowerCase()
    if (action !== 'prepare') {
      warn('用法: /server demo prepare <peer1Email> <peer2Email>')
      return
    }
    try {
      await prepareServerDemo(args.slice(2))
    } catch (error) {
      warn(error instanceof Error ? error.message : String(error))
    }
    return
  }

  if (sub === 'host' || sub === 'start' || sub === 'attach') {
    const service = attachRuntimeToLocalRootService({
      clientKind: 'shell-console',
      clientLabel: 'Pepa Shell',
    })
    if (!service) {
      warn('本地 root-service 初始化失败')
      return
    }
    ok(`已确保当前项目由本地 root-service 托管: ${service.serverId}`)
    printLocalRootServiceStatus(service)
    return
  }

  const service = getLocalRootServiceState(session.ws.projectPath)
  if (!service) {
    warn('当前项目尚未注册本地 root-service；请先执行 /server host')
    return
  }

  if (sub === 'status' || sub === 'show' || sub === 'list') {
    printLocalRootServiceStatus(service)
    return
  }

  if (sub === 'clients' || sub === 'sessions') {
    printLocalRootServiceClients(service)
    return
  }

  if (sub === 'users' || sub === 'members') {
    printLocalRootServiceUsers(service)
    return
  }

  if (sub === 'stop') {
    warn('第一阶段（集中，本地）暂不支持 /server stop 分离宿主；请使用 /exit、/launcher 或切换项目结束当前宿主。')
    return
  }

  log('  /server')
  log('  /server status')
  log('  /server host')
  log('  /server open')
  log('  /server share <label> [viewer|operator] [hours]')
  log('  /server admin <self|grant|code|apply|list> ...')
  log('  /server demo prepare <peer1Email> <peer2Email>')
  log('  /server attach')
  log('  /server clients')
  log('  /server users')
  log('  /server stop')
}

function printSavedPicoAccounts(accounts: AuthAccountSummary[]): void {
  if (accounts.length === 0) {
    info('当前还没有已保存账号')
    return
  }

  divider()
  log(`${C.bold}已保存账号${C.reset}`)
  for (const [index, account] of accounts.entries()) {
    const badges = [
      account.isPreferred ? 'preferred' : '',
      account.hasValidSession ? `session x${account.activeSessions}` : '需重新登录',
      account.user.role,
      account.user.status,
    ].filter(Boolean).join(' • ')
    log(`  ${String(index + 1).padStart(2, '0')}. ${account.user.displayName} <${account.user.email}>`)
    log(`      ${C.dim}${badges}${C.reset}`)
  }
  divider()
}

async function pickSavedPicoAccount(store: UserAuthStore): Promise<AuthAccountSummary | null> {
  const accounts = store.getKnownAccounts()
  if (!accounts.length) return null
  printSavedPicoAccounts(accounts)
  const choice = await ask('输入账号编号 / 邮箱，回车取消: ')
  if (!choice) return null
  const index = Number.parseInt(choice, 10)
  if (Number.isInteger(index) && index >= 1 && index <= accounts.length) {
    return accounts[index - 1]
  }
  return accounts.find((account) => account.user.email === choice.trim().toLowerCase()) ?? null
}

function toUserSessionContext(result: { user: AuthUser; session: UserSessionContext['session'] }): UserSessionContext {
  return { user: result.user, session: result.session }
}

async function loginPicoUser(store: UserAuthStore, emailHint?: string): Promise<UserSessionContext | null> {
  const email = emailHint ?? await ask('账号邮箱: ')
  const password = await askHidden('密码: ')
  try {
    const result = store.login({ email, password })
    const context = toUserSessionContext(result)
    ok(`已登录 ${context.user.displayName}`)
    return context
  } catch (error) {
    err(error instanceof Error ? error.message : String(error))
    return null
  }
}

async function registerPicoUser(store: UserAuthStore): Promise<UserSessionContext | null> {
  const displayName = await ask('昵称: ')
  const email = await ask('账号邮箱: ')
  const password = await askHidden('密码: ')
  const confirmPassword = await askHidden('再次输入密码: ')

  if (password !== confirmPassword) {
    err('两次输入的密码不一致')
    return null
  }

  try {
    const result = store.registerUser({ displayName, email, password })
    const context = toUserSessionContext(result)
    ok(`注册成功，已登录为 ${context.user.displayName}`)
    return context
  } catch (error) {
    err(error instanceof Error ? error.message : String(error))
    return null
  }
}

async function switchSavedPicoAccount(store: UserAuthStore): Promise<UserSessionContext | null> {
  const selected = await pickSavedPicoAccount(store)
  if (!selected) return null

  if (selected.hasValidSession) {
    const context = store.switchToAccount(selected.user.id)
    if (context) {
      ok(`已切换到 ${context.user.displayName}`)
    }
    return context
  }

  return await loginPicoUser(store, selected.user.email)
}

function printCurrentPicoUserSummary(): void {
  if (!picoUserState) {
    warn('当前未初始化用户账号系统')
    return
  }

  const { context, store, config } = picoUserState
  const accounts = store.getKnownAccounts()
  divider()
  log(`  当前账号: ${context.user.displayName}`)
  log(`  邮箱: ${context.user.email}`)
  log(`  角色: ${context.user.role}`)
  log(`  已保存账号: ${accounts.length}`)
  log(`  活跃会话: ${accounts.filter((account) => account.hasValidSession).length}`)
  log(`  注册表: ${config.dataFile}`)
  divider()
}

async function runPicoUserSwitchFlow(): Promise<void> {
  if (!picoUserState) {
    warn('当前未初始化用户账号系统')
    return
  }

  const { store, context } = picoUserState
  header('PepaPico 账号切换')
  info(`当前账号: ${context.user.displayName} <${context.user.email}> (${context.user.role})`)
  printSavedPicoAccounts(store.getKnownAccounts())
  log('  1 切换已保存账号')
  log('  2 登录其他账号')
  log('  3 注册新账号')
  log('  0 取消')

  const choice = await ask('选择操作 [1/2/3/0]: ')
  let nextContext: UserSessionContext | null = null
  switch (choice) {
    case '1':
      nextContext = await switchSavedPicoAccount(store)
      break
    case '2':
      nextContext = await loginPicoUser(store)
      break
    case '3':
      nextContext = await registerPicoUser(store)
      break
    case '0':
      info('已取消切换账号')
      return
    default:
      warn('无效选择，请输入 1 / 2 / 3 / 0')
      return
  }

  if (nextContext) {
    picoUserState.context = nextContext
    ok(`当前账号已切换为 ${nextContext.user.displayName}`)
  }
}

async function ensurePicoUserAuthenticated(globalDir: string): Promise<void> {
  const config = createUserAuthConfig(globalDir, { demoName: 'PepaPico User Accounts' })
  const store = new UserAuthStore(config)

  while (true) {
    const preferred = store.resolvePreferredContext()
    const accounts = store.getKnownAccounts()

    header('PepaPico 账号')
    if (preferred) {
      info(`当前账号: ${preferred.user.displayName} <${preferred.user.email}> (${preferred.user.role})`)
      info(`已保存账号 ${accounts.length} 个，活跃会话 ${accounts.filter((account) => account.hasValidSession).length} 个`)
      log('  Enter 继续当前账号')
      log('  s 切换已保存账号')
      log('  l 登录其他账号')
      log('  r 注册新账号')
      log('  q 退出')

      const choice = (await ask('选择 [Enter/s/l/r/q]: ')).toLowerCase()
      if (!choice) {
        picoUserState = { store, config, context: preferred }
        return
      }
      if (choice === 's') {
        const nextContext = await switchSavedPicoAccount(store)
        if (nextContext) {
          picoUserState = { store, config, context: nextContext }
          return
        }
        continue
      }
      if (choice === 'l') {
        const nextContext = await loginPicoUser(store)
        if (nextContext) {
          picoUserState = { store, config, context: nextContext }
          return
        }
        continue
      }
      if (choice === 'r') {
        const nextContext = await registerPicoUser(store)
        if (nextContext) {
          picoUserState = { store, config, context: nextContext }
          return
        }
        continue
      }
      if (choice === 'q') {
        info('已取消进入 PepaPico')
        process.exit(0)
      }
      warn('无效选择，请输入 Enter / s / l / r / q')
      continue
    }

    if (accounts.length > 0) {
      info('检测到已保存账号，可直接切换或重新登录')
      printSavedPicoAccounts(accounts)
    } else {
      info('首次使用，请先注册或登录账号')
    }

    log('  1 登录现有账号')
    log('  2 注册新账号')
    if (accounts.length > 0) {
      log('  3 切换已保存账号')
    }
    log('  0 退出')

    const choice = await ask(accounts.length > 0 ? '选择操作 [1/2/3/0]: ' : '选择操作 [1/2/0]: ')
    if (choice === '1') {
      const nextContext = await loginPicoUser(store)
      if (nextContext) {
        picoUserState = { store, config, context: nextContext }
        return
      }
      continue
    }
    if (choice === '2') {
      const nextContext = await registerPicoUser(store)
      if (nextContext) {
        picoUserState = { store, config, context: nextContext }
        return
      }
      continue
    }
    if (choice === '3' && accounts.length > 0) {
      const nextContext = await switchSavedPicoAccount(store)
      if (nextContext) {
        picoUserState = { store, config, context: nextContext }
        return
      }
      continue
    }
    if (choice === '0') {
      info('已取消进入 PepaPico')
      process.exit(0)
    }
    warn('无效选择，请输入 1 / 2 / 3 / 0')
  }
}

type DriftGuardNumericKey = keyof typeof DRIFT_GUARD_NUMERIC_KEYS

function getDriftGuardPluginSettings(agentsCfg: AgentsConfig): DriftGuardPluginSettings {
  return agentsCfg.plugins?.['drift-guard']
    ? { ...agentsCfg.plugins['drift-guard'] }
    : { enabled: false }
}

function toDriftGuardRuntimeConfig(settings: DriftGuardPluginSettings): Partial<DriftGuardConfig> {
  const {
    enabled: _enabled,
    ...config
  } = settings
  return config
}

function getDriftGuardSetupForGoal(
  agentsCfg: AgentsConfig,
  mainGoal: string,
): { mainGoal: string; config: Partial<DriftGuardConfig> } | undefined {
  const settings = getDriftGuardPluginSettings(agentsCfg)
  if (!settings.enabled) return undefined
  return {
    mainGoal,
    config: toDriftGuardRuntimeConfig(settings),
  }
}

function resolveAgentGoalForDriftGuard(agent: Agent, ws: PepacooWorkspace, os: ByteOS): string {
  const goal = os.manager.getGoal(agent.id)?.goal?.trim()
  if (goal) return goal

  for (let i = agent.messages.length - 1; i >= 0; i--) {
    const msg = agent.messages[i]
    if (msg.role !== 'user' || typeof msg.content !== 'string') continue
    if (msg.content.startsWith('[系统][DriftGuard]')) continue
    const content = msg.content.trim()
    if (content) return content.slice(0, 180)
  }

  const savedGoal = ws.loadLatestGoalTree()?.[0]?.goal?.trim()
  if (savedGoal) return savedGoal
  return agent.role === 'coordinator' ? '' : agent.name
}

function syncDriftGuardForAgent(
  agent: Agent,
  ws: PepacooWorkspace,
  os: ByteOS,
  settings: DriftGuardPluginSettings,
): void {
  if (!settings.enabled) {
    agent.disableDriftGuard()
    return
  }
  agent.setDriftGuard(resolveAgentGoalForDriftGuard(agent, ws, os), toDriftGuardRuntimeConfig(settings))
}

function syncDriftGuardForActiveAgents(
  ws: PepacooWorkspace,
  os: ByteOS,
  coordinator: Agent,
  settings: DriftGuardPluginSettings,
): void {
  for (const agent of coordinator.getAllActive()) {
    syncDriftGuardForAgent(agent, ws, os, settings)
  }
}

function updateDriftGuardPluginSetting(
  ws: PepacooWorkspace,
  patch: Partial<DriftGuardPluginSettings>,
): DriftGuardPluginSettings {
  const agentsCfg = ws.getAgentsConfig()
  const current = getDriftGuardPluginSettings(agentsCfg)
  const next: DriftGuardPluginSettings = { ...current, ...patch }
  ws.writeConfig('agents.json', {
    ...agentsCfg,
    plugins: {
      ...(agentsCfg.plugins ?? {}),
      'drift-guard': next,
    },
  })
  return next
}

function printPluginStatus(ws: PepacooWorkspace, coordinator: Agent): void {
  const settings = getDriftGuardPluginSettings(ws.getAgentsConfig())
  const activeCount = coordinator.getAllActive().filter((agent) => agent.getDriftGuardSnapshot()).length
  log(`${C.bold}插件${C.reset}`)
  divider()
  log(`  drift-guard  ${settings.enabled ? `${C.green}enabled${C.reset}` : `${C.dim}disabled${C.reset}`}  activeAgents=${activeCount}`)
  printDriftGuardPluginConfig(settings)
}

function printDriftGuardPluginConfig(settings: DriftGuardPluginSettings): void {
  log(`  ${C.dim}threshold=${settings.threshold ?? DEFAULT_DRIFT_GUARD_CONFIG.threshold}, preCheck=${settings.preCheckThreshold ?? DEFAULT_DRIFT_GUARD_CONFIG.preCheckThreshold}, window=${settings.windowSize ?? DEFAULT_DRIFT_GUARD_CONFIG.windowSize}, consecutive=${settings.consecutiveTurns ?? DEFAULT_DRIFT_GUARD_CONFIG.consecutiveTurns}, maxDelegations=${settings.maxDelegations ?? DEFAULT_DRIFT_GUARD_CONFIG.maxDelegations}, delegationMaxTurns=${settings.delegationMaxTurns ?? DEFAULT_DRIFT_GUARD_CONFIG.delegationMaxTurns}${C.reset}`)
}

function parseDriftGuardConfigKey(rawKey?: string): DriftGuardNumericKey | null {
  if (!rawKey) return null
  if (rawKey in DRIFT_GUARD_NUMERIC_KEYS) return rawKey as DriftGuardNumericKey
  return null
}

function parseDriftGuardConfigValue(key: DriftGuardNumericKey, rawValue?: string): number | null {
  if (!rawValue) {
    warn(`需要提供 ${key} 的数值`)
    return null
  }

  const parsed = Number(rawValue)
  if (!Number.isFinite(parsed)) {
    warn(`${key} 需要数值，收到: ${rawValue}`)
    return null
  }

  const rule = DRIFT_GUARD_NUMERIC_KEYS[key]
  const rounded = Math.round(parsed)
  if (rounded < rule.min || rounded > rule.max) {
    warn(`${key} 允许范围: ${rule.min}-${rule.max}`)
    return null
  }
  return rounded
}

function printDriftGuardPluginCommandHelp(): void {
  log('  /plugin list')
  log('  /plugin enable drift-guard')
  log('  /plugin disable drift-guard')
  log('  /plugin config drift-guard')
  log('  /plugin config drift-guard threshold 70')
}

function printDriftGuardStatus(coordinator: Agent, targetId?: string): void {
  const target = targetId ? coordinator.findById(targetId) : null
  const agents = (target ? [target] : coordinator.getAllActive())
    .map((agent) => ({ agent, snapshot: agent.getDriftGuardSnapshot() }))
    .filter((item): item is { agent: Agent; snapshot: NonNullable<ReturnType<Agent['getDriftGuardSnapshot']>> } => item.snapshot !== null)

  if (agents.length === 0) {
    info(targetId ? `Agent ${targetId} 未启用 DriftGuard` : '当前没有启用 DriftGuard 的活跃 Agent')
    return
  }

  log(`${C.bold}DriftGuard 状态${C.reset}`)
  divider()
  for (const { agent, snapshot } of agents) {
    const last = snapshot.lastAssessment
    log(`  ${C.bold}${agent.name}${C.reset} (${agent.id})`)
    log(`    goal: ${snapshot.mainGoal || '(将在下次运行时绑定当前任务)'}`)
    log(`    checks=${snapshot.totalChecks} consecutive=${snapshot.consecutiveDriftTurns} delegations=${snapshot.delegations}`)
    if (last) {
      log(`    last: score=${last.score} label=${last.label} delegate=${last.shouldDelegate ? 'yes' : 'no'} ${C.dim}${last.reason}${C.reset}`)
    }
  }
}

// ============================================================
//  终端内 Provider 交互式设置
// ============================================================

async function setupProviderInteractive(
  ws: PepacooWorkspace,
  options?: { forceInteractive?: boolean; preferredProviderName?: string },
): Promise<{ provider: ModelProvider; name: string }> {
  const providersCfg = ws.getProviders()
  const candidateNames = options?.preferredProviderName
    ? [options.preferredProviderName, ...getProviderCandidateNames(providersCfg).filter((name) => name !== options.preferredProviderName)]
    : getProviderCandidateNames(providersCfg)

  // 尝试已有配置
  if (!options?.forceInteractive) {
    for (const name of candidateNames) {
      try {
        const p = createProvider(providersCfg, name)
        providerCache.set(name, p)
        ok(`Provider "${name}" 已就绪`)
        return { provider: p, name }
      } catch {
        // 下一个
      }
    }
  }

  if (options?.preferredProviderName) {
    return configureProviderByNameInteractive(ws, providersCfg, options.preferredProviderName)
  }

  // 无可用 provider → 交互式配置
  log('')
  info('未检测到可用的 Provider，请进行配置')
  log(`  ${C.dim}1${C.reset} OpenRouter (推荐 — 支持数百个模型)`)
  log(`  ${C.dim}2${C.reset} GitHub Copilot (需要 Copilot 订阅)`)
  log(`  ${C.dim}3${C.reset} DeepSeek (官方 Anthropic 兼容入口)`)
  log(`  ${C.dim}4${C.reset} 自定义 OpenAI 兼容 API`)
  log(`  ${C.dim}5${C.reset} 自定义 Anthropic 兼容 API`)
  log('')

  const choice = await ask('选择 Provider [1/2/3/4/5]: ')

  switch (choice) {
    case '1':
    case 'openrouter':
    case '': {
      const apiKey = await ask('OpenRouter API Key: ')
      if (!apiKey) {
        err('需要 API Key')
        return setupProviderInteractive(ws, options)
      }
      providersCfg.providers.openrouter = { type: 'openrouter', apiKey }
      providersCfg.default = 'openrouter'
      ws.writeConfig('providers.json', providersCfg)
      const p = createOpenRouter(apiKey)
      providerCache.set('openrouter', p)
      ok('OpenRouter 已配置')
      return { provider: p, name: 'openrouter' }
    }
    case '2':
    case 'copilot': {
      let accessToken = ''
      while (!accessToken) {
        info('启动 GitHub OAuth 设备流认证...')
        try {
          const auth = await authenticateCopilot((userCode, uri) => {
            log('')
            log(`${C.bold}  请在浏览器打开:${C.reset} ${C.cyan}${uri}${C.reset}`)
            log(`${C.bold}  输入授权码:${C.reset}    ${C.yellow}${C.bold}${userCode}${C.reset}`)
            log('')
            info('等待授权完成...')
          })
          accessToken = auth.accessToken
        } catch (e) {
          err(`授权失败: ${e instanceof Error ? e.message : String(e)}`)
          if (!(await confirm('是否重试授权？'))) {
            info('跳过 Copilot，请选择其他 Provider')
            return setupProviderInteractive(ws)
          }
        }
      }
      providersCfg.providers.copilot = { type: 'copilot', token: accessToken }
      providersCfg.default = 'copilot'
      ws.writeConfig('providers.json', providersCfg)
      const p = createCopilot(accessToken)
      providerCache.set('copilot', p)
      ok('GitHub Copilot 授权成功！')
      return { provider: p, name: 'copilot' }
    }
    case '3':
    case 'deepseek': {
      const apiKey = await ask('DeepSeek API Key: ')
      if (!apiKey) {
        err('需要 API Key')
        return setupProviderInteractive(ws, options)
      }
      providersCfg.providers.deepseek = {
        type: 'anthropic-compatible',
        apiKey,
        baseUrl: 'https://api.deepseek.com/anthropic',
      }
      providersCfg.default = 'deepseek'
      ws.writeConfig('providers.json', providersCfg)
      const p = registerAnthropicProvider('deepseek', {
        apiKey,
        baseURL: 'https://api.deepseek.com/anthropic',
      })
      providerCache.set('deepseek', p)
      ok('DeepSeek 已配置（Anthropic 兼容）')
      return { provider: p, name: 'deepseek' }
    }
    case '4':
    case 'custom': {
      const baseUrl = await ask('API Base URL: ')
      const apiKey = await ask('API Key: ')
      const name = await ask('Provider 名称 [custom]: ') || 'custom'
      providersCfg.providers[name] = { type: 'openai-compatible', apiKey, baseUrl }
      providersCfg.default = name
      ws.writeConfig('providers.json', providersCfg)
      const p = registerProvider(name, { apiKey, baseURL: baseUrl })
      providerCache.set(name, p)
      ok(`${name} 已配置`)
      return { provider: p, name }
    }
    case '5':
    case 'anthropic': {
      const baseUrl = await ask('Anthropic API Base URL: ')
      const apiKey = await ask('API Key: ')
      const name = await ask('Provider 名称 [custom-anthropic]: ') || 'custom-anthropic'
      providersCfg.providers[name] = { type: 'anthropic-compatible', apiKey, baseUrl }
      providersCfg.default = name
      ws.writeConfig('providers.json', providersCfg)
      const p = registerAnthropicProvider(name, { apiKey, baseURL: baseUrl })
      providerCache.set(name, p)
      ok(`${name} 已配置`)
      return { provider: p, name }
    }
    default:
      err('无效选择')
      return setupProviderInteractive(ws, options)
  }
}

function inferProviderType(providerName: string): ProvidersConfig['providers'][string]['type'] {
  const lowered = providerName.toLowerCase()
  if (lowered.includes('copilot')) return 'copilot'
  if (lowered.includes('openrouter')) return 'openrouter'
  if (lowered.includes('deepseek') || lowered.includes('anthropic')) return 'anthropic-compatible'
  if (lowered.includes('banana')) return 'nano-banana'
  return 'openai-compatible'
}

async function configureProviderByNameInteractive(
  ws: PepacooWorkspace,
  providersCfg: ProvidersConfig,
  providerName: string,
): Promise<{ provider: ModelProvider; name: string }> {
  const existing = providersCfg.providers[providerName]
  const providerType = existing?.type ?? inferProviderType(providerName)

  switch (providerType) {
    case 'openrouter': {
      const apiKey = await ask(`${providerName} API Key: `)
      if (!apiKey) throw new Error(`Provider ${providerName} 需要 API Key`)
      providersCfg.providers[providerName] = { type: 'openrouter', apiKey }
      if (!providersCfg.default) providersCfg.default = providerName
      ws.writeConfig('providers.json', providersCfg)
      const provider = createOpenRouter(apiKey)
      providerCache.set(providerName, provider)
      ok(`${providerName} 已配置`)
      return { provider, name: providerName }
    }
    case 'copilot': {
      let accessToken = existing?.token ?? existing?.apiKey ?? ''
      if (!accessToken) {
        info(`启动 ${providerName} 的 GitHub OAuth 设备流认证...`)
        const auth = await authenticateCopilot((userCode, uri) => {
          log('')
          log(`${C.bold}  请在浏览器打开:${C.reset} ${C.cyan}${uri}${C.reset}`)
          log(`${C.bold}  输入授权码:${C.reset}    ${C.yellow}${C.bold}${userCode}${C.reset}`)
          log('')
          info('等待授权完成...')
        })
        accessToken = auth.accessToken
      }
      providersCfg.providers[providerName] = { type: 'copilot', token: accessToken }
      if (!providersCfg.default) providersCfg.default = providerName
      ws.writeConfig('providers.json', providersCfg)
      const provider = createCopilot(accessToken)
      providerCache.set(providerName, provider)
      ok(`${providerName} 已配置`)
      return { provider, name: providerName }
    }
    case 'openai-compatible': {
      const baseUrl = await ask(`API Base URL${existing?.baseUrl ? ` [${existing.baseUrl}]` : ''}: `) || existing?.baseUrl || ''
      const apiKey = await ask(`${providerName} API Key: `)
      if (!baseUrl || !apiKey) throw new Error(`Provider ${providerName} 需要 baseUrl 和 API Key`)
      providersCfg.providers[providerName] = { type: 'openai-compatible', apiKey, baseUrl }
      if (!providersCfg.default) providersCfg.default = providerName
      ws.writeConfig('providers.json', providersCfg)
      const provider = registerProvider(providerName, { apiKey, baseURL: baseUrl })
      providerCache.set(providerName, provider)
      ok(`${providerName} 已配置`)
      return { provider, name: providerName }
    }
    case 'anthropic-compatible': {
      const defaultBaseUrl = existing?.baseUrl || (providerName.toLowerCase().includes('deepseek') ? 'https://api.deepseek.com/anthropic' : '')
      const baseUrl = await ask(`Anthropic API Base URL${defaultBaseUrl ? ` [${defaultBaseUrl}]` : ''}: `) || defaultBaseUrl
      const apiKey = await ask(`${providerName} API Key: `)
      if (!baseUrl || !apiKey) throw new Error(`Provider ${providerName} 需要 baseUrl 和 API Key`)
      providersCfg.providers[providerName] = { type: 'anthropic-compatible', apiKey, baseUrl }
      if (!providersCfg.default) providersCfg.default = providerName
      ws.writeConfig('providers.json', providersCfg)
      const provider = registerAnthropicProvider(providerName, { apiKey, baseURL: baseUrl })
      providerCache.set(providerName, provider)
      ok(`${providerName} 已配置`)
      return { provider, name: providerName }
    }
    default:
      throw new Error(`Provider ${providerName} 的类型暂不支持交互配置: ${providerType}`)
  }
}

async function promptProvidersConfigInteractive(): Promise<ProvidersConfig | null> {
  const providers: ProvidersConfig = { default: '', providers: {} }

  info('配置全局 Provider 档案（回车或 0 完成）')
  while (true) {
    log(`  ${C.dim}类型: 1=OpenRouter 2=Copilot 3=DeepSeek(Anthropic) 4=自定义OpenAI 5=自定义Anthropic 0=完成${C.reset}`)
    const pChoice = await ask('添加 Provider: ')
    if (pChoice === '0' || !pChoice) break

    if (pChoice === '1') {
      const providerName = await ask('Provider 名称 [openrouter]: ') || 'openrouter'
      const apiKey = await ask('OpenRouter API Key: ')
      if (!apiKey) {
        warn('未输入 API Key，跳过该 Provider')
        continue
      }
      providers.providers[providerName] = { type: 'openrouter', apiKey }
      if (!providers.default) providers.default = providerName
      continue
    }

    if (pChoice === '2') {
      const providerName = await ask('Provider 名称 [copilot]: ') || 'copilot'
      const token = await ask('Copilot token (可留空，运行时再 OAuth): ')
      providers.providers[providerName] = token
        ? { type: 'copilot', token }
        : { type: 'copilot', token: '' }
      if (!providers.default) providers.default = providerName
      continue
    }

    if (pChoice === '3') {
      const providerName = await ask('Provider 名称 [deepseek]: ') || 'deepseek'
      const apiKey = await ask('DeepSeek API Key: ')
      if (!apiKey) {
        warn('未输入 API Key，跳过该 Provider')
        continue
      }
      providers.providers[providerName] = {
        type: 'anthropic-compatible',
        apiKey,
        baseUrl: 'https://api.deepseek.com/anthropic',
      }
      if (!providers.default) providers.default = providerName
      continue
    }

    if (pChoice === '4') {
      const providerName = await ask('Provider 名称: ')
      if (!providerName) {
        warn('需要 Provider 名称')
        continue
      }
      const baseUrl = await ask('API Base URL: ')
      const apiKey = await ask('API Key: ')
      if (!baseUrl || !apiKey) {
        warn('Base URL 和 API Key 都是必需的')
        continue
      }
      providers.providers[providerName] = { type: 'openai-compatible', apiKey, baseUrl }
      if (!providers.default) providers.default = providerName
      continue
    }

    if (pChoice === '5') {
      const providerName = await ask('Provider 名称: ')
      if (!providerName) {
        warn('需要 Provider 名称')
        continue
      }
      const baseUrl = await ask('Anthropic API Base URL: ')
      const apiKey = await ask('API Key: ')
      if (!baseUrl || !apiKey) {
        warn('Base URL 和 API Key 都是必需的')
        continue
      }
      providers.providers[providerName] = { type: 'anthropic-compatible', apiKey, baseUrl }
      if (!providers.default) providers.default = providerName
      continue
    }

    warn('无效选择，请输入 1/2/3/4/5/0')
  }

  const names = Object.keys(providers.providers)
  if (names.length === 0) return null

  if (names.length > 1) {
    log(`  ${C.dim}已添加 Provider: ${names.join(', ')}${C.reset}`)
    const selectedDefault = await ask(`默认 Provider [${providers.default}]: `)
    if (selectedDefault && providers.providers[selectedDefault]) {
      providers.default = selectedDefault
    }
  }

  return providers
}

// ============================================================
//  核心流程
// ============================================================

function doInit(projectPath: string): PepacooWorkspace {
  const ws = new PepacooWorkspace(projectPath)
  if (ws.isInitialized()) {
    info(`.pepapico/ 已存在，使用现有工作区`)
    return ws
  }
  ws.init()
  ok(`.pepapico/ 已创建于 ${ws.projectPath}`)
  return ws
}

/** 首次初始化 — 带模版选择 */
async function doInitWithTemplate(projectPath: string): Promise<PepacooWorkspace> {
  const ws = new PepacooWorkspace(projectPath)
  if (ws.isInitialized()) {
    info(`.pepapico/ 已存在，使用现有工作区`)
    return ws
  }
  ws.init()
  ok(`.pepapico/ 已创建于 ${ws.projectPath}`)

  // 自动尝试默认模版
  const globalCfg = readGlobalConfig()
  const defaultTpl = getTemplate(globalCfg.defaultTemplate)
  if (defaultTpl) {
    const hasKey = applyTemplateProviders(ws, defaultTpl)
    ok(`已应用模版 "${globalCfg.defaultTemplate}"`)
    if (hasKey) {
      info('模版中已包含 Provider 密钥，跳过手动配置')
      return ws
    }
  }

  // 没有有效 key → 交互式选择其他模版
  const templateName = await pickTemplate()
  if (templateName && templateName !== globalCfg.defaultTemplate) {
    const template = getTemplate(templateName)
    if (template) {
      applyTemplateProviders(ws, template)
      ok(`已应用模版 "${templateName}"`)
    }
  }

  return ws
}

function doScan(ws: PepacooWorkspace): ProjectScan {
  info(`扫描项目: ${ws.projectPath}`)
  const scan = ws.scanProject()
  ok(`扫描完成: ${scan.stats.totalFiles} 文件, ${scan.stats.totalDirs} 目录, ${(scan.stats.totalSizeBytes / 1024).toFixed(1)}KB`)

  const topExts = Object.entries(scan.stats.filesByExtension)
    .sort((a, b) => b[1] - a[1]).slice(0, 5)
    .map(([ext, count]) => `${ext}(${count})`).join(', ')
  log(`  ${C.dim}${topExts}${C.reset}`)

  ws.updateMeta({ alignmentStatus: 'scanned' })
  return scan
}

async function doAlign(
  ws: PepacooWorkspace, os: ByteOS, coordinator: Agent, scan: ProjectScan,
): Promise<string | null> {
  header('认知对齐')
  ws.updateMeta({ alignmentStatus: 'aligning' })
  info('正在分析项目结构...\n')

  let result: AgentLoopResult
  try {
    result = await runWithRetry(os, coordinator, `请分析以下项目，输出结构化认知报告：

${ws.formatScanForPrompt(scan)}

请输出（Markdown 格式）：
## 项目类型 / ## 技术栈 / ## 核心模块(3-8个) / ## 架构模式 / ## 入口文件 / ## 代码规模评估 / ## 关键发现(2-5个)

使用 file_read 工具阅读需要深入了解的文件。`, { context: ws.projectPath })
  } catch (e) {
    if (e instanceof StepBackError) {
      warn('已取消本轮认知对齐，返回上一步')
      return null
    }
    throw e
  }

  let cognition = result.response
  log('\n')
  divider()
  log(cognition)
  divider()

  if (!(await confirm('认知是否准确？(n 可补充修正)'))) {
    const fix = await ask('补充/修正: ')
    if (fix) {
      const r = await runWithRetry(os, coordinator, `用户修正: ${fix}\n\n原报告:\n${cognition}\n\n请更新。`)
      cognition = r.response
      log('\n')
      divider()
      log(cognition)
      divider()
    }
  }

  ws.saveCognition(cognition)
  const typeMatch = cognition.match(/##\s*项目类型\s*\n+([^\n#]+)/)
  const stackMatch = cognition.match(/语言:\s*(.+)/)
  ws.updateMeta({
    alignmentStatus: 'aligned',
    projectCognition: cognition.slice(0, 500),
    projectType: typeMatch?.[1]?.trim(),
    techStack: stackMatch?.[1]?.split(/[,，、]/).map((s) => s.trim()),
  })
  ok('认知对齐完成')
  return cognition
}

async function doPlan(
  ws: PepacooWorkspace, os: ByteOS, coordinator: Agent, cognition: string,
): Promise<SerializedGoalNode[]> {
  while (true) {
    header('目标规划')
    const userGoal = await ask('请描述你的任务/目标:\n  ')
    if (!userGoal) { warn('跳过规划'); return [] }

    log('')
    info('生成目标树...')

    let r: AgentLoopResult
    try {
      r = await runWithRetry(os, coordinator, `基于项目认知和需求，生成分层目标树。

## 项目认知
${cognition.slice(0, 2000)}

## 用户需求
${userGoal}

输出 JSON (用 \`\`\`json 包裹):
[{ "id":"goal-coordinator", "agentId":"coordinator", "goal":"总目标", "status":"active", "tags":["analysis","planning"],
   "children": [{ "id":"goal-worker-1", "agentId":"worker-1", "goal":"子目标", "status":"pending", "tags":["code"], "children":[] }] }]

规则: 根=coordinator, 子=worker, ≤3层深度, ≤5子节点, goal 要具体可执行。
tags 为可选数组，尽量从 [code, analysis, search, image, planning, docs, testing, runtime, coordination] 中选择最贴切的 1-3 个。
只输出 JSON。`, { context: ws.projectPath })
    } catch (e) {
      if (e instanceof StepBackError) {
        info('已返回目标输入节点，请重新描述任务')
        continue
      }
      throw e
    }

    let tree: SerializedGoalNode[] = []
    const m = r.response.match(/```json\s*([\s\S]*?)```/)
    try { tree = JSON.parse(m ? m[1] : r.response) } catch { err('解析失败'); return [] }

    log('\n')
    divider()
    printGoalTree(tree, 0)
    divider()

    if (!(await confirm('同意此目标树？'))) {
      const fix = await ask('修改意见: ')
      if (fix) {
        try {
          const f = await runWithRetry(os, coordinator, `修改意见: ${fix}\n原树:\n\`\`\`json\n${JSON.stringify(tree, null, 2)}\n\`\`\`\n输出更新后 JSON。`)
          const fm = f.response.match(/```json\s*([\s\S]*?)```/)
          try { tree = JSON.parse(fm ? fm[1] : f.response); log(''); divider(); printGoalTree(tree, 0); divider() } catch { warn('使用原树') }
        } catch (e) {
          if (e instanceof StepBackError) {
            info('已返回目标输入节点，请重新规划')
            continue
          }
          throw e
        }
      } else {
        continue
      }
    }

    ws.saveGoalTreeSnapshot(tree)
    ok('目标树已保存')
    return tree
  }
}

async function doDeploy(
  ws: PepacooWorkspace, os: ByteOS, coordinator: Agent,
  goalTree: SerializedGoalNode[],
  modelsCfg: ModelsConfig, agentsCfg: AgentsConfig,
): Promise<void> {
  header('部署子 Agent')

  interface WorkerTask { node: SerializedGoalNode; parentAgent: Agent; depth: number }
  const tasks: WorkerTask[] = []

  function collect(nodes: SerializedGoalNode[], parent: Agent, depth: number) {
    for (const node of nodes) {
      if (node.agentId === coordinator.id || node.agentId === 'coordinator') {
        os.manager.createGoal(coordinator.id, node.goal, [])
        if (node.children?.length) collect(node.children, coordinator, depth + 1)
      } else {
        tasks.push({ node, parentAgent: parent, depth })
      }
    }
  }
  collect(goalTree, coordinator, 1)

  if (!tasks.length) { info('无需创建子 Agent'); return }
  info(`将创建 ${tasks.length} 个子 Agent`)

  const workers: { agent: Agent; task: WorkerTask }[] = []
  for (const task of tasks) {
    const prompt = agentsCfg.workerPromptTemplate
      .replace('{{name}}', task.node.agentId)
      .replace('{{task}}', task.node.goal)
      + `\n\n${buildActualCliCommandGuidance()}`
    const selectedModel = resolveWorkerModelSelection(modelsCfg, task.node, task.depth)
    const resolvedModel = await ensureModelProviderReady(ws, selectedModel.modelId)

    let runtimeBinding = task.parentAgent.runtimeBinding
    const workTreeBinding = task.parentAgent.runtimeBinding?.worktree
    if (runtimeBinding) {
      runtimeBinding = {
        ...runtimeBinding,
        modelSelection: {
          modelId: selectedModel.modelId,
          assignedBy: selectedModel.assignedBy,
        },
        providerDeployment: runtimeBinding.providerDeployment?.providerKey === resolvedModel.definition.provider
          ? runtimeBinding.providerDeployment
          : undefined,
      }
    }


    const runtimeBindingPrompt = formatAgentRuntimeBindingForPrompt(runtimeBinding)
    const child = task.parentAgent.createChild({
      name: task.node.agentId, role: 'worker',
      systemPrompt: [
        prompt,
        `项目路径: ${ws.projectPath}`,
        runtimeBindingPrompt,
      ].filter(Boolean).join('\n\n'),
      provider: resolvedModel.provider, model: resolvedModel.definition.name,
      tools: task.parentAgent.tools.filter((tool) => tool.name !== 'sub_agent'),
      watchTags: [...agentsCfg.defaultWatchTags],
      autonomous: agentsCfg.autonomousDefaults,
      driftGuard: getDriftGuardSetupForGoal(agentsCfg, task.node.goal),
    })
    os.runtime.registerAgent(child)
    os.manager.register(child.id, child.role, child.getDepth())
    const childGoal = os.manager.createGoal(child.id, task.node.goal, [], task.parentAgent.id)

    if (workTreeBinding?.defaultWorkAreaId) {
      const childNode = workTreeBinding.kernel.delegateNode(workTreeBinding.nodeId, {
        name: task.node.agentId,
        goal: task.node.goal,
        grant: {
          workAreaIds: [workTreeBinding.defaultWorkAreaId],
          capabilities: ['read', 'summarize', 'index', 'write', 'create-task', 'delegate'],
          delegateScopes: [workTreeBinding.defaultWorkAreaId],
        },
        metadata: {
          goalNodeId: childGoal.id,
          agentId: child.id,
          agentName: child.name,
        },
      })

      runtimeBinding = {
        worktree: createWorkTreeBinding(
          workTreeBinding.kernel,
          childNode.id,
          workTreeBinding.defaultWorkAreaId,
        ),
        modelSelection: {
          modelId: selectedModel.modelId,
          assignedBy: selectedModel.assignedBy,
        },
        providerDeployment: ensureNodeProviderDeploymentBinding(
          ws,
          workTreeBinding.kernel,
          childNode.id,
          resolvedModel.definition.provider,
          resolvedModel.definition.name,
        ),
      }
    }

    if (runtimeBinding) {
      child.setRuntimeBinding(runtimeBinding)
    }

    workers.push({ agent: child, task })
    ok(`${C.bold}${task.node.agentId}${C.reset} (depth=${task.depth}): ${task.node.goal.slice(0, 60)}`)
  }

  ws.updateMeta({ alignmentStatus: 'deployed' })
  divider()
  printAgentTree(coordinator, 0)

  const topWorkers = workers.filter((w) => w.task.parentAgent === coordinator)
  const cog = ws.loadCognition() ?? ''

  while (true) {
    if (!(await confirm('立即执行任务？'))) {
      info('Agent 已创建，通过 /start 手动启动')
      return
    }

    let pendingWorkers = [...topWorkers]

    while (pendingWorkers.length > 0) {
      header('执行任务')
      info(`并行启动 ${pendingWorkers.length} 个 worker...\n`)

      const results = await Promise.allSettled(
        pendingWorkers.map((w) => runWithRetry(os, w.agent,
          `执行任务: ${w.task.node.goal}\n\n项目背景:\n${cog.slice(0, 1000)}\n\n使用工具完成，完成后简洁汇报。`,
          { context: ws.projectPath, interactiveRecovery: false })),
      )

      log('')
      divider()

      const failedWorkers: typeof pendingWorkers = []
      for (let i = 0; i < pendingWorkers.length; i++) {
        const w = pendingWorkers[i], r = results[i]
        if (r.status === 'fulfilled') {
          ok(`${C.bold}${w.agent.name}${C.reset}: ${r.value.response.slice(0, 120)}`)
          log(`  ${C.dim}tokens: ${r.value.totalTokens}, turns: ${r.value.turns}${C.reset}`)
        } else {
          failedWorkers.push(w)
          err(`${C.bold}${w.agent.name}${C.reset}: ${formatPromiseReason(r.reason)}`)
        }
      }

      if (failedWorkers.length === 0) {
        ws.saveGoalTreeSnapshot(serializeGoalTree(coordinator, os))
        ok('任务完成')
        return
      }

      const action = await chooseDeployRecoveryAction(failedWorkers)
      if (action === 'retry') {
        pendingWorkers = failedWorkers
        continue
      }
      if (action === 'switch_model') {
        const newModel = await promptForModelSelection(failedWorkers[0].agent)
        if (!newModel) continue
        for (const worker of failedWorkers) await applyModelSelection(worker.agent, newModel)
        pendingWorkers = failedWorkers
        continue
      }
      if (action === 'switch_provider') {
        await switchProviderForAgents(failedWorkers.map((worker) => worker.agent))
        pendingWorkers = failedWorkers
        continue
      }
      if (action === 'back') {
        info('已返回部署确认节点')
        break
      }
      info('保留当前结果，进入交互模式')
      return
    }
  }
}

function formatPromiseReason(reason: unknown): string {
  return reason instanceof Error ? reason.message : String(reason)
}

async function chooseDeployRecoveryAction(
  failedWorkers: { agent: Agent; task: { node: SerializedGoalNode } }[],
): Promise<'retry' | 'switch_model' | 'switch_provider' | 'back' | 'continue'> {
  log('')
  warn(`有 ${failedWorkers.length} 个 worker 执行失败`)
  for (const worker of failedWorkers.slice(0, 5)) {
    log(`  ${C.dim}- ${worker.agent.name}: ${worker.task.node.goal.slice(0, 60)}${C.reset}`)
  }
  log(`  ${C.dim}1${C.reset} 重试失败 worker`)
  log(`  ${C.dim}2${C.reset} 更换模型后重试失败 worker`)
  log(`  ${C.dim}3${C.reset} 修复当前模型的 Provider 凭证后重试失败 worker`)
  log(`  ${C.dim}4${C.reset} 返回部署确认节点`)
  log(`  ${C.dim}5${C.reset} 保留现状，进入交互模式`)

  while (true) {
    const choice = await ask('选择恢复动作 [1/2/3/4/5]: ')
    switch (choice || '1') {
      case '1': return 'retry'
      case '2': return 'switch_model'
      case '3': return 'switch_provider'
      case '4': return 'back'
      case '5': return 'continue'
      default:
        warn('无效选择，请重新输入 1/2/3/4/5')
    }
  }
}

// ============================================================
//  给协调者挂载 sub_agent 工具（自动调用子 agent）
// ============================================================

function attachSubAgentTool(coordinator: Agent, ws: PepacooWorkspace, os: ByteOS) {
  const modelCatalog = new Map<string, { modelId: string; providerKey: string; provider: ModelProvider; modelName: string }>()
  const modelsCfg = ws.getModels()

  for (const [modelId, definition] of Object.entries(modelsCfg.models)) {
    try {
      const provider = createProviderByName(ws, definition.provider)
      modelCatalog.set(modelId, {
        modelId,
        providerKey: definition.provider,
        provider,
        modelName: definition.name,
      })
    } catch { /* skip */ }
  }

  const subTool = createSubAgentTool(coordinator, modelCatalog, modelsCfg.worker.modelId)
  const idx = coordinator.tools.findIndex((t) => t.name === 'sub_agent')
  if (idx !== -1) coordinator.tools[idx] = subTool
  else coordinator.tools.push(subTool)
}

// ============================================================
//  辅助函数
// ============================================================

function printGoalTree(nodes: SerializedGoalNode[], depth: number): void {
  for (const node of nodes) {
    const indent = '  '.repeat(depth)
    const icon = node.status === 'active' ? '▶' : node.status === 'completed' ? '✓' : '○'
    const color = node.status === 'active' ? C.green : node.status === 'completed' ? C.dim : C.yellow
    const tags = deriveGoalNodeTags(node)
    const tagLabel = tags.length > 0 ? ` ${C.dim}[${tags.join(', ')}]${C.reset}` : ''
    log(`${indent}${color}${icon}${C.reset} ${C.bold}${node.agentId}${C.reset}: ${node.goal}${tagLabel}`)
    if (node.children?.length) printGoalTree(node.children, depth + 1)
  }
}

function printAgentTree(agent: Agent, depth: number): void {
  const indent = '  '.repeat(depth)
  const icon = agent.role === 'coordinator' ? '🎯' : '🔧'
  const s = agent.status === 'idle' ? C.green + 'idle' : agent.status === 'running' ? C.yellow + 'run' : C.dim + agent.status
  log(`${indent}${icon} ${C.bold}${agent.name}${C.reset} (${s}${C.reset}) [${[...agent.watchTags].slice(0, 3).join(',')}]`)
  for (const child of agent.children) printAgentTree(child, depth + 1)
}

function printWorkTreeWithAgents(): void {
  if (!session) return
  const kernel = session.workTreeKernel
  const rootNode = kernel.getRootNode()
  const permissionNode = getCliPermissionNode()
  const permissionNodeId = permissionNode?.id ?? rootNode.id
  const snapshot = kernel.snapshot()

  log(`${C.bold}WorkTree${C.reset} ${C.dim}${snapshot.rootServer.name} / ${snapshot.rootServer.mode}${C.reset}`)
  divider()

  const printNode = (node: WorkNode, depth: number): void => {
    const indent = '  '.repeat(depth)
    const agent = resolveAgentForWorkNode(node)
    const goalNode = resolveGoalNodeForWorkNode(node)
    const areas = kernel.listAreasForNode(node.id)
    const markers = [
      node.id === permissionNodeId ? 'perm' : '',
      node.id === session!.cliView.focusedNodeId ? 'focus' : '',
    ].filter(Boolean)
    const markerText = markers.length ? ` ${C.dim}[${markers.join(', ')}]${C.reset}` : ''
    const progress = `${node.progress.status}:${node.progress.percent}%`
    const agentText = agent
      ? `${agent.name} ${agent.status} model=${getAgentAssignedModelId(agent) ?? agent.model ?? 'unknown'}`
      : 'no-local-agent'
    const goalStatus = goalNode ? ` goal=${goalNode.status}` : ''
    log(`${indent}- ${C.bold}${node.name}${C.reset} ${C.dim}(${node.id})${C.reset}${markerText}`)
    log(`${indent}  goal: ${node.goal}`)
    log(`${indent}  progress: ${progress}${goalStatus}`)
    log(`${indent}  agent: ${agentText}`)
    log(`${indent}  grant: caps=${node.grant.capabilities.join(',') || '(none)'} areas=${node.grant.workAreaIds.length}`)
    if (areas.length > 0) {
      log(`${indent}  areas:`)
      for (const area of areas) {
        const current = area.id === session!.cliView.activeWorkAreaId ? ` ${C.green}<current>${C.reset}` : ''
        log(`${indent}    - ${area.name} ${C.dim}(${area.id})${C.reset}${current} ${area.progress.status}:${area.progress.percent}%`)
      }
    }
    for (const child of kernel.listChildren(node.id)) {
      printNode(child, depth + 1)
    }
  }

  printNode(rootNode, 0)
}

function serializeGoalTree(agent: Agent, os: ByteOS): SerializedGoalNode[] {
  const g = os.manager.getGoal(agent.id)
  return [{ id: g?.id ?? `goal-${agent.id}`, agentId: agent.id, goal: g?.goal ?? agent.name,
    status: g?.status ?? 'pending', tags: [], children: agent.children.map((c) => serializeGoalTree(c, os)[0]).filter(Boolean) }]
}

function serializeGoalNodeFromGoal(goal: import('./index.ts').GoalNode): SerializedGoalNode {
  return { id: goal.id, agentId: goal.agentId, goal: goal.goal, status: goal.status,
    tags: [], children: goal.children.map(serializeGoalNodeFromGoal) }
}

function countGoalNodes(nodes: SerializedGoalNode[]): number {
  return nodes.reduce((a, n) => a + 1 + countGoalNodes(n.children ?? []), 0)
}

// ============================================================
//  创建 Session
// ============================================================

async function createSession(projectPath: string, isNew?: boolean, serviceClient?: RuntimeServiceClientDescriptor): Promise<Session> {
  detachRuntimeServiceAttachment()
  const ws = isNew ? await doInitWithTemplate(projectPath) : doInit(projectPath)
  const meta = ws.getMeta()
  const workTreeStore = ws.getWorkTreeStore()
  const hadPersistedWorkTree = workTreeStore.exists()
  const workTreeKernel = ws.createOrRestoreWorkTreeKernel({
    projectId: meta.projectPath,
    name: meta.projectName,
    rootNode: {
      name: `${meta.projectName}-tree-root`,
      goal: `托管项目 ${meta.projectName}`,
    },
  })
  const workTreeRootDir = workTreeStore.rootDir

  if (hadPersistedWorkTree) {
    info(`已从 tree root 恢复工作树: ${workTreeRootDir}`)
  } else {
    ok(`已创建 tree root: ${workTreeRootDir}`)
  }

  const permsCfg = ws.getPermissions()

  const os = new ByteOS({
    autoApproveLevel: permsCfg.autoApproveLevel,
    onEvent: (event) => {
      if (event.type === 'progress' && event.content) process.stdout.write(event.content)
      else if (event.type === 'tool_call') mgrLog(`${C.cyan}${event.agentId}${C.reset} → ${C.yellow}${event.toolName}${C.reset}${formatToolCallLabel(event.toolName, event.input)}`)
      else if (event.type === 'tool_result' && event.error) mgrLog(`${C.red}✗ ${event.agentId} ${event.toolName}: ${event.output.slice(0, 120)}${C.reset}`)
      else if (event.type === 'status_change') mgrLog(`${event.agentId}: ${C.dim}${event.from}${C.reset} → ${C.bold}${event.to}${C.reset}`)
      else if (event.type === 'child_created') mgrLog(`${C.green}+ 子Agent${C.reset} ${event.childId} ← ${event.parentId}`)
      else if (event.type === 'child_done') mgrLog(`${C.green}✓ 子完成${C.reset} ${event.notification.agentId}`)
      else if (event.type === 'drift_delegated') mgrLog(`${C.magenta}↺ DriftGuard${C.reset} ${event.agentId} → ${event.childId} (${event.label}:${event.score})`)
      else if (event.type === 'recycled') mgrLog(`${C.dim}♻ 回收${C.reset} ${event.agentId}`)
    },
    onPermissionRequest: (req) => {
      warn(`权限请求: [${req.risk}] ${req.description}`)
      os.permissionGuard.resolve(req.id, { action: 'allow' })
    },
  })

  // 挂载 AgentManager 事件日志
  os.manager.setEventHandler((event) => {
    switch (event.type) {
      case 'goal_created':
        mgrLog(`${C.green}◉ 目标创建${C.reset} [${event.node.agentId}] ${event.node.goal.slice(0, 80)}`)
        break
      case 'goal_status_changed':
        mgrLog(`◎ 目标状态 ${event.nodeId}: ${C.dim}${event.from}${C.reset} → ${C.bold}${event.to}${C.reset}`)
        break
      case 'escalation_started':
        mgrLog(`${C.yellow}⚡ 上报${C.reset} ${event.request.fromAgentId}: ${event.request.reason.slice(0, 80)}`)
        break
      case 'escalation_reached_root':
        mgrLog(`${C.red}⚡ 到达根节点${C.reset} ${event.request.reason.slice(0, 60)}`)
        break
      case 'needs_human_decision':
        mgrLog(`${C.bgYellow}${C.bold} 需要人工决策 ${C.reset} ${event.pending.suggestion.rationale.slice(0, 80)}`)
        break
      case 'sibling_suspended':
        mgrLog(`${C.yellow}⏸ 挂起${C.reset} ${event.siblingId} ← ${event.reason.slice(0, 60)}`)
        break
      case 'sibling_resumed':
        mgrLog(`${C.green}▶ 恢复${C.reset} ${event.siblingId}`)
        break
      case 'plan_diff_applied':
        mgrLog(`${C.cyan}📋 计划变更已应用${C.reset}`)
        break
    }
  })

  const modelsCfg = ws.getModels()
  const agentsCfg = ws.getAgentsConfig()
  const coordinatorModel = await ensureModelProviderReady(ws, modelsCfg.coordinator.modelId)
  const projectArea = ensureProjectWorkArea(ws, workTreeKernel)
  const rootNode = workTreeKernel.getRootNode()

  const coordinator = os.createAgent({
    name: `${meta.projectName}-coordinator`,
    role: 'coordinator',
    systemPrompt: buildCoordinatorSystemPrompt(agentsCfg.coordinatorPrompt, ws),
    provider: coordinatorModel.provider, model: coordinatorModel.definition.name,
    builtinTools: true,
    watchTags: ['agent:wake', 'fs:watch', 'project:analyze'],
    runtimeBinding: {
      worktree: createWorkTreeBinding(workTreeKernel, rootNode.id, projectArea.id),
      modelSelection: {
        modelId: coordinatorModel.modelId,
        assignedBy: 'coordinator',
      },
      providerDeployment: ensureNodeProviderDeploymentBinding(
        ws,
        workTreeKernel,
        rootNode.id,
        coordinatorModel.definition.provider,
        coordinatorModel.definition.name,
      ),
      authority: createTreeAuthorityBinding(),
      actor: createCurrentCliActorBinding(),
    },
  })

  syncDriftGuardForAgent(coordinator, ws, os, getDriftGuardPluginSettings(agentsCfg))

  ws.updateMeta({ coordinatorId: coordinator.id })
  ok(`顶层 Agent: ${coordinator.name} (${coordinatorModel.modelId} -> ${coordinator.model})`)

  const sess: Session = {
    ws,
    os,
    coordinator,
    workTreeKernel,
    workTreeRootDir,
    cliView: {
      focusedNodeId: rootNode.id,
      activeWorkAreaId: projectArea.id,
    },
    chatMode: 'agent',
    pendingAttachments: [],
    environment: {
      mode: 'local-project',
      label: meta.projectName,
      entry: ws.projectPath,
      nodeRole: 'root',
    },
  }
  session = sess
  syncSessionRuntimeIdentity()
  const localService = attachRuntimeToLocalRootService(serviceClient ?? { clientKind: 'shell-console', clientLabel: 'Pepa Shell' })

  // 挂载 sub_agent 工具
  attachSubAgentTool(coordinator, ws, os)
  attachPortalControlTool(coordinator)
  attachPepaControlTool(coordinator)
  if (restoreCoordinatorConversationMemory(ws, coordinator)) {
    ok('已恢复对话记忆')
  }

  // 记录到全局最近项目
  addRecentProject(ws.projectPath, meta.projectName)
  if (localService) ok(`本地 root-service: ${localService.serverId}`)

  return sess
}

// ============================================================
//  完整启动流程
// ============================================================

async function fullStart(projectPath: string): Promise<void> {
  showSplash(projectPath)
  const sess = await createSession(projectPath, true)
  const { ws, os, coordinator } = sess
  const modelsCfg = ws.getModels()
  const agentsCfg = ws.getAgentsConfig()

  divider()
  const scan = doScan(ws)

  // 空文件夹检测 — 跳过认知对齐，直接收集需求
  if (scan.stats.totalFiles === 0) {
    header('空项目检测')
    info('检测到空文件夹，跳过项目认知对齐')
    log(`  ${C.dim}这是一个全新的项目，请描述你想要构建的内容${C.reset}\n`)
    const requirement = await ask('请描述项目需求:\n  ')
    if (!requirement) { warn('未提供需求，进入交互模式'); await interactiveLoop(); return }

    // 直接进入目标规划（把用户需求作为"认知"）
    const cognition = `# 空项目\n\n## 用户需求\n${requirement}\n\n## 项目路径\n${ws.projectPath}\n\n这是一个空目录，需要从零开始创建所有文件。`
    ws.saveCognition(cognition)
    ws.updateMeta({ alignmentStatus: 'aligned', projectCognition: requirement.slice(0, 500) })

    const goalTree = await doPlan(ws, os, coordinator, cognition)
    if (goalTree.length > 0) {
      await doDeploy(ws, os, coordinator, goalTree, modelsCfg, agentsCfg)
    }
    await interactiveLoop()
    return
  }

  const cognition = await doAlign(ws, os, coordinator, scan)
  if (!cognition) {
    await interactiveLoop()
    return
  }
  const goalTree = await doPlan(ws, os, coordinator, cognition)
  if (goalTree.length > 0) {
    await doDeploy(ws, os, coordinator, goalTree, modelsCfg, agentsCfg)
  }
  await interactiveLoop()
}

// ============================================================
//  恢复流程
// ============================================================

async function resumeProject(projectPath: string): Promise<void> {
  showSplash(projectPath)
  const sess = await createSession(projectPath)
  const { ws, os, coordinator } = sess
  const meta = ws.getMeta()
  const modelsCfg = ws.getModels()
  const agentsCfg = ws.getAgentsConfig()

  info(`恢复: ${meta.projectName} (${meta.alignmentStatus})`)

  const cognition = ws.loadCognition()
  if (cognition) {
    ok('已将历史项目认知注入项目 prompt')
  }

  const savedGoals = ws.loadLatestGoalTree()
  if (savedGoals) ok(`已加载目标树 (${countGoalNodes(savedGoals)} 节点)`)

  if (meta.alignmentStatus === 'not_started' || meta.alignmentStatus === 'scanning') {
    const scan = doScan(ws)
    const cog = await doAlign(ws, os, coordinator, scan)
    if (!cog) { await interactiveLoop(); return }
    const tree = await doPlan(ws, os, coordinator, cog)
    if (tree.length) await doDeploy(ws, os, coordinator, tree, modelsCfg, agentsCfg)
  } else if (meta.alignmentStatus === 'scanned') {
    const scan = ws.readConfig<ProjectScan>('cognition/latest-scan.json')
    const cog = await doAlign(ws, os, coordinator, scan)
    if (!cog) { await interactiveLoop(); return }
    const tree = await doPlan(ws, os, coordinator, cog)
    if (tree.length) await doDeploy(ws, os, coordinator, tree, modelsCfg, agentsCfg)
  } else if (meta.alignmentStatus === 'aligned') {
    const tree = await doPlan(ws, os, coordinator, cognition ?? '')
    if (tree.length) await doDeploy(ws, os, coordinator, tree, modelsCfg, agentsCfg)
  }

  await interactiveLoop()
}

// ============================================================
//  启动教程
// ============================================================

function showTutorial(): void {
  const globalDir = resolveGlobalDir()
  log(`
${C.bold}${C.cyan}╔══════════════════════════════════════════════════════════╗
║              PepaPico 完整启动教程                       ║
╚══════════════════════════════════════════════════════════╝${C.reset}

${C.bold}一、安装与环境${C.reset}

  前置条件:
    - Node.js >= 22.6.0（需要 --experimental-strip-types）
    - npm

  安装:
    ${C.cyan}git clone <repo>${C.reset}
    ${C.cyan}cd Byte_cp${C.reset}
    ${C.cyan}npm install${C.reset}

${C.bold}二、全局配置（首次使用自动创建）${C.reset}

  全局配置目录: ${C.yellow}${globalDir}${C.reset}
  结构:
    ${C.dim}${globalDir}/
      config.json           ← 全局设置
      templates/            ← 项目配置模版
        default/
          template.json     ← 模版元信息
          providers.json    ← Provider + API Key
          models.json       ← 模型配置${C.reset}

  指针文件: ${C.yellow}~/.pepapico-pointer${C.reset}
    ${C.dim}存储全局配置目录的实际路径，支持重定向${C.reset}

  环境变量: ${C.yellow}PEPAPICO_HOME${C.reset}
    ${C.dim}设置后优先使用该路径作为全局配置目录${C.reset}

${C.bold}三、创建项目模版（可选，推荐先做）${C.reset}

  模版用于复用 Provider 凭证和模型配置：

  方式 1 — 命令行交互创建:
    ${C.cyan}/template create my-team${C.reset}
    ${C.dim}按提示添加 Provider、API Key、选择模型${C.reset}

  方式 2 — 从已有项目导出:
    ${C.cyan}/template export my-team${C.reset}
    ${C.dim}将当前 .pepapico/ 配置导出为可复用模版${C.reset}

  方式 3 — 手动编辑:
    ${C.dim}直接编辑 ${globalDir}/templates/<名称>/providers.json${C.reset}

${C.bold}四、托管项目${C.reset}

  PepaPico 采用“本地项目 = 集成 root server + 本地默认客户端”的运行方式：
    ${C.dim}载入项目存档后，本进程先恢复/启动根 worktree server，再把当前终端作为唯一本地玩家接入。${C.reset}
    ${C.dim}这样后续开放到局域网/多人模式时，不需要推翻单人运行结构，只是把同一个 server 暴露出去。${C.reset}

  CLI 现在按项目启动页组织：
    ${C.cyan}npm run pico${C.reset}                    ← 打开项目启动页
    ${C.cyan}npm run pico -- D:\my-project${C.reset}   ← 直接进入指定本地项目
    ${C.cyan}npm run pico -- --join 127.0.0.1:42712${C.reset} ← 协作项目入口预览

  启动页语义:
    ${C.dim}本地项目 = 读取/搭建当前项目 WorkTree 后进入 root 节点。${C.reset}
    ${C.dim}协作项目 = 先进入 visitor 节点，再由对方 root server 分流。${C.reset}
    ${C.dim}运行中可用 /launcher 回到启动页切换环境。${C.reset}

  启动新项目:
    ${C.cyan}npm run pico${C.reset}                    ← 打开启动器
    ${C.cyan}npm run pico -- D:\\my-project${C.reset}   ← 托管指定项目

  首次启动流程:
    1. 选择配置模版（若有多个）
    2. 设置 Provider（OpenRouter / GitHub Copilot / 自定义）
    3. 扫描项目结构
    4. 认知对齐（AI 分析项目）
    5. 目标规划（用户描述任务 → AI 生成目标树）
    6. 部署子 Agent → 执行任务
    7. 进入交互式 REPL

  恢复已有项目:
    ${C.dim}如果 .pepapico/ 已存在，等价于载入同一个项目状态并恢复上次 server 状态${C.reset}

${C.bold}五、Provider 配置说明${C.reset}

  ${C.green}OpenRouter (推荐):${C.reset}
    访问 ${C.cyan}https://openrouter.ai/keys${C.reset} 获取 API Key
    支持数百个模型（Claude, GPT, Gemini, Llama...）

  ${C.green}GitHub Copilot:${C.reset}
    需要 GitHub Copilot 订阅
    启动时自动打开浏览器 OAuth 授权

  ${C.green}自定义 OpenAI 兼容 API:${C.reset}
    任何兼容 OpenAI API 格式的服务
    提供 Base URL 和 API Key

${C.bold}六、全局配置管理命令${C.reset}

  ${C.cyan}/config${C.reset}                    查看全局配置摘要
  ${C.cyan}/config relocate <path>${C.reset}    修改全局配置指向（不移动文件）
  ${C.cyan}/config migrate <path>${C.reset}     移动全局配置到新位置
  ${C.cyan}/config pack [output]${C.reset}      打包导出为 JSON
  ${C.cyan}/config unpack <file>${C.reset}      从打包文件恢复
  ${C.cyan}/user${C.reset}                      查看当前登录用户与已保存账号
  ${C.cyan}/user switch${C.reset}               切换或登录另一个账号

${C.bold}六点五、Provider JSON 编辑${C.reset}

  ${C.cyan}/provider${C.reset}                  查看当前项目 Provider 配置
  ${C.cyan}/provider edit${C.reset}             在当前终端打开内置 JSON 编辑器
  ${C.cyan}/provider reload${C.reset}           重载当前会话的 Provider 配置
  ${C.dim}注释样例文件为 .pepapico/providers.example.jsonc${C.reset}

${C.bold}六点六、会话重启${C.reset}

  ${C.cyan}/restart${C.reset}                   重启当前项目会话
  ${C.cyan}/reload${C.reset}                    /restart 的别名

${C.bold}六点六五、局域网私有协作${C.reset}

  ${C.cyan}/lan${C.reset}                       查看当前私有协作状态
  ${C.cyan}/lan host [port] [listenHost]${C.reset} 启用局域网 invite-only 模式
  ${C.cyan}/lan invite <label> [role] [hours]${C.reset} 生成私有邀请令牌
  ${C.cyan}/lan revoke <inviteId>${C.reset}    撤销邀请
  ${C.cyan}/lan stop${C.reset}                  停用局域网私有协作
  ${C.dim}当前版本不会自动开放公网；握手固定为 RSA-4096，后续传输策略固定为 AES-256-GCM。${C.reset}

${C.bold}六点七、模型目录与调度${C.reset}

  ${C.cyan}/model${C.reset}                     查看模型目录、角色分配与 override
  ${C.cyan}/model add <id> <provider> <name>${C.reset} 添加模型定义
  ${C.cyan}/model set <id> <field> <value>${C.reset} 更新模型属性
  ${C.cyan}/model use <id> [target]${C.reset}  切换 coordinator/worker/scanner
  ${C.cyan}/model override depth <n> <id>${C.reset} 设置深度路由
  ${C.cyan}/model override tag <tag> <id>${C.reset}  设置标签路由

${C.bold}六点七五、对话模式、附件与记忆${C.reset}

  ${C.cyan}/mode agent|ask|plan${C.reset}      切换 agent 执行、ask 纯问答、plan 只读规划
  ${C.cyan}/agent /ask /plan${C.reset}         模式快捷切换
  ${C.cyan}/attach <path>${C.reset}            将本地文件加入下一轮对话；文本会内联
  ${C.cyan}/attach list|clear${C.reset}        查看或清空待发送附件
  ${C.cyan}/memory${C.reset}                   查看 MEMORY.md、topic files 与 CLAUDE 指令
  ${C.cyan}/memory edit [file]${C.reset}       交互式编辑 MEMORY.md 或 topic file
  ${C.cyan}/memory archive <topic> <note>${C.reset} 归档长期记忆到 topic file
  ${C.cyan}/compact [focus]${C.reset}          压缩当前 focused authority agent 的上下文

${C.bold}六点八、内建插件与命令字典${C.reset}

  ${C.cyan}/plugin list${C.reset}               查看内建插件状态
  ${C.cyan}/plugin enable drift-guard${C.reset} 启用 DriftGuard 偏航守卫
  ${C.cyan}/plugin disable drift-guard${C.reset} 关闭 DriftGuard 偏航守卫
  ${C.cyan}/plugin config drift-guard threshold 70${C.reset} 调整 DriftGuard 参数
  ${C.cyan}/drift${C.reset}                     查看所有 Agent 的 DriftGuard 状态
  ${C.cyan}/help [query]${C.reset}              按命令名/首字母/说明搜索帮助
  ${C.cyan}/dictionary [query]${C.reset}        默认在新终端打开命令搜索器
  ${C.cyan}/dictionary_win [query]${C.reset}    在当前终端执行命令搜索器
  ${C.cyan}npm run dict -- --query pga${C.reset} 从仓库根目录直接启动独立搜索器

${C.bold}七、模版管理命令${C.reset}

  ${C.cyan}/template${C.reset}                  列出所有模版
  ${C.cyan}/template create [name]${C.reset}    交互式创建模版
  ${C.cyan}/template export [name]${C.reset}    从当前项目导出
  ${C.cyan}/template apply [name]${C.reset}     应用模版到当前项目
  ${C.cyan}/template delete <name>${C.reset}    删除模版
  ${C.cyan}/template default <name>${C.reset}   设置默认模版

${C.bold}八、项目目录结构${C.reset}

  ${C.dim}my-project/
    .pepapico/
      workspace.json      ← 项目元信息
      providers.json      ← Provider 凭证（可从模版生成）
      models.json         ← 模型映射
      agents.json         ← Agent 行为配置
      permissions.json    ← 权限策略
      scan.json           ← 扫描规则
      cognition/          ← AI 认知结果
      snapshots/          ← 目标树快照
      archives/           ← Agent 记忆归档${C.reset}

${C.bold}九、日常工作流${C.reset}

  ${C.cyan}npm run pico${C.reset}               ← 打开启动器
  ${C.dim}在 REPL 中直接对话，AI 自动创建子 Agent 执行任务${C.reset}
  ${C.cyan}/env${C.reset}                       ← 查看当前项目环境与节点身份
  ${C.cyan}/launcher${C.reset}                  ← 回到启动页切换环境
  ${C.cyan}/project ~/project${C.reset}         ← 切换到本地项目
  ${C.cyan}/join 127.0.0.1:42712${C.reset}      ← 协作项目入口预览
  ${C.cyan}/lan host${C.reset}                  ← 切到 NAS 风格的局域网私有协作
  ${C.cyan}/lan invite teammate operator 24${C.reset} ← 签发 24 小时操作型邀请
  ${C.cyan}/cd ~/other-project${C.reset}        ← 切换到另一个项目
  ${C.cyan}/restart${C.reset}                   ← 重启当前项目会话
  ${C.cyan}/template export snapshot${C.reset}  ← 保存当前配置为模版
  ${C.cyan}/config pack backup.json${C.reset}   ← 备份全局配置
  ${C.cyan}/exit${C.reset}                      ← 保存状态并退出
`)
}

// ============================================================
//  可嵌入 Terminal Runtime API
// ============================================================

export async function openPepaPicoTerminalRuntime(
  projectPath: string,
  options?: RuntimeServiceClientDescriptor,
): Promise<PepaPicoRuntimeOpenResult> {
  const captured = await capturePepaPicoOutput(async () => {
    initGlobalConfig()
    embeddedRuntimeMode = true
    try {
      const runtimeSession = await createSession(resolve(projectPath), undefined, options)
      return runtimeSession
    } finally {
      embeddedRuntimeMode = false
    }
  })

  return {
    session: captured.value,
    snapshot: createPepaPicoRuntimeSnapshot(),
    output: captured.output,
  }
}

export async function runPepaPicoTerminalInput(
  input: string,
  options?: PepaPicoTerminalInputOptions,
): Promise<PepaPicoTerminalInputResult> {
  try {
    embeddedRuntimeMode = true
    const captured = await capturePepaPicoOutput(
      () => dispatchPepaPicoTerminalInput(input.trim(), options),
      options?.onOutputChunk,
    )
    return {
      ...captured.value,
      output: captured.output || captured.value.output,
    }
  } catch (error) {
    if (!session) throw error
    return {
      kind: 'command',
      output: error instanceof Error ? error.message : String(error),
      snapshot: createPepaPicoRuntimeSnapshot(),
    }
  } finally {
    embeddedRuntimeMode = false
  }
}

export function restorePepaPicoConversation(agentId: string, messages: ChatMessage[]): PepaPicoRuntimeSnapshot {
  if (!session) throw new Error('无活跃 PepaPico runtime session')
  const agent = getAllRuntimeAgents().find((entry) => entry.id === agentId)
  if (!agent) throw new Error(`未找到会话 agent: ${agentId}`)
  agent.messages = cloneChatMessages(messages)
  saveCoordinatorConversationMemory(session.ws, agent)
  return createPepaPicoRuntimeSnapshot()
}

export function focusPepaPicoWorkspace(nodeId: string, requestedAreaId?: string): PepaPicoRuntimeSnapshot {
  if (!session) throw new Error('无活跃 PepaPico runtime session')
  const authorizationReason = getCliAuthorizationBlockReason()
  if (authorizationReason) throw new Error(authorizationReason)
  const activeAreaId = session.cliView.activeWorkAreaId
  const focusedNodeId = session.cliView.focusedNodeId
  const permissionNode = getCliPermissionNode()
  if (!permissionNode) throw new Error('当前账号尚未绑定可用的项目权限节点')

  const targetNode = session.workTreeKernel.getNode(nodeId)
  if (!targetNode) throw new Error(`目标节点不存在: ${nodeId}`)

  const readableAreas = listReadableAreasForNode(permissionNode.id, targetNode.id)
  if (readableAreas.length === 0) {
    throw new Error(`当前权限节点无法直接操作 ${targetNode.id} 的任何工作区`)
  }

  let targetArea = requestedAreaId
    ? readableAreas.find((area) => area.id === requestedAreaId)
    : undefined

  if (!targetArea && requestedAreaId) {
    throw new Error(`节点 ${targetNode.id} 下不存在可读工作区: ${requestedAreaId}`)
  }

  if (!targetArea && focusedNodeId === targetNode.id) {
    targetArea = readableAreas.find((area) => area.id === activeAreaId)
  }

  if (!targetArea) targetArea = readableAreas[0]

  setCliFocusedWorkspace(targetNode.id, targetArea.id)
  saveCurrentSessionSnapshot()
  return createPepaPicoRuntimeSnapshot()
}

export function getPepaPicoRuntimeSnapshot(): PepaPicoRuntimeSnapshot {
  return createPepaPicoRuntimeSnapshot()
}

async function dispatchPepaPicoTerminalInput(
  trimmed: string,
  options?: PepaPicoTerminalInputOptions,
): Promise<PepaPicoTerminalInputResult> {
  if (!session) throw new Error('无活跃 PepaPico runtime session')
  if (!trimmed) return createPepaPicoTerminalResult('noop')

  syncRuntimeServiceAttachment()
  if (activeRuntimeServiceAttachment) {
    touchLocalRootServiceClient(session.ws.projectPath, activeRuntimeServiceAttachment.clientId)
  }
  if (trimmed.startsWith('/')) recordLocalRootServiceCommand(session.ws.projectPath, trimmed)

  const { ws, os, coordinator } = session
  syncSessionRuntimeIdentity()
  const authorizationReason = getCliAuthorizationBlockReason()

  if (!trimmed.startsWith('/')) {
    if (authorizationReason) {
      warn(authorizationReason)
      return createPepaPicoTerminalResult('blocked')
    }
    const target = resolveFocusedAuthorityAgent()
    if (!target) throw new Error('无法解析当前聚焦节点 authority agent')
    if (target.fallback && target.node.id !== session.workTreeKernel.getRootNode().id) {
      warn(`当前聚焦节点 ${target.node.name} 没有本地 authority agent，已回退到 root coordinator`)
    }

    const beforeMessages = cloneChatMessages(target.agent.messages)
    const result = await runAuthorityAgentTurn(os, target.agent, formatCliUserMessageForAgent(trimmed), {
      mode: session.chatMode,
      context: await buildCoordinatorRunContext(ws, session.workTreeKernel, target.agent),
      signal: options?.signal,
    })
    if (result.abortedBySignal) {
      target.agent.messages = beforeMessages
      return createPepaPicoTerminalResult('chat', {
        response: '已停止当前运行。',
        totalTokens: result.totalTokens,
        turns: result.turns,
        toolUses: result.toolUses,
        durationMs: result.durationMs,
        beforeMessages,
        afterMessages: beforeMessages,
        agentId: target.agent.id,
        agentName: target.agent.name,
        nodeId: target.node.id,
        nodeName: target.node.name,
        aborted: true,
      })
    }
    const afterMessages = cloneChatMessages(target.agent.messages)
    log('\n' + result.response)
    log(`${C.dim}  [tokens: ${result.totalTokens}, turns: ${result.turns}]${C.reset}`)
    saveCoordinatorConversationMemory(ws, target.agent)
    session.pendingAttachments = []
    if (coordinator.children.length > 0) {
      ws.saveGoalTreeSnapshot(serializeGoalTree(coordinator, os))
    }

    return createPepaPicoTerminalResult('chat', {
      response: result.response,
      totalTokens: result.totalTokens,
      turns: result.turns,
      toolUses: result.toolUses,
      durationMs: result.durationMs,
      beforeMessages,
      afterMessages,
      agentId: target.agent.id,
      agentName: target.agent.name,
      nodeId: target.node.id,
      nodeName: target.node.name,
    })
  }

  const [cmd, ...args] = trimmed.slice(1).split(/\s+/)
  const command = cmd.toLowerCase()
  if (authorizationReason && !isAuthorizationFreeCommand(command)) {
    warn(authorizationReason)
    return createPepaPicoTerminalResult('blocked')
  }

  switch (command) {
    case 'exit': case 'quit': case 'q':
      saveCurrentSessionSnapshot()
      ok('状态已保存')
      return createPepaPicoTerminalResult('exit')

    case 'tree':
      printWorkTreeWithAgents()
      return createPepaPicoTerminalResult('command')

    case 'agents':
      printAgentTree(coordinator, 0)
      return createPepaPicoTerminalResult('command')

    case 'goals': {
      const goals = os.manager.getGoalTree()
      if (goals.length) printGoalTree(goals.map(serializeGoalNodeFromGoal), 0)
      else info('目标树为空')
      return createPepaPicoTerminalResult('command')
    }

    case 'status':
      printEmbeddedRuntimeStatus(ws, os, coordinator)
      return createPepaPicoTerminalResult('command')

    case 'memory':
      if (isInteractiveMemoryCommand(args)) return blockEmbeddedCommand('/memory edit/append/archive 需要多行交互，请先用 /memory show 或提供完整参数')
      await handleMemoryCommand(args)
      return createPepaPicoTerminalResult('command')

    case 'mode': {
      const nextMode = args[0] as ChatMode | undefined
      if (!nextMode) { printChatModeHelp(); return createPepaPicoTerminalResult('command') }
      if (!['agent', 'ask', 'plan'].includes(nextMode)) { warn('用法: /mode <agent|ask|plan>'); return createPepaPicoTerminalResult('command') }
      setChatMode(nextMode)
      return createPepaPicoTerminalResult('command')
    }

    case 'agent':
      setChatMode('agent')
      return createPepaPicoTerminalResult('command')

    case 'ask':
      setChatMode('ask')
      return createPepaPicoTerminalResult('command')

    case 'plan':
      setChatMode('plan')
      return createPepaPicoTerminalResult('command')

    case 'attach':
      handleAttachCommand(args)
      return createPepaPicoTerminalResult('command')

    case 'compact': {
      const focus = args.join(' ').trim()
      const target = resolveFocusedAuthorityAgent()
      const summary = compactCoordinatorConversation(ws, target?.agent ?? coordinator, focus || undefined)
      if (!summary) info('当前没有可压缩的会话历史')
      else {
        ok('已压缩当前会话上下文，并写入 .pepapico/memory/compact-history.md')
        log(truncatePromptText(summary, 1200))
      }
      return createPepaPicoTerminalResult('command')
    }

    case 'env': case 'world':
      printCurrentWorldSummary()
      return createPepaPicoTerminalResult('command')

    case 'node':
      if ((args[0] ?? '').toLowerCase() === 'goal' && (args[1] ?? '').toLowerCase() === 'ai') return blockEmbeddedCommand('/node goal ai 需要交互式输入；GUI 中请用 /node goal force <newGoal>')
      await handleNodeCommand(args)
      return createPepaPicoTerminalResult('command')

    case 'kg': case 'knowledge':
      handleKnowledgeGraphCommand(args)
      return createPepaPicoTerminalResult('command')

    case 'portal':
      if (isInteractivePortalCommand(args)) return blockEmbeddedCommand('/portal handshake response/verify 需要隐藏口令输入，GUI 嵌入终端暂不直接执行')
      await handlePortalCommand(args)
      return createPepaPicoTerminalResult('command')

    case 'server':
      await handleServerCommand(args)
      return createPepaPicoTerminalResult('command')

    case 'join': case 'collab':
      await enterCollaborationProject(args.join(' '))
      return createPepaPicoTerminalResult('command')

    case 'provider': {
      const sub = args[0]
      if (!sub || sub === 'list' || sub === 'show') showProviderSummary(ws)
      else if (sub === 'reload') reloadProviderConfig(ws)
      else if (sub === 'edit') return blockEmbeddedCommand('/provider edit 会接管当前终端，GUI 中请直接编辑 .pepapico/providers.json 后执行 /provider reload')
      else {
        log('  /provider          查看当前项目 Provider 配置')
        log('  /provider reload   重载当前会话的 Provider 配置')
      }
      return createPepaPicoTerminalResult('command')
    }

    case 'lan':
      if ((args[0] ?? '').toLowerCase() === 'password' && (args[1] ?? '').toLowerCase() === 'set') return blockEmbeddedCommand('/lan password set 需要隐藏输入，GUI 嵌入终端暂不直接执行')
      await handleLanCommand(ws, args)
      return createPepaPicoTerminalResult('command')

    case 'plugin':
      await dispatchEmbeddedPluginCommand(ws, os, coordinator, args)
      return createPepaPicoTerminalResult('command')

    case 'drift':
      printDriftGuardStatus(coordinator, args[0])
      return createPepaPicoTerminalResult('command')

    case 'model':
      if ((args[0] ?? '').toLowerCase() === 'add' && args.length < 4) return blockEmbeddedCommand('/model add 在 GUI 中需要完整参数：/model add <modelId> <provider> <modelName>')
      await handleModelCommand(ws, coordinator, args)
      return createPepaPicoTerminalResult('command')

    case 'scan': {
      const scan = doScan(ws)
      log(`  ${C.dim}关键文件: ${scan.keyFiles.map((f) => f.path).join(', ')}${C.reset}`)
      return createPepaPicoTerminalResult('command')
    }

    case 'wake':
      if (args[0]) {
        const woken = await os.wakeAgent(args[0], 'user', args.slice(1).join(' ') || 'manual')
        log(woken ? `  已唤醒 ${args[0]}` : '  唤醒失败')
      } else warn('用法: /wake <agentId>')
      return createPepaPicoTerminalResult('command')

    case 'recycle':
      if (args[0]) {
        const mem = os.recycleAgent(coordinator.id, args[0])
        if (mem) {
          ok(`已回收 ${mem.agentName}`)
          log(`  ${C.dim}摘要: ${mem.summary.slice(0, 120)}${C.reset}`)
          ws.saveArchive(mem.agentId, mem)
        } else err('回收失败')
      } else warn('用法: /recycle <agentId>')
      return createPepaPicoTerminalResult('command')

    case 'usage':
      log(os.printUsageReport())
      return createPepaPicoTerminalResult('command')

    case 'help': case 'h': case '?':
      showReplHelp(args.join(' '))
      return createPepaPicoTerminalResult('command')

    case 'config':
      if (['migrate', 'unpack'].includes((args[0] ?? '').toLowerCase())) return blockEmbeddedCommand('/config migrate/unpack 需要确认交互，请在传统 CLI 中执行')
      dispatchEmbeddedConfigCommand(args)
      return createPepaPicoTerminalResult('command')

    case 'user': case 'account': {
      const sub = args[0] ?? 'show'
      if (sub === 'show' || sub === 'status') printCurrentPicoUserSummary()
      else return blockEmbeddedCommand('/user switch/login 需要账号密码交互，请在传统 CLI 中执行')
      return createPepaPicoTerminalResult('command')
    }

    case 'template': case 'tpl':
      if (args.length > 0) return blockEmbeddedCommand('/template 的写入/应用流程包含确认或交互，当前 GUI 嵌入终端先保留只读入口')
      dispatchEmbeddedTemplateList()
      return createPepaPicoTerminalResult('command')

    case 'launcher': case 'home': case 'worlds': case 'leave': case 'project': case 'cd': case 'open': case 'switch': case 'restart': case 'reload': case 'dictionary': case 'dict': case 'diictionary': case 'dictionary_win': case 'dictionary-win': case 'tutorial':
      return blockEmbeddedCommand(`/${command} 会切换进程、启动外部窗口或进入交互流程，GUI 载体内暂不直接接管`)

    default:
      warn(`未知命令: /${command}`)
      info('按 /help 查询可用命令')
      return createPepaPicoTerminalResult('command')
  }
}

function enrichWorkTreeSnapshotWithRuntimeDetails(
  state: WorkTreeState,
  authorization: CliProjectAuthorization,
): WorkTreeState {
  if (!session) return state
  const permissionNode = authorization.permissionNodeId
    ? session.workTreeKernel.getNode(authorization.permissionNodeId)
    : null
  const permissionCapabilitySet = new Set(permissionNode?.grant.capabilities ?? [])
  const permissionNodeFullAuthority = permissionNode
    ? isFullAuthorityNode(session.workTreeKernel, permissionNode)
    : false
  const permissionNodeCanIntervene = permissionNode
    ? permissionNodeFullAuthority || permissionNode.grant.capabilities.includes('intervene')
    : false
  for (const node of Object.values(state.nodes)) {
    const agent = resolveAgentForWorkNode(node)
    const metadata = { ...(node.metadata ?? {}) }
    if (agent) {
      metadata.agentId = agent.id
      metadata.agentName = agent.name
      const modelId = getAgentAssignedModelId(agent)
      if (modelId) metadata.agentModelId = modelId
      if (agent.model) metadata.agentModelName = agent.model
      const provider = getAgentProviderLabel(agent)
      if (provider) metadata.agentProvider = provider
    }

    const providerDeployment = Object.values(state.providers).find((deployment) => deployment.ownerNodeId === node.id)
    if (providerDeployment && typeof metadata.agentProvider !== 'string') {
      metadata.agentProvider = providerDeployment.providerKey
    }
    if (providerDeployment?.defaultModel && typeof metadata.agentModelName !== 'string') {
      metadata.agentModelName = providerDeployment.defaultModel
    }

    const withinPermissionScope = authorization.authorized && !!permissionNode && isNodeSelfOrDescendantOf(node.id, permissionNode.id)
    const readableAreas = withinPermissionScope && permissionNode
      ? listReadableAreasForNode(permissionNode.id, node.id)
      : []
    const effectiveCapabilities = withinPermissionScope
      ? node.grant.capabilities.filter((capability) => permissionCapabilitySet.has(capability))
      : []
    const effectiveInterventions = authorization.authorized
      ? authorization.allowedInterventions.filter((capability) => {
        if (capability === 'view') return readableAreas.length > 0 || node.id === permissionNode?.id
        return withinPermissionScope && permissionNodeCanIntervene
      })
      : []
    metadata.currentAccountAccess = {
      accountId: authorization.accountId,
      accountLabel: authorization.accountLabel,
      accountRole: authorization.role,
      authorized: authorization.authorized,
      source: authorization.source,
      reason: authorization.reason ?? null,
      permissionNodeId: authorization.permissionNodeId,
      permissionNodeLabel: authorization.permissionNodeLabel,
      withinPermissionScope,
      readableAreaCount: readableAreas.length,
      readableAreaIds: readableAreas.map((area) => area.id),
      effectiveCapabilities,
      allowedInterventions: effectiveInterventions,
      canSelectModel: withinPermissionScope && (permissionNodeFullAuthority || effectiveCapabilities.includes('select-model')),
    }
    node.metadata = Object.keys(metadata).length > 0 ? metadata : undefined
  }
  return state
}

function createPepaPicoRuntimeSnapshot(): PepaPicoRuntimeSnapshot {
  if (!session) throw new Error('无活跃 PepaPico runtime session')
  const meta = session.ws.getMeta()
  const authorization = getCurrentCliAuthorization() ?? resolveCurrentCliProjectAuthorization()
  const focusedNode = getCliFocusedNode() ?? session.workTreeKernel.getRootNode()
  const permissionNode = getCliPermissionNode()
  const modelId = getAgentAssignedModelId(session.coordinator, 'coordinator')
  const focusedAgent = resolveAgentForWorkNode(focusedNode)
  const focusedNodeModelId = focusedAgent
    ? getAgentAssignedModelId(focusedAgent)
    : getStoredNodeModelId(focusedNode)
  const focusedNodeModelName = focusedAgent
    ? (focusedAgent.model ?? '')
    : getStoredNodeModelName(focusedNode)
  const focusedNodeCanSelectModel = authorization.authorized && canCliPermissionNodeSelectModelForNode(focusedNode)
  const workTreeState = enrichWorkTreeSnapshotWithRuntimeDetails(session.workTreeKernel.snapshot(), authorization)
  return {
    projectPath: session.ws.projectPath,
    projectName: meta.projectName,
    chatMode: session.chatMode,
    accountId: authorization.accountId,
    accountLabel: authorization.accountLabel,
    accountRole: authorization.role,
    accountAuthorized: authorization.authorized,
    accountAuthorizationSource: authorization.source,
    accountAuthorizationReason: authorization.reason ?? null,
    allowedInterventions: [...authorization.allowedInterventions],
    modelId,
    modelName: session.coordinator.model ?? '',
    focusedNodeModelId,
    focusedNodeModelName,
    focusedNodeCanSelectModel,
    focusedNodeId: focusedNode.id,
    focusedNodeName: focusedNode.name,
    permissionNodeId: permissionNode?.id ?? null,
    permissionNodeLabel: authorization.permissionNodeLabel,
    activeWorkAreaId: session.cliView.activeWorkAreaId,
    pendingAttachments: session.pendingAttachments.length,
    pendingAttachmentNames: session.pendingAttachments.map((attachment) => attachment.name),
    pendingAttachmentItems: session.pendingAttachments.map((attachment) => ({
      id: attachment.id,
      name: attachment.name,
      path: attachment.path,
      size: attachment.size,
      kind: attachment.kind,
      mime: attachment.mime,
      addedAt: attachment.addedAt,
    })),
    workTreeState,
  }
}

function createPepaPicoTerminalResult(kind: PepaPicoTerminalInputKind, patch: Omit<Partial<PepaPicoTerminalInputResult>, 'kind' | 'snapshot' | 'output'> = {}): PepaPicoTerminalInputResult {
  return {
    kind,
    output: '',
    ...patch,
    snapshot: createPepaPicoRuntimeSnapshot(),
  }
}

function blockEmbeddedCommand(message: string): PepaPicoTerminalInputResult {
  warn(message)
  return createPepaPicoTerminalResult('blocked')
}

function cloneChatMessages(messages: ChatMessage[]): ChatMessage[] {
  return JSON.parse(JSON.stringify(messages)) as ChatMessage[]
}

function emitCapturedChunk(chunks: string[], chunk: string, onChunk?: (chunk: string) => void): void {
  chunks.push(chunk)
  const visibleChunk = stripAnsi(chunk)
  if (!visibleChunk) return
  try {
    onChunk?.(visibleChunk)
  } catch {
    // ignore consumer callback failures
  }
}

async function capturePepaPicoOutput<T>(
  operation: () => Promise<T> | T,
  onChunk?: (chunk: string) => void,
): Promise<{ value: T; output: string }> {
  const chunks: string[] = []
  const originalLog = console.log
  const originalError = console.error
  const stdout = process.stdout as NodeJS.WriteStream & { write: (...args: unknown[]) => boolean }
  const originalStdoutWrite = stdout.write.bind(process.stdout)

  console.log = (...args: unknown[]) => {
    emitCapturedChunk(chunks, `${args.map((arg) => typeof arg === 'string' ? arg : String(arg)).join(' ')}\n`, onChunk)
  }
  console.error = (...args: unknown[]) => {
    emitCapturedChunk(chunks, `${args.map((arg) => typeof arg === 'string' ? arg : String(arg)).join(' ')}\n`, onChunk)
  }
  stdout.write = ((chunk: unknown, encoding?: unknown, callback?: unknown): boolean => {
    emitCapturedChunk(chunks, Buffer.isBuffer(chunk) ? chunk.toString('utf-8') : String(chunk), onChunk)
    if (typeof encoding === 'function') encoding()
    if (typeof callback === 'function') callback()
    return true
  }) as typeof stdout.write

  try {
    const value = await operation()
    return { value, output: stripAnsi(chunks.join('')).trimEnd() }
  } finally {
    console.log = originalLog
    console.error = originalError
    stdout.write = originalStdoutWrite as typeof stdout.write
  }
}

function isInteractiveMemoryCommand(args: string[]): boolean {
  const sub = (args[0] ?? '').toLowerCase()
  if (sub === 'edit') return true
  if ((sub === 'append' || sub === 'archive') && args.length <= 2) return true
  return false
}

function isInteractivePortalCommand(args: string[]): boolean {
  return (args[0] ?? '').toLowerCase() === 'handshake' && ['response', 'verify'].includes((args[1] ?? '').toLowerCase())
}

function printEmbeddedRuntimeStatus(ws: PepacooWorkspace, os: ByteOS, coordinator: Agent): void {
  const s = os.getRuntimeStatus()
  const currentModelId = getAgentAssignedModelId(coordinator, 'coordinator') ?? 'unknown'
  const collaboration = ws.getCollaborationConfig()
  const memory = ws.loadAutoMemory()
  const carryover = ws.loadConversationMemory()
  const authority = coordinator.runtimeBinding?.authority
  const actor = coordinator.runtimeBinding?.actor
  log('  Mode: local client / integrated root server')
  log(`  Project: ${session!.environment.label} (${session!.environment.nodeRole})`)
  log(`  Agent: ${s.totalAgents} (idle=${s.idleAgents} run=${s.runningAgents} auto=${s.autonomousAgents})`)
  log(`  Chat Mode: ${session!.chatMode}`)
  log(`  Attachments: ${session!.pendingAttachments.length}`)
  log(`  信号: total=${s.signalBusStats.totalSignals} active=${s.signalBusStats.activeListeners}`)
  log(`  Provider: ${getAgentProviderLabel(coordinator)}, Model: ${currentModelId} -> ${coordinator.model}`)
  log(`  Collaboration: ${collaboration.enabled ? `${collaboration.mode} ${collaboration.advertisedAddresses?.[0] ?? `${collaboration.listenHost}:${collaboration.port}`}` : 'off'}`)
  log(`  WorkTree Root: ${session!.workTreeRootDir}`)
  log(`  WorkTree Nodes: ${Object.keys(session!.workTreeKernel.snapshot().nodes).length}`)
  log(`  Memory: ${relative(ws.projectPath, memory.entrypointPath) || memory.entrypointPath} topics=${memory.topicFiles.length} recent=${carryover?.recentMessages.length ?? 0}`)
  if (authority) log(`  Authority: ${authority.mode} provider=${authority.providerOwner} model=${authority.modelOwner} helper=${authority.helperCarrierEnabled ? 'on' : 'off'}`)
  if (actor) log(`  Actor: ${actor.subject.displayName ?? actor.subject.id} (${actor.source}${actor.email ? ` / ${actor.email}` : ''}${actor.role ? ` / ${actor.role}` : ''})`)
  log(`  DriftGuard: ${getDriftGuardPluginSettings(ws.getAgentsConfig()).enabled ? 'on' : 'off'}`)
}

async function dispatchEmbeddedPluginCommand(ws: PepacooWorkspace, os: ByteOS, coordinator: Agent, args: string[]): Promise<void> {
  const sub = args[0] ?? 'list'
  const pluginName = args[1]
  if (sub === 'list') {
    printPluginStatus(ws, coordinator)
    return
  }
  if (sub === 'config') {
    if (pluginName !== 'drift-guard') { warn('当前只支持内建插件 drift-guard'); return }
    const settings = getDriftGuardPluginSettings(ws.getAgentsConfig())
    const key = parseDriftGuardConfigKey(args[2])
    const rawValue = args[3]
    if (!args[2] || args[2] === 'show') {
      log(`${C.bold}drift-guard 配置${C.reset}`)
      divider()
      printDriftGuardPluginConfig(settings)
      info('可配置项: threshold, preCheckThreshold, windowSize, consecutiveTurns, maxDelegations, delegationMaxTurns')
      return
    }
    if (!key) { warn(`未知配置项: ${args[2]}`); return }
    if (!rawValue) { info(`drift-guard.${key} = ${settings[key] ?? DEFAULT_DRIFT_GUARD_CONFIG[key]}`); return }
    const parsed = parseDriftGuardConfigValue(key, rawValue)
    if (parsed === null) return
    const nextSettings = updateDriftGuardPluginSetting(ws, { [key]: parsed } as Partial<DriftGuardPluginSettings>)
    if (nextSettings.enabled) syncDriftGuardForActiveAgents(ws, os, coordinator, nextSettings)
    ok(`drift-guard.${key} 已更新为 ${parsed}`)
    return
  }
  if (sub === 'enable' || sub === 'disable') {
    if (pluginName !== 'drift-guard') { warn('当前只支持内建插件 drift-guard'); return }
    const enabled = sub === 'enable'
    const settings = updateDriftGuardPluginSetting(ws, { enabled })
    syncDriftGuardForActiveAgents(ws, os, coordinator, settings)
    ok(`drift-guard 已${enabled ? '启用' : '禁用'}`)
    return
  }
  printDriftGuardPluginCommandHelp()
}

function dispatchEmbeddedConfigCommand(args: string[]): void {
  const sub = args[0]
  if (!sub || sub === 'show') {
    const summary = getGlobalSummary()
    log(`  ${C.bold}全局配置目录:${C.reset} ${summary.globalDir}`)
    log(`  ${C.bold}Provider 档案:${C.reset} ${summary.providerProfileCount}`)
    log(`  ${C.bold}模版数量:${C.reset}     ${summary.templateCount}`)
    log(`  ${C.bold}默认模版:${C.reset}     ${summary.defaultTemplate}`)
    log(`  ${C.bold}最近项目:${C.reset}     ${summary.recentProjects.length}`)
    return
  }
  if (sub === 'relocate') {
    const newPath = args.slice(1).join(' ')
    if (!newPath) { warn('用法: /config relocate <新路径>'); return }
    try { ok(`已将全局配置指向: ${relocate(newPath)}`) } catch (error) { err(`重定向失败: ${error instanceof Error ? error.message : String(error)}`) }
    return
  }
  if (sub === 'pack') {
    const output = args[1] || 'pepapico-config.json'
    const absOutput = resolve(output)
    try { packConfig(absOutput); ok(`已打包到: ${absOutput}`) } catch (error) { err(`打包失败: ${error instanceof Error ? error.message : String(error)}`) }
    return
  }
  log('  /config               显示全局配置')
  log('  /config relocate <p>  修改配置目录指向')
  log('  /config pack [out]    打包导出配置')
}

function dispatchEmbeddedTemplateList(): void {
  const names = listTemplates()
  if (names.length === 0) { info('无模版'); return }
  const gcfg = readGlobalConfig()
  for (const name of names) {
    const t = getTemplate(name)
    const marker = name === gcfg.defaultTemplate ? `${C.green}●${C.reset}` : `${C.dim}○${C.reset}`
    const desc = t?.description ? ` ${C.dim}— ${t.description}${C.reset}` : ''
    const providerNames = t ? Object.keys(t.providers.providers).join(', ') : ''
    log(`  ${marker} ${C.bold}${name}${C.reset}${desc}`)
    if (providerNames) log(`    ${C.dim}providers: ${providerNames}${C.reset}`)
  }
}

// ============================================================
//  交互式 REPL
// ============================================================

async function interactiveLoop(): Promise<void> {
  if (!session) { err('无活跃会话'); return }
  const { ws, os, coordinator } = session

  header('交互模式')
  printInteractiveCommandSummary()
  log('')

  const prompt = () => formatReplPrompt(ws)

  while (true) {
    const input = await new Promise<string>((res) => {
      setLiveCommandHintContext(true, prompt)
      rl.question(prompt(), (answer) => {
        clearLiveCommandHintArea()
        setLiveCommandHintContext(false, null)
        res(answer)
      })
    })
    const trimmed = input.trim()
    if (!trimmed) continue
    syncSessionRuntimeIdentity()

    if (trimmed.startsWith('/')) {
      const [cmd, ...args] = trimmed.slice(1).split(/\s+/)

      switch (cmd) {
        case 'exit': case 'quit': case 'q':
          saveCurrentSessionSnapshot()
          ok('状态已保存，再见！')
          rl.close()
          process.exit(0)
          break

        case 'tree':
          printWorkTreeWithAgents()
          break

        case 'agents':
          printAgentTree(coordinator, 0)
          break

        case 'goals': {
          const goals = os.manager.getGoalTree()
          if (goals.length) printGoalTree(goals.map(serializeGoalNodeFromGoal), 0)
          else info('目标树为空')
          break
        }

        case 'status': {
          const s = os.getRuntimeStatus()
          const currentModelId = getAgentAssignedModelId(coordinator, 'coordinator') ?? 'unknown'
          const collaboration = ws.getCollaborationConfig()
          const memory = ws.loadAutoMemory()
          const carryover = ws.loadConversationMemory()
          const authority = coordinator.runtimeBinding?.authority
          const actor = coordinator.runtimeBinding?.actor
          log('  Mode: local client / integrated root server')
          log(`  Project: ${session!.environment.label} (${session!.environment.nodeRole})`)
          log(`  Agent: ${s.totalAgents} (idle=${s.idleAgents} run=${s.runningAgents} auto=${s.autonomousAgents})`)
          log(`  Chat Mode: ${session!.chatMode}`)
          log(`  Attachments: ${session!.pendingAttachments.length}`)
          log(`  信号: total=${s.signalBusStats.totalSignals} active=${s.signalBusStats.activeListeners}`)
          log(`  Provider: ${getAgentProviderLabel(coordinator)}, Model: ${currentModelId} -> ${coordinator.model}`)
          log(`  Collaboration: ${collaboration.enabled ? `${collaboration.mode} ${collaboration.advertisedAddresses?.[0] ?? `${collaboration.listenHost}:${collaboration.port}`}` : 'off'}`)
          log(`  WorkTree Root: ${session!.workTreeRootDir}`)
          log(`  WorkTree Nodes: ${Object.keys(session!.workTreeKernel.snapshot().nodes).length}`)
          log(`  Memory: ${relative(ws.projectPath, memory.entrypointPath) || memory.entrypointPath} topics=${memory.topicFiles.length} recent=${carryover?.recentMessages.length ?? 0}`)
          if (authority) {
            log(`  Authority: ${authority.mode} provider=${authority.providerOwner} model=${authority.modelOwner} helper=${authority.helperCarrierEnabled ? 'on' : 'off'}`)
          }
          if (actor) {
            log(`  Actor: ${actor.subject.displayName ?? actor.subject.id} (${actor.source}${actor.email ? ` / ${actor.email}` : ''}${actor.role ? ` / ${actor.role}` : ''})`)
          }
          log(`  DriftGuard: ${getDriftGuardPluginSettings(ws.getAgentsConfig()).enabled ? 'on' : 'off'}`)
          break
        }

        case 'memory': {
          await handleMemoryCommand(args)
          break
        }

        case 'mode': {
          const nextMode = args[0] as ChatMode | undefined
          if (!nextMode) { printChatModeHelp(); break }
          if (!['agent', 'ask', 'plan'].includes(nextMode)) {
            warn('用法: /mode <agent|ask|plan>')
            break
          }
          setChatMode(nextMode)
          break
        }

        case 'agent': {
          setChatMode('agent')
          break
        }

        case 'ask': {
          setChatMode('ask')
          break
        }

        case 'plan': {
          setChatMode('plan')
          break
        }

        case 'attach': {
          handleAttachCommand(args)
          break
        }

        case 'compact': {
          const focus = args.join(' ').trim()
          const target = resolveFocusedAuthorityAgent()
          const summary = compactCoordinatorConversation(ws, target?.agent ?? coordinator, focus || undefined)
          if (!summary) {
            info('当前没有可压缩的会话历史')
            break
          }
          ok('已压缩当前会话上下文，并写入 .pepapico/memory/compact-history.md')
          log(truncatePromptText(summary, 1200))
          break
        }

        case 'env': case 'world':
          printCurrentWorldSummary()
          break

        case 'node':
          await handleNodeCommand(args)
          break

        case 'portal':
          await handlePortalCommand(args)
          break

        case 'server':
          await handleServerCommand(args)
          break

        case 'launcher': case 'home': case 'worlds': case 'leave': {
          saveCurrentSessionSnapshot()
          providerCache.clear()
          session = null
          await launcherLoop()
          return
        }

        case 'project': {
          const target = args.join(' ') || await ask('本地项目目录 [当前目录]: ')
          saveCurrentSessionSnapshot()
          providerCache.clear()
          session = null
          await openLocalProjectEnvironment(target || '.')
          return
        }

        case 'join': case 'collab': {
          await enterCollaborationProject(args.join(' '))
          break
        }

        case 'user': case 'account': {
          const sub = args[0] ?? 'show'
          if (sub === 'show' || sub === 'status') {
            printCurrentPicoUserSummary()
          } else if (sub === 'switch' || sub === 'login') {
            await runPicoUserSwitchFlow()
          } else {
            log(`  /user          查看当前登录用户与已保存账号`)
            log(`  /user switch   切换或登录另一个账号`)
          }
          break
        }

        case 'provider': {
          const sub = args[0]
          if (!sub || sub === 'list' || sub === 'show') {
            showProviderSummary(ws)
          } else if (sub === 'edit') {
            await openProviderConfigEditor(ws)
          } else if (sub === 'reload') {
            reloadProviderConfig(ws)
          } else {
            log(`  /provider          查看当前项目 Provider 配置`)
            log(`  /provider edit     在当前终端打开内置 JSON 编辑器`)
            log(`  /provider reload   重载当前会话的 Provider 配置`)
          }
          break
        }

        case 'lan':
          await handleLanCommand(ws, args)
          break

        case 'plugin': {
          const sub = args[0] ?? 'list'
          const pluginName = args[1]
          if (sub === 'list') {
            printPluginStatus(ws, coordinator)
          } else if (sub === 'config') {
            if (pluginName !== 'drift-guard') {
              warn('当前只支持内建插件 drift-guard')
              break
            }
            const settings = getDriftGuardPluginSettings(ws.getAgentsConfig())
            const key = parseDriftGuardConfigKey(args[2])
            const rawValue = args[3]
            if (!args[2] || args[2] === 'show') {
              log(`${C.bold}drift-guard 配置${C.reset}`)
              divider()
              printDriftGuardPluginConfig(settings)
              info('可配置项: threshold, preCheckThreshold, windowSize, consecutiveTurns, maxDelegations, delegationMaxTurns')
              break
            }
            if (!key) {
              warn(`未知配置项: ${args[2]}`)
              info('可配置项: threshold, preCheckThreshold, windowSize, consecutiveTurns, maxDelegations, delegationMaxTurns')
              break
            }
            if (!rawValue) {
              const currentValue = settings[key] ?? DEFAULT_DRIFT_GUARD_CONFIG[key]
              info(`drift-guard.${key} = ${currentValue}`)
              break
            }
            const parsed = parseDriftGuardConfigValue(key, rawValue)
            if (parsed === null) break
            const patch = { [key]: parsed } as Partial<DriftGuardPluginSettings>
            const nextSettings = updateDriftGuardPluginSetting(ws, patch)
            if (nextSettings.enabled) {
              syncDriftGuardForActiveAgents(ws, os, coordinator, nextSettings)
            }
            ok(`drift-guard.${key} 已更新为 ${parsed}`)
            info(nextSettings.enabled ? '当前活跃 Agent 已同步新配置' : '配置已写入；启用 drift-guard 后生效')
          } else if (sub === 'enable' || sub === 'disable') {
            if (pluginName !== 'drift-guard') {
              warn('当前只支持内建插件 drift-guard')
              break
            }
            const enabled = sub === 'enable'
            const settings = updateDriftGuardPluginSetting(ws, { enabled })
            syncDriftGuardForActiveAgents(ws, os, coordinator, settings)
            ok(`drift-guard 已${enabled ? '启用' : '禁用'}`)
            info(enabled ? '后续新建 worker 会自动挂载 DriftGuard，可用 /drift 查看状态' : '当前活跃 Agent 已移除 DriftGuard')
          } else {
            printDriftGuardPluginCommandHelp()
          }
          break
        }

        case 'drift': {
          printDriftGuardStatus(coordinator, args[0])
          break
        }

        case 'model':
          await handleModelCommand(ws, coordinator, args)
          break

        case 'cd': case 'open': case 'switch': {
          const target = args.join(' ')
          if (!target) { warn('用法: /cd <项目路径>'); break }
          const absTarget = resolve(target)
          if (!existsSync(absTarget)) { err(`路径不存在: ${absTarget}`); break }
          // 保存当前状态
          ws.updateMeta({ lastActiveAt: new Date().toISOString() })
          ws.saveGoalTreeSnapshot(serializeGoalTree(coordinator, os))
          // 重定向
          providerCache.clear()
          info(`重定向到: ${absTarget}`)
          const newWs = new PepacooWorkspace(absTarget)
          if (newWs.isInitialized()) {
            await resumeProject(absTarget)
          } else {
            await fullStart(absTarget)
          }
          return // 新 REPL 已启动
        }

        case 'restart': case 'reload': {
          ws.updateMeta({ lastActiveAt: new Date().toISOString() })
          ws.saveGoalTreeSnapshot(serializeGoalTree(coordinator, os))
          providerCache.clear()
          info(`重启当前项目: ${ws.projectPath}`)
          await resumeProject(ws.projectPath)
          return
        }

        case 'scan': {
          const scan = doScan(ws)
          log(`  ${C.dim}关键文件: ${scan.keyFiles.map((f) => f.path).join(', ')}${C.reset}`)
          break
        }

        case 'wake':
          if (args[0]) {
            const ok_ = await os.wakeAgent(args[0], 'user', args.slice(1).join(' ') || 'manual')
            log(ok_ ? `  已唤醒 ${args[0]}` : `  唤醒失败`)
          } else warn('用法: /wake <agentId>')
          break

        case 'recycle':
          if (args[0]) {
            const mem = os.recycleAgent(coordinator.id, args[0])
            if (mem) {
              ok(`已回收 ${mem.agentName}`)
              log(`  ${C.dim}摘要: ${mem.summary.slice(0, 120)}${C.reset}`)
              ws.saveArchive(mem.agentId, mem)
            } else err('回收失败')
          } else warn('用法: /recycle <agentId>')
          break

        case 'usage':
          log(os.printUsageReport())
          break

        case 'help': case 'h': case '?':
          showReplHelp(args.join(' '))
          break

        case 'dictionary': case 'dict': case 'diictionary':
          await openCommandDictionaryWindow(args.join(' '))
          break

        case 'dictionary_win': case 'dictionary-win':
          await openCommandDictionaryInCurrentTerminal(args.join(' '))
          break

        case 'config': {
          const sub = args[0]
          if (!sub || sub === 'show') {
            const summary = getGlobalSummary()
            log(`  ${C.bold}全局配置目录:${C.reset} ${summary.globalDir}`)
            log(`  ${C.bold}Provider 档案:${C.reset} ${summary.providerProfileCount}`)
            log(`  ${C.bold}模版数量:${C.reset}     ${summary.templateCount}`)
            log(`  ${C.bold}默认模版:${C.reset}     ${summary.defaultTemplate}`)
            log(`  ${C.bold}最近项目:${C.reset}     ${summary.recentProjects.length}`)
            if (summary.recentProjects.length > 0) {
              for (const rp of summary.recentProjects.slice(0, 5)) {
                log(`    ${C.dim}${rp.name}${C.reset} → ${rp.path}`)
              }
            }
          } else if (sub === 'relocate') {
            const newPath = args.slice(1).join(' ')
            if (!newPath) { warn('用法: /config relocate <新路径>'); break }
            try {
              const result = relocate(newPath)
              ok(`已将全局配置指向: ${result}`)
            } catch (e) { err(`重定向失败: ${e instanceof Error ? e.message : String(e)}`) }
          } else if (sub === 'migrate') {
            const newPath = args.slice(1).join(' ')
            if (!newPath) { warn('用法: /config migrate <新路径>'); break }
            const yes = await confirm(`将全局配置从当前位置移动到 ${newPath}？`)
            if (!yes) { info('已取消'); break }
            try {
              const result = migrate(newPath)
              ok(`已迁移到: ${result}`)
            } catch (e) { err(`迁移失败: ${e instanceof Error ? e.message : String(e)}`) }
          } else if (sub === 'pack') {
            const output = args[1] || 'pepapico-config.json'
            const absOutput = resolve(output)
            try {
              packConfig(absOutput)
              ok(`已打包到: ${absOutput}`)
            } catch (e) { err(`打包失败: ${e instanceof Error ? e.message : String(e)}`) }
          } else if (sub === 'unpack') {
            const input = args[1]
            if (!input) { warn('用法: /config unpack <文件路径>'); break }
            const absInput = resolve(input)
            if (!existsSync(absInput)) { err(`文件不存在: ${absInput}`); break }
            const yes = await confirm('解包会覆盖当前全局配置，继续？')
            if (!yes) { info('已取消'); break }
            try {
              unpackConfig(absInput)
              ok('解包完成')
            } catch (e) { err(`解包失败: ${e instanceof Error ? e.message : String(e)}`) }
          } else {
            log(`  /config               显示全局配置`)
            log(`  /config relocate <p>  修改配置目录指向`)
            log(`  /config migrate <p>   移动配置到新位置`)
            log(`  /config pack [out]    打包导出配置`)
            log(`  /config unpack <file> 从打包文件恢复`)
          }
          break
        }

        case 'template': case 'tpl': {
          const sub = args[0]
          if (!sub || sub === 'list') {
            const names = listTemplates()
            if (names.length === 0) { info('无模版'); break }
            const gcfg = readGlobalConfig()
            for (const name of names) {
              const t = getTemplate(name)
              const marker = name === gcfg.defaultTemplate ? `${C.green}●${C.reset}` : `${C.dim}○${C.reset}`
              const desc = t?.description ? ` ${C.dim}— ${t.description}${C.reset}` : ''
              const providerNames = t ? Object.keys(t.providers.providers).join(', ') : ''
              log(`  ${marker} ${C.bold}${name}${C.reset}${desc}`)
              if (providerNames) log(`    ${C.dim}providers: ${providerNames}${C.reset}`)
            }
          } else if (sub === 'create') {
            const name = args[1] || await ask('模版名称: ')
            if (!name) { warn('需要名称'); break }
            const desc = await ask('描述 (可选): ')
            info('配置 Provider（回车跳过）')
            const providers: ProvidersConfig = { default: '', providers: {} }
            let adding = true
            while (adding) {
              log(`  ${C.dim}类型: 1=OpenRouter 2=Copilot 3=自定义 0=完成${C.reset}`)
              const pChoice = await ask('添加 Provider: ')
              if (pChoice === '0' || !pChoice) { adding = false; break }
              if (pChoice === '1') {
                const key = await ask('OpenRouter API Key: ')
                providers.providers.openrouter = { type: 'openrouter', apiKey: key }
                if (!providers.default) providers.default = 'openrouter'
              } else if (pChoice === '2') {
                providers.providers.copilot = { type: 'copilot', token: '' }
                if (!providers.default) providers.default = 'copilot'
                info('Copilot 需运行时 OAuth 认证，模版中不存储 token')
              } else if (pChoice === '3') {
                const pName = await ask('Provider 名称: ')
                const baseUrl = await ask('API Base URL: ')
                const apiKey = await ask('API Key: ')
                if (pName) {
                  providers.providers[pName] = { type: 'openai-compatible', apiKey, baseUrl }
                  if (!providers.default) providers.default = pName
                }
              }
            }
            if (!providers.default && Object.keys(providers.providers).length > 0) {
              providers.default = Object.keys(providers.providers)[0]
            }
            const tpl: ProjectTemplate = {
              name,
              providers,
              models: ws.getModels(),
              description: desc || undefined,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            }
            saveTemplate(tpl)
            ok(`模版 "${name}" 已创建`)
          } else if (sub === 'export') {
            const name = args[1] || await ask('导出为模版名: ')
            if (!name) { warn('需要名称'); break }
            const desc = await ask('描述 (可选): ')
            try {
              exportProjectAsTemplate(ws.pepacooDir, name, desc || undefined)
              ok(`当前项目配置已导出为模版 "${name}"`)
            } catch (e) { err(`导出失败: ${e instanceof Error ? e.message : String(e)}`) }
          } else if (sub === 'apply') {
            const name = args[1] || await ask('模版名: ')
            if (!name) { warn('需要名称'); break }
            const yes = await confirm(`将模版 "${name}" 应用到当前项目？（覆盖配置）`)
            if (!yes) { info('已取消'); break }
            if (applyTemplateToProject(name, ws.pepacooDir)) {
              ok(`模版 "${name}" 已应用`)
              info('下次运行时生效')
            } else { err(`模版 "${name}" 不存在`) }
          } else if (sub === 'delete') {
            const name = args[1]
            if (!name) { warn('用法: /template delete <名称>'); break }
            const yes = await confirm(`确认删除模版 "${name}"？`)
            if (!yes) { info('已取消'); break }
            if (deleteTemplate(name)) ok(`已删除模版 "${name}"`)
            else err(`模版 "${name}" 不存在`)
          } else if (sub === 'default') {
            const name = args[1]
            if (!name) { warn('用法: /template default <名称>'); break }
            if (!getTemplate(name)) { err(`模版 "${name}" 不存在`); break }
            updateGlobalConfig({ defaultTemplate: name })
            ok(`默认模版已设为 "${name}"`)
          } else {
            log(`  /template               列出所有模版`)
            log(`  /template create [n]    创建新模版（交互式）`)
            log(`  /template export [n]    从当前项目导出模版`)
            log(`  /template apply [n]     将模版应用到当前项目`)
            log(`  /template delete <n>    删除模版`)
            log(`  /template default <n>   设置默认模版`)
          }
          break
        }

        case 'tutorial': {
          showTutorial()
          break
        }
          break

        default:
          warn(`未知命令: /${cmd}`)
          info('按 Tab 查看命令补全，或用 /help 查询可用命令')
      }
    } else {
      // 自然语言 → 当前聚焦节点的 authority agent；没有本地节点 agent 时退回 root coordinator。
      try {
        const target = resolveFocusedAuthorityAgent()
        if (!target) {
          err('无法解析当前聚焦节点 authority agent')
          continue
        }
        if (target.fallback && target.node.id !== session!.workTreeKernel.getRootNode().id) {
          warn(`当前聚焦节点 ${target.node.name} 没有本地 authority agent，已回退到 root coordinator`)
        }
        const result = await runAuthorityAgentTurn(os, target.agent, trimmed, {
          mode: session!.chatMode,
          context: await buildCoordinatorRunContext(ws, session!.workTreeKernel, target.agent),
        })
        log('\n' + result.response)
        log(`${C.dim}  [tokens: ${result.totalTokens}, turns: ${result.turns}]${C.reset}`)
        saveCoordinatorConversationMemory(ws, target.agent)
        session!.pendingAttachments = []
        if (coordinator.children.length > 0) {
          ws.saveGoalTreeSnapshot(serializeGoalTree(coordinator, os))
        }
      } catch (e) {
        err(`${e instanceof Error ? e.message : String(e)}`)
      }
    }
    log('')
  }
}

async function rootServiceTerminalLoop(): Promise<void> {
  if (!session) { err('无活跃 root-service 会话'); return }
  header('Root Service Terminal')
  info('这是当前项目的 server 本体终端；当前 shell / desktop 可通过 /server status 或协作面板观察它。')
  info('常用命令: /server status, /server clients, /server users, /tree, /lan, /portal list, /exit')
  log('')

  const prompt = () => `${C.bold}${C.magenta}server${C.reset}:${session?.ws.getMeta().projectName ?? 'project'}> `
  while (true) {
    const input = await new Promise<string>((resolveInput) => {
      rl.question(prompt(), resolveInput)
    })
    const trimmed = input.trim()
    if (!trimmed) continue

    if (trimmed === '/exit' || trimmed === '/quit' || trimmed === '/q') {
      saveCurrentSessionSnapshot()
      detachRuntimeServiceAttachment()
      ok('Root Service Terminal 已保存状态并退出')
      rl.close()
      process.exit(0)
    }

    try {
      await dispatchPepaPicoTerminalInput(trimmed)
    } catch (error) {
      warn(error instanceof Error ? error.message : String(error))
    }
    log('')
  }
}

async function startRootServiceTerminal(projectPath: string): Promise<void> {
  const absProjectPath = resolve(projectPath || '.')
  if (!existsSync(absProjectPath)) {
    err(`路径不存在: ${absProjectPath}`)
    process.exit(1)
  }

  const ws = new PepacooWorkspace(absProjectPath)
  if (!ws.isInitialized()) {
    err('该目录还不是 PepaPico 项目；请先用普通 shell/desktop 打开并初始化项目，再启动独立 server。')
    process.exit(1)
  }

  showSplash(absProjectPath)
  await createSession(absProjectPath, false, {
    clientKind: 'server-terminal',
    clientLabel: 'Root Service Terminal',
  })
  await rootServiceTerminalLoop()
}

// ============================================================
//  CLI 入口 — 极简: npm run pico [path]
// ============================================================

async function main() {
  const args = process.argv.slice(2)

  if (args[0] === '--dictionary-win') {
    initRL()
    await openCommandDictionaryInCurrentTerminal(parseCliFlagValue(args, '--query'), { allowPrompt: false })
    return
  }

  initRL()

  // 初始化全局配置
  const globalDir = initGlobalConfig()

  await ensurePicoUserAuthenticated(globalDir)

  if (args[0] === '--server-host' || args[0] === 'server-host') {
    await startRootServiceTerminal(args[1] || process.cwd())
    return
  }

  if (args.length === 0 || args[0] === '--launcher') {
    await launcherLoop()
    return
  }

  if (args[0] === '--join' || args[0] === 'join') {
    await enterCollaborationProject(args.slice(1).join(' '))
    return
  }

  const projectPath = resolve(args[0])

  if (!existsSync(projectPath)) {
    err(`路径不存在: ${projectPath}`)
    process.exit(1)
  }

  const ws = new PepacooWorkspace(projectPath)
  if (ws.isInitialized()) {
    await resumeProject(projectPath)
  } else {
    await fullStart(projectPath)
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(async (e) => {
    const msg = e instanceof Error ? e.message : String(e)
    err(`致命错误: ${msg}`)
    if (session && isRecoverableRunError(msg)) {
      warn('检测到可恢复的外部错误，已返回交互模式')
      try {
        await interactiveLoop()
        return
      } catch (inner) {
        err(`恢复交互模式失败: ${inner instanceof Error ? inner.message : String(inner)}`)
      }
    }
    if (msg.includes('model') || msg.includes('API error') || msg.includes('400')) {
      info('提示: 这可能是模型配置问题，请检查 .pepapico/models.json 中的模型名称')
      info('或使用 /model use <modelId> coordinator 命令在 REPL 中切换协调者模型')
    }
    process.exit(1)
  })
}
