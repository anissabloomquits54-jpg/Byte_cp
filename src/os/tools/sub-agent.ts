/**
 * 内置工具：SubAgent
 * 照搬 cc AgentTool — 协调者生成子 Agent
 */

import type { Tool, ToolResult, ToolContext } from '../tool.ts'
import { Agent, type AgentRuntimeBinding, formatAgentRuntimeBindingForPrompt } from '../agent.ts'
import { runAgentLoop } from '../agent-loop.ts'
import type { ModelProvider } from '../../provider/types.ts'

interface SubAgentModelOption {
  modelId: string
  providerKey: string
  provider: ModelProvider
  modelName: string
}

/**
 * 创建 SubAgent 工具
 * 需要传入父 agent 引用和可用 provider 映射
 */
export function createSubAgentTool(
  parentAgent: Agent,
  modelCatalog: Map<string, SubAgentModelOption>,
  defaultModelId?: string,
): Tool {
  return {
    name: 'sub_agent',
    description:
      '创建并运行一个子 Agent 来完成子任务。子 Agent 会独立运行，完成后汇报结果。适合将复杂任务拆分为并行的子任务。',
    tags: ['agent', 'coordinator'],
    readOnly: true,

    inputSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: '子 Agent 名称（如 "researcher", "implementer"）',
        },
        task: {
          type: 'string',
          description: '分配给子 Agent 的任务描述（必须自包含，包含所有必要信息）',
        },
        modelId: {
          type: 'string',
          description: '工作区模型 ID（推荐，优先于 provider/model）',
        },
        provider: {
          type: 'string',
          description: '兼容旧调用：指定 provider 名称',
        },
        model: {
          type: 'string',
          description: '兼容旧调用：指定模型名称或模型 ID（不指定则使用默认）',
        },
      },
      required: ['name', 'task'],
    },

    async call(input: Record<string, unknown>, context: ToolContext): Promise<ToolResult> {
      const name = input.name as string
      const task = input.task as string
      const requestedModelId = input.modelId as string | undefined
      const providerName = input.provider as string | undefined
      const modelName = input.model as string | undefined

      if (!name || !task) {
        return { output: '错误：name 和 task 是必需参数', error: true }
      }

      const selectedModel = resolveSubAgentModel(modelCatalog, defaultModelId, requestedModelId, providerName, modelName)
      if (!selectedModel) {
        return { output: '错误：没有可用的模型配置', error: true }
      }

      const runtimeBinding = createSubAgentRuntimeBinding(parentAgent, name, task, context, selectedModel)
      const runtimeBindingPrompt = formatAgentRuntimeBindingForPrompt(runtimeBinding)

      // 创建子 agent
      const child = parentAgent.createChild({
        name,
        role: 'worker',
        systemPrompt: [
          `你是一个 Worker Agent，名称为 "${name}"。你的任务是完成分配给你的工作并汇报结果。`,
          '请专注完成任务，输出清晰的结果。',
          runtimeBindingPrompt,
        ].filter(Boolean).join('\n\n'),
        provider: selectedModel.provider,
        model: selectedModel.modelName,
        maxTurns: 10,
        tools: parentAgent.tools.filter((tool) => tool.name !== 'sub_agent'),
        driftGuard: parentAgent.driftGuard
          ? { mainGoal: task, config: parentAgent.driftGuard.config }
          : undefined,
        runtimeBinding,
      })

      try {
        const result = await runAgentLoop(child, {
          userMessage: task,
          signal: context.signal,
        })

        return {
          output: `子 Agent "${name}" 完成\n模型: ${selectedModel.modelId} -> ${selectedModel.modelName}\n耗时: ${result.durationMs}ms\nTokens: ${result.totalTokens}\n轮次: ${result.turns}\n\n--- 结果 ---\n${result.response}`,
          metadata: {
            agentId: child.id,
            modelId: selectedModel.modelId,
            providerKey: selectedModel.providerKey,
            worktreeNodeId: child.runtimeBinding?.worktree?.nodeId,
            totalTokens: result.totalTokens,
            durationMs: result.durationMs,
          },
        }
      } catch (err) {
        return {
          output: `子 Agent "${name}" 执行失败: ${err instanceof Error ? err.message : String(err)}`,
          error: true,
        }
      }
    },
  }
}

function resolveSubAgentModel(
  modelCatalog: Map<string, SubAgentModelOption>,
  defaultModelId: string | undefined,
  requestedModelId: string | undefined,
  providerName: string | undefined,
  modelName: string | undefined,
): SubAgentModelOption | undefined {
  if (requestedModelId && modelCatalog.has(requestedModelId)) {
    return modelCatalog.get(requestedModelId)
  }
  if (modelName && modelCatalog.has(modelName)) {
    return modelCatalog.get(modelName)
  }
  if (providerName && modelName) {
    return [...modelCatalog.values()].find((entry) => entry.providerKey === providerName && entry.modelName === modelName)
  }
  if (providerName) {
    return [...modelCatalog.values()].find((entry) => entry.providerKey === providerName)
  }
  if (defaultModelId && modelCatalog.has(defaultModelId)) {
    return modelCatalog.get(defaultModelId)
  }
  const first = modelCatalog.values().next()
  return first.done ? undefined : first.value
}

function createSubAgentRuntimeBinding(
  parentAgent: Agent,
  childName: string,
  task: string,
  context: ToolContext,
  selectedModel: SubAgentModelOption,
): AgentRuntimeBinding | undefined {
  const runtimeBinding = parentAgent.runtimeBinding
  const worktreeBinding = runtimeBinding?.worktree
  if (!runtimeBinding) return runtimeBinding
  if (!worktreeBinding) {
    return {
      ...runtimeBinding,
      modelSelection: {
        modelId: selectedModel.modelId,
        assignedBy: 'manual',
      },
    }
  }

  const parentNode = worktreeBinding.kernel.getNode(worktreeBinding.nodeId)
  if (!parentNode) return runtimeBinding

  const delegateableAreaIds = getDelegateableAreaIds(parentNode.grant.workAreaIds, parentNode.grant.delegateScopes)
  const defaultWorkAreaId = selectDelegatedAreaId(worktreeBinding.defaultWorkAreaId, delegateableAreaIds)
  if (!defaultWorkAreaId) return runtimeBinding

  try {
    const childNode = worktreeBinding.kernel.delegateNode(parentNode.id, {
      name: childName,
      goal: task,
      grant: {
        workAreaIds: [defaultWorkAreaId],
        capabilities: [...parentNode.grant.capabilities],
        resourceIds: parentNode.grant.resourceIds,
        delegateScopes: [defaultWorkAreaId],
      },
      metadata: {
        origin: 'sub_agent',
        parentAgentId: parentAgent.id,
        parentNodeId: parentNode.id,
        requestedBy: context.agentName ?? parentAgent.name,
      },
    })

    return {
      ...runtimeBinding,
      worktree: {
        ...worktreeBinding,
        nodeId: childNode.id,
        defaultWorkAreaId,
      },
      modelSelection: {
        modelId: selectedModel.modelId,
        assignedBy: 'manual',
      },
      providerDeployment: cloneProviderDeploymentForChild(runtimeBinding, childNode.id, selectedModel),
    }
  } catch (error) {
    context.onProgress?.(
      `sub_agent 未能创建独立工作节点，回退到父节点绑定: ${error instanceof Error ? error.message : String(error)}`,
    )
    return runtimeBinding
  }
}

function cloneProviderDeploymentForChild(
  runtimeBinding: AgentRuntimeBinding,
  childNodeId: string,
  selectedModel: SubAgentModelOption,
) {
  const kernel = runtimeBinding.worktree?.kernel
  if (!kernel) return runtimeBinding.providerDeployment

  const parentDeployment = runtimeBinding.providerDeployment?.deploymentId
    ? kernel.getProviderDeployment(runtimeBinding.providerDeployment.deploymentId)
    : null

  const deployment = parentDeployment
    ? kernel.deployApiProvider(childNodeId, {
      name: parentDeployment.name,
      providerKey: selectedModel.providerKey,
      providerType: parentDeployment.providerType,
      source: parentDeployment.source,
      baseUrl: parentDeployment.baseUrl,
      defaultModel: selectedModel.modelName,
      status: parentDeployment.status,
      metadata: {
        ...(parentDeployment.metadata ?? {}),
        origin: 'sub_agent',
        clonedFromDeploymentId: parentDeployment.id,
      },
    })
    : kernel.deployApiProvider(childNodeId, {
      name: selectedModel.providerKey,
      providerKey: selectedModel.providerKey,
      providerType: 'openai-compatible',
      source: 'manual',
      defaultModel: selectedModel.modelName,
      metadata: { origin: 'sub_agent' },
    })

  return {
    deploymentId: deployment.id,
    providerKey: deployment.providerKey,
    defaultModel: deployment.defaultModel,
  }
}

function getDelegateableAreaIds(workAreaIds: string[], delegateScopes?: string[]): string[] {
  if (!delegateScopes?.length) return [...workAreaIds]
  const areaSet = new Set(workAreaIds)
  return delegateScopes.filter((areaId) => areaSet.has(areaId))
}

function selectDelegatedAreaId(defaultWorkAreaId: string | undefined, delegateableAreaIds: string[]): string | undefined {
  if (defaultWorkAreaId && delegateableAreaIds.includes(defaultWorkAreaId)) {
    return defaultWorkAreaId
  }
  return delegateableAreaIds[0]
}
