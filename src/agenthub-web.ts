#!/usr/bin/env node

import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { basename, extname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  AgentHubJsonStore,
  AgentHubOrchestrator,
  createAgentHubAdaptersFromEnvironment,
  createAgentHubId,
  createCustomAgentAdapter,
  createCustomAgentAdapterFromContact,
  nowIso,
} from './agenthub/index.ts'
import type { AgentHubArtifact, AgentHubConversation, AgentHubMessage, AgentHubState } from './agenthub/index.ts'

export interface AgentHubWebServerOptions {
  port?: number
  host?: string
  rootDir?: string
  staticDir?: string
  statePath?: string
  log?: boolean
}

export interface AgentHubWebServerHandle {
  server: Server
  port: number
  host: string
  url: string
  statePath: string
  seededConversationId: string
}

let rootDir = resolve(fileURLToPath(new URL('.', import.meta.url)), '..')
let staticDir = resolve(rootDir, 'src/agenthub/web')
let statePath = resolve(process.env.AGENTHUB_STATE_PATH ?? '.agenthub/web-state.json')
let adapters = createAgentHubAdaptersFromEnvironment()
let store = new AgentHubJsonStore(statePath)
let orchestrator = new AgentHubOrchestrator(adapters)

export function startAgentHubWebServer(options: AgentHubWebServerOptions = {}): Promise<AgentHubWebServerHandle> {
  const port = Number(options.port ?? process.env.AGENTHUB_PORT ?? process.argv.find((arg) => /^\d+$/.test(arg)) ?? 4317)
  const host = options.host ?? process.env.AGENTHUB_HOST ?? '0.0.0.0'
  rootDir = resolve(options.rootDir ?? fileURLToPath(new URL('..', import.meta.url)))
  staticDir = options.staticDir ? resolve(options.staticDir) : resolve(rootDir, 'src/agenthub/web')
  statePath = resolve(options.statePath ?? process.env.AGENTHUB_STATE_PATH ?? '.agenthub/web-state.json')
  adapters = createAgentHubAdaptersFromEnvironment()
  store = new AgentHubJsonStore(statePath)
  store.replaceContacts(adapters.map((adapter) => adapter.contact))
  for (const contact of store.snapshot().contacts.filter((entry) => entry.platform === 'custom')) {
    if (!adapters.some((adapter) => adapter.contact.id === contact.id)) {
      adapters.push(createCustomAgentAdapterFromContact(contact))
    }
  }
  store.replaceContacts(adapters.map((adapter) => adapter.contact))
  const seededConversation = store.seedIfEmpty(adapters.map((adapter) => adapter.contact))
  orchestrator = new AgentHubOrchestrator(adapters)

  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? '/', `http://${req.headers.host ?? 'localhost'}`)
      if (url.pathname.startsWith('/api/')) {
        await handleApi(req, res, url)
        return
      }
      if (url.pathname.startsWith('/agenthub-preview')) {
        servePreview(res)
        return
      }
      serveStatic(res, url.pathname)
    } catch (error) {
      sendJson(res, 500, { error: error instanceof Error ? error.message : String(error) })
    }
  })

  return new Promise((resolveStart, rejectStart) => {
    server.once('error', rejectStart)
    server.listen(port, host, () => {
      server.off('error', rejectStart)
      const displayHost = host === '0.0.0.0' || host === '::' ? '127.0.0.1' : host
      const url = `http://${displayHost}:${port}`
      if (options.log !== false) {
        console.log(`AgentHub Web Demo: ${url}`)
        if (displayHost !== host) console.log(`AgentHub LAN URL: http://<your-lan-ip>:${port}`)
        console.log(`Seed conversation: ${seededConversation.id}`)
      }
      resolveStart({ server, port, host, url, statePath, seededConversationId: seededConversation.id })
    })
  })
}

const modulePath = fileURLToPath(import.meta.url)
const isCliEntry = process.argv[1] ? resolve(process.argv[1]) === modulePath && basename(modulePath).startsWith('agenthub-web') : false
if (isCliEntry) {
  void startAgentHubWebServer()
}

async function handleApi(req: IncomingMessage, res: ServerResponse, url: URL): Promise<void> {
  if (req.method === 'GET' && url.pathname === '/api/mobile/ping') {
    sendJson(res, 200, {
      ok: true,
      service: 'agenthub',
      name: 'AgentHub Mobile Sync',
      syncedAt: nowIso(),
    })
    return
  }

  if (req.method === 'GET' && url.pathname === '/api/source-package.zip') {
    sendZip(res, createSourcePackageZip(), 'agenthub-source.zip')
    return
  }

  if (req.method === 'GET' && url.pathname === '/api/static-site.zip') {
    sendZip(res, createStaticSiteZip(), 'agenthub-static-site.zip')
    return
  }

  if (req.method === 'GET' && url.pathname === '/api/container-recipe.Dockerfile') {
    sendTextDownload(res, 'agenthub-container.Dockerfile', createContainerRecipe())
    return
  }

  if (req.method === 'GET' && url.pathname === '/api/state') {
    sendJson(res, 200, store.snapshot())
    return
  }

  if (req.method === 'GET' && url.pathname === '/api/mobile/home') {
    const account = url.searchParams.get('account') ?? ''
    const state = store.snapshot()
    sendJson(res, 200, {
      profile: resolveMobileProfile(account),
      state,
      conversations: toMobileConversations(state),
      contacts: state.contacts,
      syncedAt: nowIso(),
    })
    return
  }

  if (req.method === 'POST' && url.pathname === '/api/mobile/login') {
    const body = await readJson(req)
    const account = normalizeShortText(body.account, 'mobile-demo')
    const state = store.snapshot()
    sendJson(res, 200, {
      profile: resolveMobileProfile(account),
      state,
      conversations: toMobileConversations(state),
      contacts: state.contacts,
      syncedAt: nowIso(),
    })
    return
  }

  if (req.method === 'POST' && url.pathname === '/api/conversations') {
    const body = await readJson(req)
    const conversation = store.createConversation({
      title: String(body.title ?? '新会话'),
      mode: body.mode === 'single' ? 'single' : 'group',
      agentIds: normalizeAgentIds(body.agentIds),
    })
    sendJson(res, 200, { conversation, state: store.snapshot() })
    return
  }

  if (req.method === 'POST' && url.pathname === '/api/agents') {
    const body = await readJson(req)
    const adapter = createCustomAgentAdapter({
      name: normalizeShortText(body.name, 'Custom Agent'),
      systemPrompt: normalizeLongText(body.systemPrompt, 'You are a custom AgentHub assistant.'),
      toolset: normalizeStringList(body.toolset, ['read_project']),
      capabilityTags: normalizeStringList(body.capabilityTags, ['custom']),
    })
    adapters.push(adapter)
    orchestrator.addAdapter(adapter)
    const contact = store.upsertContact(adapter.contact)
    sendJson(res, 200, { contact, state: store.snapshot() })
    return
  }

  const pinConversationMatch = url.pathname.match(/^\/api\/conversations\/([^/]+)\/pin$/)
  if (req.method === 'POST' && pinConversationMatch) {
    const conversation = store.pinConversation(pinConversationMatch[1], true)
    sendJson(res, 200, { conversation, state: store.snapshot() })
    return
  }

  const archiveConversationMatch = url.pathname.match(/^\/api\/conversations\/([^/]+)\/archive$/)
  if (req.method === 'POST' && archiveConversationMatch) {
    const body = await readJson(req)
    const conversation = store.archiveConversation(archiveConversationMatch[1], body.archived !== false)
    sendJson(res, 200, { conversation, state: store.snapshot() })
    return
  }

  if (req.method === 'POST' && url.pathname === '/api/messages') {
    const body = await readJson(req)
    const conversation = store.getConversation(String(body.conversationId))
    const result = await orchestrator.run({
      conversation,
      messages: store.listMessages(conversation.id),
      text: String(body.text ?? ''),
      replyToMessageId: typeof body.replyToMessageId === 'string' ? body.replyToMessageId : undefined,
      quote: typeof body.quote === 'string' ? body.quote : undefined,
    })
    store.addMessages([
      result.userMessage,
      ...result.agentMessages,
      ...(result.orchestratorMessage ? [result.orchestratorMessage] : []),
    ])
    sendJson(res, 200, { result, state: store.snapshot() })
    return
  }

  const pinMessageMatch = url.pathname.match(/^\/api\/messages\/([^/]+)\/pin$/)
  if (req.method === 'POST' && pinMessageMatch) {
    const body = await readJson(req)
    const conversation = store.pinMessage(String(body.conversationId), pinMessageMatch[1], body.pinned !== false)
    sendJson(res, 200, { conversation, state: store.snapshot() })
    return
  }

  const regenerateMatch = url.pathname.match(/^\/api\/messages\/([^/]+)\/regenerate$/)
  if (req.method === 'POST' && regenerateMatch) {
    const body = await readJson(req)
    const state = store.snapshot()
    const source = state.messages.find((message) => message.id === regenerateMatch[1])
    if (!source) throw new Error(`message not found: ${regenerateMatch[1]}`)
    const conversation = store.getConversation(String(body.conversationId ?? source.conversationId))
    const text = source.role === 'user'
      ? source.text
      : findPreviousUserMessage(state.messages, source)?.text ?? source.text
    const result = await orchestrator.run({
      conversation,
      messages: store.listMessages(conversation.id),
      text: `重新生成：${text}`,
    })
    store.addMessages([
      result.userMessage,
      ...result.agentMessages,
      ...(result.orchestratorMessage ? [result.orchestratorMessage] : []),
    ])
    sendJson(res, 200, { result, state: store.snapshot() })
    return
  }

  if (req.method === 'POST' && url.pathname === '/api/deploy') {
    const body = await readJson(req)
    const conversation = store.getConversation(String(body.conversationId))
    const deployConversation: AgentHubConversation = {
      ...conversation,
      mode: 'group',
      agentIds: [...new Set([...conversation.agentIds, 'opencode'])],
    }
    const result = await orchestrator.run({
      conversation: deployConversation,
      messages: store.listMessages(conversation.id),
      text: '@OpenCode 部署当前聊天产物，返回预览 URL、部署状态和源码打包下载。',
    })
    store.addMessages([
      result.userMessage,
      ...result.agentMessages,
      ...(result.orchestratorMessage ? [result.orchestratorMessage] : []),
    ])
    sendJson(res, 200, { result, state: store.snapshot() })
    return
  }

  if (req.method === 'POST' && url.pathname === '/api/apply-diff') {
    const body = await readJson(req)
    const conversation = store.getConversation(String(body.conversationId))
    const diffContent = normalizeLongText(body.content, '')
    if (!diffContent.trim()) throw new Error('Diff content is required')
    const title = normalizeShortText(body.title, 'agenthub.diff')
    const savedPath = saveAppliedDiff(title, diffContent)
    const statusArtifact: AgentHubArtifact = {
      id: createAgentHubId('artifact-applied-diff'),
      type: 'status',
      title: 'Diff 应用记录',
      summary: `已将 ${title} 写入本地安全应用记录：${relative(rootDir, savedPath).replace(/\\/g, '/')}`,
      status: 'success',
      actions: ['preview'],
      metadata: {
        artifactId: typeof body.artifactId === 'string' ? body.artifactId : undefined,
        savedPath,
      },
    }
    const message: AgentHubMessage = {
      id: createAgentHubId('msg'),
      conversationId: conversation.id,
      role: 'system',
      senderId: 'agenthub-apply-diff',
      senderName: 'AgentHub',
      text: `已一键应用 Diff 到本地安全记录：${relative(rootDir, savedPath).replace(/\\/g, '/')}`,
      createdAt: nowIso(),
      mentions: [],
      artifacts: [statusArtifact],
      status: 'done',
    }
    store.addMessage(message)
    sendJson(res, 200, { savedPath, message, state: store.snapshot() })
    return
  }

  sendJson(res, 404, { error: 'not found' })
}

function normalizeAgentIds(value: unknown): string[] {
  const available = new Set(adapters.map((adapter) => adapter.contact.id))
  const input = Array.isArray(value) ? value : []
  const selected = input.filter((entry): entry is string => typeof entry === 'string' && available.has(entry))
  return selected.length > 0 ? selected : adapters.slice(0, 3).map((adapter) => adapter.contact.id)
}

function resolveMobileProfile(accountInput: string): Record<string, unknown> {
  const account = accountInput.trim()
  const authorization = readJsonFile(resolve(rootDir, '.pepapico/authorization.json'))
  const workspace = readJsonFile(resolve(rootDir, '.pepapico/workspace.json'))
  const bindings = Array.isArray((authorization as { bindings?: unknown })?.bindings)
    ? (authorization as { bindings: Array<Record<string, unknown>> }).bindings
    : []
  const normalized = account.toLowerCase()
  const binding = bindings.find((entry) => {
    return [entry.userId, entry.email, entry.accountLabel]
      .filter((value): value is string => typeof value === 'string')
      .some((value) => value.toLowerCase() === normalized)
  })
  const displayName = stringValue(binding?.accountLabel)
    || stringValue(binding?.email)
    || account
    || 'AgentHub Mobile User'
  const email = stringValue(binding?.email) || (account.includes('@') ? account : undefined)
  const accountId = stringValue(binding?.userId) || account || 'mobile-demo'
  const projectName = stringValue((workspace as { projectName?: unknown })?.projectName) || 'Byte_cp'
  const projectPath = stringValue((workspace as { projectPath?: unknown })?.projectPath)
  const allowedInterventions = Array.isArray(binding?.allowedInterventions)
    ? binding.allowedInterventions.filter((value): value is string => typeof value === 'string')
    : ['view', 'approve', 'user-authorize']
  return {
    accountId,
    email,
    displayName,
    projectName,
    projectPath,
    permissionNodeId: stringValue(binding?.permissionNodeId) || 'root',
    allowedInterventions,
    desktopSynced: Boolean(binding),
    themeColor: colorFromSeed(accountId || displayName),
    syncedAt: nowIso(),
  }
}

function toMobileConversations(state: AgentHubState): Array<Record<string, unknown>> {
  return [...state.conversations]
    .filter((conversation) => !conversation.archived)
    .sort((left, right) => {
      if (left.pinned !== right.pinned) return left.pinned ? -1 : 1
      return right.updatedAt.localeCompare(left.updatedAt)
    })
    .map((conversation) => {
      const messages = state.messages
        .filter((message) => message.conversationId === conversation.id)
        .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      const lastMessage = messages.at(-1)
      const contacts = state.contacts.filter((contact) => conversation.agentIds.includes(contact.id))
      const pendingApprovals = messages
        .flatMap((message) => message.artifacts)
        .filter((artifact) => (artifact.actions || []).includes('apply-diff') || (artifact.actions || []).includes('deploy') || artifact.type === 'deployment')
        .length
      return {
        id: conversation.id,
        title: conversation.title,
        mode: conversation.mode,
        pinned: conversation.pinned,
        updatedAt: conversation.updatedAt,
        agentNames: contacts.map((contact) => contact.name),
        agentAvatars: contacts.map((contact) => contact.avatar),
        lastMessage: lastMessage?.text ?? '还没有消息，点开开始和 Agent 协作。',
        lastSenderName: lastMessage?.senderName,
        pendingApprovals,
      }
    })
}

function readJsonFile(path: string): unknown {
  if (!existsSync(path)) return null
  try {
    return JSON.parse(readFileSync(path, 'utf-8')) as unknown
  } catch {
    return null
  }
}

function stringValue(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function colorFromSeed(seed: string): string {
  const palette = ['#07c160', '#2f80ed', '#7b61ff', '#f2994a', '#eb5757', '#00a6a6', '#8f6a2f']
  let hash = 0
  for (const char of seed) hash = ((hash << 5) - hash + char.charCodeAt(0)) | 0
  return palette[Math.abs(hash) % palette.length]
}

function normalizeShortText(value: unknown, fallback: string): string {
  const normalized = typeof value === 'string' ? value.trim() : ''
  return normalized ? normalized.slice(0, 80) : fallback
}

function normalizeLongText(value: unknown, fallback: string): string {
  const normalized = typeof value === 'string' ? value.trim() : ''
  return normalized ? normalized.slice(0, 2000) : fallback
}

function normalizeStringList(value: unknown, fallback: string[]): string[] {
  const items = Array.isArray(value) ? value : typeof value === 'string' ? value.split(/[,，\s]+/) : []
  const normalized = items
    .filter((entry): entry is string => typeof entry === 'string')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => entry.slice(0, 40))
  return normalized.length > 0 ? [...new Set(normalized)] : fallback
}

function saveAppliedDiff(title: string, content: string): string {
  const dir = resolve(rootDir, '.agenthub/applied-diffs')
  mkdirSync(dir, { recursive: true })
  const safeTitle = basename(title)
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    || 'agenthub.diff'
  const fileName = `${new Date().toISOString().replace(/[:.]/g, '-')}-${safeTitle.endsWith('.diff') ? safeTitle : `${safeTitle}.diff`}`
  const filePath = resolve(dir, fileName)
  if (!filePath.startsWith(dir)) throw new Error('Unsafe diff path')
  writeFileSync(filePath, `${content.trimEnd()}\n`, 'utf-8')
  return filePath
}

function findPreviousUserMessage(messages: AgentHubMessage[], source: AgentHubMessage): AgentHubMessage | undefined {
  const conversationMessages = messages
    .filter((message) => message.conversationId === source.conversationId)
    .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
  const index = conversationMessages.findIndex((message) => message.id === source.id)
  for (let i = index - 1; i >= 0; i -= 1) {
    if (conversationMessages[i].role === 'user') return conversationMessages[i]
  }
  return undefined
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  for await (const chunk of req) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  if (chunks.length === 0) return {}
  return JSON.parse(Buffer.concat(chunks).toString('utf-8')) as Record<string, unknown>
}

function serveStatic(res: ServerResponse, pathname: string): void {
  const relativePath = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '')
  const filePath = resolve(staticDir, relativePath)
  if (!filePath.startsWith(staticDir) || !existsSync(filePath)) {
    sendJson(res, 404, { error: 'not found' })
    return
  }
  const type = contentType(filePath)
  res.writeHead(200, { 'Content-Type': type })
  createReadStream(filePath).pipe(res)
}

function sendJson(res: ServerResponse, status: number, value: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(value, null, 2))
}

function sendZip(res: ServerResponse, value: Buffer, fileName: string): void {
  res.writeHead(200, {
    'Content-Type': 'application/zip',
    'Content-Disposition': `attachment; filename="${fileName}"`,
    'Content-Length': String(value.length),
  })
  res.end(value)
}

function sendTextDownload(res: ServerResponse, fileName: string, value: string): void {
  const body = Buffer.from(value, 'utf-8')
  res.writeHead(200, {
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Disposition': `attachment; filename="${fileName}"`,
    'Content-Length': String(body.length),
  })
  res.end(body)
}

function servePreview(res: ServerResponse): void {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' })
  res.end(createPreviewHtml())
}

function createPreviewHtml(): string {
  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>AgentHub Preview</title>
    <style>
      body { margin: 0; font-family: "Segoe UI", Arial, sans-serif; color: #182230; background: #f5f7fb; }
      main { max-width: 920px; margin: 0 auto; padding: 42px 22px; }
      .bar { display: flex; gap: 10px; flex-wrap: wrap; margin: 18px 0; }
      .pill { border: 1px solid #d7dce5; border-radius: 999px; padding: 7px 11px; background: #fff; }
      .panel { border: 1px solid #d7dce5; border-radius: 8px; background: #fff; padding: 18px; }
      h1 { margin: 0 0 8px; font-size: 34px; }
      p { line-height: 1.6; }
      a { color: #1f7a6d; font-weight: 700; }
    </style>
  </head>
  <body>
    <main>
      <h1>AgentHub Deploy Preview</h1>
      <p>这是由 OpenCode adapter 生成的本地预览 URL，用于演示聊天内一键部署、预览链接和源码包下载闭环。</p>
      <div class="bar">
        <span class="pill">IM workspace</span>
        <span class="pill">Multi-Agent Orchestrator</span>
        <span class="pill">Artifact preview</span>
        <span class="pill">Source package</span>
        <span class="pill">Static site zip</span>
        <span class="pill">Container recipe</span>
      </div>
      <section class="panel">
        <strong>部署状态：success</strong>
        <p>当前 Demo 运行在本地 Web server，源码包可从 <a href="/api/source-package.zip">agenthub-source.zip</a> 下载。</p>
        <p>静态站点包可从 <a href="/api/static-site.zip">agenthub-static-site.zip</a> 下载；容器化部署说明可从 <a href="/api/container-recipe.Dockerfile">agenthub-container.Dockerfile</a> 下载。</p>
      </section>
    </main>
  </body>
</html>`
}

function createSourcePackageZip(): Buffer {
  const files = collectSourcePackageFiles()
  return createZip(files)
}

function createStaticSiteZip(): Buffer {
  return createZip([
    {
      name: 'index.html',
      data: Buffer.from(createPreviewHtml(), 'utf-8'),
    },
    {
      name: 'README.md',
      data: Buffer.from([
        '# AgentHub Static Site Preview',
        '',
        'This package is generated by the AgentHub OpenCode deployment flow.',
        'Open `index.html` directly or serve it from any static hosting provider.',
        '',
        'Related runtime endpoints:',
        '',
        '- `/agenthub-preview`',
        '- `/api/source-package.zip`',
        '- `/api/container-recipe.Dockerfile`',
        '',
      ].join('\n'), 'utf-8'),
    },
  ])
}

function createContainerRecipe(): string {
  return [
    'FROM nginx:1.27-alpine',
    'WORKDIR /usr/share/nginx/html',
    'COPY index.html ./index.html',
    'EXPOSE 80',
    'CMD ["nginx", "-g", "daemon off;"]',
    '',
    '# Build:',
    '#   docker build -t agenthub-preview -f agenthub-container.Dockerfile .',
    '# Run:',
    '#   docker run --rm -p 8080:80 agenthub-preview',
    '',
  ].join('\n')
}

function collectSourcePackageFiles(): Array<{ name: string; data: Buffer }> {
  const entries: Array<{ name: string; data: Buffer }> = []
  const addFile = (filePath: string) => {
    if (!existsSync(filePath) || !statSync(filePath).isFile()) return
    entries.push({
      name: relative(rootDir, filePath).replace(/\\/g, '/'),
      data: readFileSync(filePath),
    })
  }
  const addDir = (dirPath: string) => {
    if (!existsSync(dirPath)) return
    for (const entry of readdirSync(dirPath, { withFileTypes: true })) {
      const childPath = resolve(dirPath, entry.name)
      if (entry.isDirectory() && ['.gradle', 'build', 'signing'].includes(entry.name)) continue
      if (entry.isDirectory()) addDir(childPath)
      else if (entry.isFile()) addFile(childPath)
    }
  }

  addFile(resolve(rootDir, 'package.json'))
  addFile(resolve(rootDir, 'README.md'))
  addFile(resolve(rootDir, '.github/workflows/agenthub-verify.yml'))
  addFile(resolve(rootDir, 'src/agenthub-web.ts'))
  addFile(resolve(rootDir, 'src/agenthub-demo.ts'))
  addFile(resolve(rootDir, 'src/pepa-ui.ts'))
  addFile(resolve(rootDir, 'src/test-agenthub.ts'))
  addFile(resolve(rootDir, 'src/test-agenthub-web.ts'))
  addFile(resolve(rootDir, 'src/test-agenthub-desktop.ts'))
  addFile(resolve(rootDir, 'src/test-agenthub-mobile.ts'))
  addFile(resolve(rootDir, 'src/test-agenthub-docs.ts'))
  addFile(resolve(rootDir, 'src/test-agenthub-release.ts'))
  addFile(resolve(rootDir, 'scripts/build-electron.mjs'))
  addFile(resolve(rootDir, 'scripts/build-agenthub-android-apk.ps1'))
  addFile(resolve(rootDir, 'scripts/prepare-agenthub-release.mjs'))
  addDir(resolve(rootDir, 'src/agenthub'))
  addDir(resolve(rootDir, 'src/pepa/desktop'))
  addDir(resolve(rootDir, 'mobile/android-agenthub'))
  const docsDir = resolve(rootDir, 'docs')
  if (existsSync(docsDir)) {
    for (const entry of readdirSync(docsDir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.startsWith('agenthub-') && entry.name.endsWith('.md')) {
        addFile(resolve(docsDir, entry.name))
      }
    }
  }
  return entries
}

function createZip(files: Array<{ name: string; data: Buffer }>): Buffer {
  const localParts: Buffer[] = []
  const centralParts: Buffer[] = []
  let offset = 0
  for (const file of files) {
    const name = Buffer.from(file.name, 'utf-8')
    const crc = crc32(file.data)
    const localHeader = Buffer.alloc(30)
    localHeader.writeUInt32LE(0x04034b50, 0)
    localHeader.writeUInt16LE(20, 4)
    localHeader.writeUInt16LE(0x0800, 6)
    localHeader.writeUInt16LE(0, 8)
    localHeader.writeUInt16LE(0, 10)
    localHeader.writeUInt16LE(0, 12)
    localHeader.writeUInt32LE(crc, 14)
    localHeader.writeUInt32LE(file.data.length, 18)
    localHeader.writeUInt32LE(file.data.length, 22)
    localHeader.writeUInt16LE(name.length, 26)
    localHeader.writeUInt16LE(0, 28)
    localParts.push(localHeader, name, file.data)

    const centralHeader = Buffer.alloc(46)
    centralHeader.writeUInt32LE(0x02014b50, 0)
    centralHeader.writeUInt16LE(20, 4)
    centralHeader.writeUInt16LE(20, 6)
    centralHeader.writeUInt16LE(0x0800, 8)
    centralHeader.writeUInt16LE(0, 10)
    centralHeader.writeUInt16LE(0, 12)
    centralHeader.writeUInt16LE(0, 14)
    centralHeader.writeUInt32LE(crc, 16)
    centralHeader.writeUInt32LE(file.data.length, 20)
    centralHeader.writeUInt32LE(file.data.length, 24)
    centralHeader.writeUInt16LE(name.length, 28)
    centralHeader.writeUInt16LE(0, 30)
    centralHeader.writeUInt16LE(0, 32)
    centralHeader.writeUInt16LE(0, 34)
    centralHeader.writeUInt16LE(0, 36)
    centralHeader.writeUInt32LE(0, 38)
    centralHeader.writeUInt32LE(offset, 42)
    centralParts.push(centralHeader, name)

    offset += localHeader.length + name.length + file.data.length
  }

  const centralOffset = offset
  const centralSize = centralParts.reduce((sum, part) => sum + part.length, 0)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(0, 4)
  end.writeUInt16LE(0, 6)
  end.writeUInt16LE(files.length, 8)
  end.writeUInt16LE(files.length, 10)
  end.writeUInt32LE(centralSize, 12)
  end.writeUInt32LE(centralOffset, 16)
  end.writeUInt16LE(0, 20)
  return Buffer.concat([...localParts, ...centralParts, end])
}

const CRC32_TABLE = createCrc32Table()

function crc32(data: Buffer): number {
  let crc = 0xffffffff
  for (const byte of data) crc = (crc >>> 8) ^ CRC32_TABLE[(crc ^ byte) & 0xff]
  return (crc ^ 0xffffffff) >>> 0
}

function createCrc32Table(): number[] {
  const table: number[] = []
  for (let i = 0; i < 256; i += 1) {
    let value = i
    for (let bit = 0; bit < 8; bit += 1) {
      value = (value & 1) ? (0xedb88320 ^ (value >>> 1)) : (value >>> 1)
    }
    table.push(value >>> 0)
  }
  return table
}

function contentType(filePath: string): string {
  switch (extname(filePath)) {
    case '.html': return 'text/html; charset=utf-8'
    case '.css': return 'text/css; charset=utf-8'
    case '.js': return 'text/javascript; charset=utf-8'
    case '.svg': return 'image/svg+xml'
    default: return 'application/octet-stream'
  }
}
