/**
 * Byte_cp — 统一入口层
 *
 * 将 Provider 层和 Agent OS 的所有公开 API 系统化封装，
 * 为前端提供单一导入点。
 *
 * 使用方式：
 *   import { ByteOS } from './index.ts'
 *   const os = new ByteOS()
 *   os.registerProvider('openrouter', { apiKey: '...' })
 *   const agent = os.createAgent({ name: 'coder', ... })
 *   const result = await os.run(agent, '帮我写一个排序')
 */

// ============================================================
//  Re-exports — 前端可按需 named import
// ============================================================

// ---- Provider 层 ----
export {
  // Provider 实现
  OpenAICompatibleProvider,
  NanoBananaProvider,
  CopilotProvider,
  // Copilot 认证
  requestDeviceCode,
  pollForToken,
  authenticateCopilot,
  listCopilotModels,
  // Provider 注册表
  registerProvider,
  registerImageProvider,
  getProvider,
  getImageProvider,
  listProviders,
  createOpenRouter,
  createNanoBanana,
  createCopilot,
  // 计费追踪
  LatencyTracker,
  TokenBillingTracker,
  OpenRouterUsageTracker,
  SubscriptionBillingTracker,
  UsageMonitor,
} from './provider/index.ts'

export type {
  // Provider 类型
  ModelProvider,
  ImageProvider,
  ProviderConfig,
  ChatMessage,
  ChatRequest,
  ChatResponse,
  ChatStreamChunk,
  ContentPart,
  ContentPartText,
  ContentPartImage,
  ToolDefinition,
  ToolCall,
  TokenUsage,
  ImageGenerateRequest,
  ImageGenerateResult,
  ImageGenerateProgress,
  LatencyStats,
  // Copilot 类型
  CopilotProviderConfig,
  CopilotAuth,
  CopilotModelInfo,
  DeviceCodeResponse,
  // 计费类型
  TokenBillingStats,
  OpenRouterUsageStats,
  SubscriptionBillingStats,
  UnifiedUsageReport,
} from './provider/index.ts'

// ---- Agent OS 层 ----
export {
  // 核心
  Agent,
  runAgentLoop,
  AgentManager,
  // 路由
  ModelRouter,
  inferTaskType,
  inferDifficulty,
  assessDifficulty,
  // 工具注册
  registerTool,
  getTool,
  getAllTools,
  getToolsByTag,
  toToolDefinitions,
  // 内置工具
  webFetchTool,
  bashTool,
  fileReadTool,
  fileWriteTool,
  createSubAgentTool,
} from './os/index.ts'

export type {
  // Agent 类型
  AgentConfig,
  AgentRole,
  AgentStatus,
  AgentEvent,
  AgentEventHandler,
  TaskNotification,
  AgentHierarchyNode,
  AgentLoopOptions,
  AgentLoopResult,
  // 路由类型
  TaskType,
  DifficultyLevel,
  DifficultyFactors,
  DifficultyAssessment,
  RoutingRule,
  RoutingRequest,
  RoutingResult,
  // AgentManager 类型
  GoalNode,
  GoalStatus,
  PlanStep,
  EscalationRequest,
  PropagationDirective,
  PropagationDirection,
  ImpactAssessment,
  EscalationResult,
  EscalationLayer,
  EscalationReport,
  AISuggestion,
  PendingHumanDecision,
  PermissionPolicy,
  RolePermission,
  DepthRules,
  ManagerEvent,
  ManagerStats,
  // 工具类型
  Tool,
  ToolResult,
  ToolContext,
  ToolInputSchema,
} from './os/index.ts'

// ============================================================
//  ByteOS — 顶层门面（Facade）
// ============================================================

import { Agent } from './os/agent.ts'
import type { AgentConfig, AgentEvent } from './os/agent.ts'
import { runAgentLoop } from './os/agent-loop.ts'
import type { AgentLoopOptions, AgentLoopResult } from './os/agent-loop.ts'
import { ModelRouter, assessDifficulty as _assessDifficulty, inferTaskType as _inferTaskType } from './os/model-router.ts'
import type { RoutingRule } from './os/model-router.ts'
import { AgentManager } from './os/agent-manager.ts'
import type { PermissionPolicy } from './os/agent-manager.ts'
import {
  registerProvider as _registerProvider,
  createCopilot as _createCopilot,
  getProvider as _getProvider,
  listProviders as _listProviders,
} from './provider/registry.ts'
import type { ProviderConfig, ModelProvider } from './provider/types.ts'
import { UsageMonitor, TokenBillingTracker as _TBT, SubscriptionBillingTracker as _SBT } from './provider/usage.ts'
import type { UnifiedUsageReport } from './provider/usage.ts'
import { webFetchTool, bashTool, fileReadTool, fileWriteTool, createSubAgentTool } from './os/tools/index.ts'
import type { Tool } from './os/tool.ts'

export interface ByteOSConfig {
  /** 默认路由规则 */
  routingRules?: RoutingRule[]
  /** 权限策略 */
  permissionPolicy?: PermissionPolicy
  /** 全局事件监听 */
  onEvent?: (event: AgentEvent) => void
}

/**
 * ByteOS — 一站式项目托管门面
 *
 * 整合 Provider 注册、Agent 创建、路由、计费、权限为统一 API。
 * 前端只需持有一个 ByteOS 实例即可操控整个后端。
 */
export class ByteOS {
  readonly router: ModelRouter
  readonly manager: AgentManager
  readonly monitor: UsageMonitor
  private globalEventHandler?: (event: AgentEvent) => void

  constructor(config?: ByteOSConfig) {
    this.router = new ModelRouter()
    this.manager = new AgentManager()
    this.monitor = new UsageMonitor()

    if (config?.routingRules) {
      for (const rule of config.routingRules) this.router.addRule(rule)
    }
    if (config?.permissionPolicy) {
      this.manager.setPolicy(config.permissionPolicy)
    }
    if (config?.onEvent) {
      this.globalEventHandler = config.onEvent
    }
  }

  // ---- Provider 管理 ----

  /**
   * 注册一个 provider 并自动挂载计费追踪
   * @returns 注册后的 provider 实例
   */
  registerProvider(name: string, config: ProviderConfig): ModelProvider {
    const provider = _registerProvider(name, config)
    // 自动挂载到路由表
    this.router.registerProvider(name, provider)
    // 自动挂载计费追踪（OpenAI-compatible 有 latency tracker）
    if ('latency' in provider) {
      const tracker = new _TBT(name)
      ;(provider as unknown as { usage: _TBT }).usage = tracker
      this.monitor.attachTokenProvider(tracker)
    }
    return provider
  }

  /**
   * 注册 Copilot provider（订阅制计费）
   */
  registerCopilot(token: string, options?: { model?: string }): ModelProvider {
    const copilot = _createCopilot(token, options)
    this.router.registerProvider('copilot', copilot)
    this.monitor.attachSubscriptionProvider(copilot.usage)
    return copilot
  }

  /** 获取已注册的 provider */
  getProvider(name: string): ModelProvider | undefined {
    return _getProvider(name)
  }

  /** 列出所有已注册 provider */
  listProviders(): string[] {
    return _listProviders()
  }

  // ---- Agent 管理 ----

  /**
   * 创建 agent 并注册到 manager
   * 自动附带内置工具（可通过 config.tools 覆盖）
   */
  createAgent(config: AgentConfig & { builtinTools?: boolean }): Agent {
    const tools: Tool[] = config.tools ?? []
    if (config.builtinTools !== false && tools.length === 0) {
      tools.push(webFetchTool, bashTool, fileReadTool, fileWriteTool)
    }

    const agent = new Agent({ ...config, tools })
    this.manager.register(agent)

    // 自动路由：如未指定 provider/model，通过 router 分配
    if (!agent.provider || !agent.model) {
      const routing = this.router.route({
        taskType: 'general',
        difficulty: 'moderate',
        tags: config.tags,
      })
      if (routing.provider && !agent.provider) {
        agent.provider = routing.provider
      }
      if (routing.model && !agent.model) {
        agent.model = routing.model
      }
    }

    // 挂载全局事件
    if (this.globalEventHandler) {
      const handler = this.globalEventHandler
      agent.on(handler)
    }

    return agent
  }

  // ---- 执行 ----

  /**
   * 运行 agent 循环
   * 自动评估难度并路由（如有需要）
   */
  async run(
    agent: Agent,
    message: string,
    options?: Partial<AgentLoopOptions>,
  ): Promise<AgentLoopResult> {
    // 动态评估难度（用于日志 / 指标）
    const assessment = _assessDifficulty(message)
    agent.log(`难度评估: ${assessment.level} (${assessment.score}/100) — ${assessment.rationale}`)

    return runAgentLoop(agent, {
      userMessage: message,
      ...options,
    })
  }

  // ---- 报告 ----

  /** 获取统一计费报告 */
  getUsageReport(): UnifiedUsageReport {
    return this.monitor.getReport()
  }

  /** 打印可读计费报告 */
  printUsageReport(): string {
    return this.monitor.printReport()
  }

  /** 获取 agent manager 统计 */
  getManagerStats() {
    return this.manager.getStats()
  }
}
