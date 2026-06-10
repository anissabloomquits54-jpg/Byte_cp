#!/usr/bin/env node

import { strict as assert } from 'node:assert'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const EXPECTED_GITHUB_URL = 'https://github.com/awu826474-prog/Byte_cp'

function main(): void {
  const remote = git(['remote', 'get-url', 'origin']).trim().replace(/\.git$/, '')
  assert.equal(remote, EXPECTED_GITHUB_URL, 'origin remote should point to the public Demo GitHub repository')

  const gitignore = read('.gitignore')
  for (const ignored of ['.agenthub/', 'dist-electron/', 'release/']) {
    assert.ok(gitignore.includes(ignored), `.gitignore should exclude generated runtime/build output: ${ignored}`)
  }

  const trackedFiles = new Set(git(['ls-files']).split(/\r?\n/).filter(Boolean))
  for (const generated of ['.agenthub/demo-state.json', 'dist-electron/pepa-ui.js', 'release/']) {
    assert.ok(!trackedFiles.has(generated), `generated file should not be tracked: ${generated}`)
  }

  const checklist = read('docs/agenthub-release-checklist.md')
  for (const term of [
    EXPECTED_GITHUB_URL,
    'npm run agenthub:verify',
    'npm run desktop:build',
    'npm run mobile:android:apk',
    'npm run agenthub:release-pack',
    'git push origin main',
    'AgentHub Verify',
    '不要提交 `.pepapico/*`',
    '飞书',
    'Demo 视频',
  ]) {
    assert.ok(checklist.includes(term), `release checklist missing term: ${term}`)
  }

  const feishu = read('docs/agenthub-feishu-copy.md')
  assert.ok(feishu.includes(EXPECTED_GITHUB_URL), 'Feishu copy should include the GitHub Demo repository URL')
  assert.ok(feishu.includes('AgentHub-Mobile-release.apk'), 'Feishu copy should mention the Android APK deliverable')

  const overview = read('docs/agenthub-submission-overview.md')
  assert.ok(overview.includes(EXPECTED_GITHUB_URL), 'submission overview should include the GitHub Demo repository URL')

  assert.ok(existsSync(resolve('.github/workflows/agenthub-verify.yml')), 'GitHub Actions workflow must exist before release')

  console.log('AgentHub release checks passed')
}

function read(path: string): string {
  return readFileSync(resolve(path), 'utf-8')
}

function git(args: string[]): string {
  return execFileSync('git', args, { encoding: 'utf-8' })
}

main()
