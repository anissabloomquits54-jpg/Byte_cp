import { spawn } from 'node:child_process'
import type {
  AgentHubAdapter,
  AgentHubAdapterContext,
  AgentHubAgentResult,
  AgentHubArtifact,
  AgentHubContact,
  CreateCustomAgentInput,
} from './types.ts'
import { createAgentHubId, nowIso } from './types.ts'

type ScriptedHandler = (text: string, context: AgentHubAdapterContext) => AgentHubAgentResult | Promise<AgentHubAgentResult>

export interface CreateProcessAgentHubAdapterInput {
  contact: AgentHubContact
  command: string
  timeoutMs?: number
  fallback?: AgentHubAdapter
}

export class ScriptedAgentHubAdapter implements AgentHubAdapter {
  readonly contact: AgentHubContact
  private readonly handler: ScriptedHandler

  constructor(contact: AgentHubContact, handler: ScriptedHandler) {
    this.contact = contact
    this.handler = handler
  }

  async run(text: string, context: AgentHubAdapterContext): Promise<AgentHubAgentResult> {
    try {
      return await this.handler(text, context)
    } catch (error) {
      return {
        agentId: this.contact.id,
        agentName: this.contact.name,
        text: `${this.contact.name} 执行失败，已交给 Orchestrator 降级处理。`,
        artifacts: [
          createStatusArtifact('Agent 降级', error instanceof Error ? error.message : String(error), 'failed'),
        ],
        failed: true,
        error: error instanceof Error ? error.message : String(error),
      }
    }
  }
}

export class ProcessAgentHubAdapter implements AgentHubAdapter {
  readonly contact: AgentHubContact
  private readonly command: string
  private readonly timeoutMs: number
  private readonly fallback?: AgentHubAdapter

  constructor(input: CreateProcessAgentHubAdapterInput) {
    this.contact = input.contact
    this.command = input.command
    this.timeoutMs = input.timeoutMs ?? 120_000
    this.fallback = input.fallback
  }

  async run(text: string, context: AgentHubAdapterContext): Promise<AgentHubAgentResult> {
    try {
      const stdout = await runAdapterCommand(this.command, JSON.stringify({
        text,
        conversation: context.conversation,
        messages: context.messages,
        contact: context.contact,
        selectedText: context.selectedText,
      }), this.timeoutMs)
      return parseProcessOutput(stdout, this.contact)
    } catch (error) {
      if (this.fallback) return this.fallback.run(text, context)
      const message = error instanceof Error ? error.message : String(error)
      return {
        agentId: this.contact.id,
        agentName: this.contact.name,
        text: `${this.contact.name} 外部进程调用失败，已返回降级状态。`,
        artifacts: [createStatusArtifact('外部 Agent 调用失败', message, 'failed')],
        failed: true,
        error: message,
      }
    }
  }
}

export function createBuiltinAgentHubAdapters(): AgentHubAdapter[] {
  return [
    new ScriptedAgentHubAdapter(
      createContact({
        id: 'claude-code',
        platform: 'claude-code',
        name: 'Claude Code',
        avatar: 'CC',
        description: '擅长前端结构、交互拆解和长上下文代码规划。',
        capabilityTags: ['frontend', 'planning', 'code-review', 'long-context'],
        systemPrompt: 'You are Claude Code, focused on frontend architecture and implementation planning.',
        toolset: ['read_project', 'edit_code', 'preview_web'],
      }),
      async (text, context) => {
        const componentName = inferComponentName(text)
        return {
          agentId: context.contact.id,
          agentName: context.contact.name,
          text: `我会把需求拆成可预览的 ${componentName} 组件，并保留聊天流里的上下文。`,
          artifacts: [
            createCodeArtifact(
              `${componentName}.tsx`,
              'tsx',
              `export function ${componentName}() {\n  return <section className="agenthub-card">AgentHub artifact preview</section>\n}\n`,
            ),
            createWebPreviewArtifact('AgentHub IM Preview', '/agenthub-preview'),
            createImageArtifact(
              'agenthub-chat-flow.svg',
              '聊天流和产物预览区的视觉草图，可在 inspector 中直接查看。',
              createMockImageUrl(componentName),
            ),
          ],
        }
      },
    ),
    new ScriptedAgentHubAdapter(
      createContact({
        id: 'codex',
        platform: 'codex',
        name: 'Codex',
        avatar: 'CX',
        description: '擅长仓库级实现、Diff 应用、测试与代码解释。',
        capabilityTags: ['repo-edit', 'diff', 'tests', 'typescript'],
        systemPrompt: 'You are Codex, focused on repository edits, diffs, and verification.',
        toolset: ['read_files', 'apply_diff', 'run_tests'],
      }),
      async (text, context) => ({
        agentId: context.contact.id,
        agentName: context.contact.name,
        text: context.selectedText
          ? '我已基于选中的代码片段生成可应用 Diff，并附带验证建议；用户可以在聊天中继续描述局部修改。'
          : '我已生成可应用的变更 Diff，并附带验证建议；用户可以在聊天流里直接预览或应用。',
        artifacts: [
          createDiffArtifact(
            'agenthub-message-card.diff',
            [
              'diff --git a/src/components/MessageCard.tsx b/src/components/MessageCard.tsx',
              '--- a/src/components/MessageCard.tsx',
              '+++ b/src/components/MessageCard.tsx',
              '@@',
              '+ export function ArtifactActions() {',
              '+   return <button>Apply Diff</button>',
              '+ }',
            ].join('\n'),
          ),
          createStatusArtifact('验证计划', '运行 npm run build，并在 Web Demo 中发送群聊消息检查产物卡片。', 'success'),
          createDocumentArtifact(
            'agenthub-implementation-notes.md',
            [
              '# AgentHub Implementation Notes',
              '',
              '- IM 会话状态由 JSON store 持久化。',
              '- Orchestrator 在群聊中负责 @mention、自动分派和聚合。',
              '- Artifact inspector 支持代码、Diff、图片、文档、PPT、网页和部署状态。',
            ].join('\n'),
          ),
        ],
      }),
    ),
    new ScriptedAgentHubAdapter(
      createContact({
        id: 'opencode',
        platform: 'opencode',
        name: 'OpenCode',
        avatar: 'OC',
        description: '擅长开放工具链、部署流程、包产物和运行状态回传。',
        capabilityTags: ['deploy', 'packaging', 'workflow', 'ops'],
        systemPrompt: 'You are OpenCode, focused on workflow automation and deployment packaging.',
        toolset: ['package_source', 'deploy_static', 'container_recipe', 'report_status'],
      }),
      async (text, context) => {
        const wantsDeploy = /部署|deploy|发布|preview/i.test(text)
        return {
          agentId: context.contact.id,
          agentName: context.contact.name,
          text: wantsDeploy
            ? '我已准备部署状态卡片、预览 URL、静态站点包、容器化 recipe 和源码包，适合 Demo 视频里串联一键发布流程。'
            : '我会补齐工作流状态、静态站点包、容器化 recipe、源码打包和发布卡片，保证产物能从聊天流继续推进。',
          artifacts: [
            createDeploymentArtifact(
              wantsDeploy ? '静态站点预览已生成' : '部署准备就绪',
              wantsDeploy ? '/agenthub-preview/deploy' : undefined,
              wantsDeploy ? 'success' : 'queued',
            ),
            createFileArtifact('agenthub-source.zip', '源码包已可下载，包含 AgentHub Demo、验收脚本和交付文档。', '/api/source-package.zip'),
            createFileArtifact('agenthub-static-site.zip', '静态站点包已生成，可上传到任意静态托管服务。', '/api/static-site.zip'),
            createFileArtifact('agenthub-container.Dockerfile', '容器化部署 recipe 已生成，可用于构建本地预览容器。', '/api/container-recipe.Dockerfile'),
            createPptArtifact(
              'agenthub-demo-storyboard.pptx',
              [
                'Slide 1: AgentHub - IM-first 多 Agent 协作平台',
                'Slide 2: 单聊、群聊、并行会话和 Orchestrator 调度',
                'Slide 3: 代码、Diff、图片、文档、PPT、部署产物内联预览',
                'Slide 4: 验收命令、源码包和外部提交路径',
              ].join('\n---\n'),
            ),
          ],
        }
      },
    ),
  ]
}

export function createAgentHubAdaptersFromEnvironment(env: NodeJS.ProcessEnv = process.env): AgentHubAdapter[] {
  const timeoutMs = normalizeTimeoutMs(env.AGENTHUB_AGENT_TIMEOUT_MS)
  const commandByAgentId: Record<string, string | undefined> = {
    'claude-code': env.AGENTHUB_CLAUDE_CODE_COMMAND,
    codex: env.AGENTHUB_CODEX_COMMAND,
    opencode: env.AGENTHUB_OPENCODE_COMMAND,
  }
  return createBuiltinAgentHubAdapters().map((adapter) => {
    const command = commandByAgentId[adapter.contact.id]?.trim()
    if (!command) return adapter
    return createProcessAgentHubAdapter({
      contact: adapter.contact,
      command,
      timeoutMs,
      fallback: adapter,
    })
  })
}

export function createProcessAgentHubAdapter(input: CreateProcessAgentHubAdapterInput): AgentHubAdapter {
  return new ProcessAgentHubAdapter(input)
}

export function createCustomAgentAdapter(input: CreateCustomAgentInput): AgentHubAdapter {
  const slug = input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'custom-agent'
  return createCustomAgentAdapterFromContact(
    createContact({
      id: `custom-${slug}`,
      platform: 'custom',
      name: input.name,
      avatar: input.name.slice(0, 2).toUpperCase(),
      description: '用户自建 Agent',
      capabilityTags: input.capabilityTags,
      systemPrompt: input.systemPrompt,
      toolset: input.toolset,
    }),
  )
}

export function createCustomAgentAdapterFromContact(contact: AgentHubContact): AgentHubAdapter {
  return new ScriptedAgentHubAdapter(
    contact,
    async (_text, context) => ({
      agentId: context.contact.id,
      agentName: context.contact.name,
      text: `我会按自定义 System Prompt 执行：${context.contact.systemPrompt.slice(0, 120)}`,
      artifacts: [createStatusArtifact('自建 Agent 已响应', `工具集: ${context.contact.toolset.join(', ') || '无'}`, 'success')],
    }),
  )
}

function runAdapterCommand(command: string, payload: string, timeoutMs: number): Promise<string> {
  return new Promise((resolveCommand, rejectCommand) => {
    const child = spawn(command, {
      shell: true,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    })
    let stdout = ''
    let stderr = ''
    let settled = false
    const finish = (error?: Error) => {
      if (settled) return
      settled = true
      clearTimeout(timeout)
      if (error) rejectCommand(error)
      else resolveCommand(stdout)
    }
    const timeout = setTimeout(() => {
      child.kill()
      finish(new Error(`Agent command timed out after ${timeoutMs}ms`))
    }, timeoutMs)

    child.stdout.setEncoding('utf-8')
    child.stderr.setEncoding('utf-8')
    child.stdout.on('data', (chunk) => { stdout += String(chunk) })
    child.stderr.on('data', (chunk) => { stderr += String(chunk) })
    child.on('error', (error) => finish(error))
    child.on('close', (code) => {
      if (code === 0) finish()
      else finish(new Error(stderr.trim() || `Agent command exited with code ${code ?? 'unknown'}`))
    })
    child.stdin.end(payload)
  })
}

function parseProcessOutput(stdout: string, contact: AgentHubContact): AgentHubAgentResult {
  const trimmed = stdout.trim()
  if (!trimmed) {
    return {
      agentId: contact.id,
      agentName: contact.name,
      text: `${contact.name} 已完成外部调用，但没有返回文本内容。`,
      artifacts: [createStatusArtifact('外部 Agent 已完成', '命令退出成功，但 stdout 为空。', 'success')],
    }
  }

  try {
    const parsed = JSON.parse(trimmed) as Partial<AgentHubAgentResult>
    if (parsed && typeof parsed === 'object' && typeof parsed.text === 'string') {
      return {
        agentId: contact.id,
        agentName: contact.name,
        text: parsed.text,
        artifacts: normalizeArtifacts(parsed.artifacts),
        failed: parsed.failed,
        error: parsed.error,
      }
    }
  } catch {
    // Plain stdout is a valid response shape for simple CLI-backed adapters.
  }

  return {
    agentId: contact.id,
    agentName: contact.name,
    text: trimmed,
    artifacts: [],
  }
}

function normalizeArtifacts(value: unknown): AgentHubArtifact[] {
  if (!Array.isArray(value)) return []
  return value.filter((artifact): artifact is AgentHubArtifact =>
    !!artifact
    && typeof artifact === 'object'
    && typeof (artifact as AgentHubArtifact).id === 'string'
    && typeof (artifact as AgentHubArtifact).type === 'string'
    && typeof (artifact as AgentHubArtifact).title === 'string'
    && typeof (artifact as AgentHubArtifact).summary === 'string'
    && Array.isArray((artifact as AgentHubArtifact).actions),
  )
}

function normalizeTimeoutMs(value: string | undefined): number {
  const parsed = Number(value)
  if (Number.isFinite(parsed) && parsed >= 1_000) return parsed
  return 120_000
}

function createContact(input: Omit<AgentHubContact, 'enabled' | 'createdAt'>): AgentHubContact {
  return {
    ...input,
    enabled: true,
    createdAt: nowIso(),
  }
}

function inferComponentName(text: string): string {
  if (/landing|首页|落地页/i.test(text)) return 'LandingPage'
  if (/chat|聊天|IM/i.test(text)) return 'ChatWorkspace'
  if (/card|卡片|preview/i.test(text)) return 'ArtifactCard'
  return 'AgentHubPanel'
}

function createCodeArtifact(title: string, language: string, content: string): AgentHubArtifact {
  return {
    id: createAgentHubId('artifact-code'),
    type: 'code',
    title,
    summary: '代码块产物，可复制、全屏预览或继续局部修改。',
    language,
    content,
    actions: ['preview', 'fullscreen', 'copy', 'edit'],
    version: 1,
  }
}

function createDiffArtifact(title: string, content: string): AgentHubArtifact {
  return {
    id: createAgentHubId('artifact-diff'),
    type: 'diff',
    title,
    summary: 'Diff 视图卡片，可一键应用或进入代码编辑器。',
    language: 'diff',
    content,
    actions: ['preview', 'fullscreen', 'copy', 'apply-diff', 'edit'],
    version: 1,
  }
}

function createImageArtifact(title: string, summary: string, url: string): AgentHubArtifact {
  return {
    id: createAgentHubId('artifact-image'),
    type: 'image',
    title,
    summary,
    url,
    actions: ['preview', 'fullscreen', 'copy', 'open-url'],
    version: 1,
  }
}

function createWebPreviewArtifact(title: string, url: string): AgentHubArtifact {
  return {
    id: createAgentHubId('artifact-web'),
    type: 'web-preview',
    title,
    summary: '网页 iframe 预览卡片，支持展开全屏查看。',
    url,
    actions: ['preview', 'fullscreen', 'open-url'],
    version: 1,
  }
}

function createDocumentArtifact(title: string, content: string): AgentHubArtifact {
  return {
    id: createAgentHubId('artifact-doc'),
    type: 'document',
    title,
    summary: '文档产物，可预览、复制、全屏查看，也可作为后续飞书文档素材。',
    language: 'markdown',
    content,
    actions: ['preview', 'fullscreen', 'copy', 'edit', 'quote-selection'],
    version: 1,
  }
}

function createPptArtifact(title: string, content: string): AgentHubArtifact {
  return {
    id: createAgentHubId('artifact-ppt'),
    type: 'ppt',
    title,
    summary: 'PPT 浏览产物，用分镜页展示 Demo 视频叙事结构。',
    language: 'slides',
    content,
    actions: ['preview', 'fullscreen', 'copy', 'edit', 'quote-selection'],
    version: 1,
  }
}

function createDeploymentArtifact(title: string, url: string | undefined, status: 'queued' | 'running' | 'success' | 'failed'): AgentHubArtifact {
  return {
    id: createAgentHubId('artifact-deploy'),
    type: 'deployment',
    title,
    summary: status === 'success' ? '部署成功，预览 URL 已生成。' : '部署任务已创建，等待 adapter 执行。',
    status,
    url,
    actions: url ? ['preview', 'open-url', 'download'] : ['deploy', 'download'],
    version: 1,
  }
}

function createFileArtifact(fileName: string, summary: string, url?: string): AgentHubArtifact {
  return {
    id: createAgentHubId('artifact-file'),
    type: 'file',
    title: fileName,
    summary,
    fileName,
    url,
    actions: ['download'],
    version: 1,
  }
}

function createMockImageUrl(label: string): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 420">
  <rect width="720" height="420" rx="24" fill="#f7faf9"/>
  <rect x="42" y="42" width="636" height="336" rx="18" fill="#ffffff" stroke="#cfd8dc"/>
  <rect x="74" y="78" width="150" height="264" rx="14" fill="#1f7a6d"/>
  <rect x="250" y="82" width="390" height="64" rx="14" fill="#e8f3f0"/>
  <rect x="250" y="170" width="230" height="48" rx="12" fill="#f2f4f7"/>
  <rect x="250" y="238" width="310" height="72" rx="12" fill="#fff4d8"/>
  <text x="102" y="122" fill="#fff" font-family="Segoe UI, Arial" font-size="26" font-weight="700">AgentHub</text>
  <text x="276" y="122" fill="#12312b" font-family="Segoe UI, Arial" font-size="24" font-weight="700">${escapeXml(label)}</text>
  <text x="276" y="205" fill="#36454f" font-family="Segoe UI, Arial" font-size="18">Chat message + inline artifact</text>
  <text x="276" y="280" fill="#5d4a00" font-family="Segoe UI, Arial" font-size="18">Preview / edit / deploy card</text>
</svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
}

function createStatusArtifact(title: string, summary: string, status: 'queued' | 'running' | 'success' | 'failed'): AgentHubArtifact {
  return {
    id: createAgentHubId('artifact-status'),
    type: 'status',
    title,
    summary,
    status,
    actions: ['preview'],
  }
}
