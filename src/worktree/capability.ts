import type { Capability, CapabilityGrant, CapabilityGrantDraft } from './types.ts'

export const WORKTREE_CAPABILITIES: Capability[] = [
  'read',
  'summarize',
  'index',
  'write',
  'create-task',
  'create-agent',
  'push-card',
  'schedule',
  'delegate',
  'approve',
  'intervene',
  'select-model',
  'edit-providers',
  'edit-models',
]

export function normalizeCapabilityGrant(grant: CapabilityGrantDraft = {}): CapabilityGrant {
  return {
    workAreaIds: uniqueSorted(grant.workAreaIds ?? []),
    capabilities: uniqueSorted(grant.capabilities ?? []),
    resourceIds: grant.resourceIds ? uniqueSorted(grant.resourceIds) : undefined,
    delegateScopes: grant.delegateScopes ? uniqueSorted(grant.delegateScopes) : undefined,
  }
}

export function createRootGrant(areaIds: string[] = []): CapabilityGrant {
  return {
    workAreaIds: uniqueSorted(areaIds),
    capabilities: [...WORKTREE_CAPABILITIES],
    delegateScopes: uniqueSorted(areaIds),
  }
}

export function mergeGrant(base: CapabilityGrant, patch: CapabilityGrantDraft): CapabilityGrant {
  return normalizeCapabilityGrant({
    workAreaIds: patch.workAreaIds ?? base.workAreaIds,
    capabilities: patch.capabilities ?? base.capabilities,
    resourceIds: patch.resourceIds ?? base.resourceIds,
    delegateScopes: patch.delegateScopes ?? base.delegateScopes,
  })
}

export function assertDelegationAllowed(parent: CapabilityGrant, child: CapabilityGrant): void {
  if (!parent.capabilities.includes('delegate')) {
    throw new Error('父节点缺少 delegate 能力，不能创建子工作节点')
  }
  if (!isStringSubset(parent.workAreaIds, child.workAreaIds)) {
    throw new Error('子节点工作区必须是父节点工作区的子集')
  }
  if (!isStringSubset(parent.capabilities, child.capabilities)) {
    throw new Error('子节点能力必须是父节点能力的子集')
  }
  if (!isOptionalResourceSubset(parent.resourceIds, child.resourceIds)) {
    throw new Error('子节点资源范围必须是父节点资源范围的子集')
  }

  const parentDelegateScopes = parent.delegateScopes ?? parent.workAreaIds
  const childDelegateScopes = child.delegateScopes ?? []
  if (!isStringSubset(parentDelegateScopes, childDelegateScopes)) {
    throw new Error('子节点可继续委派的工作区必须落在父节点委派范围内')
  }
  if (!isStringSubset(child.workAreaIds, childDelegateScopes)) {
    throw new Error('子节点不能委派自己未持有的工作区')
  }
}

export function grantHasCapability(grant: CapabilityGrant, capability: Capability): boolean {
  return grant.capabilities.includes(capability)
}

export function grantCoversWorkArea(grant: CapabilityGrant, workAreaId: string): boolean {
  return grant.workAreaIds.includes(workAreaId)
}

export function grantCoversResource(grant: CapabilityGrant, resourceId: string): boolean {
  return grant.resourceIds === undefined || grant.resourceIds.includes(resourceId)
}

export function addWorkAreaToGrant(grant: CapabilityGrant, workAreaId: string): CapabilityGrant {
  return {
    ...grant,
    workAreaIds: uniqueSorted([...grant.workAreaIds, workAreaId]),
    delegateScopes: grant.delegateScopes ? uniqueSorted([...grant.delegateScopes, workAreaId]) : undefined,
  }
}

export function addResourcesToGrant(grant: CapabilityGrant, resourceIds: string[]): CapabilityGrant {
  if (grant.resourceIds === undefined) return grant
  return {
    ...grant,
    resourceIds: uniqueSorted([...grant.resourceIds, ...resourceIds]),
  }
}

function isStringSubset(parent: string[], child: string[]): boolean {
  const parentSet = new Set(parent)
  return child.every((item) => parentSet.has(item))
}

function isOptionalResourceSubset(parent: string[] | undefined, child: string[] | undefined): boolean {
  if (parent === undefined) return true
  if (child === undefined) return false
  return isStringSubset(parent, child)
}

function uniqueSorted<T extends string>(items: T[]): T[] {
  return [...new Set(items)].sort((left, right) => left.localeCompare(right))
}