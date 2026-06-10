import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { networkInterfaces } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  applyModelProfileToProject,
  applyProviderProfileToProject,
  exportProjectModelsAsProfile,
  exportProjectProvidersAsProfile,
  getModelProfile,
  getProviderProfile,
  initGlobalConfig,
  listModelProfiles,
  listProviderProfiles,
  resolveGlobalDir,
} from './global-config.ts'
import {
  focusPepaPicoWorkspace,
  getPepaPicoRuntimeSnapshot,
  getPepaPicoInteractiveSuggestions,
  managePepaPicoKnowledgeGraph,
  managePepaPicoNodeEditor,
  managePepaPicoNodeAuthorization,
  openPepaPicoTerminalRuntime,
  restorePepaPicoConversation,
  runPepaPicoTerminalInput,
  setPepaPicoRuntimeUserContext,
  type PepaNodeEditorStatus,
  type PepaNodeAuthorizationStatus,
  type PepaPicoTerminalInputOptions,
  type PepaPicoRuntimeSnapshot,
  type PepaPicoTerminalInputResult,
} from './pepapico.ts'
import { executeShellCommand } from './pepa/command-service.ts'
import { startAgentHubWebServer, type AgentHubWebServerHandle } from './agenthub-web.ts'
import type { PepaChatMode, PepaShellCommandResult, PepaShellState, PepaThinkingMode } from './pepa/shell-types.ts'
import type { ChatMessage } from './provider/types.ts'
import { getLocalRootServiceState } from './root-service/local-service.ts'
import type { PepaLocalRootServiceState } from './root-service/local-service.ts'
import { createUserAuthConfig, UserAuthStore } from './user-auth.ts'
import type { AuthAccountSummary, AuthUser, UserAuthConfig, UserSessionContext } from './user-auth.ts'
import { PepacooWorkspace } from './workspace.ts'
import type { Capability, KnowledgeGraphSnapshot, SupervisorCapability, WorkNodeAlignmentContract, WorkTreeState } from './worktree/types.ts'

type ElectronModule = typeof import('electron')
type UiTurnRole = 'user' | 'assistant' | 'system'

interface UiTurn {
  id: string
  role: UiTurnRole
  text: string
  createdAt: string
  kind?: string
  mode?: PepaChatMode
  thinkingMode?: PepaThinkingMode
  meta?: Record<string, string | number | boolean | null>
}

interface UiOptions {
  projectPath: string
  projectPathExplicit: boolean
  check: boolean
  electronCheck: boolean
  rendererCheck: boolean
  devtools: boolean
}

interface UiState {
  snapshot: PepaPicoRuntimeSnapshot
  shell: PepaShellState
  turns: UiTurn[]
  busy: boolean
  startedAt: string
  sessions: UiSessionState
  mate: UiMateState
  server: PepaLocalRootServiceState | null
  runtimeError?: string | null
}

interface UiBootstrapResponse extends UiState {
  featuredCommands: Array<{ value: string; description: string; category: string }>
  settings: UiSettingsData
}

interface UiSubmitResponse extends UiState {
  result?: PepaPicoTerminalInputResult | PepaShellCommandResult
  error?: string
}

interface UiRuntimeEvent {
  type: 'run-started' | 'run-output' | 'run-stopping' | 'run-finished'
  requestId: string
  chunk?: string
  text?: string
  aborted?: boolean
}

interface UiStopResponse {
  stopped: boolean
  requestId?: string
}

interface UiTurnRuntimeState {
  agentId: string
  beforeMessages: ChatMessage[]
  afterMessages: ChatMessage[]
}

type UiDesktopSessionStatus = 'active' | 'archived'

interface UiDesktopSessionRecord {
  id: string
  nodeId: string
  agentId?: string
  activeWorkAreaId?: string
  name: string
  status: UiDesktopSessionStatus
  createdAt: string
  updatedAt: string
  turns: UiTurn[]
  checkpoints: Record<string, UiTurnRuntimeState>
  agentMessages?: ChatMessage[]
  thinkingMode?: PepaThinkingMode
}

interface UiDesktopSessionStore {
  version: '0.1.0'
  updatedAt: string
  lastNodeId?: string
  activeByNode: Record<string, string>
  sessions: Record<string, UiDesktopSessionRecord>
}

interface UiSessionSummary {
  id: string
  nodeId: string
  name: string
  status: UiDesktopSessionStatus
  createdAt: string
  sessionEpoch: string
  updatedAt: string
  turnCount: number
  isActive: boolean
}

interface UiSessionState {
  activeNodeId: string | null
  activeSessionId: string | null
  activeStatus: UiDesktopSessionStatus | null
  sessions: UiSessionSummary[]
}

type UiMemoryExportKind = 'session' | 'node'

interface UiExportMemoryResponse {
  canceled: boolean
  savedToPath?: string
}

interface UiPickAttachmentsResponse extends UiAttachmentResponse {
  canceled: boolean
}

interface UiPickDirectoryResponse {
  canceled: boolean
  filePath?: string
}

type UiConfigKind = 'providers' | 'models' | 'appearance' | 'project-theme'
type UiPresetKind = 'providers' | 'models'
type UiPresetAction = 'save-current' | 'apply'

interface UiProjectFilesPayload {
  providersText: string
  modelsText: string
  appearanceText: string
  projectThemeText?: string
}

interface UiSettingsInventoryEntry {
  name: string
  description?: string
  updatedAt: string
  lastSelectedAt?: string
  summary: string
  jsonText: string
}

interface UiPresetActionPayload {
  kind: UiPresetKind
  action: UiPresetAction
  presetName: string
  description?: string
}

interface UiAttachmentResponse extends UiState {
  added: string[]
  errors: string[]
}

interface UiSaveProjectAsResponse {
  canceled: boolean
  savedToPath?: string
}

interface UiAccountUser {
  id: string
  email: string
  displayName: string
  themeColor: string
  role: string
  status: string
}

interface UiAccountSummary {
  user: UiAccountUser
  activeSessions: number
  hasValidSession: boolean
  isPreferred: boolean
}

interface UiAccountState {
  current: UiAccountUser | null
  accounts: UiAccountSummary[]
  dataFile: string
  globalDir: string
}

interface UiMateEntry {
  key: string
  userId: string | null
  email: string
  displayName: string
  role: string
  status: string
  permissionNodeId: string | null
  permissionNodeLabel: string
  allowedInterventions: string[]
  source: string
  isCurrent: boolean
  canManage: boolean
  canIssueCode: boolean
  canRemoveBinding: boolean
  manageReason: string | null
  bindingNote?: string
}

interface UiMateState {
  collaborationEnabled: boolean
  collaborationEndpoint: string
  pendingInvites: number
  canManageMembers: boolean
  currentPermissionNodeId: string | null
  currentPermissionNodeLabel: string
  entries: UiMateEntry[]
}

interface UiSettingsData {
  providersText: string
  modelsText: string
  appearanceText: string
  projectThemeText: string
  providerProfiles: UiSettingsInventoryEntry[]
  modelProfiles: UiSettingsInventoryEntry[]
  account: UiAccountState
}

interface UiAuthResponse extends UiState {
  settings: UiSettingsData
}

interface UiPresetActionResponse extends UiState {
  settings: UiSettingsData
  message?: string
}

interface UiNodeAuthorizationResponse {
  state: UiState
  status: PepaNodeAuthorizationStatus
  message?: string
  generatedCode?: string
}

interface UiNodeEditorResponse {
  state: UiState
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

interface UiMateActionResponse extends UiState {
  message?: string
}

interface UiKnowledgeActionResponse extends UiState {
  message?: string
}

interface UiAgentHubDesktopResponse {
  action: 'open' | 'status' | 'stop'
  status: 'running' | 'stopped'
  url: string
  port: number
  pid?: number
  startedAt?: string
  external?: boolean
}

interface UiMobileSyncAddress {
  interfaceName: string
  address: string
  url: string
}

interface UiMobileSyncResponse {
  status: 'running' | 'stopped'
  port: number
  localUrl: string
  recommendedUrl: string
  addresses: UiMobileSyncAddress[]
  copied: boolean
  message: string
}

interface UiMobileSyncCodeResponse {
  code: string
  copied: boolean
  exportedAt: string
  message: string
}

const __dirname = dirname(fileURLToPath(import.meta.url))
const desktopRoot = join(__dirname, 'pepa', 'desktop')
const DEFAULT_APPEARANCE_TEXT = `${JSON.stringify({
  theme: 'light',
  accent: '#e94f97',
  uiFont: 'Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif',
  monoFont: 'ui-monospace, SFMono-Regular, Consolas, "Liberation Mono", monospace',
  baseFontSize: 14,
  terminalFontSize: 13,
}, null, 2)}\n`
const DEFAULT_PROJECT_THEME_TEXT = `${JSON.stringify({
  enabled: false,
  accent: '#3d8bfd',
}, null, 2)}\n`
const DEFAULT_LOCAL_PROJECT_OWNER_INTERVENTIONS: SupervisorCapability[] = [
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

let snapshot: PepaPicoRuntimeSnapshot | null = null
let shellState: PepaShellState | null = null
let turns: UiTurn[] = []
let busy = false
let turnCounter = 0
let currentProjectPath = process.cwd()
let authStore: UserAuthStore | null = null
let authConfig: UserAuthConfig | null = null
let authContext: UserSessionContext | null = null
let activeRun: { requestId: string; controller: AbortController } | null = null
let turnRuntimeState = new Map<string, UiTurnRuntimeState>()
let desktopSessionStore: UiDesktopSessionStore | null = null
let activeSessionId: string | null = null
let activeNodeId: string | null = null
let currentAgentMessages: ChatMessage[] | null = null
let runtimeInitializationError: string | null = null
const startedAt = new Date().toISOString()

async function main(): Promise<void> {
  const userArgs = getUserArgs()
  const options = parseArgs(userArgs)
  if (!isElectronMainProcess()) {
    if (options.check) {
      await initializeRuntime(options.projectPath)
      const state = getUiState()
      console.log(`Pepa Desktop ready: project=${state.snapshot.projectName} node=${state.snapshot.focusedNodeId} model=${state.snapshot.modelName}`)
      return
    }
    await launchElectronProcess(userArgs)
    return
  }

  await startDesktopApp(options)
}

async function startDesktopApp(options: UiOptions): Promise<void> {
  const electron: ElectronModule = await import('electron')
  const { app, BrowserWindow, Notification, ipcMain, clipboard, dialog } = electron
  const windows = new Set<InstanceType<ElectronModule['BrowserWindow']>>()
  let agentHubServer: AgentHubWebServerHandle | null = null
  let agentHubStartedAt: string | undefined

  writeDesktopStartupLog(`startDesktopApp argv=${process.argv.slice(2).join(' ')}`)

  const getAgentHubDesktopPort = (): number => {
    const parsed = Number(process.env.AGENTHUB_DESKTOP_PORT ?? process.env.AGENTHUB_PORT)
    return Number.isInteger(parsed) && parsed > 0 ? parsed : 4320
  }

  const getAgentHubDesktopUrl = (): string => `http://127.0.0.1:${getAgentHubDesktopPort()}`

  const getAgentHubStaticDir = (): string => join(__dirname, 'agenthub', 'web')

  const getAgentHubDataDir = (): string => {
    const dataDir = resolve(app.getPath('userData'), 'agenthub')
    mkdirSync(dataDir, { recursive: true })
    return dataDir
  }

  const ensureAgentHubDesktopServer = async (): Promise<UiAgentHubDesktopResponse> => {
    const port = getAgentHubDesktopPort()
    const url = getAgentHubDesktopUrl()
    if (await isAgentHubServerReady(url)) {
      return {
        action: 'open',
        status: 'running',
        url,
        port,
        pid: agentHubServer ? process.pid : undefined,
        startedAt: agentHubStartedAt,
        external: !agentHubServer,
      }
    }

    if (agentHubServer) {
      await waitForAgentHubServer(url, 10_000)
      return {
        action: 'open',
        status: 'running',
        url,
        port,
        pid: process.pid,
        startedAt: agentHubStartedAt,
      }
    }

    agentHubStartedAt = new Date().toISOString()
    agentHubServer = await startAgentHubWebServer({
      port,
      host: '0.0.0.0',
      rootDir: currentProjectPath,
      staticDir: getAgentHubStaticDir(),
      statePath: process.env.AGENTHUB_STATE_PATH ?? resolve(getAgentHubDataDir(), `desktop-agenthub-${port}.json`),
      log: false,
    })
    await waitForAgentHubServer(url, 10_000)
    return {
      action: 'open',
      status: 'running',
      url,
      port,
      pid: process.pid,
      startedAt: agentHubStartedAt,
    }
  }

  const openAgentHubDesktopWindow = async (): Promise<UiAgentHubDesktopResponse> => {
    const status = await ensureAgentHubDesktopServer()
    const agentHubWindow = new BrowserWindow({
      width: 1280,
      height: 820,
      minWidth: 860,
      minHeight: 620,
      title: 'AgentHub',
      backgroundColor: '#f5f7fb',
      autoHideMenuBar: true,
      webPreferences: {
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    })
    await agentHubWindow.loadURL(status.url)
    if (Notification.isSupported()) {
      new Notification({
        title: 'AgentHub 已打开',
        body: `${status.url} · 本地多 Agent 工作台`,
      }).show()
    }
    return status
  }

  const getAgentHubDesktopStatus = async (): Promise<UiAgentHubDesktopResponse> => {
    const port = getAgentHubDesktopPort()
    const url = getAgentHubDesktopUrl()
    const running = await isAgentHubServerReady(url)
    return {
      action: 'status',
      status: running ? 'running' : 'stopped',
      url,
      port,
      pid: agentHubServer ? process.pid : undefined,
      startedAt: agentHubStartedAt,
      external: running && !agentHubServer,
    }
  }

  const getMobileSyncInfo = async (): Promise<UiMobileSyncResponse> => {
    const status = await ensureAgentHubDesktopServer()
    const addresses = getAgentHubLanAddresses(status.port)
    const recommendedUrl = addresses[0]?.url ?? status.url
    clipboard.writeText(recommendedUrl)
    return {
      status: status.status,
      port: status.port,
      localUrl: status.url,
      recommendedUrl,
      addresses,
      copied: true,
      message: addresses.length > 0
        ? `手机同步地址已复制：${recommendedUrl}`
        : `未找到局域网 IP，已复制本机地址：${recommendedUrl}`,
    }
  }

  const getMobileSyncCode = async (): Promise<UiMobileSyncCodeResponse> => {
    const status = await ensureAgentHubDesktopServer()
    const account = authContext?.user.email || authContext?.user.displayName || 'desktop-sync'
    const response = await fetch(`${status.url}/api/mobile/home?account=${encodeURIComponent(account)}`)
    if (!response.ok) throw new Error(`AgentHub mobile snapshot failed: HTTP ${response.status}`)
    const home = await response.json() as unknown
    const exportedAt = new Date().toISOString()
    const payload = {
      version: 1,
      source: 'Pepa Code Shell',
      exportedAt,
      home,
    }
    const code = `AGENTHUB_SYNC_V1:${Buffer.from(JSON.stringify(payload), 'utf-8').toString('base64')}`
    clipboard.writeText(code)
    return {
      code,
      copied: true,
      exportedAt,
      message: '离线同步码已复制，可以粘贴到手机端导入',
    }
  }

  const stopAgentHubDesktopServer = (): UiAgentHubDesktopResponse => {
    const port = getAgentHubDesktopPort()
    const url = getAgentHubDesktopUrl()
    if (agentHubServer) {
      agentHubServer.server.close()
    }
    agentHubServer = null
    agentHubStartedAt = undefined
    return { action: 'stop', status: 'stopped', url, port }
  }

  const broadcastRuntimeEvent = (payload: UiRuntimeEvent): void => {
    for (const window of windows) {
      if (!window.isDestroyed()) {
        window.webContents.send('pepa:runtime-event', payload)
      }
    }
  }

  app.name = 'Pepa Code Shell'
  writeDesktopStartupLog('before app.whenReady')
  await app.whenReady()
  writeDesktopStartupLog(`after app.whenReady packaged=${app.isPackaged}`)
  options.projectPath = resolveDesktopProjectPath(options, app)
  currentProjectPath = options.projectPath
  writeDesktopStartupLog(`desktop project=${options.projectPath}`)
  ipcMain.handle('pepa:bootstrap', async () => {
    if (!snapshot || !shellState) await initializeRuntimeSafely(options.projectPath)
    return getDesktopBootstrapPayload()
  })
  ipcMain.handle('pepa:settings', () => getSettingsData())
  ipcMain.handle('pepa:state', async () => {
    if (!snapshot || !shellState) {
      await initializeRuntimeSafely(currentProjectPath)
      return getUiStateOrUnavailable()
    }
    try {
      snapshot = getPepaPicoRuntimeSnapshot()
      shellState = shellStateFromSnapshot(snapshot, shellState?.thinkingMode ?? 'off')
      runtimeInitializationError = null
      return getUiState()
    } catch (caught) {
      runtimeInitializationError = getErrorMessage(caught)
      writeDesktopStartupLog(`state refresh failed ${runtimeInitializationError}`)
      return getUiStateOrUnavailable()
    }
  })
  ipcMain.handle('pepa:completions', (_event, payload: unknown) => {
    const line = isLinePayload(payload) ? payload.line : ''
    try {
      return { line, suggestions: getDesktopCompletionSuggestions(line, 14) }
    } catch {
      return { line, suggestions: [] }
    }
  })
  ipcMain.handle('pepa:submit', async (_event, payload: unknown) => {
    if (!isSubmitPayload(payload)) throw new Error('Expected payload: { text: string, forkTurnId?: string }')
    return submitInput(payload.text, broadcastRuntimeEvent, payload.forkTurnId)
  })
  ipcMain.handle('pepa:stop', async () => stopActiveRun(broadcastRuntimeEvent))
  ipcMain.handle('pepa:copy', (_event, payload: unknown) => {
    if (!isTextPayload(payload)) throw new Error('Expected payload: { text: string }')
    clipboard.writeText(payload.text)
    return true
  })
  ipcMain.handle('pepa:open-path', async (_event, payload: unknown) => {
    if (!isPathPayload(payload)) throw new Error('Expected payload: { path: string }')
    await openPathInFileManager(payload.path)
    return true
  })
  ipcMain.handle('pepa:save-config', async (_event, payload: unknown) => {
    if (!isConfigPayload(payload)) throw new Error('Expected payload: { kind: providers|models|appearance, text: string }')
    const settings = saveProjectConfig(payload.kind, payload.text)
    if (payload.kind === 'providers' || payload.kind === 'models') {
      await initializeRuntimeSafely(getSettingsProjectPath(), true)
      return getSettingsData()
    }
    return settings
  })
  ipcMain.handle('pepa:preset-action', async (_event, payload: unknown) => {
    if (!isPresetActionPayload(payload)) {
      throw new Error('Expected payload: { kind: providers|models, action: save-current|apply, presetName: string, description?: string }')
    }
    return handleSettingsPresetAction(payload)
  })
  ipcMain.handle('pepa:attach-files', async (_event, payload: unknown) => {
    if (!isAttachmentPayload(payload)) throw new Error('Expected payload: { paths: string[] }')
    return attachFiles(payload.paths)
  })
  ipcMain.handle('pepa:pick-attachments', async () => {
    const result = await dialog.showOpenDialog({
      title: '添加附件',
      properties: ['openFile', 'multiSelections'],
    })
    if (result.canceled || result.filePaths.length === 0) {
      return { canceled: true, ...getUiState(), added: [], errors: [] } satisfies UiPickAttachmentsResponse
    }
    const attached = await attachFiles(result.filePaths)
    return { canceled: false, ...attached } satisfies UiPickAttachmentsResponse
  })
  ipcMain.handle('pepa:pick-directory', async () => {
    const result = await dialog.showOpenDialog({
      title: '选择本地工作区目录',
      properties: ['openDirectory', 'createDirectory'],
    })
    if (result.canceled || !result.filePaths[0]) return { canceled: true } satisfies UiPickDirectoryResponse
    return { canceled: false, filePath: resolve(result.filePaths[0]) } satisfies UiPickDirectoryResponse
  })
  ipcMain.handle('pepa:clear-attachments', async () => clearPendingAttachments())
  ipcMain.handle('pepa:remove-attachment', async (_event, payload: unknown) => {
    if (!isAttachmentIdPayload(payload)) throw new Error('Expected payload: { attachmentId: string }')
    return removePendingAttachment(payload.attachmentId)
  })
  ipcMain.handle('pepa:return-turn', async (_event, payload: unknown) => {
    if (!isTurnActionPayload(payload)) throw new Error('Expected payload: { turnId: string }')
    return restoreTurnCheckpoint(payload.turnId)
  })
  ipcMain.handle('pepa:select-session', (_event, payload: unknown) => {
    if (!isSelectSessionPayload(payload)) throw new Error('Expected payload: { nodeId: string, sessionId?: string }')
    return selectNodeSession(payload.nodeId, payload.sessionId)
  })
  ipcMain.handle('pepa:new-session', (_event, payload: unknown) => {
    if (!isSessionNodePayload(payload)) throw new Error('Expected payload: { nodeId: string }')
    return createNodeSession(payload.nodeId)
  })
  ipcMain.handle('pepa:archive-session', () => archiveActiveSession())
  ipcMain.handle('pepa:export-memory', async (_event, payload: unknown) => {
    if (!isExportMemoryPayload(payload)) throw new Error('Expected payload: { kind: session|node, nodeId?: string, sessionId?: string }')
    return exportMemory(dialog, payload.kind, payload.nodeId, payload.sessionId)
  })
  ipcMain.handle('pepa:save-project', (_event, payload: unknown) => {
    if (!isProjectFilesPayload(payload)) {
      throw new Error('Expected payload: { providersText: string, modelsText: string, appearanceText: string, projectThemeText?: string }')
    }
    saveProjectFiles(getSettingsProjectPath(), payload)
    return getSettingsData()
  })
  ipcMain.handle('pepa:save-project-as', async (_event, payload: unknown) => {
    if (!isProjectFilesPayload(payload)) {
      throw new Error('Expected payload: { providersText: string, modelsText: string, appearanceText: string, projectThemeText?: string }')
    }
    const result = await dialog.showOpenDialog({
      title: '项目另存为',
      properties: ['openDirectory', 'createDirectory'],
    })
    if (result.canceled || !result.filePaths[0]) return { canceled: true } satisfies UiSaveProjectAsResponse
    const savedToPath = resolve(result.filePaths[0])
    saveProjectFiles(savedToPath, payload)
    return { canceled: false, savedToPath } satisfies UiSaveProjectAsResponse
  })
  ipcMain.handle('pepa:auth', (_event, payload: unknown) => {
    if (!isAuthPayload(payload)) throw new Error('Expected payload: { action: string }')
    handleAuthAction(payload)
    snapshot = getPepaPicoRuntimeSnapshot()
    shellState = shellStateFromSnapshot(snapshot, shellState?.thinkingMode ?? 'off')
    return {
      ...getUiState(),
      settings: getSettingsData(),
    } satisfies UiAuthResponse
  })
  ipcMain.handle('pepa:node-authorization', (_event, payload: unknown) => {
    if (!isNodeAuthorizationPayload(payload)) {
      throw new Error('Expected payload: { action: describe|apply-code|generate-code|refresh-codes, nodeId: string, code?: string, allowedInterventions?: string[] }')
    }
    const result = managePepaPicoNodeAuthorization(payload)
    snapshot = result.snapshot
    shellState = shellStateFromSnapshot(result.snapshot, shellState?.thinkingMode ?? 'off')
    return {
      state: getUiState(),
      status: result.status,
      message: result.message,
      generatedCode: result.generatedCode,
    } satisfies UiNodeAuthorizationResponse
  })
  ipcMain.handle('pepa:node-editor', async (_event, payload: unknown) => {
    if (!isNodeEditorPayload(payload)) {
      throw new Error('Expected payload: { action: describe-node|describe-create-child|apply-node|create-child|portal-handshake-*, nodeId: string, ... }')
    }
    const result = await managePepaPicoNodeEditor(payload)
    snapshot = result.snapshot
    shellState = shellStateFromSnapshot(result.snapshot, shellState?.thinkingMode ?? 'off')
    return {
      state: getUiState(),
      status: result.status,
      message: result.message,
    } satisfies UiNodeEditorResponse
  })
  ipcMain.handle('pepa:mate-action', (_event, payload: unknown) => {
    if (!isMateActionPayload(payload)) {
      throw new Error('Expected payload: { action: remove-binding, userId?: string, email?: string }')
    }
    const result = handleMateAction(payload)
    return {
      ...getUiState(),
      message: result.message,
    } satisfies UiMateActionResponse
  })
  ipcMain.handle('pepa:knowledge-action', (_event, payload: unknown) => {
    if (!isKnowledgeActionPayload(payload)) {
      throw new Error('Expected payload: { action: save-node-alignment|save-root-graph|sync-graph-from-tree, ... }')
    }
    const result = managePepaPicoKnowledgeGraph(payload)
    snapshot = result.snapshot
    shellState = shellStateFromSnapshot(result.snapshot, shellState?.thinkingMode ?? 'off')
    return {
      ...getUiState(),
      message: result.message,
    } satisfies UiKnowledgeActionResponse
  })
  ipcMain.handle('pepa:set-mode', async (_event, payload: unknown) => {
    if (!isModePayload(payload)) throw new Error('Expected payload: { mode: agent|ask|plan }')
    return setChatMode(payload.mode)
  })
  ipcMain.handle('pepa:set-thinking', (_event, payload: unknown) => {
    if (!isThinkingPayload(payload)) throw new Error('Expected payload: { thinkingMode: off|low|medium|high|xhigh }')
    return setThinkingMode(payload.thinkingMode)
  })
  ipcMain.handle('pepa:open-project', async (_event, payload: unknown) => {
    const mode = isOpenProjectPayload(payload) ? payload.mode : 'open'
    const result = await dialog.showOpenDialog({
      title: mode === 'new' ? '新建本地项目' : '打开本地项目',
      properties: ['openDirectory', 'createDirectory'],
    })
    if (result.canceled || !result.filePaths[0]) {
      return { canceled: true, ...getUiStateOrUnavailable(), settings: getSettingsData() }
    }
    const projectPath = resolve(result.filePaths[0])
    await initializeRuntimeSafely(projectPath, true)
    return { canceled: false, ...getUiStateOrUnavailable(), settings: getSettingsData(projectPath) }
  })
  ipcMain.handle('pepa:open-project-window', async (_event, payload: unknown) => {
    const mode = isOpenProjectPayload(payload) ? payload.mode : 'open'
    const result = await dialog.showOpenDialog({
      title: mode === 'new' ? '新窗口新建本地项目' : '新窗口打开本地项目',
      properties: ['openDirectory', 'createDirectory'],
    })
    if (result.canceled || !result.filePaths[0]) return { canceled: true }
    const projectPath = resolve(result.filePaths[0])
    const pid = await spawnDetachedDesktopShell(projectPath)
    return { canceled: false, projectPath, pid }
  })
  ipcMain.handle('pepa:agenthub', async (_event, payload: unknown) => {
    const action = isAgentHubPayload(payload) ? payload.action : 'open'
    if (action === 'status') return getAgentHubDesktopStatus()
    if (action === 'stop') return stopAgentHubDesktopServer()
    return openAgentHubDesktopWindow()
  })
  ipcMain.handle('pepa:mobile-sync', () => getMobileSyncInfo())
  ipcMain.handle('pepa:mobile-sync-code', () => getMobileSyncCode())

  const createWindow = async (show = true): Promise<InstanceType<ElectronModule['BrowserWindow']>> => {
    const window = new BrowserWindow({
      width: 1320,
      height: 860,
      minWidth: 900,
      minHeight: 620,
      show,
      title: 'Pepa Code Shell',
      backgroundColor: '#f4f6f8',
      autoHideMenuBar: true,
      webPreferences: {
        preload: join(desktopRoot, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
      },
    })
    windows.add(window)
    window.on('closed', () => {
      windows.delete(window)
    })
    writeDesktopStartupLog(`createWindow loadFile=${join(desktopRoot, 'index.html')}`)
    await window.loadFile(join(desktopRoot, 'index.html'))
    writeDesktopStartupLog('createWindow loaded')
    if (options.devtools) window.webContents.openDevTools({ mode: 'detach' })
    return window
  }

  if (options.electronCheck) {
    await initializeRuntimeSafely(options.projectPath)
    const state = getUiStateOrUnavailable()
    const status = state.runtimeError ? ` runtimeError=${state.runtimeError}` : ''
    console.log(`Pepa Electron ready: project=${state.snapshot.projectName} node=${state.snapshot.focusedNodeId} model=${state.snapshot.modelName}${status}`)
    app.quit()
    return
  }

  if (options.rendererCheck) {
    const window = await createWindow(false)
    await waitForRendererReady(window)
    const state = getUiStateOrUnavailable()
    const status = state.runtimeError ? ` runtimeError=${state.runtimeError}` : ''
    console.log(`Pepa Electron renderer ready: project=${state.snapshot.projectName} turns=${state.turns.length}${status}`)
    app.quit()
    return
  }

  await createWindow()
  writeDesktopStartupLog('main window created')
  void ensureAgentHubDesktopServer()
    .then((status) => writeDesktopStartupLog(`AgentHub sync server ready ${status.url}`))
    .catch((caught) => writeDesktopStartupLog(`AgentHub sync server failed ${getErrorMessage(caught)}`))
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow()
  })
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
  })
  app.on('before-quit', () => {
    if (agentHubServer) {
      agentHubServer.server.close()
      agentHubServer = null
    }
  })
}

async function waitForRendererReady(window: InstanceType<ElectronModule['BrowserWindow']>): Promise<void> {
  const rendererErrors: string[] = []
  window.webContents.on('console-message', (_event, level, message) => {
    if (level >= 3) rendererErrors.push(message)
  })
  await window.webContents.executeJavaScript(`
    new Promise((resolve, reject) => {
      const startedAt = Date.now();
      const check = () => {
        if (window.__PEPA_RENDER_ERROR__) {
          reject(new Error(window.__PEPA_RENDER_ERROR__));
          return;
        }
        if (window.__PEPA_RENDER_READY__) {
          resolve(true);
          return;
        }
        if (Date.now() - startedAt > 5000) {
          reject(new Error('Renderer check timed out'));
          return;
        }
        setTimeout(check, 50);
      };
      check();
    })
  `)
  if (rendererErrors.length > 0) {
    throw new Error(`Renderer console errors: ${rendererErrors.join('; ')}`)
  }
}

async function initializeRuntimeSafely(projectPath: string, force = false): Promise<string | null> {
  try {
    writeDesktopStartupLog(`before initializeRuntime project=${resolve(projectPath)}`)
    await initializeRuntime(projectPath, force)
    writeDesktopStartupLog('after initializeRuntime')
    runtimeInitializationError = null
    return null
  } catch (caught) {
    const message = getErrorMessage(caught)
    runtimeInitializationError = message
    writeDesktopStartupLog(`initializeRuntime failed ${message}`)
    return message
  }
}

async function initializeRuntime(projectPath: string, force = false): Promise<void> {
  const nextProjectPath = resolve(projectPath)
  if (!force && snapshot && shellState && currentProjectPath === nextProjectPath) return
  runtimeInitializationError = null
  persistActiveSession()
  currentProjectPath = nextProjectPath
  snapshot = null
  shellState = null
  turns = []
  turnCounter = 0
  turnRuntimeState = new Map()
  desktopSessionStore = null
  activeSessionId = null
  activeNodeId = null
  currentAgentMessages = null

  getAuthStore()
  const opened = await openPepaPicoTerminalRuntime(nextProjectPath, {
    clientKind: 'desktop-ui',
    clientLabel: 'Pepa Desktop',
  })
  syncPepaRuntimeUserContext()
  snapshot = getPepaPicoRuntimeSnapshot()
  desktopSessionStore = loadDesktopSessionStore(nextProjectPath)
  const restoredNodeId = desktopSessionStore.lastNodeId && snapshot.workTreeState.nodes[desktopSessionStore.lastNodeId]
    ? desktopSessionStore.lastNodeId
    : snapshot.focusedNodeId
  shellState = shellStateFromSnapshot(snapshot, 'off')

  activateSessionForNode(restoredNodeId)
  if (turns.length === 0) {
    appendTurn('system', `Pepa desktop host ready for ${snapshot.projectName}.`, 'runtime')
    if (opened.output.trim()) appendTurn('system', opened.output.trim(), 'startup')
    persistActiveSession()
  }
}

function getErrorMessage(caught: unknown): string {
  return caught instanceof Error ? caught.message : String(caught)
}

async function submitInput(
  rawText: string,
  broadcastRuntimeEvent?: (payload: UiRuntimeEvent) => void,
  forkTurnId?: string,
): Promise<UiSubmitResponse> {
  ensureRuntimeReady()
  const currentShellState = getShellState()
  const text = rawText.trim()
  if (!text) return getUiState()
  if (busy) throw new Error('Pepa runtime is already processing a request')
  if (getSessionState().activeStatus === 'archived') throw new Error('当前 session 已存档，请新建 session 后继续发送')

  if (forkTurnId) {
    restoreTurnCheckpoint(forkTurnId)
  }

  if (isThinkingCommand(text)) {
    const result = executeShellCommand(text, currentShellState)
    if (result.statePatch?.thinkingMode) {
      shellState = { ...currentShellState, thinkingMode: result.statePatch.thinkingMode }
    }
    persistActiveSession()
    return { ...getUiState(), result }
  }

  if (isSilentAttachmentCommand(text)) {
    await runHiddenCommand(text)
    return getUiState()
  }

  busy = true
  const requestId = `run-${Date.now()}-${turnCounter + 1}`
  const controller = new AbortController()
  activeRun = { requestId, controller }
  broadcastRuntimeEvent?.({ type: 'run-started', requestId, text })
  const userTurnId = appendTurn('user', text, 'input')
  let result: PepaPicoTerminalInputResult | PepaShellCommandResult | undefined
  let error: string | undefined

  try {
    const terminalResult = await runPepaPicoTerminalInput(text, {
      signal: controller.signal,
      onOutputChunk: (chunk) => broadcastRuntimeEvent?.({ type: 'run-output', requestId, chunk }),
    } satisfies PepaPicoTerminalInputOptions)
    result = terminalResult
    snapshot = terminalResult.snapshot
    shellState = shellStateFromSnapshot(snapshot, getShellState().thinkingMode)
    if (shouldFollowFocusedNodeForInput(text)) {
      followRuntimeFocusedNodeForActiveSession()
    }
    if (terminalResult.kind === 'chat' && terminalResult.agentId && terminalResult.beforeMessages && terminalResult.afterMessages) {
      rememberTurnCheckpoint(userTurnId, {
        agentId: terminalResult.agentId,
        beforeMessages: terminalResult.beforeMessages,
        afterMessages: terminalResult.afterMessages,
      })
      currentAgentMessages = cloneMessagesForUi(terminalResult.afterMessages)
    }
    appendTurn('assistant', formatTerminalResult(terminalResult), terminalResult.kind, {
      totalTokens: terminalResult.totalTokens ?? null,
      turns: terminalResult.turns ?? null,
      toolUses: terminalResult.toolUses ?? null,
      durationMs: terminalResult.durationMs ?? null,
      agentName: terminalResult.agentName ?? null,
      nodeName: terminalResult.nodeName ?? null,
      ...getTerminalResultModelMeta(terminalResult),
    })
  } catch (caught) {
    error = caught instanceof Error ? caught.message : String(caught)
    appendTurn('assistant', error, 'error')
  } finally {
    busy = false
    broadcastRuntimeEvent?.({
      type: 'run-finished',
      requestId,
      aborted: controller.signal.aborted,
    })
    if (activeRun?.requestId === requestId) activeRun = null
    persistActiveSession()
  }

  return { ...getUiState(), result, error }
}

async function setChatMode(mode: PepaChatMode): Promise<UiState> {
  ensureRuntimeReady()
  const result = await runPepaPicoTerminalInput(`/mode ${mode}`)
  snapshot = result.snapshot
  shellState = shellStateFromSnapshot(snapshot, getShellState().thinkingMode)
  return getUiState()
}

function setThinkingMode(thinkingMode: PepaThinkingMode): UiState {
  ensureRuntimeReady()
  shellState = { ...getShellState(), thinkingMode }
  persistActiveSession()
  return getUiState()
}

function formatTerminalResult(result: PepaPicoTerminalInputResult): string {
  const output = result.output.trim()
  if (result.aborted) return '已停止当前运行。'
  if (result.kind === 'chat' && result.response?.trim()) return result.response.trim()
  if (output) return output
  if (result.response?.trim()) return result.response.trim()
  if (result.kind === 'noop') return ''
  return result.kind
}

function getTerminalResultModelMeta(result: PepaPicoTerminalInputResult): Record<string, string | null> {
  const resultSnapshot = result.snapshot
  const nodeId = result.nodeId || resultSnapshot.focusedNodeId
  const node = nodeId ? resultSnapshot.workTreeState.nodes[nodeId] : undefined
  const modelId = typeof node?.metadata?.agentModelId === 'string'
    ? node.metadata.agentModelId
    : resultSnapshot.modelId
  const modelName = typeof node?.metadata?.agentModelName === 'string'
    ? node.metadata.agentModelName
    : resultSnapshot.modelName
  return {
    modelId: modelId || null,
    modelName: modelName || null,
  }
}

function getDesktopCompletionSuggestions(line: string, limit = 10): Array<{ value: string; description: string; category: string }> {
  return getPepaPicoInteractiveSuggestions(line, limit).map((suggestion) => ({
    value: suggestion.value,
    description: suggestion.description,
    category: describeCompletionCategory(suggestion.value),
  }))
}

function describeCompletionCategory(value: string): string {
  const normalized = value.trim().replace(/^\//, '')
  const root = normalized.split(/\s+/)[0] || 'command'
  return root[0] ? `${root[0].toUpperCase()}${root.slice(1)}` : 'Command'
}

function appendTurn(
  role: UiTurnRole,
  text: string,
  kind?: string,
  meta?: Record<string, string | number | boolean | null>,
): string {
  if (!text.trim()) return ''
  const turnId = `turn-${Date.now()}-${++turnCounter}`
  const normalizedMeta = normalizeUiTurnMeta(meta)
  turns = [
    ...turns,
    {
      id: turnId,
      role,
      text,
      createdAt: new Date().toISOString(),
      kind,
      mode: shellState?.chatMode,
      thinkingMode: shellState?.thinkingMode,
      meta: normalizedMeta,
    },
  ]
  return turnId
}

function normalizeUiTurnMeta(
  meta?: Record<string, string | number | boolean | null>,
): Record<string, string | number | boolean | null> | undefined {
  const next = meta ? { ...meta } : {}
  const record = getActiveSessionRecord()
  if (record) {
    const forkEpoch = typeof next.forkEpoch === 'number' ? next.forkEpoch : undefined
    if (typeof next.sessionEpoch !== 'string') next.sessionEpoch = buildSessionEpochLabel(record, forkEpoch)
    if (typeof next.sessionId !== 'string') next.sessionId = record.id
    if (typeof next.sessionNodeId !== 'string') next.sessionNodeId = record.nodeId
    if (typeof next.sessionCreatedAt !== 'string') next.sessionCreatedAt = record.createdAt
  }
  return Object.keys(next).length > 0 ? next : undefined
}

function patchTurnMeta(turnId: string, patch: Record<string, string | number | boolean | null>): void {
  turns = turns.map((turn) => turn.id === turnId
    ? {
      ...turn,
      meta: {
        ...(turn.meta ?? {}),
        ...patch,
      },
    }
    : turn)
}

function rememberTurnCheckpoint(turnId: string, checkpoint: UiTurnRuntimeState): void {
  turnRuntimeState.set(turnId, checkpoint)
  patchTurnMeta(turnId, { canReturn: true, canFork: true })
}

function restoreTurnCheckpoint(turnId: string): UiState {
  ensureRuntimeReady()
  if (busy) throw new Error('运行中无法 return 到历史轮次')
  const checkpoint = turnRuntimeState.get(turnId)
  if (!checkpoint) throw new Error('该轮没有可恢复的会话检查点')

  snapshot = restorePepaPicoConversation(checkpoint.agentId, checkpoint.beforeMessages)
  shellState = shellStateFromSnapshot(snapshot, getShellState().thinkingMode)
  currentAgentMessages = cloneMessagesForUi(checkpoint.beforeMessages)

  const turnIndex = turns.findIndex((turn) => turn.id === turnId)
  if (turnIndex >= 0) {
    for (const removedTurn of turns.slice(turnIndex)) {
      turnRuntimeState.delete(removedTurn.id)
    }
    turns = turns.slice(0, turnIndex)
  }

  persistActiveSession()
  return getUiState()
}

function getUiState(): UiState {
  ensureRuntimeReady()
  return {
    snapshot: getSnapshot(),
    shell: getShellState(),
    turns,
    busy,
    startedAt,
    sessions: getSessionState(),
    mate: getMateState(),
    server: getLocalRootServiceState(currentProjectPath ?? getSnapshot().projectPath),
    runtimeError: null,
  }
}

function getUiStateOrUnavailable(): UiState {
  if (snapshot && shellState) return getUiState()
  return getRuntimeUnavailableState(runtimeInitializationError)
}

function getDesktopBootstrapPayload(): UiBootstrapResponse {
  const state = getUiStateOrUnavailable()
  return {
    ...state,
    featuredCommands: state.runtimeError ? [] : getDesktopCompletionSuggestions('/', 16),
    settings: getSettingsData(state.snapshot.projectPath),
  }
}

function getRuntimeUnavailableState(errorMessage: string | null): UiState {
  const unavailableSnapshot = buildRuntimeUnavailableSnapshot(currentProjectPath, errorMessage)
  return {
    snapshot: unavailableSnapshot,
    shell: {
      host: 'electron',
      chatMode: 'agent',
      thinkingMode: 'off',
      projectPath: unavailableSnapshot.projectPath,
      focusedNodeId: unavailableSnapshot.focusedNodeId,
    },
    turns: errorMessage ? [{
      id: 'runtime-unavailable',
      role: 'system',
      text: `Desktop window opened, but the Pepa runtime could not start.\n\n${errorMessage}\n\nOpen Settings to update providers/models, or use Open Project to choose another workspace.`,
      createdAt: startedAt,
      kind: 'startup-error',
    }] : [],
    busy: false,
    startedAt,
    sessions: {
      activeNodeId: unavailableSnapshot.focusedNodeId,
      activeSessionId: null,
      activeStatus: null,
      sessions: [],
    },
    mate: {
      collaborationEnabled: false,
      collaborationEndpoint: '',
      pendingInvites: 0,
      canManageMembers: false,
      currentPermissionNodeId: null,
      currentPermissionNodeLabel: '',
      entries: [],
    },
    server: null,
    runtimeError: errorMessage,
  }
}

function buildRuntimeUnavailableSnapshot(projectPath: string, errorMessage: string | null): PepaPicoRuntimeSnapshot {
  const resolvedProjectPath = resolve(projectPath || process.cwd())
  const projectName = basename(resolvedProjectPath) || 'Workspace'
  const rootNodeId = 'runtime-unavailable'
  const now = new Date().toISOString()
  const summary = errorMessage || 'Runtime initialization is pending.'
  const workTreeState = {
    version: '0.1.0',
    id: 'runtime-unavailable',
    projectId: 'runtime-unavailable',
    name: projectName,
    status: 'draft',
    rootServer: {
      id: 'local-desktop',
      name: 'Local desktop',
      mode: 'local',
    },
    rootNodeId,
    nodes: {
      [rootNodeId]: {
        id: rootNodeId,
        name: 'Desktop startup',
        parentId: null,
        childrenIds: [],
        areaAgentId: 'local',
        grant: {
          workAreaIds: [],
          capabilities: ['read'],
        },
        goal: summary,
        progress: {
          status: errorMessage ? 'blocked' : 'pending',
          percent: 0,
          summary,
          blockers: errorMessage ? [errorMessage] : [],
          updatedAt: now,
        },
        duties: {
          management: true,
          reporting: false,
          distribution: false,
          supervised: false,
        },
        supervisors: [],
        metadata: {
          runtimeUnavailable: true,
        },
        createdAt: now,
        updatedAt: now,
      },
    },
    areas: {},
    providers: {},
    reports: {},
    escalations: {},
    portalLinks: {},
    portalMessages: {},
    clientSessions: {},
    pendingInterventions: {},
    events: [],
    createdAt: now,
    updatedAt: now,
  } as WorkTreeState

  return {
    projectPath: resolvedProjectPath,
    projectName,
    chatMode: 'agent',
    accountId: 'local',
    accountLabel: 'Local user',
    accountRole: null,
    accountAuthorized: false,
    accountAuthorizationSource: 'runtime-unavailable',
    accountAuthorizationReason: errorMessage,
    allowedInterventions: ['view'],
    modelId: null,
    modelName: errorMessage ? 'Unavailable' : 'Starting',
    focusedNodeModelId: null,
    focusedNodeModelName: '',
    focusedNodeCanSelectModel: false,
    focusedNodeId: rootNodeId,
    focusedNodeName: 'Desktop startup',
    permissionNodeId: null,
    permissionNodeLabel: '',
    activeWorkAreaId: '',
    pendingAttachments: 0,
    pendingAttachmentNames: [],
    pendingAttachmentItems: [],
    workTreeState,
  }
}

function shellStateFromSnapshot(nextSnapshot: PepaPicoRuntimeSnapshot, thinkingMode: PepaThinkingMode): PepaShellState {
  return {
    host: 'electron',
    chatMode: nextSnapshot.chatMode,
    thinkingMode,
    modelId: nextSnapshot.modelId ?? nextSnapshot.modelName,
    projectPath: nextSnapshot.projectPath,
    focusedNodeId: nextSnapshot.focusedNodeId,
  }
}

function getSessionState(): UiSessionState {
  const store = getDesktopSessionStore()
  const nodeId = activeNodeId ?? getSnapshot().focusedNodeId
  const sessions = Object.values(store.sessions)
    .filter((session) => session.nodeId === nodeId)
    .sort((left, right) => Number(left.status === 'archived') - Number(right.status === 'archived') || right.updatedAt.localeCompare(left.updatedAt))
    .map((session) => ({
      id: session.id,
      nodeId: session.nodeId,
      name: session.name,
      status: session.status,
      createdAt: session.createdAt,
      sessionEpoch: buildSessionEpochLabel(session),
      updatedAt: session.updatedAt,
      turnCount: session.turns.length,
      isActive: session.id === activeSessionId,
    }))
  return {
    activeNodeId: nodeId,
    activeSessionId,
    activeStatus: activeSessionId ? store.sessions[activeSessionId]?.status ?? null : null,
    sessions,
  }
}

function selectNodeSession(nodeId: string, sessionId?: string): UiState {
  ensureRuntimeReady()
  if (busy) throw new Error('运行中无法切换 session')
  persistActiveSession()
  activateSessionForNode(nodeId, sessionId)
  persistActiveSession()
  return getUiState()
}

function createNodeSession(nodeId: string): UiState {
  ensureRuntimeReady()
  if (busy) throw new Error('运行中无法新建 session')
  persistActiveSession()
  const created = createSessionRecord(nodeId)
  getDesktopSessionStore().sessions[created.id] = created
  activateSessionForNode(nodeId, created.id)
  persistActiveSession()
  return getUiState()
}

function archiveActiveSession(): UiState {
  ensureRuntimeReady()
  if (busy) throw new Error('运行中无法存档 session')
  const store = getDesktopSessionStore()
  if (!activeSessionId) throw new Error('当前没有可存档 session')
  persistActiveSession()
  const current = store.sessions[activeSessionId]
  if (current) {
    current.status = 'archived'
    current.updatedAt = new Date().toISOString()
  }
  const nodeId = activeNodeId ?? current?.nodeId ?? getSnapshot().focusedNodeId
  const next = Object.values(store.sessions)
    .filter((session) => session.nodeId === nodeId && session.status === 'active' && session.id !== activeSessionId)
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0]
    ?? createSessionRecord(nodeId)
  store.sessions[next.id] = next
  activateSessionForNode(nodeId, next.id)
  persistActiveSession()
  return getUiState()
}

function activateSessionForNode(nodeId: string, sessionId?: string): void {
  const store = getDesktopSessionStore()
  const selectedId = sessionId && store.sessions[sessionId]?.nodeId === nodeId
    ? sessionId
    : store.activeByNode[nodeId]
  let record = selectedId ? store.sessions[selectedId] : undefined
  if (!record) {
    record = createSessionRecord(nodeId)
    store.sessions[record.id] = record
  }

  activeNodeId = nodeId
  activeSessionId = record.id
  store.lastNodeId = nodeId
  store.activeByNode[nodeId] = record.id
  turns = cloneTurns(record.turns)
  turnRuntimeState = new Map(Object.entries(record.checkpoints ?? {}))
  currentAgentMessages = record.agentMessages ? cloneMessagesForUi(record.agentMessages) : null
  if (record.thinkingMode && shellState) shellState = { ...shellState, thinkingMode: record.thinkingMode }
  if (record.agentId && record.agentMessages?.length) {
    try {
      snapshot = restorePepaPicoConversation(record.agentId, record.agentMessages)
      shellState = shellStateFromSnapshot(snapshot, getShellState().thinkingMode)
    } catch {
      record.agentId = getAgentIdForNode(record.nodeId)
      record.agentMessages = undefined
      record.checkpoints = {}
      currentAgentMessages = null
      turnRuntimeState = new Map()
    }
  }
  const thinkingMode = getShellState().thinkingMode
  try {
    snapshot = focusPepaPicoWorkspace(record.nodeId, record.activeWorkAreaId)
    shellState = shellStateFromSnapshot(snapshot, thinkingMode)
  } catch (error) {
    snapshot = getPepaPicoRuntimeSnapshot()
    shellState = shellStateFromSnapshot(snapshot, thinkingMode)
    if (!isRecoverableSessionFocusError(error)) throw error
  }
}

function isRecoverableSessionFocusError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return message.includes('尚未绑定项目权限')
    || message.includes('绑定任何节点权限')
    || message.includes('尚未绑定可用的项目权限节点')
    || message.includes('无法直接操作')
    || message.includes('不存在可读工作区')
}

function persistActiveSession(): void {
  if (!snapshot || !shellState || !desktopSessionStore || !activeSessionId) return
  const record = desktopSessionStore.sessions[activeSessionId]
  if (!record) return
  record.nodeId = activeNodeId ?? record.nodeId
  record.agentId = getAgentIdForNode(record.nodeId) ?? record.agentId
  record.activeWorkAreaId = snapshot.activeWorkAreaId
  record.turns = cloneTurns(turns)
  record.checkpoints = Object.fromEntries(turnRuntimeState.entries())
  if (currentAgentMessages) record.agentMessages = cloneMessagesForUi(currentAgentMessages)
  record.thinkingMode = shellState.thinkingMode
  record.updatedAt = new Date().toISOString()
  desktopSessionStore.updatedAt = record.updatedAt
  desktopSessionStore.lastNodeId = record.nodeId
  desktopSessionStore.activeByNode[record.nodeId] = record.id
  saveDesktopSessionStore(desktopSessionStore)
}

function createSessionRecord(nodeId: string): UiDesktopSessionRecord {
  const now = new Date().toISOString()
  const existingCount = Object.values(getDesktopSessionStore().sessions).filter((session) => session.nodeId === nodeId).length
  return {
    id: `session-${randomUUID()}`,
    nodeId,
    agentId: getAgentIdForNode(nodeId),
    activeWorkAreaId: snapshot?.focusedNodeId === nodeId ? snapshot.activeWorkAreaId : undefined,
    name: existingCount === 0 ? 'Default' : `Session ${existingCount + 1}`,
    status: 'active',
    createdAt: now,
    updatedAt: now,
    turns: [],
    checkpoints: {},
    thinkingMode: shellState?.thinkingMode ?? 'off',
  }
}

function getActiveSessionRecord(): UiDesktopSessionRecord | null {
  if (!desktopSessionStore || !activeSessionId) return null
  return desktopSessionStore.sessions[activeSessionId] ?? null
}

function buildSessionEpochLabel(
  record: Pick<UiDesktopSessionRecord, 'agentId' | 'nodeId' | 'createdAt'>,
  forkEpoch?: number,
): string {
  const agentToken = normalizeEpochToken(record.agentId || record.nodeId || 'agent')
  const sessionEpoch = toEpochMs(record.createdAt)
  return Number.isFinite(forkEpoch)
    ? `${agentToken}-session-${sessionEpoch}-fork-${forkEpoch}`
    : `${agentToken}-session-${sessionEpoch}`
}

function normalizeEpochToken(value: string): string {
  const normalized = value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '')
  return normalized || 'agent'
}

function toEpochMs(value: string | undefined): number {
  const parsed = value ? Date.parse(value) : Number.NaN
  return Number.isFinite(parsed) ? parsed : Date.now()
}

function getAgentIdForNode(nodeId: string): string | undefined {
  const node = snapshot?.workTreeState.nodes[nodeId]
  const agentId = node?.metadata?.agentId
  return typeof agentId === 'string' ? agentId : undefined
}

function shouldFollowFocusedNodeForInput(text: string): boolean {
  const normalized = text.trim().toLowerCase()
  return normalized.startsWith('/node enter ') || normalized.startsWith('/node create ')
}

function followRuntimeFocusedNodeForActiveSession(): void {
  if (!snapshot || !desktopSessionStore || !activeSessionId) return
  const record = desktopSessionStore.sessions[activeSessionId]
  if (!record) return

  const nextNodeId = snapshot.focusedNodeId
  if (!nextNodeId) return

  const previousNodeId = record.nodeId
  record.nodeId = nextNodeId
  record.agentId = getAgentIdForNode(nextNodeId) ?? record.agentId
  record.activeWorkAreaId = snapshot.activeWorkAreaId
  activeNodeId = nextNodeId
  desktopSessionStore.lastNodeId = nextNodeId
  desktopSessionStore.activeByNode[nextNodeId] = record.id
  if (previousNodeId !== nextNodeId && desktopSessionStore.activeByNode[previousNodeId] === record.id) {
    delete desktopSessionStore.activeByNode[previousNodeId]
  }
}

function getDesktopSessionStore(): UiDesktopSessionStore {
  if (!desktopSessionStore) desktopSessionStore = loadDesktopSessionStore(getSnapshot().projectPath)
  return desktopSessionStore
}

function loadDesktopSessionStore(projectPath: string): UiDesktopSessionStore {
  const storePath = getDesktopSessionStorePath(projectPath)
  if (!existsSync(storePath)) return createEmptyDesktopSessionStore()
  try {
    const parsed = JSON.parse(readFileSync(storePath, 'utf-8')) as Partial<UiDesktopSessionStore>
    return {
      version: '0.1.0',
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
      lastNodeId: typeof parsed.lastNodeId === 'string' ? parsed.lastNodeId : undefined,
      activeByNode: parsed.activeByNode && typeof parsed.activeByNode === 'object' ? parsed.activeByNode : {},
      sessions: parsed.sessions && typeof parsed.sessions === 'object' ? parsed.sessions as Record<string, UiDesktopSessionRecord> : {},
    }
  } catch {
    return createEmptyDesktopSessionStore()
  }
}

function saveDesktopSessionStore(store: UiDesktopSessionStore): void {
  const storePath = getDesktopSessionStorePath(getSnapshot().projectPath)
  mkdirSync(dirname(storePath), { recursive: true })
  writeFileSync(storePath, `${JSON.stringify(store, null, 2)}\n`, 'utf-8')
}

function createEmptyDesktopSessionStore(): UiDesktopSessionStore {
  return {
    version: '0.1.0',
    updatedAt: new Date().toISOString(),
    activeByNode: {},
    sessions: {},
  }
}

function getDesktopSessionStorePath(projectPath: string): string {
  return join(projectPath, '.pepapico', 'desktop-sessions.json')
}

function cloneTurns(value: UiTurn[]): UiTurn[] {
  return JSON.parse(JSON.stringify(value)) as UiTurn[]
}

function cloneMessagesForUi(value: ChatMessage[]): ChatMessage[] {
  return JSON.parse(JSON.stringify(value)) as ChatMessage[]
}

function ensureRuntimeReady(): void {
  if (!snapshot || !shellState) throw new Error('Pepa desktop runtime has not been initialized')
}

function getSnapshot(): PepaPicoRuntimeSnapshot {
  if (!snapshot) throw new Error('Pepa desktop runtime has no snapshot')
  return snapshot
}

function getShellState(): PepaShellState {
  if (!shellState) throw new Error('Pepa desktop runtime has no shell state')
  return shellState
}

function isThinkingCommand(text: string): boolean {
  const root = text.trim().split(/\s+/, 1)[0]?.toLowerCase()
  return root === '/thinking' || root === '/think'
}

function isSilentAttachmentCommand(text: string): boolean {
  const tokens = text.trim().split(/\s+/)
  const root = tokens[0]?.toLowerCase()
  if (root !== '/attach') return false
  const subcommand = tokens[1]?.toLowerCase() ?? ''
  if (!subcommand) return false
  return subcommand !== 'list' && subcommand !== 'ls'
}

async function runHiddenCommand(text: string): Promise<PepaPicoTerminalInputResult> {
  ensureRuntimeReady()
  const result = await runPepaPicoTerminalInput(text)
  snapshot = result.snapshot
  shellState = shellStateFromSnapshot(snapshot, getShellState().thinkingMode)
  return result
}

function stopActiveRun(broadcastRuntimeEvent?: (payload: UiRuntimeEvent) => void): UiStopResponse {
  if (!activeRun) return { stopped: false }
  activeRun.controller.abort()
  broadcastRuntimeEvent?.({ type: 'run-stopping', requestId: activeRun.requestId })
  return {
    stopped: true,
    requestId: activeRun.requestId,
  }
}

async function attachFiles(filePaths: string[]): Promise<UiAttachmentResponse> {
  ensureRuntimeReady()
  const added: string[] = []
  const errors: string[] = []
  const uniquePaths = [...new Set(filePaths.map((filePath) => filePath.trim()).filter(Boolean))]
  for (const filePath of uniquePaths) {
    try {
      await runHiddenCommand(`/attach ${filePath}`)
      added.push(filePath)
    } catch (caught) {
      errors.push(caught instanceof Error ? caught.message : String(caught))
    }
  }
  return { ...getUiState(), added, errors }
}

async function clearPendingAttachments(): Promise<UiState> {
  await runHiddenCommand('/attach clear')
  return getUiState()
}

async function removePendingAttachment(attachmentId: string): Promise<UiState> {
  await runHiddenCommand(`/attach remove ${attachmentId}`)
  return getUiState()
}

async function exportMemory(
  dialog: ElectronModule['dialog'],
  kind: UiMemoryExportKind,
  nodeId?: string,
  sessionId?: string,
): Promise<UiExportMemoryResponse> {
  ensureRuntimeReady()
  const payload = kind === 'session'
    ? buildSessionMemoryExport(sessionId)
    : buildNodeMemoryExport(nodeId)
  const defaultPath = join(getSnapshot().projectPath, '.pepapico', 'exports', buildMemoryExportFileName(kind, payload))
  const result = await dialog.showSaveDialog({
    title: kind === 'session' ? '导出 Session 记忆' : '导出 Node 记忆',
    defaultPath,
    filters: [{ name: 'JSON', extensions: ['json'] }],
  })
  if (result.canceled || !result.filePath) return { canceled: true }
  mkdirSync(dirname(result.filePath), { recursive: true })
  writeFileSync(result.filePath, `${JSON.stringify(payload, null, 2)}\n`, 'utf-8')
  return {
    canceled: false,
    savedToPath: result.filePath,
  }
}

function buildSessionMemoryExport(sessionId?: string): Record<string, unknown> {
  const record = resolveSessionRecord(sessionId)
  const tree = getSnapshot().workTreeState
  const node = tree.nodes[record.nodeId] ?? null
  const summary = getSessionState().sessions.find((entry) => entry.id === record.id) ?? null
  return {
    version: '0.1.0',
    kind: 'session-memory',
    exportedAt: new Date().toISOString(),
    project: {
      path: getSnapshot().projectPath,
      name: getSnapshot().projectName,
    },
    account: getAccountState().current,
    shell: getShellState(),
    runtime: {
      focusedNodeId: getSnapshot().focusedNodeId,
      focusedNodeName: getSnapshot().focusedNodeName,
      activeWorkAreaId: getSnapshot().activeWorkAreaId,
      permissionNodeLabel: getSnapshot().permissionNodeLabel,
      chatMode: getSnapshot().chatMode,
      modelId: getSnapshot().modelId,
      modelName: getSnapshot().modelName,
    },
    session: {
      summary,
      record: cloneJson(record),
    },
    node: cloneJson(node),
  }
}

function buildNodeMemoryExport(nodeId?: string): Record<string, unknown> {
  const tree = getSnapshot().workTreeState
  const targetNodeId = nodeId ?? activeNodeId ?? getSnapshot().focusedNodeId
  const node = tree.nodes[targetNodeId]
  if (!node) throw new Error(`目标节点不存在: ${targetNodeId}`)
  const subtreeNodeIds = collectNodeSubtreeIds(node.id, tree.nodes)
  const subtreeNodes = Object.fromEntries(subtreeNodeIds.map((id) => [id, cloneJson(tree.nodes[id])]))
  const subtreeAreas = Object.fromEntries(
    Object.entries(tree.areas).filter(([, area]) => subtreeNodeIds.includes(area.ownerNodeId)).map(([id, area]) => [id, cloneJson(area)]),
  )
  const subtreeProviders = Object.fromEntries(
    Object.entries(tree.providers).filter(([, provider]) => subtreeNodeIds.includes(provider.ownerNodeId)).map(([id, provider]) => [id, cloneJson(provider)]),
  )
  const sessionsForNode = Object.values(getDesktopSessionStore().sessions)
    .filter((record) => record.nodeId === node.id)
    .map((record) => cloneJson(record))

  return {
    version: '0.1.0',
    kind: 'node-memory',
    exportedAt: new Date().toISOString(),
    project: {
      path: getSnapshot().projectPath,
      name: getSnapshot().projectName,
    },
    account: getAccountState().current,
    runtime: {
      focusedNodeId: getSnapshot().focusedNodeId,
      focusedNodeName: getSnapshot().focusedNodeName,
      activeWorkAreaId: getSnapshot().activeWorkAreaId,
      permissionNodeLabel: getSnapshot().permissionNodeLabel,
    },
    node: cloneJson(node),
    selectedSessionId: activeNodeId === node.id ? activeSessionId : null,
    sessions: sessionsForNode,
    subtree: {
      rootNodeId: node.id,
      nodes: subtreeNodes,
      areas: subtreeAreas,
      providers: subtreeProviders,
    },
  }
}

function resolveSessionRecord(sessionId?: string): UiDesktopSessionRecord {
  const store = getDesktopSessionStore()
  const targetSessionId = sessionId ?? activeSessionId
  if (!targetSessionId) throw new Error('当前没有可导出的 session')
  const record = store.sessions[targetSessionId]
  if (!record) throw new Error(`未找到 session: ${targetSessionId}`)
  return record
}

function collectNodeSubtreeIds(
  nodeId: string,
  nodes: Record<string, { childrenIds: string[] }>,
): string[] {
  const collected: string[] = []
  const visit = (currentId: string): void => {
    const current = nodes[currentId]
    if (!current) return
    collected.push(currentId)
    for (const childId of current.childrenIds || []) visit(childId)
  }
  visit(nodeId)
  return collected
}

function buildMemoryExportFileName(kind: UiMemoryExportKind, payload: Record<string, unknown>): string {
  if (kind === 'session') {
    const session = payload.session as { summary?: { sessionEpoch?: string } } | undefined
    const sessionEpoch = session?.summary?.sessionEpoch ?? `session-${Date.now()}`
    return `session-memory-${normalizeEpochToken(sessionEpoch)}.json`
  }
  const node = payload.node as { id?: string; name?: string } | undefined
  const nodeLabel = node?.name || node?.id || `node-${Date.now()}`
  return `node-memory-${normalizeEpochToken(nodeLabel)}.json`
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}

function getSettingsData(projectPath = getSettingsProjectPath()): UiSettingsData {
  return {
    providersText: readProjectConfig('providers', projectPath),
    modelsText: readProjectConfig('models', projectPath),
    appearanceText: readProjectConfig('appearance', projectPath),
    projectThemeText: readProjectConfig('project-theme', projectPath),
    providerProfiles: readSettingsProviderProfiles(),
    modelProfiles: readSettingsModelProfiles(),
    account: getAccountState(),
  }
}

function getSettingsProjectPath(): string {
  return resolve(snapshot?.projectPath ?? currentProjectPath ?? process.cwd())
}

function readProjectConfig(kind: UiConfigKind, projectPath = getSettingsProjectPath()): string {
  if (kind === 'appearance') return readGlobalAppearanceConfig()
  const configPath = getProjectConfigPathFor(projectPath, kind)
  return existsSync(configPath) ? readFileSync(configPath, 'utf-8') : getDefaultProjectConfig(kind)
}

function saveProjectConfig(kind: UiConfigKind, text: string): UiSettingsData {
  const normalized = normalizeJsonText(text)
  if (kind === 'appearance') {
    writeGlobalAppearanceConfig(normalized)
    return getSettingsData()
  }
  const configPath = getProjectConfigPathFor(getSettingsProjectPath(), kind)
  mkdirSync(dirname(configPath), { recursive: true })
  writeFileSync(configPath, normalized, 'utf-8')
  return getSettingsData()
}

function readSettingsProviderProfiles(): UiSettingsInventoryEntry[] {
  return listProviderProfiles()
    .map((name) => getProviderProfile(name))
    .filter((profile): profile is NonNullable<ReturnType<typeof getProviderProfile>> => Boolean(profile))
    .map((profile) => {
      const providerCount = Object.keys(profile.providers.providers ?? {}).length
      const defaultProvider = profile.providers.default || '未设置默认 provider'
      return {
        name: profile.name,
        description: profile.description,
        updatedAt: profile.updatedAt,
        lastSelectedAt: profile.lastSelectedAt,
        summary: `${providerCount} 个 provider · 默认 ${defaultProvider}`,
        jsonText: `${JSON.stringify(profile.providers, null, 2)}\n`,
      }
    })
    .sort(compareInventoryEntries)
}

function readSettingsModelProfiles(): UiSettingsInventoryEntry[] {
  return listModelProfiles()
    .map((name) => getModelProfile(name))
    .filter((profile): profile is NonNullable<ReturnType<typeof getModelProfile>> => Boolean(profile))
    .map((profile) => {
      const modelCount = Object.keys(profile.models.models ?? {}).length
      const coordinator = profile.models.coordinator?.modelId || '未设置 coordinator'
      return {
        name: profile.name,
        description: profile.description,
        updatedAt: profile.updatedAt,
        lastSelectedAt: profile.lastSelectedAt,
        summary: `${modelCount} 个 model · coordinator ${coordinator}`,
        jsonText: `${JSON.stringify(profile.models, null, 2)}\n`,
      }
    })
    .sort(compareInventoryEntries)
}

function compareInventoryEntries(left: UiSettingsInventoryEntry, right: UiSettingsInventoryEntry): number {
  const leftRecent = left.lastSelectedAt ?? left.updatedAt
  const rightRecent = right.lastSelectedAt ?? right.updatedAt
  return rightRecent.localeCompare(leftRecent) || left.name.localeCompare(right.name)
}

async function handleSettingsPresetAction(payload: UiPresetActionPayload): Promise<UiPresetActionResponse> {
  ensureRuntimeReady()
  const presetName = payload.presetName.trim()
  const projectPepapicDir = join(getSnapshot().projectPath, '.pepapico')
  let message = ''

  if (payload.kind === 'providers') {
    if (payload.action === 'save-current') {
      exportProjectProvidersAsProfile(projectPepapicDir, presetName, payload.description?.trim() || undefined)
      message = `已保存 provider 预设到库存：${presetName}`
    } else {
      if (!applyProviderProfileToProject(presetName, projectPepapicDir)) {
        throw new Error(`未找到 provider 库存预设：${presetName}`)
      }
      await refreshRuntimeProjectConfig()
      message = `已应用 provider 库存预设：${presetName}`
    }
  } else if (payload.action === 'save-current') {
    exportProjectModelsAsProfile(projectPepapicDir, presetName, payload.description?.trim() || undefined)
    message = `已保存 model 预设到库存：${presetName}`
  } else {
    if (!applyModelProfileToProject(presetName, projectPepapicDir)) {
      throw new Error(`未找到 model 库存预设：${presetName}`)
    }
    await refreshRuntimeProjectConfig()
    message = `已应用 model 库存预设：${presetName}`
  }

  return {
    ...getUiState(),
    settings: getSettingsData(),
    message,
  }
}

async function refreshRuntimeProjectConfig(): Promise<void> {
  const currentThinkingMode = shellState?.thinkingMode ?? 'off'
  try {
    const result = await runPepaPicoTerminalInput('/provider reload')
    snapshot = result.snapshot
    shellState = shellStateFromSnapshot(snapshot, currentThinkingMode)
  } catch {
    snapshot = getPepaPicoRuntimeSnapshot()
    shellState = shellStateFromSnapshot(snapshot, currentThinkingMode)
  }
}

function saveProjectFiles(projectPath: string, payload: UiProjectFilesPayload): UiProjectFilesPayload {
  const normalized: UiProjectFilesPayload = {
    providersText: normalizeJsonText(payload.providersText),
    modelsText: normalizeJsonText(payload.modelsText),
    appearanceText: normalizeJsonText(payload.appearanceText),
    projectThemeText: normalizeJsonText(payload.projectThemeText || DEFAULT_PROJECT_THEME_TEXT),
  }
  for (const [kind, text] of Object.entries(normalized) as Array<[keyof UiProjectFilesPayload, string]>) {
    const configKind = projectPayloadKeyToConfigKind(kind)
    if (configKind === 'appearance') continue
    const configPath = getProjectConfigPathFor(projectPath, configKind)
    mkdirSync(dirname(configPath), { recursive: true })
    writeFileSync(configPath, text, 'utf-8')
  }
  if (snapshot && resolve(projectPath) === snapshot.projectPath) writeGlobalAppearanceConfig(normalized.appearanceText)
  return normalized
}

function normalizeJsonText(text: string): string {
  const parsed = JSON.parse(text)
  return `${JSON.stringify(parsed, null, 2)}\n`
}

function getDefaultProjectConfig(kind: UiConfigKind): string {
  if (kind === 'appearance') return DEFAULT_APPEARANCE_TEXT
  if (kind === 'project-theme') return DEFAULT_PROJECT_THEME_TEXT
  return '{}\n'
}

function readGlobalAppearanceConfig(): string {
  const configPath = getGlobalAppearancePath()
  return existsSync(configPath) ? readFileSync(configPath, 'utf-8') : DEFAULT_APPEARANCE_TEXT
}

function writeGlobalAppearanceConfig(text: string): void {
  const configPath = getGlobalAppearancePath()
  mkdirSync(dirname(configPath), { recursive: true })
  writeFileSync(configPath, text, 'utf-8')
}

function getGlobalAppearancePath(): string {
  const globalDir = initGlobalConfig()
  return join(globalDir, 'desktop-appearance.json')
}

function getProjectConfigPath(kind: UiConfigKind): string {
  return getProjectConfigPathFor(getSnapshot().projectPath, kind)
}

function getProjectConfigPathFor(projectPath: string, kind: UiConfigKind): string {
  return join(projectPath, '.pepapico', `${kind}.json`)
}

function projectPayloadKeyToConfigKind(kind: keyof UiProjectFilesPayload): UiConfigKind {
  if (kind === 'providersText') return 'providers'
  if (kind === 'modelsText') return 'models'
  if (kind === 'appearanceText') return 'appearance'
  return 'project-theme'
}

function getAccountState(): UiAccountState {
  const store = getAuthStore()
  authContext = authContext ?? store.resolvePreferredContext()
  return {
    current: authContext ? sanitizeUser(authContext.user) : null,
    accounts: store.getKnownAccounts().map(sanitizeAccount),
    dataFile: authConfig?.dataFile ?? '',
    globalDir: resolveGlobalDir(),
  }
}

function getMateState(): UiMateState {
  const runtimeSnapshot = getSnapshot()
  const workspace = new PepacooWorkspace(runtimeSnapshot.projectPath)
  const authorizationConfig = workspace.getProjectAuthorizationConfig()
  const collaboration = workspace.getCollaborationConfig()
  const store = getAuthStore()
  const users = store.listUsers()
  const usersById = new Map(users.map((user) => [user.id, user]))
  const usersByEmail = new Map(users.map((user) => [user.email.trim().toLowerCase(), user]))
  const canManageMembers = Boolean(
    runtimeSnapshot.accountAuthorized
      && runtimeSnapshot.permissionNodeId
      && runtimeSnapshot.allowedInterventions.includes('node-authorize'),
  )
  const entries = authorizationConfig.bindings
    .map((binding) => buildMateEntry(binding, runtimeSnapshot, usersById, usersByEmail, canManageMembers))
    .sort((left, right) => Number(right.isCurrent) - Number(left.isCurrent)
      || Number(right.canManage) - Number(left.canManage)
      || left.permissionNodeLabel.localeCompare(right.permissionNodeLabel)
      || left.displayName.localeCompare(right.displayName))

  const currentUser = authContext?.user
  if (currentUser && runtimeSnapshot.accountAuthorized && !entries.some((entry) => entry.userId === currentUser.id)) {
    entries.unshift({
      key: `current:${currentUser.id}`,
      userId: currentUser.id,
      email: currentUser.email,
      displayName: currentUser.displayName,
      role: currentUser.role,
      status: currentUser.status,
      permissionNodeId: runtimeSnapshot.permissionNodeId,
      permissionNodeLabel: runtimeSnapshot.permissionNodeLabel,
      allowedInterventions: [...runtimeSnapshot.allowedInterventions],
      source: runtimeSnapshot.accountAuthorizationSource,
      isCurrent: true,
      canManage: false,
      canIssueCode: false,
      canRemoveBinding: false,
      manageReason: '当前登录账号',
    })
  }

  return {
    collaborationEnabled: collaboration.enabled,
    collaborationEndpoint: collaboration.endpoint ?? collaboration.advertisedAddresses?.[0] ?? '',
    pendingInvites: collaboration.invites.filter((invite) => invite.status === 'active').length,
    canManageMembers,
    currentPermissionNodeId: runtimeSnapshot.permissionNodeId,
    currentPermissionNodeLabel: runtimeSnapshot.permissionNodeLabel,
    entries,
  }
}

function buildMateEntry(
  binding: { userId?: string; email?: string; accountLabel?: string; permissionNodeId: string; allowedInterventions?: SupervisorCapability[]; note?: string },
  runtimeSnapshot: PepaPicoRuntimeSnapshot,
  usersById: Map<string, AuthUser>,
  usersByEmail: Map<string, AuthUser>,
  canManageMembers: boolean,
): UiMateEntry {
  const normalizedEmail = typeof binding.email === 'string' ? binding.email.trim().toLowerCase() : ''
  const user = (binding.userId ? usersById.get(binding.userId) : undefined) ?? (normalizedEmail ? usersByEmail.get(normalizedEmail) : undefined)
  const fallbackIdentity = binding.accountLabel || normalizedEmail || binding.userId || 'unknown-user'
  const permissionNodeId = normalizeMatePermissionNodeId(binding.permissionNodeId, runtimeSnapshot)
  const withinScope = Boolean(
    permissionNodeId
      && runtimeSnapshot.permissionNodeId
      && isSnapshotNodeSelfOrDescendantOf(runtimeSnapshot, permissionNodeId, runtimeSnapshot.permissionNodeId),
  )
  const isCurrent = Boolean(user?.id && user.id === runtimeSnapshot.accountId)
  const canManage = Boolean(canManageMembers && withinScope && !isCurrent)
  return {
    key: binding.userId ? `user:${binding.userId}` : `email:${normalizedEmail || binding.permissionNodeId}`,
    userId: user?.id ?? binding.userId ?? null,
    email: user?.email || normalizedEmail || '',
    displayName: user?.displayName || fallbackIdentity,
    role: user?.role ?? 'user',
    status: user?.status ?? 'active',
    permissionNodeId,
    permissionNodeLabel: formatMatePermissionNodeLabel(permissionNodeId, binding.permissionNodeId, runtimeSnapshot),
    allowedInterventions: [...new Set(binding.allowedInterventions ?? ['view'])],
    source: 'project-binding',
    isCurrent,
    canManage,
    canIssueCode: Boolean(canManage && permissionNodeId),
    canRemoveBinding: canManage,
    manageReason: canManage
      ? null
      : buildMateManageReason(isCurrent, permissionNodeId, withinScope, runtimeSnapshot, canManageMembers),
    bindingNote: binding.note,
  }
}

function buildMateManageReason(
  isCurrent: boolean,
  permissionNodeId: string | null,
  withinScope: boolean,
  runtimeSnapshot: PepaPicoRuntimeSnapshot,
  canManageMembers: boolean,
): string {
  if (isCurrent) return '当前登录账号不能在这里移除自己'
  if (!runtimeSnapshot.accountAuthorized) return runtimeSnapshot.accountAuthorizationReason ?? '当前账号尚未绑定项目权限'
  if (!canManageMembers) return '当前账号没有节点授权权'
  if (!runtimeSnapshot.permissionNodeId) return '当前账号没有可用的权限根'
  if (!permissionNodeId) return '目标成员绑定的权限节点不存在'
  if (!withinScope) return '目标成员不在你的授权子树内'
  return '当前不可管理'
}

function normalizeMatePermissionNodeId(nodeId: string, runtimeSnapshot: PepaPicoRuntimeSnapshot): string | null {
  const trimmed = String(nodeId || '').trim()
  if (!trimmed) return null
  if (trimmed === '/' || trimmed.toLowerCase() === 'root') return runtimeSnapshot.workTreeState.rootNodeId
  return runtimeSnapshot.workTreeState.nodes[trimmed] ? trimmed : null
}

function formatMatePermissionNodeLabel(
  resolvedNodeId: string | null,
  rawNodeId: string,
  runtimeSnapshot: PepaPicoRuntimeSnapshot,
): string {
  if (!resolvedNodeId) return rawNodeId || 'unknown-node'
  if (resolvedNodeId === runtimeSnapshot.workTreeState.rootNodeId) return 'root'
  const node = runtimeSnapshot.workTreeState.nodes[resolvedNodeId]
  return node?.name || resolvedNodeId
}

function isSnapshotNodeSelfOrDescendantOf(
  runtimeSnapshot: PepaPicoRuntimeSnapshot,
  targetNodeId: string,
  ancestorNodeId: string,
): boolean {
  if (!targetNodeId || !ancestorNodeId) return false
  if (targetNodeId === ancestorNodeId) return true
  let current = runtimeSnapshot.workTreeState.nodes[targetNodeId]
  while (current?.parentId) {
    if (current.parentId === ancestorNodeId) return true
    current = runtimeSnapshot.workTreeState.nodes[current.parentId]
  }
  return false
}

function handleMateAction(payload: { action: 'remove-binding'; userId?: string; email?: string }): { message: string } {
  if (payload.action !== 'remove-binding') throw new Error(`未知 Mate 动作: ${payload.action}`)
  const runtimeSnapshot = getSnapshot()
  if (!runtimeSnapshot.accountAuthorized) {
    throw new Error(runtimeSnapshot.accountAuthorizationReason ?? '当前账号尚未绑定项目权限')
  }
  if (!runtimeSnapshot.permissionNodeId || !runtimeSnapshot.allowedInterventions.includes('node-authorize')) {
    throw new Error('当前账号没有成员管理权限')
  }

  const workspace = new PepacooWorkspace(runtimeSnapshot.projectPath)
  const config = workspace.getProjectAuthorizationConfig()
  const normalizedEmail = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : ''
  const targetBinding = config.bindings.find((binding) => {
    const bindingEmail = typeof binding.email === 'string' ? binding.email.trim().toLowerCase() : ''
    return (payload.userId && binding.userId === payload.userId) || (!!normalizedEmail && bindingEmail === normalizedEmail)
  })
  if (!targetBinding) throw new Error('目标成员绑定不存在')
  const targetEmail = typeof targetBinding.email === 'string' ? targetBinding.email.trim().toLowerCase() : ''
  if ((targetBinding.userId && targetBinding.userId === runtimeSnapshot.accountId) || (normalizedEmail && targetEmail === normalizedEmail && targetEmail === authContext?.user?.email?.trim().toLowerCase())) {
    throw new Error('不能在 Mate 中移除当前登录账号')
  }

  const targetPermissionNodeId = normalizeMatePermissionNodeId(targetBinding.permissionNodeId, runtimeSnapshot)
  if (!targetPermissionNodeId || !isSnapshotNodeSelfOrDescendantOf(runtimeSnapshot, targetPermissionNodeId, runtimeSnapshot.permissionNodeId)) {
    throw new Error('目标成员不在你的授权子树内')
  }

  const nextBindings = config.bindings.filter((binding) => {
    const bindingEmail = typeof binding.email === 'string' ? binding.email.trim().toLowerCase() : ''
    const sameUserId = payload.userId && binding.userId === payload.userId
    const sameEmail = normalizedEmail && bindingEmail === normalizedEmail
    return !(sameUserId || sameEmail)
  })
  workspace.saveProjectAuthorizationConfig({
    ...config,
    bindings: nextBindings,
  })
  const label = targetBinding.accountLabel || targetBinding.email || targetBinding.userId || '目标成员'
  return { message: `已移除 ${label} 的项目绑定` }
}

function syncPepaRuntimeUserContext(): void {
  ensureCurrentAccountProjectBinding()
  setPepaPicoRuntimeUserContext(authContext)
}

function ensureCurrentAccountProjectBinding(): void {
  const user = authContext?.user
  if (!user) return
  const workspace = new PepacooWorkspace(resolve(currentProjectPath || process.cwd()))
  const authorizationConfig = workspace.getProjectAuthorizationConfig()
  if (authorizationConfig.bindings.length > 0) return
  workspace.saveProjectAuthorizationConfig({
    ...authorizationConfig,
    bindings: [{
      userId: user.id,
      email: user.email,
      accountLabel: user.displayName || user.email,
      permissionNodeId: 'root',
      allowedInterventions: [...DEFAULT_LOCAL_PROJECT_OWNER_INTERVENTIONS],
      note: '首次在桌面端打开本地项目时自动绑定为本地项目拥有者',
    }],
  })
}

function getAuthStore(): UserAuthStore {
  if (!authStore || !authConfig) {
    const globalDir = initGlobalConfig()
    authConfig = createUserAuthConfig(globalDir, { demoName: 'PepaPico User Accounts' })
    authStore = new UserAuthStore(authConfig)
    authContext = authStore.resolvePreferredContext()
  }
  return authStore
}

function handleAuthAction(payload: { action: string; [key: string]: unknown }): UiAccountState {
  const store = getAuthStore()
  if (payload.action === 'login') {
    const result = store.login({
      email: requireString(payload.email, 'email'),
      password: requireString(payload.password, 'password'),
    })
    authContext = { user: result.user, session: result.session }
    syncPepaRuntimeUserContext()
    return getAccountState()
  }
  if (payload.action === 'register') {
    const result = store.registerUser({
      displayName: requireString(payload.displayName, 'displayName'),
      email: requireString(payload.email, 'email'),
      password: requireString(payload.password, 'password'),
    })
    authContext = { user: result.user, session: result.session }
    syncPepaRuntimeUserContext()
    return getAccountState()
  }
  if (payload.action === 'logout') {
    if (authContext) store.logoutSession(authContext.session.token)
    authContext = store.resolvePreferredContext()
    syncPepaRuntimeUserContext()
    return getAccountState()
  }
  if (payload.action === 'logout-account') {
    store.logoutAccount(requireString(payload.userId, 'userId'))
    authContext = store.resolvePreferredContext()
    syncPepaRuntimeUserContext()
    return getAccountState()
  }
  if (payload.action === 'switch') {
    const next = store.switchToAccount(requireString(payload.userId, 'userId'))
    if (!next) throw new Error('该账号没有有效会话，请重新登录')
    authContext = next
    syncPepaRuntimeUserContext()
    return getAccountState()
  }
  if (payload.action === 'set-theme') {
    if (!authContext?.user) throw new Error('当前没有登录账号')
    store.setUserThemeColor(authContext.user.id, typeof payload.themeColor === 'string' ? payload.themeColor : undefined)
    authContext = store.resolvePreferredContext()
    syncPepaRuntimeUserContext()
    return getAccountState()
  }
  throw new Error(`Unknown auth action: ${payload.action}`)
}

function sanitizeAccount(account: AuthAccountSummary): UiAccountSummary {
  return {
    user: sanitizeUser(account.user),
    activeSessions: account.activeSessions,
    hasValidSession: account.hasValidSession,
    isPreferred: account.isPreferred,
  }
}

function sanitizeUser(user: AuthUser): UiAccountUser {
  return {
    id: user.id,
    email: user.email,
    displayName: user.displayName,
    themeColor: user.themeColor || '#e94f97',
    role: user.role,
    status: user.status,
  }
}

function requireString(value: unknown, name: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`${name} is required`)
  return value
}

function isElectronMainProcess(): boolean {
  return Boolean((process.versions as NodeJS.ProcessVersions & { electron?: string }).electron)
}

async function launchElectronProcess(args: string[]): Promise<void> {
  const commandSpec = getDesktopLaunchCommand(args)
  if (!commandSpec) {
    throw new Error('Electron is not installed. Run npm install first.')
  }

  const child = spawn(commandSpec.command, commandSpec.args, {
    cwd: process.cwd(),
    env: {
      ...process.env,
      NODE_OPTIONS: withNodeOption(process.env.NODE_OPTIONS, '--experimental-strip-types'),
    },
    stdio: 'inherit',
  })

  await new Promise<void>((resolveChild, rejectChild) => {
    child.once('error', rejectChild)
    child.once('exit', (code) => {
      process.exitCode = code ?? 0
      resolveChild()
    })
  })
}

async function spawnDetachedDesktopShell(projectPath: string): Promise<number | undefined> {
  const commandSpec = getDesktopLaunchCommand(['--project', resolve(projectPath)])
  if (!commandSpec) {
    throw new Error('Electron is not installed. Run npm install first.')
  }

  if (process.platform === 'win32') {
    return spawnDetachedDesktopShellWindows(commandSpec)
  }

  const child = spawn(commandSpec.command, commandSpec.args, {
    cwd: process.cwd(),
    detached: true,
    env: {
      ...process.env,
      NODE_OPTIONS: withNodeOption(process.env.NODE_OPTIONS, '--experimental-strip-types'),
    },
    stdio: 'ignore',
    windowsHide: false,
  })
  await new Promise<void>((resolveChild, rejectChild) => {
    let settled = false
    const settle = (callback: () => void): void => {
      if (settled) return
      settled = true
      callback()
    }
    const timer = setTimeout(() => settle(resolveChild), 1000)
    timer.unref?.()
    child.once('error', (error) => {
      clearTimeout(timer)
      settle(() => rejectChild(error))
    })
    child.once('exit', (code, signal) => {
      clearTimeout(timer)
      settle(() => rejectChild(new Error(`新窗口进程过早退出: code=${code ?? 'null'} signal=${signal ?? 'null'}`)))
    })
  })
  child.unref()
  return child.pid
}

async function spawnDetachedDesktopShellWindows(commandSpec: { command: string; args: string[] }): Promise<number | undefined> {
  const launcher = spawn(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-Command',
      buildPowerShellStartProcessCommand(commandSpec.command, commandSpec.args, process.cwd()),
    ],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        NODE_OPTIONS: withNodeOption(process.env.NODE_OPTIONS, '--experimental-strip-types'),
      },
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    },
  )

  let stdout = ''
  let stderr = ''
  launcher.stdout?.on('data', (chunk) => {
    stdout += String(chunk)
  })
  launcher.stderr?.on('data', (chunk) => {
    stderr += String(chunk)
  })

  await new Promise<void>((resolveChild, rejectChild) => {
    launcher.once('error', rejectChild)
    launcher.once('exit', (code) => {
      if ((code ?? 0) === 0) {
        resolveChild()
        return
      }
      rejectChild(new Error(stderr.trim() || `新窗口进程启动失败: code=${code ?? 'null'}`))
    })
  })

  const pid = Number.parseInt(stdout.trim(), 10)
  return Number.isInteger(pid) ? pid : undefined
}

function buildPowerShellStartProcessCommand(command: string, args: string[], workingDirectory: string): string {
  const argList = args.map(toPowerShellStringLiteral).join(', ')
  return [
    `$process = Start-Process -FilePath ${toPowerShellStringLiteral(command)} -WorkingDirectory ${toPowerShellStringLiteral(workingDirectory)} -ArgumentList @(${argList}) -PassThru`,
    '[Console]::Out.Write($process.Id)',
  ].join('; ')
}

function toPowerShellStringLiteral(value: string): string {
  return `'${value.replace(/'/g, "''")}'`
}

async function openPathInFileManager(targetPath: string): Promise<void> {
  const resolvedPath = resolve(targetPath)
  if (!existsSync(resolvedPath)) throw new Error(`路径不存在: ${resolvedPath}`)

  if (process.platform === 'win32') {
    const explorer = spawn('explorer.exe', [resolvedPath], {
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    })
    explorer.unref()
    return
  }

  const command = process.platform === 'darwin' ? 'open' : 'xdg-open'
  await new Promise<void>((resolveChild, rejectChild) => {
    const opener = spawn(command, [resolvedPath], {
      detached: true,
      stdio: 'ignore',
    })
    opener.once('error', rejectChild)
    opener.once('spawn', () => {
      opener.unref()
      resolveChild()
    })
  })
}

async function isAgentHubServerReady(url: string): Promise<boolean> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 1_500)
  try {
    const response = await fetch(`${url}/api/state`, { signal: controller.signal })
    if (!response.ok) return false
    const text = await response.text()
    return text.includes('"contacts"') && text.includes('"conversations"')
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

async function waitForAgentHubServer(url: string, timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await isAgentHubServerReady(url)) return
    await new Promise((resolveWait) => setTimeout(resolveWait, 250))
  }
  throw new Error(`AgentHub desktop server did not become ready: ${url}`)
}

function getAgentHubLanAddresses(port: number): UiMobileSyncAddress[] {
  const addresses: Array<UiMobileSyncAddress & { score: number }> = []
  for (const [interfaceName, entries] of Object.entries(networkInterfaces())) {
    for (const entry of entries ?? []) {
      if (entry.family !== 'IPv4' || entry.internal || !isPrivateIpv4(entry.address)) continue
      if (isLikelyVirtualNetworkInterface(interfaceName)) continue
      addresses.push({
        interfaceName,
        address: entry.address,
        url: `http://${entry.address}:${port}/`,
        score: getNetworkInterfaceScore(interfaceName, entry.address),
      })
    }
  }
  return addresses
    .sort((left, right) => right.score - left.score || left.address.localeCompare(right.address))
    .map(({ score: _score, ...address }) => address)
}

function isPrivateIpv4(address: string): boolean {
  const parts = address.split('.').map((part) => Number(part))
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) return false
  const [a, b] = parts
  return a === 10 || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168)
}

function isLikelyVirtualNetworkInterface(name: string): boolean {
  return /loopback|virtual|vmware|vbox|hyper-v|wsl|docker|npcap|mihomo|clash|tailscale|zerotier|vpn/i.test(name)
}

function getNetworkInterfaceScore(name: string, address: string): number {
  const normalized = name.toLowerCase()
  let score = 10
  if (/wi-?fi|wlan|wireless|无线/.test(normalized)) score += 100
  if (/ethernet|以太网/.test(normalized)) score += 40
  if (address.startsWith('10.')) score += 8
  if (address.startsWith('192.168.')) score += 6
  if (address.startsWith('172.')) score += 4
  return score
}

function getDesktopLaunchCommand(args: string[]): { command: string; args: string[] } | null {
  const mainPath = fileURLToPath(import.meta.url)
  if (isElectronMainProcess()) {
    return { command: process.execPath, args: [mainPath, ...args] }
  }

  const electronExecutable = getElectronExecutablePath()
  if (electronExecutable) return { command: electronExecutable, args: [mainPath, ...args] }

  return null
}

function getElectronExecutablePath(): string | null {
  if (process.platform === 'win32') {
    const electronExe = resolve(process.cwd(), 'node_modules', 'electron', 'dist', 'electron.exe')
    if (existsSync(electronExe)) return electronExe
  }

  const electronBin = resolve(process.cwd(), 'node_modules', '.bin', process.platform === 'win32' ? 'electron.cmd' : 'electron')
  return existsSync(electronBin) ? electronBin : null
}

function withNodeOption(current: string | undefined, option: string): string {
  const options = current?.split(/\s+/).filter(Boolean) ?? []
  if (!options.includes(option)) options.push(option)
  return options.join(' ')
}

function getUserArgs(): string[] {
  const electronProcess = process as NodeJS.Process & { defaultApp?: boolean }
  if (isElectronMainProcess() && !electronProcess.defaultApp) return process.argv.slice(1)
  return process.argv.slice(2)
}

function resolveDesktopProjectPath(options: UiOptions, app: ElectronModule['app']): string {
  if (options.projectPathExplicit || !app.isPackaged) return resolve(options.projectPath)
  const workspacePath = resolve(app.getPath('userData'), 'workspace')
  mkdirSync(workspacePath, { recursive: true })
  return workspacePath
}

function writeDesktopStartupLog(message: string): void {
  try {
    const base = process.env.APPDATA ? join(process.env.APPDATA, 'Pepa Code Shell') : process.cwd()
    mkdirSync(base, { recursive: true })
    writeFileSync(join(base, 'startup.log'), `[${new Date().toISOString()}] ${message}\n`, { flag: 'a' })
  } catch {
    // Startup logging must never block the desktop app.
  }
}

function parseArgs(args: string[]): UiOptions {
  const options: UiOptions = {
    projectPath: process.cwd(),
    projectPathExplicit: false,
    check: false,
    electronCheck: false,
    rendererCheck: false,
    devtools: false,
  }

  for (let index = 0; index < args.length; index++) {
    const arg = args[index]
    if (arg === '--project' || arg === '--cwd') {
      options.projectPath = resolve(requireValue(args, ++index, arg))
      options.projectPathExplicit = true
    } else if (arg === '--check') {
      options.check = true
    } else if (arg === '--electron-check') {
      options.electronCheck = true
    } else if (arg === '--renderer-check') {
      options.rendererCheck = true
    } else if (arg === '--devtools') {
      options.devtools = true
    } else if (arg === '--no-open' || arg === '--open') {
      continue
    } else if (!arg.startsWith('-')) {
      options.projectPath = resolve(arg)
      options.projectPathExplicit = true
    } else {
      throw new Error(`Unknown argument: ${arg}`)
    }
  }

  options.projectPath = resolve(options.projectPath)
  return options
}

function requireValue(args: string[], index: number, name: string): string {
  const value = args[index]
  if (!value) throw new Error(`${name} requires a value`)
  return value
}

function isTextPayload(value: unknown): value is { text: string } {
  return typeof value === 'object' && value !== null && typeof (value as { text?: unknown }).text === 'string'
}

function isPathPayload(value: unknown): value is { path: string } {
  return typeof value === 'object' && value !== null && typeof (value as { path?: unknown }).path === 'string'
}

function isSubmitPayload(value: unknown): value is { text: string; forkTurnId?: string } {
  if (!isTextPayload(value)) return false
  const forkTurnId = (value as { forkTurnId?: unknown }).forkTurnId
  return forkTurnId === undefined || typeof forkTurnId === 'string'
}

function isLinePayload(value: unknown): value is { line: string } {
  return typeof value === 'object' && value !== null && typeof (value as { line?: unknown }).line === 'string'
}

function isConfigPayload(value: unknown): value is { kind: UiConfigKind; text: string } {
  if (typeof value !== 'object' || value === null) return false
  const payload = value as { kind?: unknown; text?: unknown }
  return (payload.kind === 'providers' || payload.kind === 'models' || payload.kind === 'appearance' || payload.kind === 'project-theme') && typeof payload.text === 'string'
}

function isPresetActionPayload(value: unknown): value is UiPresetActionPayload {
  if (typeof value !== 'object' || value === null) return false
  const payload = value as Partial<UiPresetActionPayload>
  return (payload.kind === 'providers' || payload.kind === 'models')
    && (payload.action === 'save-current' || payload.action === 'apply')
    && typeof payload.presetName === 'string'
    && payload.presetName.trim().length > 0
    && (payload.description === undefined || typeof payload.description === 'string')
}

function isAttachmentPayload(value: unknown): value is { paths: string[] } {
  if (typeof value !== 'object' || value === null) return false
  const payload = value as { paths?: unknown }
  return Array.isArray(payload.paths) && payload.paths.every((entry) => typeof entry === 'string')
}

function isAttachmentIdPayload(value: unknown): value is { attachmentId: string } {
  return typeof value === 'object' && value !== null && typeof (value as { attachmentId?: unknown }).attachmentId === 'string'
}

function isTurnActionPayload(value: unknown): value is { turnId: string } {
  return typeof value === 'object' && value !== null && typeof (value as { turnId?: unknown }).turnId === 'string'
}

function isSessionNodePayload(value: unknown): value is { nodeId: string } {
  return typeof value === 'object' && value !== null && typeof (value as { nodeId?: unknown }).nodeId === 'string'
}

function isSelectSessionPayload(value: unknown): value is { nodeId: string; sessionId?: string } {
  if (!isSessionNodePayload(value)) return false
  const sessionId = (value as { sessionId?: unknown }).sessionId
  return sessionId === undefined || typeof sessionId === 'string'
}

function isExportMemoryPayload(value: unknown): value is { kind: UiMemoryExportKind; nodeId?: string; sessionId?: string } {
  if (typeof value !== 'object' || value === null) return false
  const payload = value as { kind?: unknown; nodeId?: unknown; sessionId?: unknown }
  if (payload.kind !== 'session' && payload.kind !== 'node') return false
  if (payload.nodeId !== undefined && typeof payload.nodeId !== 'string') return false
  if (payload.sessionId !== undefined && typeof payload.sessionId !== 'string') return false
  return true
}

function isProjectFilesPayload(value: unknown): value is UiProjectFilesPayload {
  if (typeof value !== 'object' || value === null) return false
  const payload = value as Partial<UiProjectFilesPayload>
  return typeof payload.providersText === 'string'
    && typeof payload.modelsText === 'string'
    && typeof payload.appearanceText === 'string'
    && (payload.projectThemeText === undefined || typeof payload.projectThemeText === 'string')
}

function isAuthPayload(value: unknown): value is { action: string; [key: string]: unknown } {
  return typeof value === 'object' && value !== null && typeof (value as { action?: unknown }).action === 'string'
}

function isNodeAuthorizationPayload(value: unknown): value is {
  action: 'describe' | 'apply-code' | 'generate-code' | 'refresh-codes'
  nodeId: string
  code?: string
  allowedInterventions?: SupervisorCapability[]
} {
  if (typeof value !== 'object' || value === null) return false
  const payload = value as { action?: unknown; nodeId?: unknown; code?: unknown; allowedInterventions?: unknown }
  const allowedCapabilities = new Set<SupervisorCapability>(['view', 'pause', 'resume', 'revise-goal', 'update-grant', 'recycle', 'user-authorize', 'node-authorize', 'approve'])
  if (!['describe', 'apply-code', 'generate-code', 'refresh-codes'].includes(String(payload.action ?? ''))) return false
  if (typeof payload.nodeId !== 'string') return false
  if (payload.code !== undefined && typeof payload.code !== 'string') return false
  if (payload.allowedInterventions !== undefined) {
    if (!Array.isArray(payload.allowedInterventions)) return false
    if (!payload.allowedInterventions.every((entry) => typeof entry === 'string' && allowedCapabilities.has(entry as SupervisorCapability))) return false
  }
  return true
}

function isNodeEditorPayload(value: unknown): value is {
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
  approvalPolicy?: 'inherit' | 'parent-agent' | 'human'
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
  portalLocalRole?: 'parent' | 'child' | 'parallel'
} {
  if (typeof value !== 'object' || value === null) return false
  const payload = value as Record<string, unknown>
  const allowedActions = new Set(['describe-node', 'describe-create-child', 'apply-node', 'create-child', 'add-work-area', 'portal-handshake-start', 'portal-handshake-response', 'portal-handshake-verify'])
  if (!allowedActions.has(String(payload.action ?? ''))) return false
  if (typeof payload.nodeId !== 'string') return false
  if (payload.name !== undefined && typeof payload.name !== 'string') return false
  if (payload.goal !== undefined && typeof payload.goal !== 'string') return false
  if (payload.modelId !== undefined && typeof payload.modelId !== 'string') return false
  if (payload.agentName !== undefined && typeof payload.agentName !== 'string') return false
  if (payload.workAreaId !== undefined && typeof payload.workAreaId !== 'string') return false
  if (payload.workAreaIds !== undefined && (!Array.isArray(payload.workAreaIds) || !payload.workAreaIds.every((entry) => typeof entry === 'string'))) return false
  if (payload.workAreaPath !== undefined && typeof payload.workAreaPath !== 'string') return false
  if (payload.capabilities !== undefined && (!Array.isArray(payload.capabilities) || !payload.capabilities.every((entry) => typeof entry === 'string'))) return false
  if (payload.allowBash !== undefined && typeof payload.allowBash !== 'boolean') return false
  if (payload.allowFileWrite !== undefined && typeof payload.allowFileWrite !== 'boolean') return false
  if (payload.allowWebFetch !== undefined && typeof payload.allowWebFetch !== 'boolean') return false
  if (payload.canCreateChild !== undefined && typeof payload.canCreateChild !== 'boolean') return false
  if (payload.approvalPolicy !== undefined && !['inherit', 'parent-agent', 'human'].includes(String(payload.approvalPolicy))) return false
  if (payload.portalEnabled !== undefined && typeof payload.portalEnabled !== 'boolean') return false
  if (payload.portalIp !== undefined && typeof payload.portalIp !== 'string') return false
  if (payload.portalHandshakeMinutes !== undefined && typeof payload.portalHandshakeMinutes !== 'number') return false
  if (payload.portalHandshakeLinkId !== undefined && typeof payload.portalHandshakeLinkId !== 'string') return false
  if (payload.portalHandshakeChallenge !== undefined && typeof payload.portalHandshakeChallenge !== 'string') return false
  if (payload.portalHandshakeResponse !== undefined && typeof payload.portalHandshakeResponse !== 'string') return false
  if (payload.portalSharedSecret !== undefined && typeof payload.portalSharedSecret !== 'string') return false
  if (payload.portalPort !== undefined && payload.portalPort !== null && typeof payload.portalPort !== 'number') return false
  if (payload.portalHandshakeId !== undefined && typeof payload.portalHandshakeId !== 'string') return false
  if (payload.portalAuthorizationCode !== undefined && typeof payload.portalAuthorizationCode !== 'string') return false
  if (payload.portalMailboxSize !== undefined && typeof payload.portalMailboxSize !== 'number') return false
  if (payload.portalLocalRole !== undefined && !['parent', 'child', 'parallel'].includes(String(payload.portalLocalRole))) return false
  return true
}

function isMateActionPayload(value: unknown): value is {
  action: 'remove-binding'
  userId?: string
  email?: string
} {
  if (typeof value !== 'object' || value === null) return false
  const payload = value as Record<string, unknown>
  if (payload.action !== 'remove-binding') return false
  if (payload.userId !== undefined && typeof payload.userId !== 'string') return false
  if (payload.email !== undefined && typeof payload.email !== 'string') return false
  return typeof payload.userId === 'string' || typeof payload.email === 'string'
}

function isKnowledgeActionPayload(value: unknown): value is {
  action: 'save-node-alignment' | 'save-root-graph' | 'sync-graph-from-tree'
  nodeId?: string
  alignment?: WorkNodeAlignmentContract | null
  graph?: KnowledgeGraphSnapshot | null
  scenario?: string
} {
  if (typeof value !== 'object' || value === null) return false
  const payload = value as Record<string, unknown>
  if (!['save-node-alignment', 'save-root-graph', 'sync-graph-from-tree'].includes(String(payload.action ?? ''))) return false
  if (payload.nodeId !== undefined && typeof payload.nodeId !== 'string') return false
  if (payload.scenario !== undefined && typeof payload.scenario !== 'string') return false
  if (payload.alignment !== undefined && payload.alignment !== null && typeof payload.alignment !== 'object') return false
  if (payload.graph !== undefined && payload.graph !== null && typeof payload.graph !== 'object') return false
  if (payload.action === 'save-node-alignment') return typeof payload.nodeId === 'string'
  return true
}

function isModePayload(value: unknown): value is { mode: PepaChatMode } {
  if (typeof value !== 'object' || value === null) return false
  const mode = (value as { mode?: unknown }).mode
  return mode === 'agent' || mode === 'ask' || mode === 'plan'
}

function isThinkingPayload(value: unknown): value is { thinkingMode: PepaThinkingMode } {
  if (typeof value !== 'object' || value === null) return false
  const thinkingMode = (value as { thinkingMode?: unknown }).thinkingMode
  return thinkingMode === 'off' || thinkingMode === 'low' || thinkingMode === 'medium' || thinkingMode === 'high' || thinkingMode === 'xhigh'
}

function isOpenProjectPayload(value: unknown): value is { mode: 'open' | 'new' } {
  if (typeof value !== 'object' || value === null) return false
  const mode = (value as { mode?: unknown }).mode
  return mode === 'open' || mode === 'new'
}

function isAgentHubPayload(value: unknown): value is { action: 'open' | 'status' | 'stop' } {
  if (typeof value !== 'object' || value === null) return false
  const action = (value as { action?: unknown }).action
  return action === 'open' || action === 'status' || action === 'stop'
}

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error)
  writeDesktopStartupLog(`fatal ${message}`)
  console.error(message)
  process.exitCode = 1
})
