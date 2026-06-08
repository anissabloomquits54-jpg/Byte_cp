#!/usr/bin/env node

import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const rootDir = resolve(fileURLToPath(new URL('..', import.meta.url)))
const outDir = resolve(rootDir, '.agenthub')
const baseRef = process.env.AGENTHUB_RELEASE_BASE ?? '8d0382b'
const packageUrl = process.env.AGENTHUB_PACKAGE_URL
const patchPath = resolve(outDir, 'agenthub-commits-latest.patch')
const bundlePath = resolve(outDir, 'agenthub-main-latest.bundle')
const sourceZipPath = resolve(outDir, 'agenthub-source-package-latest.zip')

async function main() {
  mkdirSync(outDir, { recursive: true })
  ensureGitRef(baseRef)
  ensureGitRef('HEAD')
  writePatch()
  writeBundle()
  await writeSourceZip()
  console.log('AgentHub release package prepared')
  console.log(`Patch: ${patchPath}`)
  console.log(`Bundle: ${bundlePath}`)
  console.log(`Source zip: ${sourceZipPath}`)
}

function ensureGitRef(ref) {
  execFileSync('git', ['rev-parse', '--verify', ref], { cwd: rootDir, stdio: 'ignore' })
}

function writePatch() {
  const patch = execFileSync('git', ['format-patch', `${baseRef}..HEAD`, '--stdout'], { cwd: rootDir })
  writeFileSync(patchPath, patch)
}

function writeBundle() {
  if (existsSync(bundlePath)) rmSync(bundlePath, { force: true })
  execFileSync('git', ['bundle', 'create', bundlePath, 'HEAD', 'main'], { cwd: rootDir, stdio: 'inherit' })
  execFileSync('git', ['bundle', 'verify', bundlePath], { cwd: rootDir, stdio: 'inherit' })
}

async function writeSourceZip() {
  if (packageUrl && await download(packageUrl)) return

  for (const port of [4397, 4398, 4399, 4400]) {
    const child = spawn(process.execPath, ['--experimental-strip-types', 'src/agenthub-web.ts', String(port)], {
      cwd: rootDir,
      env: {
        ...process.env,
        AGENTHUB_PORT: String(port),
        AGENTHUB_STATE_PATH: resolve(outDir, `release-pack-state-${port}.json`),
      },
      stdio: 'ignore',
      windowsHide: true,
    })

    try {
      await waitForServer(`http://127.0.0.1:${port}/api/state`)
      if (await download(`http://127.0.0.1:${port}/api/source-package.zip`)) return
    } finally {
      child.kill()
    }
  }

  throw new Error('Could not download AgentHub source package. Run npm run agenthub:web and retry.')
}

async function waitForServer(url) {
  const deadline = Date.now() + 10_000
  while (Date.now() < deadline) {
    if (await canFetch(url)) return
    await new Promise((resolveWait) => setTimeout(resolveWait, 250))
  }
  throw new Error(`Timed out waiting for ${url}`)
}

async function canFetch(url) {
  try {
    const response = await fetch(url)
    return response.ok
  } catch {
    return false
  }
}

async function download(url) {
  try {
    const response = await fetch(url)
    if (!response.ok) return false
    writeFileSync(sourceZipPath, Buffer.from(await response.arrayBuffer()))
    return true
  } catch {
    return false
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error))
  process.exitCode = 1
})
