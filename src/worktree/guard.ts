import {
  grantCoversResource,
  grantCoversWorkArea,
  grantHasCapability,
} from './capability.ts'
import type {
  WorkAreaAccessDecision,
  WorkAreaAccessRequest,
  WorkTreeState,
} from './types.ts'

export class WorkAreaGuard {
  private readonly getState: () => Pick<WorkTreeState, 'nodes' | 'areas'>

  constructor(getState: () => Pick<WorkTreeState, 'nodes' | 'areas'>) {
    this.getState = getState
  }

  check(request: WorkAreaAccessRequest): WorkAreaAccessDecision {
    const state = this.getState()
    const node = state.nodes[request.nodeId]
    if (!node) {
      return { ...request, allowed: false, reason: `工作节点不存在: ${request.nodeId}` }
    }

    const area = state.areas[request.workAreaId]
    if (!area) {
      return { ...request, allowed: false, reason: `工作区不存在: ${request.workAreaId}` }
    }

    if (!grantCoversWorkArea(node.grant, request.workAreaId)) {
      return { ...request, allowed: false, reason: `节点 ${node.id} 未持有工作区 ${request.workAreaId}` }
    }

    if (!grantHasCapability(node.grant, request.capability)) {
      return { ...request, allowed: false, reason: `节点 ${node.id} 缺少能力 ${request.capability}` }
    }

    if (request.resourceId) {
      const resourceInArea = area.resources.some((resource) => resource.id === request.resourceId)
      if (!resourceInArea) {
        return { ...request, allowed: false, reason: `资源 ${request.resourceId} 不属于工作区 ${request.workAreaId}` }
      }
      if (!grantCoversResource(node.grant, request.resourceId)) {
        return { ...request, allowed: false, reason: `节点 ${node.id} 未持有资源 ${request.resourceId}` }
      }
    }

    return { ...request, allowed: true }
  }

  assertAllowed(request: WorkAreaAccessRequest): void {
    const decision = this.check(request)
    if (!decision.allowed) {
      throw new Error(decision.reason ?? '工作区权限检查未通过')
    }
  }
}