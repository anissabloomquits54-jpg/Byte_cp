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
  'docs/agenthub-feishu-copy.md',
  'docs/agenthub-final-audit.md',
  'docs/agenthub-release-checklist.md',
  'docs/agenthub-github-recovery.md',
]

const requiredCoverageTerms = [
  'IM 聊天式交互',
  '单聊模式',
  '群聊协作',
  'Orchestrator',
  '统一适配器层',
  '用户自建 Agent',
  '图片',
  '文档',
  'PPT',
  '版本历史',
  '静态站点包',
  '容器化',
  '部署发布',
  'Web 端',
  '桌面端',
  '移动端',
  '审批确认',
  'AI 协作能力',
  '功能完整度',
  '生成效果质量',
  '代码理解度',
  '创新与产品感',
  '飞书',
  'GitHub',
  'Demo 视频',
]

const requiredSpecTerms = [
  'Spec',
  'Skill',
  'Rules',
  '需求拆解 Skill',
  '产品实现 Skill',
  '验收 Skill',
  '审核清单',
]

function main(): void {
  for (const doc of requiredDocs) {
    assert.ok(existsSync(resolve(doc)), `missing deliverable doc: ${doc}`)
    assert.ok(readFileSync(resolve(doc), 'utf-8').trim().length > 300, `doc is too thin: ${doc}`)
  }

  const coverage = read('docs/agenthub-requirements-coverage.md')
  for (const term of requiredCoverageTerms) {
    assert.ok(coverage.includes(term), `coverage matrix missing term: ${term}`)
  }

  const spec = read('docs/agenthub-ai-collaboration-spec.md')
  for (const term of requiredSpecTerms) {
    assert.ok(spec.includes(term), `AI collaboration spec missing term: ${term}`)
  }

  const overview = read('docs/agenthub-submission-overview.md')
  for (const command of ['npm run agenthub:verify', 'npm run test:agenthub:desktop', 'npm run test:agenthub:release', 'npm run agenthub:web', '/api/apply-diff', '/api/source-package.zip', '/api/static-site.zip', '/api/container-recipe.Dockerfile', '.github/workflows/agenthub-verify.yml', 'docs/agenthub-github-recovery.md']) {
    assert.ok(overview.includes(command), `submission overview missing command/link: ${command}`)
  }

  const audit = read('docs/agenthub-final-audit.md')
  for (const term of ['审计结论', '已证明', '外部状态', '最终提交前清单', '失败降级', '代码冲突处理', '.github/workflows/agenthub-verify.yml']) {
    assert.ok(audit.includes(term), `final audit missing term: ${term}`)
  }

  const recovery = read('docs/agenthub-github-recovery.md')
  for (const term of ['git log -1 --oneline', 'agenthub-main-latest.bundle', 'agenthub-commits-latest.patch', 'agenthub-source-package-latest.zip', 'npm run agenthub:release-pack', 'git format-patch 8d0382b..HEAD', 'git bundle verify', 'Invoke-WebRequest']) {
    assert.ok(recovery.includes(term), `GitHub recovery guide missing term: ${term}`)
  }
  for (const staleTerm of ['agenthub-main-1fec9d4.bundle', 'agenthub-commit-1fec9d4.patch', 'git format-patch --root']) {
    assert.ok(!recovery.includes(staleTerm), `GitHub recovery guide should not reference stale package: ${staleTerm}`)
  }

  const readme = read('README.md')
  for (const term of ['AgentHub Demo 快速入口', 'npm run agenthub:verify', 'docs/agenthub-requirements-coverage.md', 'docs/agenthub-final-audit.md', 'docs/agenthub-github-recovery.md']) {
    assert.ok(readme.includes(term), `README missing AgentHub entry term: ${term}`)
  }

  const webServer = read('src/agenthub-web.ts')
  assert.ok(webServer.includes("addFile(resolve(rootDir, 'README.md'))"), 'source zip should include README')
  assert.ok(webServer.includes("addFile(resolve(rootDir, '.github/workflows/agenthub-verify.yml'))"), 'source zip should include GitHub Actions workflow')
  assert.ok(webServer.includes("addFile(resolve(rootDir, 'src/test-agenthub-desktop.ts'))"), 'source zip should include desktop test script')
  assert.ok(webServer.includes("addFile(resolve(rootDir, 'src/test-agenthub-release.ts'))"), 'source zip should include release test script')
  assert.ok(webServer.includes("addDir(resolve(rootDir, 'src/pepa/desktop'))"), 'source zip should include desktop shell files')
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
