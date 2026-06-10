#!/usr/bin/env node

import { strict as assert } from 'node:assert'
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'

interface StateResponse {
  contacts: Array<{ id: string; name: string; platform: string }>
  conversations: Array<{ id: string; title: string; mode: string }>
  messages: Array<{ conversationId: string; role: string; artifacts: Array<{ id?: string; type: string; title: string; content?: string }> }>
}

interface MobileHomeResponse {
  profile: {
    accountId: string
    displayName: string
    projectName: string
    desktopSynced: boolean
  }
  conversations: Array<{
    id: string
    title: string
    lastMessage: string
    agentNames: string[]
    pendingApprovals: number
  }>
  contacts: Array<{ id: string; name: string }>
  syncedAt: string
}

interface MobilePingResponse {
  ok: boolean
  service: string
  name: string
  syncedAt: string
}

const port = 4399 + Math.floor(Math.random() * 100)
const baseUrl = `http://127.0.0.1:${port}`
const statePath = resolve(`.agenthub/test-web-state-${port}.json`)
let child: ChildProcess | null = null

async function main(): Promise<void> {
  rmSync(statePath, { force: true })
  child = spawn(process.execPath, ['--experimental-strip-types', 'src/agenthub-web.ts', String(port)], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      AGENTHUB_PORT: String(port),
      AGENTHUB_STATE_PATH: statePath,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })

  let stderr = ''
  child.stderr?.on('data', (chunk) => { stderr += chunk.toString() })

  await waitForServer()

  const html = await text('/')
  assert.ok(html.includes('agentPicker'), 'web page should expose Agent picker')
  assert.ok(html.includes('parallelWindows'), 'web page should expose parallel session windows')
  assert.ok(html.includes('customAgentName'), 'web page should expose custom Agent creation')
  assert.ok(html.includes('approvalQueue'), 'web page should expose a mobile approval queue')

  const css = await text('/styles.css')
  assert.ok(css.includes('.artifact-editor'), 'CSS should include artifact editor layout')
  assert.ok(css.includes('.artifact-history'), 'CSS should include artifact version history')
  assert.ok(css.includes('.artifact-image'), 'CSS should include image artifact preview')
  assert.ok(css.includes('.document-preview'), 'CSS should include document artifact preview')
  assert.ok(css.includes('.ppt-preview'), 'CSS should include PPT artifact preview')
  assert.ok(css.includes('.parallel-windows'), 'CSS should include parallel window layout')
  assert.ok(css.includes('.mobile-approval-dock'), 'CSS should include mobile approval layout')
  assert.ok(css.includes('.approval-actions'), 'CSS should include approval action layout')
  assert.ok(css.includes('@media (max-width: 760px)'), 'CSS should include mobile breakpoint')

  const app = await text('/app.js')
  assert.ok(app.includes("actionButton('回复'"), 'web app should expose a reply action')
  assert.ok(app.includes('replyToMessageId'), 'web app should submit reply target ids')
  assert.ok(app.includes('URLSearchParams'), 'web app should accept a conversation id selected by the native mobile shell')
  assert.ok(app.includes('saveArtifactVersion'), 'web app should save local artifact versions')
  assert.ok(app.includes('renderArtifactHistory'), 'web app should render artifact version history')
  assert.ok(app.includes('collectApprovalItems'), 'web app should derive mobile approval items')
  assert.ok(app.includes('approveApprovalItem'), 'web app should approve mobile queue items')
  assert.ok(app.includes('/api/apply-diff'), 'web app should call the apply-diff API')

  const preview = await text('/agenthub-preview')
  assert.ok(preview.includes('AgentHub Deploy Preview'), 'preview route should render a deploy preview page')

  const initial = await json<StateResponse>('/api/state')
  assert.ok(initial.contacts.length >= 3, 'seed state should include built-in Agent contacts')

  const mobilePing = await json<MobilePingResponse>('/api/mobile/ping')
  assert.equal(mobilePing.service, 'agenthub', 'mobile ping should identify the LAN AgentHub sync service')
  assert.ok(mobilePing.syncedAt, 'mobile ping should include a timestamp')

  const mobileLogin = await json<MobileHomeResponse>('/api/mobile/login', {
    account: 'mobile-smoke@example.com',
  })
  assert.equal(mobileLogin.profile.accountId, 'mobile-smoke@example.com', 'mobile login should return a synced profile for the entered account')
  assert.ok(mobileLogin.profile.projectName, 'mobile login should include desktop/workspace project information')
  assert.ok(mobileLogin.contacts.length >= 3, 'mobile login should include Agent contacts')
  assert.ok(mobileLogin.conversations.length >= 1, 'mobile login should include WeChat-style conversation summaries')
  assert.ok(mobileLogin.conversations[0].lastMessage, 'mobile conversation summaries should include the latest message preview')

  const mobileHome = await json<MobileHomeResponse>('/api/mobile/home?account=mobile-smoke%40example.com')
  assert.equal(mobileHome.profile.accountId, 'mobile-smoke@example.com', 'mobile home sync should resolve the requested account')
  assert.ok(mobileHome.syncedAt, 'mobile home sync should return a sync timestamp')

  const custom = await json<{ contact: { id: string; name: string }; state: StateResponse }>('/api/agents', {
    name: 'Verifier Agent',
    systemPrompt: 'Verify AgentHub web smoke criteria.',
    toolset: ['read_project', 'run_tests'],
    capabilityTags: ['qa', 'web-smoke'],
  })
  assert.equal(custom.contact.name, 'Verifier Agent', 'custom Agent should be created through Web API')

  const agentIds = custom.state.contacts.map((contact) => contact.id)
  const conversation = await json<{ conversation: { id: string; title: string }; state: StateResponse }>('/api/conversations', {
    title: 'Web smoke group',
    mode: 'group',
    agentIds,
  })

  const result = await json<{ state: StateResponse; result: { agentMessages: unknown[] } }>('/api/messages', {
    conversationId: conversation.conversation.id,
    text: '@Claude Code @Codex @OpenCode Build a chat workspace with preview, diff, deployment, and source package artifacts.',
  })
  assert.equal(result.result.agentMessages.length, 3, 'web message API should trigger three mentioned Agents')

  const diffArtifact = result.state.messages
    .flatMap((message) => message.artifacts)
    .find((artifact) => artifact.type === 'diff')
  assert.ok(diffArtifact?.content, 'web message API should return a diff artifact with content')
  const applied = await json<{ savedPath: string; state: StateResponse }>('/api/apply-diff', {
    conversationId: conversation.conversation.id,
    artifactId: diffArtifact.id,
    title: diffArtifact.title,
    content: diffArtifact.content,
  })
  assert.ok(applied.savedPath.endsWith('.diff'), 'apply-diff API should save a diff file')
  assert.ok(existsSync(applied.savedPath), 'apply-diff API should write the saved diff file')
  const appliedArtifactTitles = new Set(applied.state.messages
    .filter((message) => message.conversationId === conversation.conversation.id)
    .flatMap((message) => message.artifacts.map((artifact) => artifact.title)))
  assert.ok(appliedArtifactTitles.has('Diff 应用记录'), 'apply-diff API should append an apply status artifact')
  rmSync(applied.savedPath, { force: true })

  await json('/api/deploy', { conversationId: conversation.conversation.id })
  const finalState = await json<StateResponse>('/api/state')
  const messages = finalState.messages.filter((message) => message.conversationId === conversation.conversation.id)
  const artifactTypes = new Set(messages.flatMap((message) => message.artifacts.map((artifact) => artifact.type)))
  for (const expected of ['code', 'web-preview', 'image', 'diff', 'status', 'document', 'deployment', 'file', 'ppt']) {
    assert.ok(artifactTypes.has(expected), `web smoke missing artifact type: ${expected}`)
  }
  const artifactTitles = new Set(messages.flatMap((message) => message.artifacts.map((artifact) => artifact.title)))
  assert.ok(artifactTitles.has('agenthub-static-site.zip'), 'web smoke should include static site package artifact')
  assert.ok(artifactTitles.has('agenthub-container.Dockerfile'), 'web smoke should include container recipe artifact')

  const staticZip = await binary('/api/static-site.zip')
  assert.equal(staticZip[0], 0x50, 'static site package should be a ZIP file')
  assert.equal(staticZip[1], 0x4b, 'static site package should be a ZIP file')
  const staticText = new TextDecoder().decode(staticZip)
  assert.ok(staticText.includes('index.html'), 'static site package should include index.html')
  assert.ok(staticText.includes('AgentHub Static Site Preview'), 'static site package should include README text')

  const dockerfile = await text('/api/container-recipe.Dockerfile')
  assert.ok(dockerfile.includes('FROM nginx'), 'container recipe should use an nginx base image')
  assert.ok(dockerfile.includes('docker build -t agenthub-preview'), 'container recipe should include build instructions')

  const packageZip = await binary('/api/source-package.zip')
  assert.equal(packageZip[0], 0x50, 'source package should be a ZIP file')
  assert.equal(packageZip[1], 0x4b, 'source package should be a ZIP file')
  const packageText = new TextDecoder().decode(packageZip)
  assert.ok(packageText.includes('README.md'), 'source package should include the GitHub README')
  assert.ok(packageText.includes('.github/workflows/agenthub-verify.yml'), 'source package should include GitHub Actions verification workflow')
  assert.ok(packageText.includes('src/agenthub-web.ts'), 'source package should include the Web server')
  assert.ok(packageText.includes('src/pepa-ui.ts'), 'source package should include the desktop launcher')
  assert.ok(packageText.includes('src/pepa/desktop/index.html'), 'source package should include the desktop shell')
  assert.ok(packageText.includes('src/test-agenthub-desktop.ts'), 'source package should include the desktop AgentHub test')
  assert.ok(packageText.includes('src/test-agenthub-mobile.ts'), 'source package should include the mobile AgentHub test')
  assert.ok(packageText.includes('src/test-agenthub-docs.ts'), 'source package should include the docs test')
  assert.ok(packageText.includes('src/test-agenthub-release.ts'), 'source package should include the release checklist test')
  assert.ok(packageText.includes('mobile/android-agenthub/app/src/main/AndroidManifest.xml'), 'source package should include the Android mobile app')
  assert.ok(packageText.includes('scripts/build-agenthub-android-apk.ps1'), 'source package should include the Android APK build script')
  assert.ok(packageText.includes('docs/agenthub-technical-design.md'), 'source package should include deliverable docs')
  assert.ok(packageText.includes('docs/agenthub-ai-collaboration-spec.md'), 'source package should include the AI collaboration spec')
  assert.ok(packageText.includes('docs/agenthub-submission-overview.md'), 'source package should include the submission overview')

  assert.equal(stderr.trim(), '', `server should not write stderr: ${stderr}`)
  console.log('AgentHub web smoke checks passed')
}

async function waitForServer(): Promise<void> {
  const started = Date.now()
  while (Date.now() - started < 10_000) {
    try {
      await json('/api/state')
      return
    } catch {
      await new Promise((resolveWait) => setTimeout(resolveWait, 200))
    }
  }
  throw new Error('AgentHub web server did not become ready')
}

async function text(pathname: string): Promise<string> {
  const response = await fetch(`${baseUrl}${pathname}`)
  if (!response.ok) throw new Error(`${pathname} failed: ${response.status} ${await response.text()}`)
  return response.text()
}

async function binary(pathname: string): Promise<Uint8Array> {
  const response = await fetch(`${baseUrl}${pathname}`)
  if (!response.ok) throw new Error(`${pathname} failed: ${response.status} ${await response.text()}`)
  return new Uint8Array(await response.arrayBuffer())
}

async function json<T = unknown>(pathname: string, body?: unknown): Promise<T> {
  const response = await fetch(`${baseUrl}${pathname}`, body === undefined
    ? undefined
    : {
      method: 'POST',
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
      body: JSON.stringify(body),
    })
  if (!response.ok) throw new Error(`${pathname} failed: ${response.status} ${await response.text()}`)
  return response.json() as Promise<T>
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
}).finally(() => {
  if (child) child.kill()
  rmSync(statePath, { force: true })
})
