import { createHash, randomUUID } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join, resolve } from 'node:path'
import { resolveGlobalDir } from '../global-config.ts'

export interface PepaLocalRootServiceUserSummary {
  accountId: string
  accountLabel: string
  accountRole: string | null
  firstSeenAt: string
  lastSeenAt: string
  onlineClientCount: number
}

export interface PepaLocalRootServiceClientSession {
  id: string
  clientKind: string
  label: string
  processId: number
  attachedAt: string
  lastSeenAt: string
  accountId: string
  accountLabel: string
  accountRole: string | null
}

export interface PepaLocalRootServiceState {
  projectPath: string
  projectName: string
  projectKey: string
  serverId: string
  phase: 'local-centralized'
  status: 'running'
  createdAt: string
  startedAt: string
  updatedAt: string
  hostProcessId: number
  rootServerId: string | null
  rootServerName: string | null
  rootServerMode: string | null
  rootServerEndpoint: string | null
  lastCommand: string | null
  lastCommandAt: string | null
  onlineClients: PepaLocalRootServiceClientSession[]
  historicalUsers: PepaLocalRootServiceUserSummary[]
}

export interface PepaLocalRootServiceEnsureInput {
  projectPath: string
  projectName?: string
  hostProcessId?: number
  rootServerId?: string | null
  rootServerName?: string | null
  rootServerMode?: string | null
  rootServerEndpoint?: string | null
}

export interface PepaLocalRootServiceClientInput {
  projectPath: string
  clientKind: string
  label?: string
  processId?: number
  accountId: string
  accountLabel: string
  accountRole?: string | null
}

const localServices = new Map<string, PepaLocalRootServiceState>()
const ROOT_SERVICE_REGISTRY_DIR = 'root-services'

function stableProjectPath(projectPath: string): string {
  return resolve(projectPath)
}

function createProjectKey(projectPath: string): string {
  return createHash('sha1').update(stableProjectPath(projectPath)).digest('hex').slice(0, 12)
}

function cloneState<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function getRegistryDir(): string {
  const dir = join(resolveGlobalDir(), ROOT_SERVICE_REGISTRY_DIR)
  mkdirSync(dir, { recursive: true })
  return dir
}

function getRegistryPath(projectKey: string): string {
  return join(getRegistryDir(), `${projectKey}.json`)
}

function readPersistedService(projectKey: string): PepaLocalRootServiceState | null {
  const filePath = getRegistryPath(projectKey)
  if (!existsSync(filePath)) return null
  try {
    const parsed = JSON.parse(readFileSync(filePath, 'utf-8')) as PepaLocalRootServiceState
    if (!parsed || parsed.projectKey !== projectKey || !parsed.projectPath) return null
    parsed.onlineClients = Array.isArray(parsed.onlineClients) ? parsed.onlineClients : []
    parsed.historicalUsers = Array.isArray(parsed.historicalUsers) ? parsed.historicalUsers : []
    updateUserCounters(parsed)
    localServices.set(projectKey, parsed)
    return parsed
  } catch {
    return null
  }
}

function writePersistedService(service: PepaLocalRootServiceState): void {
  localServices.set(service.projectKey, service)
  writeFileSync(getRegistryPath(service.projectKey), `${JSON.stringify(service, null, 2)}\n`, 'utf-8')
}

function getMutableServiceByKey(projectKey: string): PepaLocalRootServiceState | null {
  return readPersistedService(projectKey) ?? localServices.get(projectKey) ?? null
}

function getMutableService(projectPath: string): PepaLocalRootServiceState | null {
  return getMutableServiceByKey(createProjectKey(projectPath))
}

function updateUserCounters(service: PepaLocalRootServiceState): void {
  const onlineCounts = service.onlineClients.reduce<Map<string, number>>((acc, client) => {
    acc.set(client.accountId, (acc.get(client.accountId) ?? 0) + 1)
    return acc
  }, new Map())
  for (const user of service.historicalUsers) {
    user.onlineClientCount = onlineCounts.get(user.accountId) ?? 0
  }
}

function upsertHistoricalUser(service: PepaLocalRootServiceState, client: PepaLocalRootServiceClientSession): void {
  const existing = service.historicalUsers.find((entry) => entry.accountId === client.accountId)
  if (existing) {
    existing.accountLabel = client.accountLabel
    existing.accountRole = client.accountRole
    existing.lastSeenAt = client.lastSeenAt
  } else {
    service.historicalUsers.push({
      accountId: client.accountId,
      accountLabel: client.accountLabel,
      accountRole: client.accountRole,
      firstSeenAt: client.attachedAt,
      lastSeenAt: client.lastSeenAt,
      onlineClientCount: 0,
    })
  }
  updateUserCounters(service)
}

function resolveDefaultLabel(clientKind: string, projectPath: string): string {
  switch (clientKind) {
    case 'shell-console':
      return 'Pepa Shell'
    case 'desktop-ui':
      return 'Pepa Desktop'
    case 'legacy-gui':
      return 'Legacy GUI'
    case 'renderer-check':
      return 'Renderer Check'
    default:
      return `${clientKind}:${basename(projectPath)}`
  }
}

export function ensureLocalRootService(input: PepaLocalRootServiceEnsureInput): PepaLocalRootServiceState {
  const projectPath = stableProjectPath(input.projectPath)
  const projectKey = createProjectKey(projectPath)
  const now = new Date().toISOString()
  const existing = getMutableServiceByKey(projectKey)
  if (existing) {
    existing.projectName = input.projectName?.trim() || existing.projectName
    existing.hostProcessId = input.hostProcessId ?? existing.hostProcessId
    existing.rootServerId = input.rootServerId ?? existing.rootServerId
    existing.rootServerName = input.rootServerName ?? existing.rootServerName
    existing.rootServerMode = input.rootServerMode ?? existing.rootServerMode
    existing.rootServerEndpoint = input.rootServerEndpoint ?? existing.rootServerEndpoint
    existing.updatedAt = now
    writePersistedService(existing)
    return cloneState(existing)
  }

  const created: PepaLocalRootServiceState = {
    projectPath,
    projectName: input.projectName?.trim() || basename(projectPath),
    projectKey,
    serverId: `local-root-service-${projectKey}`,
    phase: 'local-centralized',
    status: 'running',
    createdAt: now,
    startedAt: now,
    updatedAt: now,
    hostProcessId: input.hostProcessId ?? process.pid,
    rootServerId: input.rootServerId ?? null,
    rootServerName: input.rootServerName ?? null,
    rootServerMode: input.rootServerMode ?? null,
    rootServerEndpoint: input.rootServerEndpoint ?? null,
    lastCommand: null,
    lastCommandAt: null,
    onlineClients: [],
    historicalUsers: [],
  }
  writePersistedService(created)
  return cloneState(created)
}

export function getLocalRootServiceState(projectPath: string): PepaLocalRootServiceState | null {
  const service = getMutableService(projectPath)
  return service ? cloneState(service) : null
}

export function attachLocalRootServiceClient(input: PepaLocalRootServiceClientInput): PepaLocalRootServiceClientSession {
  const projectPath = stableProjectPath(input.projectPath)
  const service = getMutableService(projectPath)
  if (!service) {
    throw new Error(`本地 root-service 尚未注册: ${projectPath}`)
  }
  const now = new Date().toISOString()
  const client: PepaLocalRootServiceClientSession = {
    id: `client-${randomUUID()}`,
    clientKind: input.clientKind,
    label: input.label?.trim() || resolveDefaultLabel(input.clientKind, projectPath),
    processId: input.processId ?? process.pid,
    attachedAt: now,
    lastSeenAt: now,
    accountId: input.accountId,
    accountLabel: input.accountLabel,
    accountRole: input.accountRole ?? null,
  }
  service.onlineClients.push(client)
  service.updatedAt = now
  upsertHistoricalUser(service, client)
  writePersistedService(service)
  return cloneState(client)
}

export function detachLocalRootServiceClient(projectPath: string, clientId: string): PepaLocalRootServiceState | null {
  const service = getMutableService(projectPath)
  if (!service) return null
  const nextClients = service.onlineClients.filter((entry) => entry.id !== clientId)
  if (nextClients.length === service.onlineClients.length) return cloneState(service)
  service.onlineClients = nextClients
  service.updatedAt = new Date().toISOString()
  updateUserCounters(service)
  writePersistedService(service)
  return cloneState(service)
}

export function touchLocalRootServiceClient(projectPath: string, clientId: string): PepaLocalRootServiceClientSession | null {
  const service = getMutableService(projectPath)
  if (!service) return null
  const client = service.onlineClients.find((entry) => entry.id === clientId)
  if (!client) return null
  client.lastSeenAt = new Date().toISOString()
  service.updatedAt = client.lastSeenAt
  upsertHistoricalUser(service, client)
  writePersistedService(service)
  return cloneState(client)
}

export function updateLocalRootServiceClientIdentity(
  projectPath: string,
  clientId: string,
  identity: Pick<PepaLocalRootServiceClientInput, 'accountId' | 'accountLabel' | 'accountRole'>,
): PepaLocalRootServiceClientSession | null {
  const service = getMutableService(projectPath)
  if (!service) return null
  const client = service.onlineClients.find((entry) => entry.id === clientId)
  if (!client) return null
  client.accountId = identity.accountId
  client.accountLabel = identity.accountLabel
  client.accountRole = identity.accountRole ?? null
  client.lastSeenAt = new Date().toISOString()
  service.updatedAt = client.lastSeenAt
  upsertHistoricalUser(service, client)
  writePersistedService(service)
  return cloneState(client)
}

export function recordLocalRootServiceCommand(projectPath: string, command: string): PepaLocalRootServiceState | null {
  const service = getMutableService(projectPath)
  if (!service) return null
  const normalized = command.trim()
  if (!normalized) return cloneState(service)
  service.lastCommand = normalized
  service.lastCommandAt = new Date().toISOString()
  service.updatedAt = service.lastCommandAt
  writePersistedService(service)
  return cloneState(service)
}