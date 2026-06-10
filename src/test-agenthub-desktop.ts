#!/usr/bin/env node

import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

function main(): void {
  const main = read('src/pepa-ui.ts')
  assert.ok(main.includes("ipcMain.handle('pepa:agenthub'"), 'desktop main process should expose AgentHub IPC')
  assert.ok(main.includes('startAgentHubWebServer'), 'desktop launcher should start the AgentHub Web server in-process')
  assert.ok(main.includes("host: '0.0.0.0'"), 'desktop launcher should expose AgentHub to same-Wi-Fi mobile clients')
  assert.ok(main.includes('resolveDesktopProjectPath'), 'desktop launcher should resolve a safe packaged default workspace')
  assert.ok(main.includes("app.getPath('userData'), 'workspace'"), 'packaged desktop launcher should not use the installation directory as the default project')
  assert.ok(main.includes('projectPathExplicit'), 'desktop launcher should still honor an explicitly selected project path')
  assert.ok(main.includes('initializeRuntimeSafely'), 'desktop launcher should not exit before creating a window when runtime setup fails')
  assert.ok(main.includes('getUiStateOrUnavailable'), 'desktop launcher should return a renderable fallback state when runtime setup fails')
  assert.ok(main.includes('runtimeError'), 'desktop launcher should surface runtime startup errors to the renderer')
  assert.ok(main.includes('process.argv.slice(1)'), 'packaged desktop launcher should preserve direct exe arguments')
  assert.ok(main.includes('AGENTHUB_DESKTOP_PORT'), 'desktop launcher should support a dedicated AgentHub desktop port')
  assert.ok(main.includes("join(__dirname, 'agenthub', 'web')"), 'desktop launcher should load packaged AgentHub web assets')
  assert.ok(main.includes("app.getPath('userData')"), 'desktop launcher should keep AgentHub desktop state in app user data')
  assert.ok(main.includes('openAgentHubDesktopWindow'), 'desktop launcher should open AgentHub in a desktop window')
  assert.ok(main.includes('AgentHub sync server ready'), 'desktop launcher should start the AgentHub sync server automatically for same-Wi-Fi mobile clients')
  assert.ok(main.includes("ipcMain.handle('pepa:mobile-sync'"), 'desktop launcher should expose a mobile sync address IPC')
  assert.ok(main.includes("ipcMain.handle('pepa:mobile-sync-code'"), 'desktop launcher should expose an offline mobile sync code IPC')
  assert.ok(main.includes('AGENTHUB_SYNC_V1:'), 'desktop launcher should generate offline mobile sync codes')
  assert.ok(main.includes('getAgentHubLanAddresses'), 'desktop launcher should discover LAN addresses for mobile sync')
  assert.ok(main.includes('clipboard.writeText(recommendedUrl)'), 'desktop launcher should copy the recommended mobile sync URL')
  assert.ok(main.includes('Notification.isSupported()'), 'desktop launcher should surface a system notification when AgentHub opens')
  assert.ok(main.includes('waitForAgentHubServer'), 'desktop launcher should wait for AgentHub readiness before opening')

  const buildScript = read('scripts/build-electron.mjs')
  assert.ok(buildScript.includes("src/agenthub/web"), 'desktop build should copy AgentHub web assets')
  assert.ok(buildScript.includes("agenthub/web"), 'desktop build should package AgentHub web assets')

  const preload = read('src/pepa/desktop/preload.cjs')
  assert.ok(preload.includes('agentHub:'), 'preload should expose the AgentHub desktop bridge')
  assert.ok(preload.includes("ipcRenderer.invoke('pepa:agenthub'"), 'preload should invoke the AgentHub IPC channel')
  assert.ok(preload.includes("ipcRenderer.invoke('pepa:mobile-sync'"), 'preload should expose the mobile sync address IPC channel')
  assert.ok(preload.includes("ipcRenderer.invoke('pepa:mobile-sync-code'"), 'preload should expose the offline mobile sync code IPC channel')

  const html = read('src/pepa/desktop/index.html')
  assert.ok(html.includes('id="openAgentHub"'), 'desktop shell should render an AgentHub entry point')
  assert.ok(html.includes('id="showMobileSync"'), 'desktop shell should render a mobile sync address button')
  assert.ok(html.includes('AgentHub'), 'desktop shell should label the AgentHub entry point')

  const app = read('src/pepa/desktop/app.js')
  assert.ok(app.includes('openAgentHub: document.getElementById'), 'desktop renderer should capture the AgentHub button')
  assert.ok(app.includes('showMobileSync: document.getElementById'), 'desktop renderer should capture the mobile sync address button')
  assert.ok(app.includes('showMobileSyncAddress'), 'desktop renderer should show and copy mobile sync addresses')
  assert.ok(app.includes('showMobileSyncAddressModal'), 'desktop renderer should use an in-app mobile sync address modal')
  assert.ok(app.includes('mobileSyncAddressModal'), 'desktop renderer should render the mobile sync address modal without browser prompt')
  assert.ok(app.includes('desktop.mobileSync()'), 'desktop renderer should call the mobile sync bridge')
  assert.ok(app.includes('copyMobileSyncCode'), 'desktop renderer should let users copy an offline mobile sync code')
  assert.ok(!app.includes('手机端手动输入这个地址：'), 'desktop renderer should not use window.prompt for mobile sync addresses')
  assert.ok(app.includes('openAgentHubWorkspace'), 'desktop renderer should implement an AgentHub open action')
  assert.ok(app.includes("desktop.agentHub({ action: 'open' })"), 'desktop renderer should call the AgentHub bridge')
  assert.ok(app.includes('setup needed'), 'desktop renderer should show a setup-needed state when runtime startup fails')
  assert.ok(app.includes('Runtime startup failed'), 'desktop renderer should explain runtime startup failures')

  const css = read('src/pepa/desktop/app.css')
  assert.ok(css.includes('.menu-button.agenthub-button'), 'desktop CSS should style the AgentHub entry point')
  assert.ok(css.includes('.mobile-sync-panel'), 'desktop CSS should style the in-app mobile sync address modal')

  const packageJson = read('package.json')
  assert.ok(packageJson.includes('test:agenthub:desktop'), 'package scripts should include desktop AgentHub verification')
  assert.ok(packageJson.includes('npm run test:agenthub:desktop'), 'agenthub:verify should include desktop AgentHub verification')

  console.log('AgentHub desktop checks passed')
}

function read(path: string): string {
  return readFileSync(resolve(path), 'utf-8')
}

main()
