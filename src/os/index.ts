/**
 * AgentOS — 顶层入口
 *
 * 照搬 cc 的 QueryEngine + coordinator 模式，整合为统一的 OS 入口
 * 管理 Agent 生命周期、ModelRouter、事件总线
 */

export { Agent } from './agent.ts'
export type {
  AgentConfig,
  AgentRole,
  AgentStatus,
  AgentEvent,
  AgentEventHandler,
  TaskNotification,
  AgentHierarchyNode,
} from './agent.ts'

export { runAgentLoop } from './agent-loop.ts'
export type { AgentLoopOptions, AgentLoopResult } from './agent-loop.ts'

export { ModelRouter, inferTaskType, inferDifficulty, assessDifficulty } from './model-router.ts'
export type {
  TaskType,
  DifficultyLevel,
  DifficultyFactors,
  DifficultyAssessment,
  RoutingRule,
  RoutingRequest,
  RoutingResult,
} from './model-router.ts'

export { AgentManager } from './agent-manager.ts'
export type {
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
} from './agent-manager.ts'

export type { Tool, ToolResult, ToolContext, ToolInputSchema } from './tool.ts'
export { registerTool, getTool, getAllTools, getToolsByTag, toToolDefinitions } from './tool.ts'

export {
  webFetchTool,
  bashTool,
  fileReadTool,
  fileWriteTool,
  createSubAgentTool,
} from './tools/index.ts'
