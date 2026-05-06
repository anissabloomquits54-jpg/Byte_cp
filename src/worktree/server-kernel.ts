import { createHash, randomBytes } from 'node:crypto'

import {
  addResourcesToGrant,
  addWorkAreaToGrant,
  assertDelegationAllowed,
  createRootGrant,
  grantHasCapability,
  mergeGrant,
  normalizeCapabilityGrant,
} from './capability.ts'
import { WorkAreaGuard } from './guard.ts'
import type {
  AccessBlockReportInput,
  ApiProviderDeployment,
  CapabilityGrant,
  ClientInterventionRequest,
  ClientNodeView,
  ClientSession,
  CreateClientSessionInput,
  CreatePortalLinkInput,
  CreatePortalNodeInput,
  CreateWorkAreaInput,
  CreateWorkTreeInput,
  DelegateWorkNodeInput,
  DeployApiProviderInput,
  EvidencePolicy,
  NodeDirective,
  PortalHandshakeState,
  PortalLink,
  PortalMessage,
  PortalMessageDirection,
  PortalMessageStatus,
  ProgressBlockReportInput,
  QueuePortalMessageInput,
  QueueClientInterventionInput,
  ReportingDuty,
  RootServerInfo,
  SupervisorCapability,
  WorkArea,
  WorkAreaAccessDecision,
  WorkAreaAccessRequest,
  WorkEscalation,
  WorkNode,
  WorkNodeDuty,
  WorkProgress,
  WorkReport,
  WorkResource,
  WorkResourceDraft,
  WorkTreeEvent,
  WorkTreeEventType,
  WorkTreeState,
  StartPortalHandshakeInput,
  UpdatePortalLinkInput,
  VerifyPortalHandshakeInput,
} from './types.ts'

let generatedIdCounter = 0

export type WorkTreeEventHandler = (event: WorkTreeEvent, state: WorkTreeState) => void

export class WorkTreeServerKernel {
  readonly guard: WorkAreaGuard
  private state: WorkTreeState
  private handlers: WorkTreeEventHandler[] = []

  constructor(state: WorkTreeState) {
    this.state = normalizeRestoredState(cloneState(state))
    this.guard = new WorkAreaGuard(() => this.state)
  }

  static create(input: CreateWorkTreeInput): WorkTreeServerKernel {
    const now = nowIso()
    const rootServer: RootServerInfo = {
      id: input.rootServer?.id ?? generateId('root-server'),
      name: input.rootServer?.name ?? 'local-root-server',
      mode: input.rootServer?.mode ?? 'local',
      endpoint: input.rootServer?.endpoint,
    }
    const rootNodeId = input.rootNode?.id ?? generateId('work-root')
    const rootGrant = normalizeCapabilityGrant(input.rootNode?.grant ?? createRootGrant())
    const rootNode: WorkNode = {
      id: rootNodeId,
      name: input.rootNode?.name ?? 'root-office-agent',
      parentId: null,
      childrenIds: [],
      areaAgentId: input.rootNode?.areaAgentId ?? rootNodeId,
      grant: rootGrant,
      goal: input.rootNode?.goal ?? `托管项目 ${input.name}`,
      progress: createProgress('active', 0, '工作树已创建'),
      duties: createNodeDuty(),
      supervisors: input.rootNode?.supervisors ?? [],
      metadata: input.rootNode?.metadata,
      createdAt: now,
      updatedAt: now,
    }

    const state: WorkTreeState = {
      version: '0.1.0',
      id: input.id ?? generateId('worktree'),
      projectId: input.projectId,
      name: input.name,
      status: 'active',
      rootServer,
      rootNodeId,
      nodes: { [rootNodeId]: rootNode },
      areas: {},
      providers: {},
      reports: {},
      escalations: {},
      portalLinks: {},
      portalMessages: {},
      clientSessions: {},
      pendingInterventions: {},
      events: [],
      createdAt: now,
      updatedAt: now,
    }

    const kernel = new WorkTreeServerKernel(state)
    kernel.recordEvent('tree_created', { nodeId: rootNodeId, data: { projectId: input.projectId } })
    return kernel
  }

  static restore(state: WorkTreeState): WorkTreeServerKernel {
    return new WorkTreeServerKernel(state)
  }

  onEvent(handler: WorkTreeEventHandler): () => void {
    this.handlers.push(handler)
    return () => {
      this.handlers = this.handlers.filter((entry) => entry !== handler)
    }
  }

  snapshot(): WorkTreeState {
    return cloneState(this.state)
  }

  getRootNode(): WorkNode {
    return clone(this.getNodeOrThrow(this.state.rootNodeId))
  }

  getNode(nodeId: string): WorkNode | null {
    const node = this.state.nodes[nodeId]
    return node ? clone(node) : null
  }

  getArea(areaId: string): WorkArea | null {
    const area = this.state.areas[areaId]
    return area ? clone(area) : null
  }

  listChildren(nodeId: string): WorkNode[] {
    const node = this.getNodeOrThrow(nodeId)
    return node.childrenIds.map((childId) => clone(this.getNodeOrThrow(childId)))
  }

  listAreasForNode(nodeId: string): WorkArea[] {
    const node = this.getNodeOrThrow(nodeId)
    return node.grant.workAreaIds.map((areaId) => clone(this.getAreaOrThrow(areaId)))
  }

  getProviderDeployment(providerId: string): ApiProviderDeployment | null {
    const deployment = this.state.providers[providerId]
    return deployment ? clone(deployment) : null
  }

  listProviderDeployments(nodeId?: string): ApiProviderDeployment[] {
    const deployments = Object.values(this.state.providers)
    if (!nodeId) return deployments.map((deployment) => clone(deployment))
    this.getNodeOrThrow(nodeId)
    return deployments
      .filter((deployment) => deployment.ownerNodeId === nodeId)
      .map((deployment) => clone(deployment))
  }

  createWorkArea(input: CreateWorkAreaInput): WorkArea {
    const ownerNodeId = input.ownerNodeId ?? this.state.rootNodeId
    const owner = this.getNodeOrThrow(ownerNodeId)
    const rootNode = this.getNodeOrThrow(this.state.rootNodeId)
    const now = nowIso()
    const areaId = input.id ?? generateId('work-area')
    if (this.state.areas[areaId]) throw new Error(`工作区已存在: ${areaId}`)

    const resources = (input.resources ?? []).map((resource) => normalizeResource(resource))
    const area: WorkArea = {
      id: areaId,
      name: input.name,
      resources,
      ownerNodeId,
      goal: input.goal,
      progress: createProgress('pending', 0, '工作区已登记'),
      evidencePolicy: createEvidencePolicy(input.evidencePolicy),
      reportingDuty: input.reportingDuty,
      metadata: input.metadata,
      createdAt: now,
      updatedAt: now,
    }

    this.state.areas[area.id] = area
    owner.grant = addResourcesToGrant(addWorkAreaToGrant(owner.grant, area.id), resources.map((resource) => resource.id))
    owner.updatedAt = now
    if (rootNode.id !== owner.id) {
      rootNode.grant = addResourcesToGrant(addWorkAreaToGrant(rootNode.grant, area.id), resources.map((resource) => resource.id))
      rootNode.updatedAt = now
    }
    this.touchState(now)
    this.recordEvent('area_created', { nodeId: ownerNodeId, areaId: area.id })
    return clone(area)
  }

  deployApiProvider(nodeId: string, input: DeployApiProviderInput): ApiProviderDeployment {
    this.getNodeOrThrow(nodeId)
    const now = nowIso()
    const deploymentId = input.id ?? generateId('api-provider')
    if (this.state.providers[deploymentId]) throw new Error(`API Provider deployment 已存在: ${deploymentId}`)

    const deployment: ApiProviderDeployment = {
      id: deploymentId,
      ownerNodeId: nodeId,
      name: input.name,
      providerKey: input.providerKey,
      providerType: input.providerType,
      source: input.source ?? 'workspace-config',
      baseUrl: input.baseUrl,
      defaultModel: input.defaultModel,
      status: input.status ?? 'active',
      metadata: input.metadata ? clone(input.metadata) : undefined,
      createdAt: now,
      updatedAt: now,
    }

    this.state.providers[deployment.id] = deployment
    this.touchState(now)
    this.recordEvent('provider_deployed', {
      nodeId,
      data: {
        providerId: deployment.id,
        providerKey: deployment.providerKey,
        providerType: deployment.providerType,
      },
    })
    return clone(deployment)
  }

  delegateNode(parentNodeId: string, input: DelegateWorkNodeInput): WorkNode {
    const parent = this.getNodeOrThrow(parentNodeId)
    const now = nowIso()
    const nodeId = input.id ?? generateId('work-node')
    if (this.state.nodes[nodeId]) throw new Error(`工作节点已存在: ${nodeId}`)

    const childGrant = normalizeCapabilityGrant(input.grant)
    assertDelegationAllowed(parent.grant, childGrant)
    this.assertGrantReferencesExist(childGrant)

    const node: WorkNode = {
      id: nodeId,
      name: input.name,
      parentId: parent.id,
      childrenIds: [],
      areaAgentId: input.areaAgentId ?? `${nodeId}-agent`,
      grant: childGrant,
      goal: input.goal,
      progress: createProgress('pending', 0, '等待启动'),
      duties: createNodeDuty(input.duties),
      supervisors: input.supervisors ?? [],
      metadata: input.metadata,
      createdAt: now,
      updatedAt: now,
    }

    this.state.nodes[node.id] = node
    parent.childrenIds.push(node.id)
    parent.updatedAt = now
    this.refreshAncestorProgress(parent.id)
    this.touchState(now)
    this.recordEvent('node_delegated', { nodeId: node.id, parentNodeId: parent.id })
    return clone(node)
  }

  createPortalNode(input: CreatePortalNodeInput): { node: WorkNode; link: PortalLink } {
    const node = this.delegateNode(input.parentNodeId, {
      name: input.name,
      goal: input.goal,
      grant: input.grant ?? {},
      duties: {
        management: false,
        reporting: true,
        distribution: false,
        supervised: true,
      },
      metadata: {
        ...input.metadata,
        kind: 'portal-node',
      },
    })
    const link = this.createPortalLink({
      localNodeId: node.id,
      remoteTreeId: input.remoteTreeId,
      remoteRootServerId: input.remoteRootServerId,
      remoteNodeId: input.remoteNodeId,
      endpoint: input.endpoint,
      fingerprint: input.fingerprint,
      handshakeId: input.handshakeId,
      userAuthorizationCode: input.userAuthorizationCode,
      mailboxSize: input.mailboxSize,
      localRole: input.localRole,
      visibility: input.visibility,
      metadata: input.metadata,
    })
    return { node: clone(this.getNodeOrThrow(node.id)), link }
  }

  createPortalLink(input: CreatePortalLinkInput): PortalLink {
    const localNode = this.getNodeOrThrow(input.localNodeId)
    const now = nowIso()
    const link: PortalLink = {
      id: generateId('portal-link'),
      localNodeId: localNode.id,
      remoteTreeId: input.remoteTreeId,
      remoteRootServerId: input.remoteRootServerId,
      remoteNodeId: input.remoteNodeId,
      endpoint: input.endpoint,
      fingerprint: input.fingerprint,
      handshakeId: input.handshakeId,
      userAuthorizationCode: input.userAuthorizationCode,
      mailboxSize: input.mailboxSize,
      localRole: input.localRole,
      visibility: input.visibility ?? 'black-box',
      status: 'pending-handshake',
      metadata: input.metadata ? clone(input.metadata) : undefined,
      createdAt: now,
      updatedAt: now,
    }

    this.state.portalLinks[link.id] = link
    localNode.metadata = {
      ...localNode.metadata,
      kind: 'portal-node',
      portalLinkId: link.id,
      portalVisibility: link.visibility,
      remoteTreeId: link.remoteTreeId,
      remoteNodeId: link.remoteNodeId,
    }
    localNode.updatedAt = now
    this.touchState(now)
    this.recordEvent('portal_link_created', { nodeId: localNode.id, data: { linkId: link.id } })
    return clone(link)
  }

  updatePortalLink(linkId: string, input: UpdatePortalLinkInput): PortalLink {
    const link = this.getPortalLinkOrThrow(linkId)
    const localNode = this.getNodeOrThrow(link.localNodeId)
    const now = nowIso()
    if (input.remoteTreeId !== undefined) link.remoteTreeId = input.remoteTreeId || undefined
    if (input.remoteRootServerId !== undefined) link.remoteRootServerId = input.remoteRootServerId || undefined
    if (input.remoteNodeId !== undefined) link.remoteNodeId = input.remoteNodeId || undefined
    if (input.endpoint !== undefined) link.endpoint = input.endpoint || undefined
    if (input.fingerprint !== undefined) link.fingerprint = input.fingerprint || undefined
    if (input.handshakeId !== undefined) link.handshakeId = input.handshakeId || undefined
    if (input.userAuthorizationCode !== undefined) link.userAuthorizationCode = input.userAuthorizationCode || undefined
    if (input.mailboxSize !== undefined) link.mailboxSize = input.mailboxSize
    if (input.localRole !== undefined) link.localRole = input.localRole
    if (input.visibility !== undefined) link.visibility = input.visibility
    if (input.metadata !== undefined) link.metadata = input.metadata ? clone(input.metadata) : undefined
    link.updatedAt = now
    localNode.metadata = {
      ...localNode.metadata,
      kind: 'portal-node',
      portalLinkId: link.id,
      portalVisibility: link.visibility,
      remoteTreeId: link.remoteTreeId,
      remoteNodeId: link.remoteNodeId,
    }
    localNode.updatedAt = now
    this.touchState(now)
    this.recordEvent('directive_applied', { nodeId: localNode.id, data: { directiveType: 'portal-link-update', linkId } })
    return clone(link)
  }

  getPortalLink(linkId: string): PortalLink | null {
    const link = this.state.portalLinks[linkId]
    return link ? clone(link) : null
  }

  listPortalLinks(nodeId?: string): PortalLink[] {
    return Object.values(this.state.portalLinks)
      .filter((link) => !nodeId || link.localNodeId === nodeId)
      .map((link) => clone(link))
  }

  startPortalHandshake(linkId: string, input: StartPortalHandshakeInput = {}): PortalHandshakeState {
    const link = this.getPortalLinkOrThrow(linkId)
    if (link.status === 'revoked') throw new Error(`portal link 已撤销: ${linkId}`)

    const now = nowIso()
    const ttlMs = input.ttlMs && Number.isFinite(input.ttlMs) && input.ttlMs > 0
      ? input.ttlMs
      : 10 * 60 * 1000
    const handshake: PortalHandshakeState = {
      id: generateId('portal-handshake'),
      algorithm: 'sha256-shared-secret-v1',
      status: 'pending',
      challenge: randomBytes(32).toString('base64url'),
      peerLabel: input.peerLabel,
      initiatedAt: now,
      expiresAt: new Date(Date.now() + ttlMs).toISOString(),
    }

    link.handshake = handshake
    link.status = 'pending-handshake'
    link.updatedAt = now
    this.touchState(now)
    this.recordEvent('portal_handshake_started', { nodeId: link.localNodeId, data: { linkId, handshakeId: handshake.id } })
    return clone(handshake)
  }

  verifyPortalHandshake(linkId: string, input: VerifyPortalHandshakeInput): PortalHandshakeState {
    const link = this.getPortalLinkOrThrow(linkId)
    if (!link.handshake) throw new Error(`portal link 尚未启动握手: ${linkId}`)

    const now = nowIso()
    const handshake = link.handshake
    if (new Date(handshake.expiresAt).getTime() <= Date.now()) {
      handshake.status = 'expired'
      handshake.rejectedReason = '握手已过期'
      link.status = 'pending-handshake'
      link.updatedAt = now
      this.touchState(now)
      return clone(handshake)
    }

    const expected = createPortalHandshakeResponse(link.id, handshake.challenge, input.sharedSecret)
    if (expected !== input.response.trim()) {
      handshake.status = 'rejected'
      handshake.rejectedReason = '握手响应不匹配'
      link.updatedAt = now
      this.touchState(now)
      return clone(handshake)
    }

    handshake.status = 'verified'
    handshake.verifiedAt = now
    handshake.rejectedReason = undefined
    link.status = 'active'
    link.updatedAt = now
    this.touchState(now)
    this.recordEvent('portal_handshake_verified', { nodeId: link.localNodeId, data: { linkId, handshakeId: handshake.id } })
    return clone(handshake)
  }

  queuePortalMessage(input: QueuePortalMessageInput): PortalMessage {
    const link = this.getPortalLinkOrThrow(input.linkId)
    const now = nowIso()
    const fromNodeId = input.fromNodeId ?? (input.direction === 'downlink' ? link.localNodeId : link.remoteNodeId ?? 'remote-node')
    const toNodeId = input.toNodeId ?? (input.direction === 'downlink' ? link.remoteNodeId ?? 'remote-node' : link.localNodeId)
    const message: PortalMessage = {
      id: generateId('portal-message'),
      linkId: link.id,
      direction: input.direction,
      type: input.type,
      fromNodeId,
      toNodeId,
      subject: input.subject,
      body: input.body,
      payload: input.payload ? clone(input.payload) : undefined,
      evidenceRefs: input.evidenceRefs ? input.evidenceRefs.map((ref) => ({ ...ref })) : undefined,
      causalMessageIds: input.causalMessageIds ? [...input.causalMessageIds] : undefined,
      status: 'queued',
      createdAt: now,
      updatedAt: now,
      expiresAt: input.expiresAt,
    }

    this.state.portalMessages[message.id] = message
    link.updatedAt = now
    this.touchState(now)
    this.recordEvent('portal_message_queued', {
      nodeId: link.localNodeId,
      data: { linkId: link.id, messageId: message.id, direction: message.direction, type: message.type },
    })
    return clone(message)
  }

  listPortalMessages(filter: { linkId?: string; direction?: PortalMessageDirection; status?: PortalMessageStatus } = {}): PortalMessage[] {
    return Object.values(this.state.portalMessages)
      .filter((message) => !filter.linkId || message.linkId === filter.linkId)
      .filter((message) => !filter.direction || message.direction === filter.direction)
      .filter((message) => !filter.status || message.status === filter.status)
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      .map((message) => clone(message))
  }

  markPortalMessage(messageId: string, status: PortalMessageStatus): PortalMessage {
    const message = this.state.portalMessages[messageId]
    if (!message) throw new Error(`portal message 不存在: ${messageId}`)
    message.status = status
    message.updatedAt = nowIso()
    this.touchState(message.updatedAt)
    this.recordEvent('portal_message_status_changed', {
      nodeId: this.state.portalLinks[message.linkId]?.localNodeId,
      data: { linkId: message.linkId, messageId: message.id, status },
    })
    return clone(message)
  }

  checkAccess(request: WorkAreaAccessRequest): WorkAreaAccessDecision {
    return this.guard.check(request)
  }

  assertAccess(request: WorkAreaAccessRequest): void {
    this.guard.assertAllowed(request)
  }

  updateNodeProgress(nodeId: string, patch: Partial<Omit<WorkProgress, 'updatedAt'>>): WorkProgress {
    const node = this.getNodeOrThrow(nodeId)
    const next = normalizeProgressPatch(node.progress, patch)
    node.progress = next
    node.updatedAt = next.updatedAt
    this.refreshAncestorProgress(node.parentId)
    this.touchState(next.updatedAt)
    this.recordEvent('progress_updated', { nodeId, data: { status: next.status, percent: next.percent } })
    return clone(next)
  }

  patchNodeMetadata(nodeId: string, patch: Record<string, unknown>): WorkNode {
    const node = this.getNodeOrThrow(nodeId)
    const now = nowIso()
    node.metadata = {
      ...(node.metadata ?? {}),
      ...clone(patch),
    }
    node.updatedAt = now
    this.touchState(now)
    this.recordEvent('directive_applied', { nodeId, data: { directiveType: 'metadata-update' } })
    return clone(node)
  }

  replaceNodeMetadata(nodeId: string, metadata: Record<string, unknown> | undefined): WorkNode {
    const node = this.getNodeOrThrow(nodeId)
    const now = nowIso()
    node.metadata = metadata ? clone(metadata) : undefined
    node.updatedAt = now
    this.touchState(now)
    this.recordEvent('directive_applied', { nodeId, data: { directiveType: 'metadata-replace' } })
    return clone(node)
  }

  submitReport(nodeId: string, input: Omit<WorkReport, 'id' | 'nodeId' | 'createdAt'>): WorkReport {
    this.getNodeOrThrow(nodeId)
    const report: WorkReport = {
      id: generateId('report'),
      nodeId,
      summary: input.summary,
      risks: [...input.risks],
      asks: [...input.asks],
      evidenceRefs: input.evidenceRefs.map((ref) => ({ ...ref })),
      createdAt: nowIso(),
    }
    this.state.reports[report.id] = report
    this.touchState(report.createdAt)
    this.recordEvent('report_submitted', { nodeId, data: { reportId: report.id, asks: report.asks.length } })
    return clone(report)
  }

  requestEscalation(
    nodeId: string,
    input: {
      reason: string
      suggestedDirective?: NodeDirective
      kind?: WorkEscalation['kind']
      context?: Record<string, unknown>
      blockers?: string[]
    },
  ): WorkEscalation {
    this.getNodeOrThrow(nodeId)
    const chain = this.buildAncestorChain(nodeId)
    const now = nowIso()
    const escalation: WorkEscalation = {
      id: generateId('escalation'),
      originNodeId: nodeId,
      kind: input.kind ?? 'generic',
      reason: input.reason,
      suggestedDirective: input.suggestedDirective,
      context: input.context ? clone(input.context) : undefined,
      chain,
      status: this.chainHasSupervisor(chain) ? 'pending-supervisor' : 'propagating',
      createdAt: now,
      updatedAt: now,
    }

    this.state.escalations[escalation.id] = escalation
    this.updateNodeProgress(nodeId, {
      status: 'blocked',
      blockers: input.blockers && input.blockers.length > 0 ? [...input.blockers] : [input.reason],
    })
    this.recordEvent('escalation_requested', { nodeId, data: { escalationId: escalation.id, chain } })
    return clone(escalation)
  }

  reportAccessBlock(input: AccessBlockReportInput): WorkEscalation {
    const decision = this.checkAccess(input.request)
    if (decision.allowed) {
      throw new Error('访问检查已通过，不能创建 access-blocked 反向报告')
    }

    const reason = input.detail
      ?? `子节点访问受阻: node=${input.request.nodeId} area=${input.request.workAreaId} capability=${input.request.capability}${input.request.resourceId ? ` resource=${input.request.resourceId}` : ''} reason=${decision.reason ?? 'unknown'}`

    return this.requestEscalation(input.nodeId, {
      kind: 'access-blocked',
      reason,
      suggestedDirective: input.suggestedDirective,
      context: {
        blockedRequest: input.request,
        deniedReason: decision.reason,
      },
    })
  }

  reportProgressBlock(input: ProgressBlockReportInput): WorkEscalation {
    const node = this.getNodeOrThrow(input.nodeId)
    const blockers = [...new Set((input.blockers ?? node.progress.blockers).map((entry) => entry.trim()).filter(Boolean))]
    const reason = input.detail
      ?? (blockers.length > 0
        ? `子节点任务推进受阻: ${blockers.join('；')}`
        : `子节点任务推进受阻: node=${node.id} goal=${node.goal}`)

    return this.requestEscalation(input.nodeId, {
      kind: 'progress-blocked',
      reason,
      blockers,
      suggestedDirective: input.suggestedDirective,
      context: {
        progress: clone(node.progress),
        blockers,
        ...(input.context ? clone(input.context) : {}),
      },
    })
  }

  applyNodeDirective(sourceNodeId: string, targetNodeId: string, directive: NodeDirective): WorkNode {
    this.assertCanIntervene(sourceNodeId, targetNodeId)
    const target = this.getNodeOrThrow(targetNodeId)
    const source = this.getNodeOrThrow(sourceNodeId)
    const now = nowIso()

    switch (directive.type) {
      case 'pause':
        target.progress = normalizeProgressPatch(target.progress, { status: 'suspended', summary: directive.reason ?? target.progress.summary })
        break
      case 'resume':
        target.progress = normalizeProgressPatch(target.progress, { status: 'active', summary: directive.reason ?? target.progress.summary })
        break
      case 'revise-goal':
        target.goal = directive.goal
        target.progress = normalizeProgressPatch(target.progress, { status: 'revised', summary: directive.reason ?? '目标已由上级节点修订' })
        break
      case 'update-progress':
        target.progress = normalizeProgressPatch(target.progress, directive.progress)
        break
      case 'update-grant': {
        const nextGrant = mergeGrant(target.grant, directive.grant)
        assertDelegationAllowed(source.grant, nextGrant)
        this.assertGrantReferencesExist(nextGrant)
        target.grant = nextGrant
        break
      }
      case 'recycle':
        target.progress = normalizeProgressPatch(target.progress, { status: 'recycled', summary: directive.reason ?? '节点已回收' })
        break
    }

    target.updatedAt = now
    this.refreshAncestorProgress(target.parentId)
    this.touchState(now)
    this.recordEvent('directive_applied', { nodeId: target.id, parentNodeId: source.id, data: { directiveType: directive.type } })
    return clone(target)
  }

  createClientSession(input: CreateClientSessionInput): ClientSession {
    for (const nodeId of input.supervisedRootNodeIds) this.getNodeOrThrow(nodeId)
    const now = nowIso()
    const session: ClientSession = {
      id: generateId('client-session'),
      subject: { ...input.subject },
      supervisedRootNodeIds: [...new Set(input.supervisedRootNodeIds)],
      allowedInterventions: input.allowedInterventions ?? ['view'],
      createdAt: now,
      expiresAt: input.expiresAt,
    }
    this.state.clientSessions[session.id] = session
    this.touchState(now)
    this.recordEvent('client_session_created', { actorId: input.subject.id, data: { sessionId: session.id } })
    return clone(session)
  }

  getClientNodeView(sessionId: string, nodeId: string): ClientNodeView | null {
    const session = this.getClientSessionOrThrow(sessionId)
    if (!this.clientCanReach(session, nodeId)) return null
    const node = this.getNodeOrThrow(nodeId)
    return {
      node: clone(node),
      areas: node.grant.workAreaIds.map((areaId) => clone(this.getAreaOrThrow(areaId))),
      children: node.childrenIds.map((childId) => clone(this.getNodeOrThrow(childId))),
      pendingInterventions: Object.values(this.state.pendingInterventions)
        .filter((request) => request.targetNodeId === nodeId && request.status === 'queued')
        .map((request) => clone(request)),
    }
  }

  queueClientIntervention(sessionId: string, input: QueueClientInterventionInput): ClientInterventionRequest {
    const session = this.getClientSessionOrThrow(sessionId)
    if (!this.clientCanReach(session, input.targetNodeId)) {
      throw new Error('当前 client session 无法访问目标节点')
    }
    const requiredCapability = directiveToSupervisorCapability(input.directive)
    if (!session.allowedInterventions.includes(requiredCapability)) {
      throw new Error(`当前 client session 未开放 ${requiredCapability} 介入接口`)
    }

    const now = nowIso()
    const request: ClientInterventionRequest = {
      id: generateId('client-intervention'),
      sessionId,
      subject: { ...session.subject },
      targetNodeId: input.targetNodeId,
      directive: clone(input.directive),
      reason: input.reason,
      status: 'queued',
      createdAt: now,
    }
    this.state.pendingInterventions[request.id] = request
    this.touchState(now)
    this.recordEvent('client_intervention_queued', {
      nodeId: input.targetNodeId,
      actorId: session.subject.id,
      data: { requestId: request.id, directiveType: input.directive.type },
    })
    return clone(request)
  }

  listPendingClientInterventions(): ClientInterventionRequest[] {
    return Object.values(this.state.pendingInterventions)
      .filter((request) => request.status === 'queued')
      .map((request) => clone(request))
  }

  private assertGrantReferencesExist(grant: CapabilityGrant): void {
    for (const areaId of grant.workAreaIds) this.getAreaOrThrow(areaId)
    for (const delegateAreaId of grant.delegateScopes ?? []) {
      if (!grant.workAreaIds.includes(delegateAreaId)) {
        throw new Error(`委派范围 ${delegateAreaId} 不在节点持有工作区内`)
      }
    }
    if (!grant.resourceIds) return
    const availableResourceIds = new Set(
      grant.workAreaIds.flatMap((areaId) => this.getAreaOrThrow(areaId).resources.map((resource) => resource.id)),
    )
    for (const resourceId of grant.resourceIds) {
      if (!availableResourceIds.has(resourceId)) throw new Error(`资源不属于授权工作区: ${resourceId}`)
    }
  }

  private assertCanIntervene(sourceNodeId: string, targetNodeId: string): void {
    const source = this.getNodeOrThrow(sourceNodeId)
    this.getNodeOrThrow(targetNodeId)
    if (sourceNodeId !== targetNodeId && !this.isAncestorOf(sourceNodeId, targetNodeId)) {
      throw new Error('只有目标节点自身或其祖先节点可以下发指令')
    }
    if (sourceNodeId !== this.state.rootNodeId && !grantHasCapability(source.grant, 'intervene')) {
      throw new Error(`节点 ${sourceNodeId} 缺少 intervene 能力`)
    }
  }

  private refreshAncestorProgress(startNodeId: string | null): void {
    let currentId = startNodeId
    while (currentId) {
      const node = this.getNodeOrThrow(currentId)
      const children = node.childrenIds.map((childId) => this.getNodeOrThrow(childId))
      if (children.length > 0) {
        const aggregatePercent = Math.round(children.reduce((sum, child) => sum + child.progress.percent, 0) / children.length)
        const completedChildren = children.filter((child) => child.progress.status === 'completed').length
        const blockedChildren = children.filter((child) => child.progress.status === 'blocked').length
        const activeChildren = children.filter((child) => child.progress.status === 'active' || child.progress.status === 'revised').length
        node.progress = {
          ...node.progress,
          status: blockedChildren > 0
            ? 'blocked'
            : completedChildren === children.length
              ? 'completed'
              : activeChildren > 0
                ? 'active'
                : node.progress.status,
          percent: aggregatePercent,
          updatedAt: nowIso(),
          aggregate: {
            totalChildren: children.length,
            completedChildren,
            blockedChildren,
            activeChildren,
            aggregatePercent,
          },
        }
        node.updatedAt = node.progress.updatedAt
      }
      currentId = node.parentId
    }
  }

  private buildAncestorChain(nodeId: string): string[] {
    const chain: string[] = []
    let current: WorkNode | null = this.getNodeOrThrow(nodeId)
    while (current) {
      chain.push(current.id)
      current = current.parentId ? this.getNodeOrThrow(current.parentId) : null
    }
    return chain
  }

  private chainHasSupervisor(chain: string[]): boolean {
    return chain.some((nodeId) => this.getNodeOrThrow(nodeId).supervisors.length > 0)
  }

  private isAncestorOf(ancestorNodeId: string, nodeId: string): boolean {
    let current = this.getNodeOrThrow(nodeId)
    while (current.parentId) {
      if (current.parentId === ancestorNodeId) return true
      current = this.getNodeOrThrow(current.parentId)
    }
    return false
  }

  private clientCanReach(session: ClientSession, nodeId: string): boolean {
    return session.supervisedRootNodeIds.some((rootNodeId) => rootNodeId === nodeId || this.isAncestorOf(rootNodeId, nodeId))
  }

  private getClientSessionOrThrow(sessionId: string): ClientSession {
    const session = this.state.clientSessions[sessionId]
    if (!session) throw new Error(`client session 不存在: ${sessionId}`)
    if (session.expiresAt && new Date(session.expiresAt).getTime() <= Date.now()) {
      throw new Error(`client session 已过期: ${sessionId}`)
    }
    return session
  }

  private getPortalLinkOrThrow(linkId: string): PortalLink {
    const link = this.state.portalLinks[linkId]
    if (!link) throw new Error(`portal link 不存在: ${linkId}`)
    return link
  }

  private getNodeOrThrow(nodeId: string): WorkNode {
    const node = this.state.nodes[nodeId]
    if (!node) throw new Error(`工作节点不存在: ${nodeId}`)
    return node
  }

  private getAreaOrThrow(areaId: string): WorkArea {
    const area = this.state.areas[areaId]
    if (!area) throw new Error(`工作区不存在: ${areaId}`)
    return area
  }

  private touchState(at = nowIso()): void {
    this.state.updatedAt = at
  }

  private recordEvent(
    type: WorkTreeEventType,
    input: Omit<WorkTreeEvent, 'id' | 'type' | 'at'> = {},
  ): void {
    const event: WorkTreeEvent = {
      id: generateId('worktree-event'),
      type,
      at: nowIso(),
      ...input,
    }
    this.state.events.push(event)
    this.touchState(event.at)
    for (const handler of this.handlers) handler(clone(event), this.snapshot())
  }
}

export function createPortalHandshakeResponse(linkId: string, challenge: string, sharedSecret: string): string {
  return createHash('sha256')
    .update(`${linkId}:${challenge}:${sharedSecret.trim()}`)
    .digest('hex')
}

function createProgress(status: WorkProgress['status'], percent: number, summary: string): WorkProgress {
  return {
    status,
    percent: clampPercent(percent),
    summary,
    blockers: [],
    updatedAt: nowIso(),
  }
}

function normalizeProgressPatch(
  current: WorkProgress,
  patch: Partial<Omit<WorkProgress, 'updatedAt'>>,
): WorkProgress {
  return {
    ...current,
    ...patch,
    percent: clampPercent(patch.percent ?? current.percent),
    blockers: patch.blockers ? [...patch.blockers] : current.blockers,
    aggregate: patch.aggregate ? { ...patch.aggregate } : current.aggregate,
    updatedAt: nowIso(),
  }
}

function createEvidencePolicy(patch?: Partial<EvidencePolicy>): EvidencePolicy {
  return {
    requireCitation: patch?.requireCitation ?? true,
    minSources: patch?.minSources,
    allowedSourceTypes: patch?.allowedSourceTypes ? [...patch.allowedSourceTypes] : undefined,
  }
}

function createNodeDuty(patch: Partial<WorkNodeDuty> = {}): WorkNodeDuty {
  return {
    management: patch.management ?? true,
    reporting: patch.reporting ?? true,
    distribution: patch.distribution ?? true,
    supervised: patch.supervised ?? true,
  }
}

function normalizeResource(resource: WorkResourceDraft): WorkResource {
  return {
    ...resource,
    id: resource.id ?? generateId('work-resource'),
    metadata: resource.metadata ? { ...resource.metadata } : undefined,
  }
}

function directiveToSupervisorCapability(directive: NodeDirective): SupervisorCapability {
  switch (directive.type) {
    case 'pause': return 'pause'
    case 'resume': return 'resume'
    case 'revise-goal': return 'revise-goal'
    case 'update-grant': return 'update-grant'
    case 'recycle': return 'recycle'
    case 'update-progress': return 'approve'
  }
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0
  return Math.max(0, Math.min(100, Math.round(value)))
}

function nowIso(): string {
  return new Date().toISOString()
}

function generateId(prefix: string): string {
  generatedIdCounter += 1
  return `${prefix}-${Date.now()}-${generatedIdCounter}`
}

function cloneState(state: WorkTreeState): WorkTreeState {
  return clone(state)
}

function normalizeRestoredState(state: WorkTreeState): WorkTreeState {
  const normalized = {
    ...state,
    portalLinks: state.portalLinks ?? {},
    portalMessages: state.portalMessages ?? {},
    clientSessions: state.clientSessions ?? {},
    pendingInterventions: state.pendingInterventions ?? {},
    events: state.events ?? [],
  }
  const rootNode = normalized.nodes[normalized.rootNodeId]
  if (rootNode) {
    rootNode.grant = createRootGrant(Object.keys(normalized.areas ?? {}))
  }
  return normalized
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}