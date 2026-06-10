#!/usr/bin/env node

import { strict as assert } from 'node:assert'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const requiredDocs = [
  'docs/agenthub-product-design.md',
  'docs/agenthub-technical-design.md',
  'docs/agenthub-requirements-coverage.md',
  'docs/agenthub-ai-collaboration-record.md',
  'docs/agenthub-ai-collaboration-spec.md',
  'docs/agenthub-demo-script.md',
  'docs/agenthub-submission-overview.md',
  'docs/agenthub-mobile-app-guide.md',
  'docs/agenthub-feishu-copy.md',
  'docs/agenthub-final-audit.md',
  'docs/agenthub-release-checklist.md',
  'docs/agenthub-github-recovery.md',
]

const docsWithTerms: Array<[string, string[]]> = [
  [
    'docs/agenthub-requirements-coverage.md',
    [
      'AgentHub-Mobile-release.apk',
      'test:agenthub:mobile',
      'mobile/android-agenthub',
      'agenthub-mobile-sync-success.jpg',
      '实时同步',
    ],
  ],
  [
    'docs/agenthub-submission-overview.md',
    [
      'npm run agenthub:verify',
      'npm run test:agenthub:desktop',
      'npm run test:agenthub:mobile',
      'npm run mobile:android:apk',
      'docs/agenthub-mobile-app-guide.md',
      'agenthub-mobile-sync-success.jpg',
    ],
  ],
  [
    'docs/agenthub-mobile-app-guide.md',
    [
      '离线同步码',
      'AGENTHUB_SYNC_V1',
      'Import Sync Code',
      '实时更新说明',
      'deliverables/AgentHub-Mobile-release.apk',
      'agenthub-mobile-sync-success.jpg',
    ],
  ],
  [
    'docs/agenthub-final-audit.md',
    ['AgentHub-Mobile-release.apk', '.github/workflows/agenthub-verify.yml'],
  ],
  [
    'docs/agenthub-github-recovery.md',
    [
      'git log -1 --oneline',
      'agenthub-main-latest.bundle',
      'agenthub-commits-latest.patch',
      'agenthub-source-package-latest.zip',
      'npm run agenthub:release-pack',
      'git bundle verify',
      'Invoke-WebRequest',
    ],
  ],
  [
    'README.md',
    [
      'AgentHub-Mobile-release.apk',
      '离线同步码',
      'docs/agenthub-mobile-app-guide.md',
      'docs/agenthub-requirements-coverage.md',
      'docs/agenthub-final-audit.md',
      'docs/agenthub-github-recovery.md',
    ],
  ],
]

function main(): void {
  for (const doc of requiredDocs) {
    assert.ok(existsSync(resolve(doc)), `missing deliverable doc: ${doc}`)
    assert.ok(read(doc).trim().length > 300, `doc is too thin: ${doc}`)
  }

  for (const [path, terms] of docsWithTerms) {
    const content = read(path)
    for (const term of terms) {
      assert.ok(content.includes(term), `${path} missing term: ${term}`)
    }
  }

  const recovery = read('docs/agenthub-github-recovery.md')
  for (const staleTerm of ['agenthub-main-1fec9d4.bundle', 'agenthub-commit-1fec9d4.patch', 'git format-patch --root']) {
    assert.ok(!recovery.includes(staleTerm), `GitHub recovery guide should not reference stale package: ${staleTerm}`)
  }

  const webServer = read('src/agenthub-web.ts')
  assert.ok(webServer.includes("addFile(resolve(rootDir, 'README.md'))"), 'source zip should include README')
  assert.ok(webServer.includes("addFile(resolve(rootDir, '.github/workflows/agenthub-verify.yml'))"), 'source zip should include GitHub Actions workflow')
  assert.ok(webServer.includes("addFile(resolve(rootDir, 'src/test-agenthub-desktop.ts'))"), 'source zip should include desktop test script')
  assert.ok(webServer.includes("addFile(resolve(rootDir, 'src/test-agenthub-mobile.ts'))"), 'source zip should include mobile test script')
  assert.ok(webServer.includes("addFile(resolve(rootDir, 'src/test-agenthub-release.ts'))"), 'source zip should include release test script')
  assert.ok(webServer.includes("addDir(resolve(rootDir, 'src/pepa/desktop'))"), 'source zip should include desktop shell files')
  assert.ok(webServer.includes("addDir(resolve(rootDir, 'mobile/android-agenthub'))"), 'source zip should include Android mobile app files')
  assert.ok(webServer.includes("entry.name.startsWith('agenthub-')"), 'source zip should collect all agenthub docs')
  assert.ok(webServer.includes("addFile(resolve(rootDir, 'src/test-agenthub-docs.ts'))"), 'source zip should include docs test script')
  assert.ok(webServer.includes("addFile(resolve(rootDir, 'scripts/prepare-agenthub-release.mjs'))"), 'source zip should include release package script')

  const workflow = read('.github/workflows/agenthub-verify.yml')
  assert.ok(workflow.includes('npm run agenthub:verify'), 'GitHub Actions workflow should run the AgentHub verification command')
  assert.ok(workflow.includes('actions/setup-node@v4'), 'GitHub Actions workflow should set up Node.js')

  console.log('AgentHub docs and deliverable checks passed')
}

function read(path: string): string {
  return readFileSync(resolve(path), 'utf-8')
}

main()
