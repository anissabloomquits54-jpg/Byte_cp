import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { initGlobalConfig, resolveGlobalDir } from './global-config.ts'
import {
  focusPepaPicoWorkspace,
  getPepaPicoRuntimeSnapshot,
  getPepaPicoInteractiveSuggestions,
  openPepaPicoTerminalRuntime,
  restorePepaPicoConversation,
  runPepaPicoTerminalInput,
  setPepaPicoRuntimeUserContext,
  type PepaPicoTerminalInputOptions,
  type PepaPicoRuntimeSnapshot,
  type PepaPicoTerminalInputResult,
} from './pepapico.ts'
import { executeShellCommand } from './pepa/command-service.ts'
import type { PepaChatMode, PepaShellCommandResult, PepaShellState, PepaThinkingMode } from './pepa/shell-types.ts'
import type { ChatMessage } from './provider/types.ts'
import { createUserAuthConfig, UserAuthStore } from './user-auth.ts'
import type { AuthAccountSummary, AuthUser, UserAuthConfig, UserSessionContext } from './user-auth.ts'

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

type UiConfigKind = 'providers' | 'models' | 'appearance'

interface UiProjectFilesPayload {
  providersText: string
  modelsText: string
  appearanceText: string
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

interface UiSettingsData {
  providersText: string
  modelsText: string
  appearanceText: string
  account: UiAccountState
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
  const { app, BrowserWindow, ipcMain, clipboard, dialog } = electron
  const windows = new Set<InstanceType<ElectronModule['BrowserWindow']>>()

  const broadcastRuntimeEvent = (payload: UiRuntimeEvent): void => {
    for (const window of windows) {
      if (!window.isDestroyed()) {
        window.webContents.send('pepa:runtime-event', payload)
      }
    }
  }

  app.name = 'Pepa Code Shell'
  await app.whenReady()
  await initializeRuntime(options.projectPath)
  ipcMain.handle('pepa:bootstrap', () => ({
    ...getUiState(),
    featuredCommands: getDesktopCompletionSuggestions('/', 16),
    settings: getSettingsData(),
  }))
  ipcMain.handle('pepa:state', () => {
    snapshot = getPepaPicoRuntimeSnapshot()
    shellState = shellStateFromSnapshot(snapshot, shellState?.thinkingMode ?? 'off')
    return getUiState()
  })
  ipcMain.handle('pepa:completions', (_event, payload: unknown) => {
    const line = isLinePayload(payload) ? payload.line : ''
    return { line, suggestions: getDesktopCompletionSuggestions(line, 14) }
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
  ipcMain.handle('pepa:settings', () => getSettingsData())
  ipcMain.handle('pepa:save-config', (_event, payload: unknown) => {
    if (!isConfigPayload(payload)) throw new Error('Expected payload: { kind: providers|models|appearance, text: string }')
    return saveProjectConfig(payload.kind, payload.text)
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
      throw new Error('Expected payload: { providersText: string, modelsText: string, appearanceText: string }')
    }
    saveProjectFiles(getSnapshot().projectPath, payload)
    return getSettingsData()
  })
  ipcMain.handle('pepa:save-project-as', async (_event, payload: unknown) => {
    if (!isProjectFilesPayload(payload)) {
      throw new Error('Expected payload: { providersText: string, modelsText: string, appearanceText: string }')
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
    return handleAuthAction(payload)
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
      return { canceled: true, ...getUiState(), settings: getSettingsData() }
    }
    await initializeRuntime(result.filePaths[0], true)
    return { canceled: false, ...getUiState(), settings: getSettingsData() }
  })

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
    await window.loadFile(join(desktopRoot, 'index.html'))
    if (options.devtools) window.webContents.openDevTools({ mode: 'detach' })
    return window
  }

  if (options.electronCheck) {
    const state = getUiState()
    console.log(`Pepa Electron ready: project=${state.snapshot.projectName} node=${state.snapshot.focusedNodeId} model=${state.snapshot.modelName}`)
    app.quit()
    return
  }

  if (options.rendererCheck) {
    const window = await createWindow(false)
    await waitForRendererReady(window)
    const state = getUiState()
    console.log(`Pepa Electron renderer ready: project=${state.snapshot.projectName} turns=${state.turns.length}`)
    app.quit()
    return
  }

  await createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) void createWindow()
  })
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit()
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

async function initializeRuntime(projectPath: string, force = false): Promise<void> {
  const nextProjectPath = resolve(projectPath)
  if (!force && snapshot && shellState && currentProjectPath === nextProjectPath) return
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
  const opened = await openPepaPicoTerminalRuntime(nextProjectPath)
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
    snapshot = restorePepaPicoConversation(record.agentId, record.agentMessages)
    shellState = shellStateFromSnapshot(snapshot, getShellState().thinkingMode)
  }
  snapshot = focusPepaPicoWorkspace(record.nodeId, record.activeWorkAreaId)
  shellState = shellStateFromSnapshot(snapshot, getShellState().thinkingMode)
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

function getSettingsData(): UiSettingsData {
  ensureRuntimeReady()
  return {
    providersText: readProjectConfig('providers'),
    modelsText: readProjectConfig('models'),
    appearanceText: readProjectConfig('appearance'),
    account: getAccountState(),
  }
}

function readProjectConfig(kind: UiConfigKind): string {
  if (kind === 'appearance') return readGlobalAppearanceConfig()
  const configPath = getProjectConfigPath(kind)
  return existsSync(configPath) ? readFileSync(configPath, 'utf-8') : getDefaultProjectConfig(kind)
}

function saveProjectConfig(kind: UiConfigKind, text: string): UiSettingsData {
  const normalized = normalizeJsonText(text)
  if (kind === 'appearance') {
    writeGlobalAppearanceConfig(normalized)
    return getSettingsData()
  }
  const configPath = getProjectConfigPath(kind)
  mkdirSync(dirname(configPath), { recursive: true })
  writeFileSync(configPath, normalized, 'utf-8')
  return getSettingsData()
}

function saveProjectFiles(projectPath: string, payload: UiProjectFilesPayload): UiProjectFilesPayload {
  const normalized: UiProjectFilesPayload = {
    providersText: normalizeJsonText(payload.providersText),
    modelsText: normalizeJsonText(payload.modelsText),
    appearanceText: normalizeJsonText(payload.appearanceText),
  }
  for (const [kind, text] of Object.entries(normalized) as Array<[keyof UiProjectFilesPayload, string]>) {
    const configKind = kind.replace('Text', '') as UiConfigKind
    if (configKind === 'appearance') continue
    const configPath = getProjectConfigPathFor(projectPath, configKind)
    mkdirSync(dirname(configPath), { recursive: true })
    writeFileSync(configPath, text, 'utf-8')
  }
  if (resolve(projectPath) === getSnapshot().projectPath) writeGlobalAppearanceConfig(normalized.appearanceText)
  return normalized
}

function normalizeJsonText(text: string): string {
  const parsed = JSON.parse(text)
  return `${JSON.stringify(parsed, null, 2)}\n`
}

function getDefaultProjectConfig(kind: UiConfigKind): string {
  if (kind === 'appearance') return DEFAULT_APPEARANCE_TEXT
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

function syncPepaRuntimeUserContext(): void {
  setPepaPicoRuntimeUserContext(authContext)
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
  const electronBin = resolve(process.cwd(), 'node_modules', '.bin', process.platform === 'win32' ? 'electron.cmd' : 'electron')
  if (!existsSync(electronBin)) {
    throw new Error('Electron is not installed. Run npm install first.')
  }

  const mainPath = fileURLToPath(import.meta.url)
  const command = process.platform === 'win32' ? (process.env.ComSpec ?? 'cmd.exe') : electronBin
  const commandArgs = process.platform === 'win32'
    ? ['/d', '/s', '/c', electronBin, mainPath, ...args]
    : [mainPath, ...args]

  const child = spawn(command, commandArgs, {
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

function withNodeOption(current: string | undefined, option: string): string {
  const options = current?.split(/\s+/).filter(Boolean) ?? []
  if (!options.includes(option)) options.push(option)
  return options.join(' ')
}

function getUserArgs(): string[] {
  return process.argv.slice(2)
}

function parseArgs(args: string[]): UiOptions {
  const options: UiOptions = {
    projectPath: process.cwd(),
    check: false,
    electronCheck: false,
    rendererCheck: false,
    devtools: false,
  }

  for (let index = 0; index < args.length; index++) {
    const arg = args[index]
    if (arg === '--project' || arg === '--cwd') {
      options.projectPath = resolve(requireValue(args, ++index, arg))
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
  return (payload.kind === 'providers' || payload.kind === 'models' || payload.kind === 'appearance') && typeof payload.text === 'string'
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
}

function isAuthPayload(value: unknown): value is { action: string; [key: string]: unknown } {
  return typeof value === 'object' && value !== null && typeof (value as { action?: unknown }).action === 'string'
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

main().catch((error) => {
  const message = error instanceof Error ? error.message : String(error)
  console.error(message)
  process.exitCode = 1
})