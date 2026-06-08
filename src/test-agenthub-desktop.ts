#!/usr/bin/env node

import { strict as assert } from 'node:assert'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

function main(): void {
  const main = read('src/pepa-ui.ts')
  assert.ok(main.includes("ipcMain.handle('pepa:agenthub'"), 'desktop main process should expose AgentHub IPC')
  assert.ok(main.includes('src/agenthub-web.ts'), 'desktop launcher should start the AgentHub Web server')
  assert.ok(main.includes('AGENTHUB_DESKTOP_PORT'), 'desktop launcher should support a dedicated AgentHub desktop port')
  assert.ok(main.includes('openAgentHubDesktopWindow'), 'desktop launcher should open AgentHub in a desktop window')
  assert.ok(main.includes('Notification.isSupported()'), 'desktop launcher should surface a system notification when AgentHub opens')
  assert.ok(main.includes('waitForAgentHubServer'), 'desktop launcher should wait for AgentHub readiness before opening')

  const preload = read('src/pepa/desktop/preload.cjs')
  assert.ok(preload.includes('agentHub:'), 'preload should expose the AgentHub desktop bridge')
  assert.ok(preload.includes("ipcRenderer.invoke('pepa:agenthub'"), 'preload should invoke the AgentHub IPC channel')

  const html = read('src/pepa/desktop/index.html')
  assert.ok(html.includes('id="openAgentHub"'), 'desktop shell should render an AgentHub entry point')
  assert.ok(html.includes('AgentHub'), 'desktop shell should label the AgentHub entry point')

  const app = read('src/pepa/desktop/app.js')
  assert.ok(app.includes('openAgentHub: document.getElementById'), 'desktop renderer should capture the AgentHub button')
  assert.ok(app.includes('openAgentHubWorkspace'), 'desktop renderer should implement an AgentHub open action')
  assert.ok(app.includes("desktop.agentHub({ action: 'open' })"), 'desktop renderer should call the AgentHub bridge')

  const css = read('src/pepa/desktop/app.css')
  assert.ok(css.includes('.menu-button.agenthub-button'), 'desktop CSS should style the AgentHub entry point')

  const packageJson = read('package.json')
  assert.ok(packageJson.includes('test:agenthub:desktop'), 'package scripts should include desktop AgentHub verification')
  assert.ok(packageJson.includes('npm run test:agenthub:desktop'), 'agenthub:verify should include desktop AgentHub verification')

  console.log('AgentHub desktop checks passed')
}

function read(path: string): string {
  return readFileSync(resolve(path), 'utf-8')
}

main()
