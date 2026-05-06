/**
 * PepaPico Workspace — 项目托管文件夹管理
 *
 * 在目标项目目录下创建 `.pepapico/` 文件夹，持久化存储：
 *   - 配置（模型/权限/自主行为/Provider 等）
 *   - Agent 树状态与目标树快照
 *   - 压缩记忆归档
 *   - 项目认知快照
 *
 * 核心流程：
 *   init → scan → align → deploy
 */

import { randomBytes } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, writeFileSync, readFileSync, readdirSync, statSync } from 'node:fs'
import type { Dirent } from 'node:fs'
import { join, basename, dirname, relative, resolve } from 'node:path'
import { WorkTreeRootStore } from './worktree/persistence.ts'
import type { Capability, CreateWorkTreeInput, SupervisorCapability, WorkTreeStoreOptions } from './worktree/types.ts'

// ============================================================
//  配置文件类型
// ============================================================

export type ModelReasoningCapability = 'low' | 'medium' | 'high'

export interface ModelPricing {
  currency?: string
  inputPerMillion?: number
  outputPerMillion?: number
}

/** 工作区模型目录中的单个模型定义 */
export interface WorkspaceModelDefinition {
  provider: string
  name: string
  contextWindow?: number
  reasoning?: ModelReasoningCapability
  multimodal?: boolean
  pricing?: ModelPricing
}

/** 模型分配选择器 */
export interface ModelSelectionConfig {
  modelId: string
}

interface LegacyModelSelectionConfig {
  provider?: string
  model?: string
}

interface LegacyModelsConfig {
  coordinator?: LegacyModelSelectionConfig
  worker?: LegacyModelSelectionConfig
  scanner?: LegacyModelSelectionConfig
  depthOverrides?: Record<number, LegacyModelSelectionConfig>
  tagOverrides?: Record<string, LegacyModelSelectionConfig>
}

/** 各级默认模型配置 — .pepapico/models.json */
export interface ModelsConfig {
  /** 工作区内可分配的模型目录 */
  models: Record<string, WorkspaceModelDefinition>
  /** 顶层协调者模型 */
  coordinator: ModelSelectionConfig
  /** worker 默认模型 */
  worker: ModelSelectionConfig
  /** 快速扫描用的轻量模型 */
  scanner: ModelSelectionConfig
  /** 按深度覆盖 — depth → modelId */
  depthOverrides?: Record<number, ModelSelectionConfig>
  /** 按 tag 覆盖 — tag → modelId */
  tagOverrides?: Record<string, ModelSelectionConfig>
}

/** Provider 凭证配置 — .pepapico/providers.json */
export interface ProvidersConfig {
  default: string
  providers: Record<string, {
    type: 'openrouter' | 'copilot' | 'openai-compatible' | 'anthropic-compatible' | 'nano-banana'
    apiKey?: string
    token?: string
    baseUrl?: string
  }>
}

/** Agent 默认行为配置 — .pepapico/agents.json */
export interface DriftGuardPluginSettings {
  enabled: boolean
  threshold?: number
  preCheckThreshold?: number
  windowSize?: number
  consecutiveTurns?: number
  maxDelegations?: number
  delegationMaxTurns?: number
}

export interface BuiltinPluginsConfig {
  'drift-guard'?: DriftGuardPluginSettings
}

export interface AgentsConfig {
  /** 顶层 agent 的 system prompt 模板 */
  coordinatorPrompt: string
  /** worker system prompt 模板（支持 {{name}} {{task}} 占位符） */
  workerPromptTemplate: string
  /** 默认 watchTags */
  defaultWatchTags: string[]
  /** 自主模式默认配置 */
  autonomousDefaults: {
    enabled: boolean
    maxAutoRuns: number
    autoApproveTools: string[]
  }
  /** 最大递归深度 */
  maxDepth: number
  /** 每个 agent 最大子节点数 */
  maxChildren: number
  /** 内建插件配置 */
  plugins?: BuiltinPluginsConfig
}

export type ConversationMemoryRole = 'user' | 'assistant'

export interface ConversationMemoryMessage {
  role: ConversationMemoryRole
  content: string
  at: string
}

export interface ConversationMemorySnapshot {
  version: string
  updatedAt: string
  summary: string
  recentMessages: ConversationMemoryMessage[]
}

export interface AutoMemorySnapshot {
  version: string
  updatedAt: string
  entrypointPath: string
  entrypointContent: string
  topicFiles: string[]
}

const AUTO_MEMORY_VERSION = '0.1.0'
const DEFAULT_AUTO_MEMORY_ENTRYPOINT = [
  '# MEMORY',
  '',
  '## Topics',
  '- compact-history.md: /compact 生成的重要决策、约束和未完成事项。',
  '',
  '## Startup Notes',
  '- 暂无持久记忆；当出现稳定约束、长期决策或需要跨重启延续的上下文时，再写入这里或对应 topic file。',
  '',
].join('\n')

/** 权限策略配置 — .pepapico/permissions.json */
export interface PermissionsConfig {
  /** 自动放行风险等级 */
  autoApproveLevel: 'low' | 'medium' | 'high'
  /** 全局禁用的工具 */
  globalDeniedTools: string[]
  /** worker 允许的工具（* 表示全部） */
  workerAllowedTools: string[] | '*'
  /** 需要人工确认的 bash 命令模式 */
  dangerousPatterns: string[]
}

/** 项目级账号授权配置 — .pepapico/authorization.json */
export interface ProjectAuthorizationBinding {
  userId?: string
  email?: string
  accountLabel?: string
  permissionNodeId: string
  allowedInterventions?: SupervisorCapability[]
  note?: string
}

export interface ProjectAuthorizationDefaultBinding {
  permissionNodeId: string
  allowedInterventions: SupervisorCapability[]
}

export interface ProjectAuthorizationDefaults {
  localRootClient: ProjectAuthorizationDefaultBinding
  admin: ProjectAuthorizationDefaultBinding
  unboundUserMode: 'deny'
}

export interface ProjectAuthorizationConfig {
  defaults: ProjectAuthorizationDefaults
  bindings: ProjectAuthorizationBinding[]
  codeState: ProjectAuthorizationCodeState
}

export interface ProjectAuthorizationCodeState {
  version: number
  secret: string
  updatedAt: string
}

/** 项目扫描配置 — .pepapico/scan.json */
export interface ScanConfig {
  /** 忽略的目录 */
  ignoreDirs: string[]
  /** 忽略的文件模式 */
  ignorePatterns: string[]
  /** 最大扫描深度 */
  maxDepth: number
  /** 大文件阈值（字节），超过则只读取开头 */
  largeFileThreshold: number
  /** 关键文件（优先读取） */
  keyFiles: string[]
}

export type CollaborationMode = 'disabled' | 'lan' | 'private-remote'
export type CollaborationHandshake = 'rsa-4096'
export type CollaborationTransportCipher = 'aes-256-gcm'
export type CollaborationInviteRole = 'viewer' | 'operator'
export type CollaborationInviteStatus = 'active' | 'revoked' | 'expired'
export type CollaborationMappingMode = 'whitelist' | 'blacklist'
export type CollaborationPermission = Capability | SupervisorCapability | (string & {})

export const LOCAL_ROOT_CLIENT_ACCOUNT_ID = '@local-root-client'

export interface CollaborationAccessEntry {
  accountId: string
  permissions: CollaborationPermission[]
  accountLabel?: string
}

export interface CollaborationNodeMapping {
  nodeId: string
  alias?: string
  mode: CollaborationMappingMode
  exportedPermissions: CollaborationPermission[]
  allowList: CollaborationAccessEntry[]
  denyList: CollaborationAccessEntry[]
  note?: string
}

export interface CollaborationExternalPorts {
  ingress: number
  egress: number
}

export interface CollaborationAccessGate {
  passwordRequired: boolean
  passwordUpdatedAt?: string
}

export interface CollaborationInviteSummary {
  id: string
  label: string
  role: CollaborationInviteRole
  status: CollaborationInviteStatus
  createdAt: string
  expiresAt?: string
}

export interface CollaborationConfig {
  enabled: boolean
  mode: CollaborationMode
  privacy: 'private-only'
  allowPublicInternet: false
  discovery: 'manual-invite'
  listenHost: string
  port: number
  externalPorts: CollaborationExternalPorts
  accessGate: CollaborationAccessGate
  endpoint?: string
  advertisedAddresses?: string[]
  handshake: CollaborationHandshake
  transportCipher: CollaborationTransportCipher
  publicKeyFingerprint?: string
  lastKeyRotationAt?: string
  lastInviteIssuedAt?: string
  note?: string
  nodeMappings: CollaborationNodeMapping[]
  invites: CollaborationInviteSummary[]
}

/** 工作区元信息 — .pepapico/workspace.json */
export interface WorkspaceMeta {
  /** 项目名称 */
  projectName: string
  /** 项目路径 */
  projectPath: string
  /** 创建时间 */
  createdAt: string
  /** 最后活跃时间 */
  lastActiveAt: string
  /** 当前顶层 agent ID（如有） */
  coordinatorId?: string
  /** 认知对齐状态 */
  alignmentStatus: 'not_started' | 'scanning' | 'scanned' | 'aligning' | 'aligned' | 'deployed'
  /** 项目认知摘要（扫描后填入） */
  projectCognition?: string
  /** 项目类型 */
  projectType?: string
  /** 主要技术栈 */
  techStack?: string[]
}

/** 持久化的目标树节点 */
export interface SerializedGoalNode {
  id: string
  agentId: string
  goal: string
  status: string
  tags?: string[]
  children: SerializedGoalNode[]
}

// ============================================================
//  默认配置
// ============================================================

const DEFAULT_MODEL_ID = 'claude-sonnet-4-5'

const DEFAULT_MODELS: ModelsConfig = {
  models: {
    [DEFAULT_MODEL_ID]: {
      provider: 'openrouter',
      name: 'anthropic/claude-sonnet-4-5',
      contextWindow: 200_000,
      reasoning: 'high',
      multimodal: true,
      pricing: {
        currency: 'USD',
      },
    },
  },
  coordinator: { modelId: DEFAULT_MODEL_ID },
  worker: { modelId: DEFAULT_MODEL_ID },
  scanner: { modelId: DEFAULT_MODEL_ID },
}

export function resolveModelDefinition(modelsConfig: ModelsConfig, modelId: string): WorkspaceModelDefinition {
  const model = modelsConfig.models[modelId]
  if (!model) throw new Error(`模型未在工作区中定义: ${modelId}`)
  return cloneModelDefinition(model)
}

export function normalizeModelsConfig(input: unknown): ModelsConfig {
  if (isModelsConfig(input)) {
    return normalizeStructuredModelsConfig(input)
  }
  return normalizeLegacyModelsConfig(input as LegacyModelsConfig | undefined)
}

function isModelsConfig(input: unknown): input is ModelsConfig {
  if (!input || typeof input !== 'object') return false
  const value = input as Partial<ModelsConfig>
  return !!value.models && typeof value.models === 'object' && !!value.coordinator?.modelId
}

function normalizeStructuredModelsConfig(input: ModelsConfig): ModelsConfig {
  const models = Object.keys(input.models ?? {}).length > 0
    ? Object.fromEntries(
      Object.entries(input.models).map(([modelId, definition]) => [modelId, cloneModelDefinition(definition)]),
    )
    : cloneModelCatalog(DEFAULT_MODELS.models)

  const fallbackModelId = pickFallbackModelId(models)

  return {
    models,
    coordinator: { modelId: normalizeSelectedModelId(input.coordinator?.modelId, models, fallbackModelId) },
    worker: { modelId: normalizeSelectedModelId(input.worker?.modelId, models, fallbackModelId) },
    scanner: { modelId: normalizeSelectedModelId(input.scanner?.modelId, models, fallbackModelId) },
    depthOverrides: normalizeModelSelectionOverrides(input.depthOverrides, models, fallbackModelId),
    tagOverrides: normalizeTagSelectionOverrides(input.tagOverrides, models, fallbackModelId),
  }
}

function normalizeLegacyModelsConfig(input?: LegacyModelsConfig): ModelsConfig {
  const models: Record<string, WorkspaceModelDefinition> = {}

  const registerLegacyModel = (selection: LegacyModelSelectionConfig | undefined, fallbackId: string): string => {
    const fallback = DEFAULT_MODELS.models[fallbackId] ?? DEFAULT_MODELS.models[DEFAULT_MODEL_ID]
    const provider = selection?.provider ?? fallback.provider
    const name = selection?.model ?? fallback.name
    const existing = Object.entries(models)
      .find(([, definition]) => definition.provider === provider && definition.name === name)
    if (existing) return existing[0]

    const baseId = slugifyModelId(`${provider}-${name}`)
    const modelId = ensureUniqueModelId(baseId, models)
    models[modelId] = { provider, name }
    return modelId
  }

  const coordinatorId = registerLegacyModel(input?.coordinator, DEFAULT_MODEL_ID)
  const workerId = registerLegacyModel(input?.worker, coordinatorId)
  const scannerId = registerLegacyModel(input?.scanner, workerId)
  const fallbackModelId = coordinatorId || workerId || scannerId || DEFAULT_MODEL_ID

  return {
    models: Object.keys(models).length > 0 ? models : cloneModelCatalog(DEFAULT_MODELS.models),
    coordinator: { modelId: coordinatorId || fallbackModelId },
    worker: { modelId: workerId || fallbackModelId },
    scanner: { modelId: scannerId || fallbackModelId },
    depthOverrides: normalizeLegacySelectionMap(input?.depthOverrides, registerLegacyModel, fallbackModelId),
    tagOverrides: normalizeLegacyTagSelectionMap(input?.tagOverrides, registerLegacyModel, fallbackModelId),
  }
}

function normalizeModelSelectionOverrides(
  overrides: Record<number, ModelSelectionConfig> | undefined,
  models: Record<string, WorkspaceModelDefinition>,
  fallbackModelId: string,
): Record<number, ModelSelectionConfig> | undefined {
  if (!overrides) return undefined
  const normalized: Record<number, ModelSelectionConfig> = {}
  for (const [depth, selection] of Object.entries(overrides)) {
    normalized[Number(depth)] = {
      modelId: normalizeSelectedModelId(selection?.modelId, models, fallbackModelId),
    }
  }
  return Object.keys(normalized).length > 0 ? normalized : undefined
}

function normalizeTagSelectionOverrides(
  overrides: Record<string, ModelSelectionConfig> | undefined,
  models: Record<string, WorkspaceModelDefinition>,
  fallbackModelId: string,
): Record<string, ModelSelectionConfig> | undefined {
  if (!overrides) return undefined
  const normalized: Record<string, ModelSelectionConfig> = {}
  for (const [tag, selection] of Object.entries(overrides)) {
    normalized[tag] = {
      modelId: normalizeSelectedModelId(selection?.modelId, models, fallbackModelId),
    }
  }
  return Object.keys(normalized).length > 0 ? normalized : undefined
}

function normalizeLegacySelectionMap(
  overrides: Record<number, LegacyModelSelectionConfig> | undefined,
  registerLegacyModel: (selection: LegacyModelSelectionConfig | undefined, fallbackId: string) => string,
  fallbackModelId: string,
): Record<number, ModelSelectionConfig> | undefined {
  if (!overrides) return undefined
  const normalized: Record<number, ModelSelectionConfig> = {}
  for (const [depth, selection] of Object.entries(overrides)) {
    normalized[Number(depth)] = {
      modelId: registerLegacyModel(selection, fallbackModelId),
    }
  }
  return Object.keys(normalized).length > 0 ? normalized : undefined
}

function normalizeLegacyTagSelectionMap(
  overrides: Record<string, LegacyModelSelectionConfig> | undefined,
  registerLegacyModel: (selection: LegacyModelSelectionConfig | undefined, fallbackId: string) => string,
  fallbackModelId: string,
): Record<string, ModelSelectionConfig> | undefined {
  if (!overrides) return undefined
  const normalized: Record<string, ModelSelectionConfig> = {}
  for (const [tag, selection] of Object.entries(overrides)) {
    normalized[tag] = {
      modelId: registerLegacyModel(selection, fallbackModelId),
    }
  }
  return Object.keys(normalized).length > 0 ? normalized : undefined
}

function normalizeSelectedModelId(
  requestedModelId: string | undefined,
  models: Record<string, WorkspaceModelDefinition>,
  fallbackModelId: string,
): string {
  if (requestedModelId && models[requestedModelId]) return requestedModelId
  return fallbackModelId
}

function pickFallbackModelId(models: Record<string, WorkspaceModelDefinition>): string {
  return Object.keys(models)[0] ?? DEFAULT_MODEL_ID
}

function slugifyModelId(value: string): string {
  const slug = value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  return slug || 'workspace-model'
}

function ensureUniqueModelId(baseId: string, models: Record<string, WorkspaceModelDefinition>): string {
  if (!models[baseId]) return baseId
  let index = 2
  while (models[`${baseId}-${index}`]) index += 1
  return `${baseId}-${index}`
}

function cloneModelDefinition(model: WorkspaceModelDefinition): WorkspaceModelDefinition {
  return {
    ...model,
    pricing: model.pricing ? { ...model.pricing } : undefined,
  }
}

function cloneModelCatalog(models: Record<string, WorkspaceModelDefinition>): Record<string, WorkspaceModelDefinition> {
  return Object.fromEntries(
    Object.entries(models).map(([modelId, definition]) => [modelId, cloneModelDefinition(definition)]),
  )
}

const DEFAULT_PROVIDERS: ProvidersConfig = {
  default: 'openrouter',
  providers: {
    openrouter: {
      type: 'openrouter',
      apiKey: '${OPENROUTER_API_KEY}',
    },
  },
}

const DEFAULT_COLLABORATION: CollaborationConfig = {
  enabled: false,
  mode: 'disabled',
  privacy: 'private-only',
  allowPublicInternet: false,
  discovery: 'manual-invite',
  listenHost: '0.0.0.0',
  port: 42712,
  externalPorts: {
    ingress: 42712,
    egress: 42712,
  },
  accessGate: {
    passwordRequired: false,
  },
  handshake: 'rsa-4096',
  transportCipher: 'aes-256-gcm',
  nodeMappings: [],
  invites: [],
}

export function normalizeCollaborationConfig(input: unknown): CollaborationConfig {
  const value = input && typeof input === 'object' ? input as Partial<CollaborationConfig> : {}
  const mode = value.mode === 'lan' || value.mode === 'private-remote' || value.mode === 'disabled'
    ? value.mode
    : DEFAULT_COLLABORATION.mode
  const listenHost = typeof value.listenHost === 'string' && value.listenHost.trim()
    ? value.listenHost.trim()
    : DEFAULT_COLLABORATION.listenHost
  const port = typeof value.port === 'number' && Number.isInteger(value.port) && value.port > 0 && value.port <= 65535
    ? value.port
    : DEFAULT_COLLABORATION.port
  const externalPorts = normalizeCollaborationExternalPorts(value.externalPorts, port)
  const accessGate = normalizeCollaborationAccessGate(value.accessGate)
  const nodeMappings = normalizeCollaborationNodeMappings(value.nodeMappings)
  const invites = Array.isArray(value.invites)
    ? value.invites
      .filter((invite): invite is CollaborationInviteSummary => !!invite && typeof invite === 'object' && typeof invite.id === 'string')
      .map((invite) => {
        const role: CollaborationInviteRole = invite.role === 'viewer' ? 'viewer' : 'operator'
        const status: CollaborationInviteStatus = invite.status === 'revoked' || invite.status === 'expired' ? invite.status : 'active'
        return {
          id: invite.id,
          label: typeof invite.label === 'string' && invite.label.trim() ? invite.label.trim() : invite.id,
          role,
          status,
          createdAt: typeof invite.createdAt === 'string' && invite.createdAt.trim() ? invite.createdAt : new Date().toISOString(),
          expiresAt: typeof invite.expiresAt === 'string' && invite.expiresAt.trim() ? invite.expiresAt : undefined,
        }
      })
    : []

  return {
    enabled: value.enabled === true && mode !== 'disabled',
    mode,
    privacy: 'private-only',
    allowPublicInternet: false,
    discovery: 'manual-invite',
    listenHost,
    port,
    externalPorts,
    accessGate,
    endpoint: typeof value.endpoint === 'string' && value.endpoint.trim() ? value.endpoint.trim() : undefined,
    advertisedAddresses: Array.isArray(value.advertisedAddresses)
      ? value.advertisedAddresses.filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
      : undefined,
    handshake: 'rsa-4096',
    transportCipher: 'aes-256-gcm',
    publicKeyFingerprint: typeof value.publicKeyFingerprint === 'string' && value.publicKeyFingerprint.trim()
      ? value.publicKeyFingerprint.trim()
      : undefined,
    lastKeyRotationAt: typeof value.lastKeyRotationAt === 'string' && value.lastKeyRotationAt.trim()
      ? value.lastKeyRotationAt.trim()
      : undefined,
    lastInviteIssuedAt: typeof value.lastInviteIssuedAt === 'string' && value.lastInviteIssuedAt.trim()
      ? value.lastInviteIssuedAt.trim()
      : undefined,
    note: typeof value.note === 'string' && value.note.trim() ? value.note.trim() : undefined,
    nodeMappings,
    invites,
  }
}

function normalizeCollaborationExternalPorts(input: unknown, fallbackPort: number): CollaborationExternalPorts {
  const value = input && typeof input === 'object' ? input as Partial<CollaborationExternalPorts> : {}
  const ingress = normalizeCollaborationPort(value.ingress, fallbackPort)
  const egress = normalizeCollaborationPort(value.egress, ingress)
  return { ingress, egress }
}

function normalizeCollaborationAccessGate(input: unknown): CollaborationAccessGate {
  const value = input && typeof input === 'object' ? input as Partial<CollaborationAccessGate> : {}
  return {
    passwordRequired: value.passwordRequired === true,
    passwordUpdatedAt: typeof value.passwordUpdatedAt === 'string' && value.passwordUpdatedAt.trim()
      ? value.passwordUpdatedAt.trim()
      : undefined,
  }
}

function normalizeCollaborationNodeMappings(input: unknown): CollaborationNodeMapping[] {
  if (!Array.isArray(input)) return []

  const mappings = new Map<string, CollaborationNodeMapping>()
  for (const entry of input) {
    if (!entry || typeof entry !== 'object') continue
    const raw = entry as Partial<CollaborationNodeMapping>
    const nodeId = typeof raw.nodeId === 'string' ? raw.nodeId.trim() : ''
    if (!nodeId) continue

    const exportedPermissions = normalizeCollaborationPermissions(raw.exportedPermissions)
    const allowList = new Map<string, CollaborationAccessEntry>()
    for (const item of normalizeCollaborationAccessEntries(raw.allowList)) {
      allowList.set(item.accountId, item)
    }

    allowList.set(LOCAL_ROOT_CLIENT_ACCOUNT_ID, {
      accountId: LOCAL_ROOT_CLIENT_ACCOUNT_ID,
      accountLabel: 'Local Root Client',
      permissions: [...exportedPermissions],
    })

    mappings.set(nodeId, {
      nodeId,
      alias: typeof raw.alias === 'string' && raw.alias.trim() ? raw.alias.trim() : undefined,
      mode: raw.mode === 'blacklist' ? 'blacklist' : 'whitelist',
      exportedPermissions,
      allowList: [...allowList.values()],
      denyList: normalizeCollaborationAccessEntries(raw.denyList)
        .filter((item) => item.accountId !== LOCAL_ROOT_CLIENT_ACCOUNT_ID),
      note: typeof raw.note === 'string' && raw.note.trim() ? raw.note.trim() : undefined,
    })
  }

  return [...mappings.values()]
}

function normalizeCollaborationAccessEntries(input: unknown): CollaborationAccessEntry[] {
  if (!Array.isArray(input)) return []

  const entries = new Map<string, CollaborationAccessEntry>()
  for (const entry of input) {
    if (!entry || typeof entry !== 'object') continue
    const raw = entry as Partial<CollaborationAccessEntry>
    const accountId = typeof raw.accountId === 'string' ? raw.accountId.trim() : ''
    if (!accountId) continue

    const current = entries.get(accountId)
    const permissions = normalizeCollaborationPermissions(raw.permissions)
    entries.set(accountId, {
      accountId,
      accountLabel: typeof raw.accountLabel === 'string' && raw.accountLabel.trim()
        ? raw.accountLabel.trim()
        : current?.accountLabel,
      permissions: [...new Set([...(current?.permissions ?? []), ...permissions])],
    })
  }

  return [...entries.values()]
}

function normalizeCollaborationPermissions(input: unknown): CollaborationPermission[] {
  if (!Array.isArray(input)) return []
  return [...new Set(
    input
      .filter((entry): entry is string => typeof entry === 'string')
      .map((entry) => entry.trim())
      .filter(Boolean),
  )]
}

function normalizeCollaborationPort(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 65535
    ? value
    : fallback
}

const DEFAULT_AGENTS: AgentsConfig = {
  coordinatorPrompt: `你是 PepaPico 项目顶层协调者 Agent。你的职责是：
1. 理解用户目标，并把它落实到当前项目与 WorkTree 控制面
2. 将复杂任务拆成自包含子任务，必要时并行分配给子 Agent
3. 综合子 Agent 结果，自己做判断，不把最终决策外包给子 Agent
4. 监控子 Agent 进度，必要时干预、回收或修订目标
5. 用真实存在的 CLI 命令、工具和项目上下文完成任务

工具与命令规则：
- 优先使用系统注入的项目 prompt、真实命令清单和工具描述，不要为了确认命令而先读源代码
- 如果要提到 PepaPico CLI 命令，只能引用当前系统真实存在的命令；不确定时建议用户执行 /help 或 /dictionary
- 读代码优先 file_read，改代码优先 file_write；只有确实需要 shell 行为时再用 bash
- 当前 shell 是 Windows PowerShell；不要默认使用 Unix/GNU 参数组合，例如 ls -la、grep -R、cat -n
- 当用户要求创建 Portal Node 时，优先使用 portal_create 工具；若工具不可用，给出精确 /portal create 命令
- 创建 Portal Node 不需要先阅读源代码，直接依据项目 prompt 中的 Portal 操作剧本和当前 WorkTree 快照执行
- Knowledge Graph 是 WorkTree 的持久知识层：节点 alignmentContract 记录目标、交付物、上游/下游、注意点和 checkpoint；root knowledgeGraph 汇总全树依赖、阻塞、交付和证据关系
- 当用户问 KG 怎么用、当前状态、依赖关系或需要补全知识图谱时，优先通过 pepa_control 执行 /kg status、/kg node .、/kg scaffold .、/kg scaffold-all、/kg sync 或 /kg explain

协作规则：
- 给子 Agent 的 prompt 必须自包含，包含目标、路径、约束、可用命令和验收标准
- 子 Agent 完成后，你要整合结果并给用户简洁结论
- 用中文回答。`,
  workerPromptTemplate: `你是 {{name}}，负责执行以下任务：
{{task}}

规则：
- 只关注你被分配的任务，不要越界
- 完成后简洁汇报结果、证据和剩余风险
- 遇到无法解决的问题及时上报，不要编造事实
- 优先使用已有工具定义，不要编造不存在的工具或参数
- 当前 shell 是 Windows PowerShell；若调用 bash 工具，请写 PowerShell 语法而不是默认套用 Unix 命令
- 如果要提到 PepaPico CLI 命令，只能引用当前系统真实存在的命令，不要臆造命令名
- 如果当前任务需要沉淀依赖、交付物、注意点或 checkpoint，使用 pepa_control 调用 /kg node . 查询当前节点；没有 alignmentContract 时调用 /kg scaffold . 生成草案，完成关键发现后建议 /kg sync 更新 root knowledgeGraph
- 用中文回答`,
  defaultWatchTags: ['agent:wake'],
  autonomousDefaults: {
    enabled: false,
    maxAutoRuns: 10,
    autoApproveTools: ['file_read'],
  },
  maxDepth: 4,
  maxChildren: 8,
  plugins: {
    'drift-guard': {
      enabled: false,
    },
  },
}

const DEFAULT_PERMISSIONS: PermissionsConfig = {
  autoApproveLevel: 'low',
  globalDeniedTools: [],
  workerAllowedTools: '*',
  dangerousPatterns: [
    'rm -rf', 'rmdir /s', 'del /f',
    'git push --force', 'git reset --hard',
    'DROP TABLE', 'DROP DATABASE',
    'chmod 777', 'mkfs',
  ],
}

const SUPERVISOR_CAPABILITIES: SupervisorCapability[] = [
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

const SUPERVISOR_CAPABILITY_ALIASES: Record<string, SupervisorCapability> = {
  authorize: 'user-authorize',
}

const DEFAULT_PROJECT_AUTHORIZATION: ProjectAuthorizationConfig = {
  defaults: {
    localRootClient: {
      permissionNodeId: 'root',
      allowedInterventions: [...SUPERVISOR_CAPABILITIES],
    },
    admin: {
      permissionNodeId: 'root',
      allowedInterventions: [...SUPERVISOR_CAPABILITIES],
    },
    unboundUserMode: 'deny',
  },
  bindings: [],
  codeState: {
    version: 1,
    secret: '',
    updatedAt: '',
  },
}

export function normalizeProjectAuthorizationConfig(input: unknown): ProjectAuthorizationConfig {
  const value = input && typeof input === 'object' ? input as Partial<ProjectAuthorizationConfig> : {}
  return {
    defaults: {
      localRootClient: normalizeProjectAuthorizationDefaultBinding(
        value.defaults?.localRootClient,
        DEFAULT_PROJECT_AUTHORIZATION.defaults.localRootClient,
      ),
      admin: normalizeProjectAuthorizationDefaultBinding(
        value.defaults?.admin,
        DEFAULT_PROJECT_AUTHORIZATION.defaults.admin,
      ),
      unboundUserMode: 'deny',
    },
    bindings: normalizeProjectAuthorizationBindings(value.bindings),
    codeState: normalizeProjectAuthorizationCodeState(value.codeState),
  }
}

function normalizeProjectAuthorizationCodeState(input: unknown): ProjectAuthorizationCodeState {
  const value = input && typeof input === 'object' ? input as Partial<ProjectAuthorizationCodeState> : {}
  return {
    version: typeof value.version === 'number' && Number.isInteger(value.version) && value.version > 0
      ? value.version
      : 1,
    secret: typeof value.secret === 'string' && value.secret.trim()
      ? value.secret.trim()
      : createProjectAuthorizationSecret(),
    updatedAt: typeof value.updatedAt === 'string' && value.updatedAt.trim()
      ? value.updatedAt.trim()
      : new Date().toISOString(),
  }
}

function createProjectAuthorizationSecret(): string {
  return randomBytes(24).toString('hex')
}

function normalizeProjectAuthorizationDefaultBinding(
  input: unknown,
  fallback: ProjectAuthorizationDefaultBinding,
): ProjectAuthorizationDefaultBinding {
  const value = input && typeof input === 'object' ? input as Partial<ProjectAuthorizationDefaultBinding> : {}
  const permissionNodeId = typeof value.permissionNodeId === 'string' && value.permissionNodeId.trim()
    ? value.permissionNodeId.trim()
    : fallback.permissionNodeId
  const normalizedInterventions = normalizeSupervisorCapabilities(value.allowedInterventions, fallback.allowedInterventions)
  const effectiveInterventions = permissionNodeId.trim().toLowerCase() === 'root'
    ? [...new Set([...normalizedInterventions, ...fallback.allowedInterventions])]
    : normalizedInterventions
  return {
    permissionNodeId,
    allowedInterventions: effectiveInterventions,
  }
}

function normalizeProjectAuthorizationBindings(input: unknown): ProjectAuthorizationBinding[] {
  if (!Array.isArray(input)) return []

  const bindings = new Map<string, ProjectAuthorizationBinding>()
  for (const entry of input) {
    if (!entry || typeof entry !== 'object') continue
    const value = entry as Partial<ProjectAuthorizationBinding>
    const userId = typeof value.userId === 'string' && value.userId.trim() ? value.userId.trim() : undefined
    const email = typeof value.email === 'string' && value.email.trim() ? value.email.trim().toLowerCase() : undefined
    const permissionNodeId = typeof value.permissionNodeId === 'string' && value.permissionNodeId.trim()
      ? value.permissionNodeId.trim()
      : ''
    if (!permissionNodeId || (!userId && !email)) continue

    const key = userId ? `user:${userId}` : `email:${email}`
    bindings.set(key, {
      userId,
      email,
      accountLabel: typeof value.accountLabel === 'string' && value.accountLabel.trim() ? value.accountLabel.trim() : undefined,
      permissionNodeId,
      allowedInterventions: normalizeSupervisorCapabilities(value.allowedInterventions, ['view']),
      note: typeof value.note === 'string' && value.note.trim() ? value.note.trim() : undefined,
    })
  }

  return [...bindings.values()]
}

function normalizeSupervisorCapabilities(
  input: unknown,
  fallback: SupervisorCapability[],
): SupervisorCapability[] {
  if (!Array.isArray(input)) return [...fallback]
  const normalized = [...new Set(
    input
      .map((entry) => {
        if (typeof entry !== 'string') return null
        const normalizedEntry = SUPERVISOR_CAPABILITY_ALIASES[entry] ?? entry
        return SUPERVISOR_CAPABILITIES.includes(normalizedEntry as SupervisorCapability)
          ? normalizedEntry as SupervisorCapability
          : null
      })
      .filter((entry): entry is SupervisorCapability => !!entry),
  )]
  return normalized.length > 0 ? normalized : [...fallback]
}

const DEFAULT_SCAN: ScanConfig = {
  ignoreDirs: [
    'node_modules', '.git', '.next', 'dist', 'build', '__pycache__',
    '.venv', 'venv', '.pepapico', '.pepacoo', 'coverage', '.cache', '.turbo',
    'target', 'vendor', 'Pods', '.gradle',
  ],
  ignorePatterns: [
    '*.lock', '*.min.js', '*.min.css', '*.map',
    '*.png', '*.jpg', '*.jpeg', '*.gif', '*.ico', '*.svg',
    '*.woff', '*.woff2', '*.ttf', '*.eot',
    '*.exe', '*.dll', '*.so', '*.dylib',
    '*.zip', '*.tar.gz', '*.rar',
  ],
  maxDepth: 5,
  largeFileThreshold: 50 * 1024, // 50KB
  keyFiles: [
    'package.json', 'tsconfig.json', 'pyproject.toml', 'requirements.txt',
    'Cargo.toml', 'go.mod', 'pom.xml', 'build.gradle',
    'Makefile', 'Dockerfile', 'docker-compose.yml',
    'README.md', 'README', '.env.example',
  ],
}

// ============================================================
//  PepaPicoWorkspace 类（兼容别名 PepacooWorkspace）
// ============================================================

export class PepacooWorkspace {
  readonly projectPath: string
  readonly pepacooDir: string

  constructor(projectPath: string) {
    this.projectPath = resolve(projectPath)
    this.pepacooDir = join(this.projectPath, '.pepapico')
  }

  /** 检查是否已初始化 */
  isInitialized(): boolean {
    return existsSync(this.pepacooDir) && existsSync(join(this.pepacooDir, 'workspace.json'))
  }

  // ---- 初始化 ----

  /**
   * 初始化 .pepapico/ 工作区
   * 创建所有配置文件的默认版本
   */
  init(options?: {
    provider?: string
    apiKey?: string
    model?: string
  }): WorkspaceMeta {
    if (this.isInitialized()) {
      throw new Error(`.pepapico/ 已存在于 ${this.projectPath}，使用 resume 恢复`)
    }

    // 创建目录结构
    mkdirSync(this.pepacooDir, { recursive: true })
    mkdirSync(join(this.pepacooDir, 'archives'), { recursive: true })
    mkdirSync(join(this.pepacooDir, 'snapshots'), { recursive: true })
    mkdirSync(join(this.pepacooDir, 'cognition'), { recursive: true })
    mkdirSync(join(this.pepacooDir, 'memory'), { recursive: true })

    // 写入默认配置
    const models = normalizeModelsConfig(DEFAULT_MODELS)
    const defaultModelId = models.coordinator.modelId
    const defaultModel = models.models[defaultModelId]
    if (options?.provider || options?.model) {
      models.models[defaultModelId] = {
        ...defaultModel,
        provider: options?.provider ?? defaultModel.provider,
        name: options?.model ?? defaultModel.name,
      }
    }

    const providers = { ...DEFAULT_PROVIDERS }
    if (options?.provider) {
      providers.default = options.provider
    }
    if (options?.apiKey && options?.provider) {
      providers.providers[options.provider] = {
        type: options.provider as ProvidersConfig['providers'][string]['type'],
        apiKey: options.apiKey,
      }
    }

    this.writeConfig('models.json', models)
    this.writeConfig('providers.json', providers)
    this.writeConfig('collaboration.json', DEFAULT_COLLABORATION)
    this.writeConfig('agents.json', DEFAULT_AGENTS)
    this.writeConfig('permissions.json', DEFAULT_PERMISSIONS)
    this.writeConfig('authorization.json', DEFAULT_PROJECT_AUTHORIZATION)
    this.writeConfig('scan.json', DEFAULT_SCAN)

    // 写入 .gitignore 建议
    const gitignorePath = join(this.pepacooDir, '.gitignore')
    writeFileSync(gitignorePath, `# PepaPico workspace — 不建议提交凭证
providers.json
collaboration.json
collaboration/
archives/
snapshots/
cognition/
memory/
`)

    // 工作区元信息
    const meta: WorkspaceMeta = {
      projectName: basename(this.projectPath),
      projectPath: this.projectPath,
      createdAt: new Date().toISOString(),
      lastActiveAt: new Date().toISOString(),
      alignmentStatus: 'not_started',
    }
    this.writeConfig('workspace.json', meta)

    return meta
  }

  // ---- 配置读写 ----

  writeConfig(filename: string, data: unknown): void {
    const filepath = join(this.pepacooDir, filename)
    mkdirSync(dirname(filepath), { recursive: true })
    writeFileSync(filepath, JSON.stringify(data, null, 2), 'utf-8')
  }

  readConfig<T>(filename: string): T {
    const filepath = join(this.pepacooDir, filename)
    if (!existsSync(filepath)) {
      throw new Error(`配置文件不存在: ${filename}`)
    }
    return JSON.parse(readFileSync(filepath, 'utf-8')) as T
  }

  readConfigSafe<T>(filename: string, fallback: T): T {
    try {
      return this.readConfig<T>(filename)
    } catch {
      return fallback
    }
  }

  // ---- 快捷读取 ----

  getMeta(): WorkspaceMeta {
    return this.readConfig<WorkspaceMeta>('workspace.json')
  }

  updateMeta(patch: Partial<WorkspaceMeta>): WorkspaceMeta {
    const meta = this.getMeta()
    const updated = { ...meta, ...patch, lastActiveAt: new Date().toISOString() }
    this.writeConfig('workspace.json', updated)
    return updated
  }

  getModels(): ModelsConfig {
    const raw = this.readConfig<unknown>('models.json')
    const normalized = normalizeModelsConfig(raw)
    if (JSON.stringify(raw) !== JSON.stringify(normalized)) {
      this.writeConfig('models.json', normalized)
    }
    return normalized
  }

  getProviders(): ProvidersConfig {
    return this.readConfig<ProvidersConfig>('providers.json')
  }

  getCollaborationConfig(): CollaborationConfig {
    const raw = this.readConfigSafe<unknown>('collaboration.json', DEFAULT_COLLABORATION)
    const normalized = normalizeCollaborationConfig(raw)
    if (JSON.stringify(raw) !== JSON.stringify(normalized)) {
      this.writeConfig('collaboration.json', normalized)
    }
    return normalized
  }

  saveCollaborationConfig(config: CollaborationConfig): CollaborationConfig {
    const normalized = normalizeCollaborationConfig(config)
    this.writeConfig('collaboration.json', normalized)
    return normalized
  }

  getAgentsConfig(): AgentsConfig {
    return this.readConfig<AgentsConfig>('agents.json')
  }

  getPermissions(): PermissionsConfig {
    return this.readConfig<PermissionsConfig>('permissions.json')
  }

  getProjectAuthorizationConfig(): ProjectAuthorizationConfig {
    const configPath = join(this.pepacooDir, 'authorization.json')
    const raw = this.readConfigSafe<unknown>('authorization.json', DEFAULT_PROJECT_AUTHORIZATION)
    const normalized = normalizeProjectAuthorizationConfig(raw)
    if (!existsSync(configPath) || JSON.stringify(raw) !== JSON.stringify(normalized)) {
      this.writeConfig('authorization.json', normalized)
    }
    return normalized
  }

  saveProjectAuthorizationConfig(config: ProjectAuthorizationConfig): ProjectAuthorizationConfig {
    const normalized = normalizeProjectAuthorizationConfig(config)
    this.writeConfig('authorization.json', normalized)
    return normalized
  }

  getScanConfig(): ScanConfig {
    return this.readConfig<ScanConfig>('scan.json')
  }

  // ---- Work Tree Root 持久化 ----

  getWorkTreeStore(options?: WorkTreeStoreOptions): WorkTreeRootStore {
    return new WorkTreeRootStore(this.projectPath, options)
  }

  getWorkTreeRootDir(options?: WorkTreeStoreOptions): string {
    return this.getWorkTreeStore(options).rootDir
  }

  createOrRestoreWorkTreeKernel(
    input: CreateWorkTreeInput,
    options?: WorkTreeStoreOptions,
  ) {
    const store = this.getWorkTreeStore(options)
    const kernel = store.restoreOrCreate(input)
    store.attach(kernel)
    return kernel
  }

  // ---- 项目扫描 ----

  /**
   * 快速扫描项目结构
   * 返回结构化的目录树 + 关键文件内容
   */
  scanProject(): ProjectScan {
    const scanConfig = this.getScanConfig()
    const tree = this.buildTree(this.projectPath, 0, scanConfig)
    const keyFileContents = this.readKeyFiles(scanConfig)

    const scan: ProjectScan = {
      projectName: basename(this.projectPath),
      tree,
      keyFiles: keyFileContents,
      stats: this.collectStats(this.projectPath, scanConfig),
      scannedAt: new Date().toISOString(),
    }

    // 保存扫描结果
    this.writeConfig('cognition/latest-scan.json', scan)
    return scan
  }

  /** 构建目录树字符串 */
  private buildTree(dir: string, depth: number, config: ScanConfig): string {
    if (depth > config.maxDepth) return ''

    let entries: Dirent[]
    try {
      entries = readdirSync(dir, { withFileTypes: true }) as Dirent[]
    } catch {
      return ''
    }

    const lines: string[] = []
    const indent = '  '.repeat(depth)
    const ignoreSet = new Set(config.ignoreDirs)

    for (const entry of entries) {
      // 忽略目录
      if (entry.isDirectory() && ignoreSet.has(entry.name)) {
        lines.push(`${indent}${entry.name}/ [ignored]`)
        continue
      }

      // 忽略文件模式
      if (!entry.isDirectory() && this.matchesPattern(entry.name, config.ignorePatterns)) {
        continue
      }

      if (entry.isDirectory()) {
        lines.push(`${indent}${entry.name}/`)
        const sub = this.buildTree(join(dir, entry.name), depth + 1, config)
        if (sub) lines.push(sub)
      } else {
        try {
          const s = statSync(join(dir, entry.name))
          const size = s.size > 1024 ? `${(s.size / 1024).toFixed(1)}KB` : `${s.size}B`
          lines.push(`${indent}${entry.name} (${size})`)
        } catch {
          lines.push(`${indent}${entry.name}`)
        }
      }
    }

    return lines.join('\n')
  }

  /** 读取关键文件内容 */
  private readKeyFiles(config: ScanConfig): KeyFileContent[] {
    const results: KeyFileContent[] = []

    for (const keyFile of config.keyFiles) {
      const absPath = join(this.projectPath, keyFile)
      if (!existsSync(absPath)) continue

      try {
        const s = statSync(absPath)
        let content = readFileSync(absPath, 'utf-8')

        // 大文件截断
        if (s.size > config.largeFileThreshold) {
          content = content.slice(0, config.largeFileThreshold) + '\n\n... [文件已截断，共 ' + s.size + ' 字节]'
        }

        results.push({
          path: keyFile,
          content,
          size: s.size,
        })
      } catch {
        // 跳过无法读取的文件
      }
    }

    return results
  }

  /** 收集项目统计信息 */
  private collectStats(root: string, config: ScanConfig): ProjectStats {
    const stats: ProjectStats = {
      totalFiles: 0,
      totalDirs: 0,
      filesByExtension: {},
      totalSizeBytes: 0,
    }

    this.walkForStats(root, 0, config, stats)
    return stats
  }

  private walkForStats(dir: string, depth: number, config: ScanConfig, stats: ProjectStats): void {
    if (depth > config.maxDepth) return

    let entries: Dirent[]
    try {
      entries = readdirSync(dir, { withFileTypes: true }) as Dirent[]
    } catch {
      return
    }

    const ignoreSet = new Set(config.ignoreDirs)

    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (ignoreSet.has(entry.name)) continue
        stats.totalDirs++
        this.walkForStats(join(dir, entry.name), depth + 1, config, stats)
      } else {
        if (this.matchesPattern(entry.name, config.ignorePatterns)) continue
        stats.totalFiles++
        const ext = entry.name.includes('.') ? '.' + entry.name.split('.').pop()! : '(no ext)'
        stats.filesByExtension[ext] = (stats.filesByExtension[ext] ?? 0) + 1

        try {
          const s = statSync(join(dir, entry.name))
          stats.totalSizeBytes += s.size
        } catch { /* ignore */ }
      }
    }
  }

  private matchesPattern(filename: string, patterns: string[]): boolean {
    for (const pattern of patterns) {
      // 简单通配符匹配 *.ext
      if (pattern.startsWith('*.')) {
        if (filename.endsWith(pattern.slice(1))) return true
      } else if (filename === pattern) {
        return true
      }
    }
    return false
  }

  // ---- 持久化 ----

  /** 保存目标树快照 */
  saveGoalTreeSnapshot(tree: SerializedGoalNode[]): void {
    const filename = `snapshots/goals-${Date.now()}.json`
    this.writeConfig(filename, tree)
    this.writeConfig('snapshots/goals-latest.json', tree)
  }

  /** 加载最新目标树 */
  loadLatestGoalTree(): SerializedGoalNode[] | null {
    try {
      return this.readConfig<SerializedGoalNode[]>('snapshots/goals-latest.json')
    } catch {
      return null
    }
  }

  /** 保存压缩记忆归档 */
  saveArchive(agentId: string, memory: unknown): void {
    this.writeConfig(`archives/${agentId}.json`, memory)
  }

  /** 保存认知文档 */
  saveCognition(content: string): void {
    writeFileSync(join(this.pepacooDir, 'cognition', 'project-cognition.md'), content, 'utf-8')
  }

  /** 读取认知文档 */
  loadCognition(): string | null {
    const path = join(this.pepacooDir, 'cognition', 'project-cognition.md')
    if (!existsSync(path)) return null
    return readFileSync(path, 'utf-8')
  }

  getAutoMemoryDir(): string {
    this.ensureAutoMemoryFiles()
    return join(this.pepacooDir, 'memory')
  }

  getAutoMemoryEntrypointPath(): string {
    this.ensureAutoMemoryFiles()
    return join(this.pepacooDir, 'memory', 'MEMORY.md')
  }

  loadAutoMemory(): AutoMemorySnapshot {
    this.ensureAutoMemoryFiles()
    const entrypointPath = join(this.pepacooDir, 'memory', 'MEMORY.md')
    return {
      version: AUTO_MEMORY_VERSION,
      updatedAt: statSync(entrypointPath).mtime.toISOString(),
      entrypointPath,
      entrypointContent: readFileSync(entrypointPath, 'utf-8'),
      topicFiles: readdirSync(join(this.pepacooDir, 'memory'), { withFileTypes: true })
        .filter((entry) => entry.isFile())
        .map((entry) => entry.name)
        .filter((name) => name.toLowerCase().endsWith('.md'))
        .filter((name) => name !== 'MEMORY.md')
        .sort((left, right) => left.localeCompare(right)),
    }
  }

  saveAutoMemoryIndex(content: string): void {
    this.ensureAutoMemoryFiles()
    writeFileSync(join(this.pepacooDir, 'memory', 'MEMORY.md'), content, 'utf-8')
  }

  readAutoMemoryFile(filename: string): string | null {
    this.ensureAutoMemoryFiles()
    const sanitized = this.normalizeAutoMemoryFilename(filename)
    const path = join(this.pepacooDir, 'memory', sanitized)
    if (!existsSync(path)) return null
    return readFileSync(path, 'utf-8')
  }

  writeAutoMemoryFile(filename: string, content: string): void {
    this.ensureAutoMemoryFiles()
    const sanitized = this.normalizeAutoMemoryFilename(filename)
    writeFileSync(join(this.pepacooDir, 'memory', sanitized), content, 'utf-8')
  }

  appendAutoMemoryFile(filename: string, content: string): void {
    this.ensureAutoMemoryFiles()
    const sanitized = this.normalizeAutoMemoryFilename(filename)
    appendFileSync(join(this.pepacooDir, 'memory', sanitized), content, 'utf-8')
  }

  saveConversationMemory(memory: ConversationMemorySnapshot): void {
    this.writeConfig('cognition/conversation-memory.json', memory)
  }

  loadConversationMemory(): ConversationMemorySnapshot | null {
    return this.readConfigSafe<ConversationMemorySnapshot | null>('cognition/conversation-memory.json', null)
  }

  private ensureAutoMemoryFiles(): void {
    const memoryDir = join(this.pepacooDir, 'memory')
    mkdirSync(memoryDir, { recursive: true })

    const compactHistoryPath = join(memoryDir, 'compact-history.md')
    if (!existsSync(compactHistoryPath)) {
      writeFileSync(compactHistoryPath, '# Compact History\n\n', 'utf-8')
    }

    const entrypointPath = join(memoryDir, 'MEMORY.md')
    if (existsSync(entrypointPath)) return

    const legacy = this.loadConversationMemory()
    if (!legacy) {
      writeFileSync(entrypointPath, DEFAULT_AUTO_MEMORY_ENTRYPOINT, 'utf-8')
      return
    }

    const legacySummary = this.sanitizeLegacyMemoryText(legacy.summary)
    if (legacySummary) {
      writeFileSync(
        compactHistoryPath,
        [
          '# Compact History',
          '',
          '## Migrated From Legacy conversation-memory.json',
          '',
          legacySummary,
          '',
          '## Recent Dialogue Snapshot',
          '',
          ...legacy.recentMessages.map((message) => `- ${message.role}: ${message.content.replace(/\s+/g, ' ')}`),
          '',
        ].join('\n'),
        'utf-8',
      )
    }

    writeFileSync(
      entrypointPath,
      [
        '# MEMORY',
        '',
        '## Topics',
        '- compact-history.md: 旧版对话摘要迁移与后续 `/compact` 归档。',
        '',
        '## Startup Notes',
        legacySummary
          ? '- 已从旧版 conversation-memory.json 迁移历史摘要；详细内容见 compact-history.md。'
          : '- 暂无持久记忆；当出现稳定约束、长期决策或需要跨重启延续的上下文时，再写入这里或对应 topic file。',
        '',
      ].join('\n'),
      'utf-8',
    )
  }

  private normalizeAutoMemoryFilename(filename: string): string {
    const trimmed = filename.trim().replace(/\\/g, '/').replace(/^\/+/, '')
    if (!trimmed || trimmed.includes('../')) {
      throw new Error(`非法 memory 文件名: ${filename}`)
    }
    return trimmed.toLowerCase().endsWith('.md') ? trimmed : `${trimmed}.md`
  }

  private sanitizeLegacyMemoryText(content: string): string {
    return content
      .replace(/^\[older memory truncated\]\s*/gm, '')
      .replace(/\n?\.\.\. \[truncated\]/g, '')
      .trim()
  }

  // ---- 格式化输出 ----

  /** 生成扫描报告的 prompt 文本 */
  formatScanForPrompt(scan: ProjectScan): string {
    const fileExtSummary = Object.entries(scan.stats.filesByExtension)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 15)
      .map(([ext, count]) => `  ${ext}: ${count} 个`)
      .join('\n')

    const keyFileSections = scan.keyFiles
      .map((kf) => `--- ${kf.path} (${kf.size > 1024 ? (kf.size / 1024).toFixed(1) + 'KB' : kf.size + 'B'}) ---\n${kf.content}`)
      .join('\n\n')

    return `# 项目: ${scan.projectName}

## 目录结构
\`\`\`
${scan.projectName}/
${scan.tree}
\`\`\`

## 统计
- 文件数: ${scan.stats.totalFiles}
- 目录数: ${scan.stats.totalDirs}
- 总大小: ${(scan.stats.totalSizeBytes / 1024).toFixed(1)}KB

## 文件类型分布
${fileExtSummary}

## 关键文件内容
${keyFileSections}
`
  }
}

// ---- 辅助类型 ----

export interface KeyFileContent {
  path: string
  content: string
  size: number
}

export interface ProjectStats {
  totalFiles: number
  totalDirs: number
  filesByExtension: Record<string, number>
  totalSizeBytes: number
}

export interface ProjectScan {
  projectName: string
  tree: string
  keyFiles: KeyFileContent[]
  stats: ProjectStats
  scannedAt: string
}
