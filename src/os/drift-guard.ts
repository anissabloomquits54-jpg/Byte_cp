import type { ChatMessage } from '../provider/types.ts'

export type DriftLabel =
  | 'on_track'
  | 'minor_detail'
  | 'deep_dive'
  | 'rabbit_hole'
  | 'topic_shift'
  | 'scope_creep'

export interface DriftGuardConfig {
  threshold: number
  preCheckThreshold: number
  windowSize: number
  consecutiveTurns: number
  maxDelegations: number
  delegationMaxTurns: number
}

export interface DriftAssessment {
  score: number
  label: DriftLabel
  shouldDelegate: boolean
  consecutiveTurns: number
  goalCoverage: number
  noveltyRatio: number
  depthInflation: number
  reason: string
  inspectedAt: string
}

export interface DriftGuardSnapshot {
  enabled: boolean
  mainGoal: string
  config: DriftGuardConfig
  totalChecks: number
  consecutiveDriftTurns: number
  delegations: number
  lastAssessment: DriftAssessment | null
  recentAssessments: DriftAssessment[]
}

export const DEFAULT_DRIFT_GUARD_CONFIG: DriftGuardConfig = {
  threshold: 65,
  preCheckThreshold: 40,
  windowSize: 4,
  consecutiveTurns: 2,
  maxDelegations: 5,
  delegationMaxTurns: 8,
}

const STOPWORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'then', 'than', 'will', 'would', 'could',
  'should', 'about', 'there', 'their', 'they', 'them', 'have', 'has', 'had', 'using', 'user', 'task',
  '实现', '完成', '处理', '当前', '继续', '需要', '一个', '一些', '这个', '那个', '然后', '已经', '以及',
  '相关', '进行', '问题', '任务', '项目', '目标', '用户', '工作', '结果', '继续推进',
])

export function normalizeDriftGuardConfig(config?: Partial<DriftGuardConfig>): DriftGuardConfig {
  return {
    threshold: clampInteger(config?.threshold, DEFAULT_DRIFT_GUARD_CONFIG.threshold, 1, 100),
    preCheckThreshold: clampInteger(config?.preCheckThreshold, DEFAULT_DRIFT_GUARD_CONFIG.preCheckThreshold, 0, 100),
    windowSize: clampInteger(config?.windowSize, DEFAULT_DRIFT_GUARD_CONFIG.windowSize, 2, 8),
    consecutiveTurns: clampInteger(config?.consecutiveTurns, DEFAULT_DRIFT_GUARD_CONFIG.consecutiveTurns, 1, 4),
    maxDelegations: clampInteger(config?.maxDelegations, DEFAULT_DRIFT_GUARD_CONFIG.maxDelegations, 1, 10),
    delegationMaxTurns: clampInteger(config?.delegationMaxTurns, DEFAULT_DRIFT_GUARD_CONFIG.delegationMaxTurns, 2, 20),
  }
}

export class DriftGuard {
  mainGoal: string
  readonly config: DriftGuardConfig
  totalChecks = 0
  consecutiveDriftTurns = 0
  delegations = 0
  lastAssessment: DriftAssessment | null = null
  recentAssessments: DriftAssessment[] = []

  constructor(mainGoal: string, config?: Partial<DriftGuardConfig>) {
    this.mainGoal = mainGoal.trim()
    this.config = normalizeDriftGuardConfig(config)
  }

  beginRun(mainGoal?: string): void {
    if (mainGoal?.trim()) this.mainGoal = mainGoal.trim()
    this.consecutiveDriftTurns = 0
  }

  updateMainGoal(mainGoal: string): void {
    const nextGoal = mainGoal.trim()
    if (!nextGoal) return
    this.mainGoal = nextGoal
  }

  assess(messages: ChatMessage[], assistantText: string, toolCallCount: number): DriftAssessment {
    const recentMessages = collectRecentMessages(messages, this.config.windowSize)
    const recentText = recentMessages.join('\n').trim()
    const goalTokens = tokenize(this.mainGoal)
    const recentTokens = tokenize(recentText)
    const uniqueRecentTokens = unique(recentTokens)
    const goalCoverage = goalTokens.length === 0
      ? 1
      : goalTokens.filter((token) => recentText.toLowerCase().includes(token)).length / goalTokens.length
    const noveltyRatio = uniqueRecentTokens.length === 0
      ? 0
      : uniqueRecentTokens.filter((token) => !goalTokens.includes(token)).length / uniqueRecentTokens.length
    const verbosity = Math.min(1, recentText.length / 1400)
    const toolPressure = Math.min(1, toolCallCount / 4)
    const depthInflation = Math.min(1, verbosity * 0.65 + toolPressure * 0.35)

    const score = clampInteger(
      Math.round((1 - goalCoverage) * 50 + noveltyRatio * 30 + depthInflation * 20),
      0,
      0,
      100,
    )

    const label = classifyDrift(score, goalCoverage, noveltyRatio, depthInflation)
    if (score >= this.config.threshold) this.consecutiveDriftTurns++
    else this.consecutiveDriftTurns = 0

    const shouldDelegate =
      score >= this.config.threshold &&
      this.consecutiveDriftTurns >= this.config.consecutiveTurns &&
      this.delegations < this.config.maxDelegations

    const assessment: DriftAssessment = {
      score,
      label,
      shouldDelegate,
      consecutiveTurns: this.consecutiveDriftTurns,
      goalCoverage,
      noveltyRatio,
      depthInflation,
      reason: formatReason(goalCoverage, noveltyRatio, depthInflation, label),
      inspectedAt: new Date().toISOString(),
    }

    this.totalChecks++
    this.lastAssessment = assessment
    this.recentAssessments.push(assessment)
    if (this.recentAssessments.length > 8) this.recentAssessments.shift()

    return assessment
  }

  markDelegated(): void {
    this.delegations++
    this.consecutiveDriftTurns = 0
  }

  snapshot(): DriftGuardSnapshot {
    return {
      enabled: true,
      mainGoal: this.mainGoal,
      config: this.config,
      totalChecks: this.totalChecks,
      consecutiveDriftTurns: this.consecutiveDriftTurns,
      delegations: this.delegations,
      lastAssessment: this.lastAssessment,
      recentAssessments: [...this.recentAssessments],
    }
  }
}

function collectRecentMessages(messages: ChatMessage[], windowSize: number): string[] {
  const focusedMessages = messages
    .filter((message) =>
      (message.role === 'assistant' || message.role === 'tool') &&
      typeof message.content === 'string' &&
      message.content.trim().length > 0,
    )

  const source = focusedMessages.length > 0
    ? focusedMessages
    : messages.filter((message) => typeof message.content === 'string' && message.content.trim().length > 0)

  return source
    .slice(-windowSize * 2)
    .map((message) => String(message.content).trim())
}

function tokenize(text: string): string[] {
  const lowered = text.toLowerCase()
  const matches = lowered.match(/[a-z0-9]+|[\u4e00-\u9fff]{2,}/g) ?? []
  return unique(matches.filter((token) => token.length >= 2 && !STOPWORDS.has(token)))
}

function unique(tokens: string[]): string[] {
  return [...new Set(tokens)]
}

function classifyDrift(
  score: number,
  goalCoverage: number,
  noveltyRatio: number,
  depthInflation: number,
): DriftLabel {
  if (score < 20) return 'on_track'
  if (score < 40) return 'minor_detail'
  if (noveltyRatio >= 0.8 && goalCoverage <= 0.25) return 'topic_shift'
  if (depthInflation >= 0.7 && goalCoverage <= 0.45) return 'rabbit_hole'
  if (depthInflation >= 0.55) return 'deep_dive'
  if (goalCoverage <= 0.35) return 'scope_creep'
  return 'minor_detail'
}

function formatReason(
  goalCoverage: number,
  noveltyRatio: number,
  depthInflation: number,
  label: DriftLabel,
): string {
  return `goal=${Math.round(goalCoverage * 100)}% novel=${Math.round(noveltyRatio * 100)}% depth=${Math.round(depthInflation * 100)}% label=${label}`
}

function clampInteger(value: number | undefined, fallback: number, min: number, max: number): number {
  if (typeof value !== 'number' || Number.isNaN(value)) return fallback
  return Math.max(min, Math.min(max, Math.round(value)))
}