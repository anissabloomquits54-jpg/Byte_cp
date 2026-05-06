export type WorkTreeStatus = 'draft' | 'active' | 'suspended' | 'archived'

export type WorkProgressStatus =
  | 'pending'
  | 'active'
  | 'blocked'
  | 'completed'
  | 'failed'
  | 'suspended'
  | 'revised'
  | 'recycled'

export type Capability =
  | 'read'
  | 'summarize'
  | 'index'
  | 'write'
  | 'create-task'
  | 'create-agent'
  | 'push-card'
  | 'schedule'
  | 'delegate'
  | 'approve'
  | 'intervene'
  | 'select-model'
  | 'edit-providers'
  | 'edit-models'

export type WorkResourceType =
  | 'feishu-doc'
  | 'feishu-minutes'
  | 'feishu-chat'
  | 'feishu-task'
  | 'local-file'
  | 'cli-event'
  | 'mail'
  | 'calendar'
  | 'custom'

export interface TimeRange {
  from?: string
  to?: string
}

export interface WorkResource {
  id: string
  type: WorkResourceType | (string & {})
  title?: string
  token?: string
  chatId?: string
  taskId?: string
  projectId?: string
  pattern?: string
  uri?: string
  range?: TimeRange
  metadata?: Record<string, unknown>
}

export type WorkResourceDraft = Omit<WorkResource, 'id'> & { id?: string }

export interface EvidencePolicy {
  requireCitation: boolean
  minSources?: number
  allowedSourceTypes?: string[]
}

export interface EvidenceRef {
  resourceId: string
  locator?: string
  excerpt?: string
  confidence?: number
}

export interface WorkProgressAggregate {
  totalChildren: number
  completedChildren: number
  blockedChildren: number
  activeChildren: number
  aggregatePercent: number
}

export interface WorkProgress {
  status: WorkProgressStatus
  percent: number
  summary: string
  blockers: string[]
  updatedAt: string
  aggregate?: WorkProgressAggregate
}

export interface ReportingDuty {
  cadence: 'manual' | 'event' | 'daily' | 'weekly'
  channels: string[]
  nextReportAt?: string
}

export type AlignmentSeverity = 'info' | 'watch' | 'risk' | 'blocker'

export type AlignmentCadence = 'manual' | 'event' | 'daily' | 'weekly'

export interface WorkNodeAttentionPoint {
  id: string
  title: string
  severity: AlignmentSeverity
  summary?: string
  triggers?: string[]
  requiredActions?: string[]
  relatedNodeIds?: string[]
  relatedAreaIds?: string[]
  evidenceRefs?: EvidenceRef[]
  metadata?: Record<string, unknown>
}

export interface WorkNodeTaskContract {
  summary: string
  deliverables: string[]
  upstreamInputs: string[]
  downstreamConsumers: string[]
  definitionOfDone?: string[]
  relatedGraphNodeIds?: string[]
  metadata?: Record<string, unknown>
}

export interface WorkNodeAlignmentCheckpoint {
  id: string
  title: string
  cadence: AlignmentCadence
  producerNodeId: string
  consumerNodeIds: string[]
  requiredArtifacts?: string[]
  blockedByAttentionIds?: string[]
  metadata?: Record<string, unknown>
}

export interface WorkNodeAlignmentContract {
  version: string
  scenario: string
  nodeId?: string
  objective: string
  task: WorkNodeTaskContract
  attentionPoints: WorkNodeAttentionPoint[]
  checkpoints: WorkNodeAlignmentCheckpoint[]
  updatedAt: string
  metadata?: Record<string, unknown>
}

export type KnowledgeGraphNodeKind =
  | 'objective'
  | 'source'
  | 'decision'
  | 'constraint'
  | 'risk'
  | 'attention'
  | 'task'
  | 'owner'
  | 'delivery'
  | 'metric'

export type KnowledgeGraphEdgeKind =
  | 'depends-on'
  | 'derived-from'
  | 'evidenced-by'
  | 'assigned-to'
  | 'blocks'
  | 'feeds'
  | 'delivers-to'
  | 'measures'
  | 'mitigates'
  | 'supersedes'
  | 'belongs-to'

export interface KnowledgeGraphNode {
  id: string
  kind: KnowledgeGraphNodeKind
  title: string
  summary?: string
  status?: WorkProgressStatus | 'draft' | 'archived'
  sourceNodeId?: string
  sourceAreaId?: string
  evidenceRefs?: EvidenceRef[]
  tags?: string[]
  metadata?: Record<string, unknown>
}

export interface KnowledgeGraphEdge {
  id: string
  kind: KnowledgeGraphEdgeKind
  fromId: string
  toId: string
  summary?: string
  weight?: number
  metadata?: Record<string, unknown>
}

export interface KnowledgeGraphSnapshot {
  version: string
  scenario: string
  nodes: KnowledgeGraphNode[]
  edges: KnowledgeGraphEdge[]
  updatedAt: string
  metadata?: Record<string, unknown>
}

export interface WorkArea {
  id: string
  name: string
  resources: WorkResource[]
  ownerNodeId: string
  goal: string
  progress: WorkProgress
  evidencePolicy: EvidencePolicy
  reportingDuty?: ReportingDuty
  metadata?: Record<string, unknown>
  createdAt: string
  updatedAt: string
}

export interface CapabilityGrant {
  workAreaIds: string[]
  capabilities: Capability[]
  /** Undefined means all resources in the granted work areas. */
  resourceIds?: string[]
  /** Undefined means every granted work area may be delegated further. */
  delegateScopes?: string[]
}

export interface CapabilityGrantDraft {
  workAreaIds?: string[]
  capabilities?: Capability[]
  resourceIds?: string[]
  delegateScopes?: string[]
}

export type SupervisorCapability =
  | 'view'
  | 'pause'
  | 'resume'
  | 'revise-goal'
  | 'update-grant'
  | 'recycle'
  | 'user-authorize'
  | 'node-authorize'
  | 'approve'

export interface SupervisorBinding {
  subjectId: string
  subjectType: 'user' | 'group' | 'service'
  capabilities: SupervisorCapability[]
}

export interface WorkNodeDuty {
  management: boolean
  reporting: boolean
  distribution: boolean
  supervised: boolean
}

export interface WorkNode {
  id: string
  name: string
  parentId: string | null
  childrenIds: string[]
  areaAgentId: string
  grant: CapabilityGrant
  goal: string
  progress: WorkProgress
  duties: WorkNodeDuty
  supervisors: SupervisorBinding[]
  metadata?: Record<string, unknown>
  createdAt: string
  updatedAt: string
}

export interface RootServerInfo {
  id: string
  name: string
  mode: 'local' | 'remote'
  endpoint?: string
}

export type ApiProviderDeploymentStatus = 'active' | 'disabled'

export interface ApiProviderDeployment {
  id: string
  ownerNodeId: string
  name: string
  providerKey: string
  providerType: 'openrouter' | 'copilot' | 'openai-compatible' | 'nano-banana' | (string & {})
  source: 'workspace-config' | 'env' | 'manual'
  baseUrl?: string
  defaultModel?: string
  status: ApiProviderDeploymentStatus
  metadata?: Record<string, unknown>
  createdAt: string
  updatedAt: string
}

export interface WorkReport {
  id: string
  nodeId: string
  summary: string
  risks: string[]
  asks: string[]
  evidenceRefs: EvidenceRef[]
  createdAt: string
}

export type PortalVisibility = 'black-box' | 'mapped-subtree'
export type PortalLinkStatus = 'pending-handshake' | 'active' | 'paused' | 'offline' | 'revoked'
export type PortalNodeRole = 'parent' | 'child' | 'parallel'
export type PortalHandshakeStatus = 'pending' | 'verified' | 'rejected' | 'expired'
export type PortalHandshakeAlgorithm = 'sha256-shared-secret-v1'

export interface PortalNodeProperties {
  enabled: boolean
  ip?: string
  port?: number
  endpoint?: string
  handshakeId: string
  userAuthorizationCode?: string
  mailboxSize: number
  localRole: PortalNodeRole
  linkId?: string
  status?: PortalLinkStatus
}

export interface PortalHandshakeState {
  id: string
  algorithm: PortalHandshakeAlgorithm
  status: PortalHandshakeStatus
  challenge: string
  peerLabel?: string
  initiatedAt: string
  verifiedAt?: string
  expiresAt: string
  rejectedReason?: string
}

export interface PortalLink {
  id: string
  localNodeId: string
  remoteTreeId?: string
  remoteRootServerId?: string
  remoteNodeId?: string
  endpoint?: string
  fingerprint?: string
  handshakeId?: string
  userAuthorizationCode?: string
  mailboxSize?: number
  localRole?: PortalNodeRole
  visibility: PortalVisibility
  status: PortalLinkStatus
  handshake?: PortalHandshakeState
  lastSyncedAt?: string
  metadata?: Record<string, unknown>
  createdAt: string
  updatedAt: string
}

export type PortalMessageDirection = 'downlink' | 'uplink'
export type PortalMessageType =
  | 'directive'
  | 'query'
  | 'answer'
  | 'report'
  | 'summary'
  | 'evidence-request'
  | 'access-request'
  | 'access-decision'
  | 'heartbeat'
  | 'sync-ack'

export type PortalMessageStatus = 'queued' | 'sent' | 'acked' | 'applied' | 'rejected' | 'expired'

export interface PortalMessage {
  id: string
  linkId: string
  direction: PortalMessageDirection
  type: PortalMessageType
  fromNodeId: string
  toNodeId: string
  subject?: string
  body: string
  payload?: Record<string, unknown>
  evidenceRefs?: EvidenceRef[]
  causalMessageIds?: string[]
  status: PortalMessageStatus
  createdAt: string
  updatedAt: string
  expiresAt?: string
}

export interface WorkEscalation {
  id: string
  originNodeId: string
  kind: 'generic' | 'access-blocked' | 'progress-blocked'
  reason: string
  suggestedDirective?: NodeDirective
  context?: Record<string, unknown>
  chain: string[]
  status: 'propagating' | 'pending-supervisor' | 'resolved'
  createdAt: string
  updatedAt: string
}

export interface AccessBlockReportInput {
  nodeId: string
  request: WorkAreaAccessRequest
  detail?: string
  suggestedDirective?: NodeDirective
}

export interface ProgressBlockReportInput {
  nodeId: string
  detail?: string
  blockers?: string[]
  suggestedDirective?: NodeDirective
  context?: Record<string, unknown>
}

export interface WorkTreeStoreOptions {
  folderName?: string
}

export type NodeDirective =
  | { type: 'pause'; reason?: string }
  | { type: 'resume'; reason?: string }
  | { type: 'revise-goal'; goal: string; reason?: string }
  | { type: 'update-progress'; progress: Partial<Omit<WorkProgress, 'updatedAt'>>; reason?: string }
  | { type: 'update-grant'; grant: CapabilityGrantDraft; reason?: string }
  | { type: 'recycle'; reason?: string }

export interface ClientSubject {
  id: string
  type: 'user' | 'group' | 'service'
  displayName?: string
}

export interface ClientSession {
  id: string
  subject: ClientSubject
  supervisedRootNodeIds: string[]
  allowedInterventions: SupervisorCapability[]
  createdAt: string
  expiresAt?: string
}

export interface ClientInterventionRequest {
  id: string
  sessionId: string
  subject: ClientSubject
  targetNodeId: string
  directive: NodeDirective
  reason: string
  status: 'queued' | 'accepted' | 'rejected'
  createdAt: string
  resolvedAt?: string
}

export interface ClientNodeView {
  node: WorkNode
  areas: WorkArea[]
  children: WorkNode[]
  pendingInterventions: ClientInterventionRequest[]
}

export type WorkTreeEventType =
  | 'tree_created'
  | 'area_created'
  | 'node_delegated'
  | 'provider_deployed'
  | 'portal_link_created'
  | 'portal_handshake_started'
  | 'portal_handshake_verified'
  | 'portal_message_queued'
  | 'portal_message_status_changed'
  | 'progress_updated'
  | 'report_submitted'
  | 'escalation_requested'
  | 'directive_applied'
  | 'client_session_created'
  | 'client_intervention_queued'

export interface WorkTreeEvent {
  id: string
  type: WorkTreeEventType
  at: string
  nodeId?: string
  parentNodeId?: string
  areaId?: string
  actorId?: string
  data?: Record<string, unknown>
}

export interface WorkTreeState {
  version: string
  id: string
  projectId: string
  name: string
  status: WorkTreeStatus
  rootServer: RootServerInfo
  rootNodeId: string
  nodes: Record<string, WorkNode>
  areas: Record<string, WorkArea>
  providers: Record<string, ApiProviderDeployment>
  reports: Record<string, WorkReport>
  escalations: Record<string, WorkEscalation>
  portalLinks: Record<string, PortalLink>
  portalMessages: Record<string, PortalMessage>
  clientSessions: Record<string, ClientSession>
  pendingInterventions: Record<string, ClientInterventionRequest>
  events: WorkTreeEvent[]
  createdAt: string
  updatedAt: string
}

export interface CreateWorkTreeInput {
  id?: string
  projectId: string
  name: string
  rootServer?: Partial<RootServerInfo>
  rootNode?: {
    id?: string
    name?: string
    areaAgentId?: string
    goal?: string
    grant?: CapabilityGrantDraft
    supervisors?: SupervisorBinding[]
    metadata?: Record<string, unknown>
  }
}

export interface CreateWorkAreaInput {
  id?: string
  name: string
  ownerNodeId?: string
  goal: string
  resources?: WorkResourceDraft[]
  evidencePolicy?: Partial<EvidencePolicy>
  reportingDuty?: ReportingDuty
  metadata?: Record<string, unknown>
}

export interface DelegateWorkNodeInput {
  id?: string
  name: string
  areaAgentId?: string
  grant: CapabilityGrantDraft
  goal: string
  duties?: Partial<WorkNodeDuty>
  supervisors?: SupervisorBinding[]
  metadata?: Record<string, unknown>
}

export interface DeployApiProviderInput {
  id?: string
  name: string
  providerKey: string
  providerType: ApiProviderDeployment['providerType']
  source?: ApiProviderDeployment['source']
  baseUrl?: string
  defaultModel?: string
  status?: ApiProviderDeploymentStatus
  metadata?: Record<string, unknown>
}

export interface CreatePortalLinkInput {
  localNodeId: string
  remoteTreeId?: string
  remoteRootServerId?: string
  remoteNodeId?: string
  endpoint?: string
  fingerprint?: string
  handshakeId?: string
  userAuthorizationCode?: string
  mailboxSize?: number
  localRole?: PortalNodeRole
  visibility?: PortalVisibility
  metadata?: Record<string, unknown>
}

export interface UpdatePortalLinkInput {
  remoteTreeId?: string
  remoteRootServerId?: string
  remoteNodeId?: string
  endpoint?: string
  fingerprint?: string
  handshakeId?: string
  userAuthorizationCode?: string
  mailboxSize?: number
  localRole?: PortalNodeRole
  visibility?: PortalVisibility
  metadata?: Record<string, unknown>
}

export interface CreatePortalNodeInput {
  parentNodeId: string
  name: string
  goal: string
  grant?: CapabilityGrantDraft
  remoteTreeId?: string
  remoteRootServerId?: string
  remoteNodeId?: string
  endpoint?: string
  fingerprint?: string
  handshakeId?: string
  userAuthorizationCode?: string
  mailboxSize?: number
  localRole?: PortalNodeRole
  visibility?: PortalVisibility
  metadata?: Record<string, unknown>
}

export interface StartPortalHandshakeInput {
  peerLabel?: string
  ttlMs?: number
}

export interface VerifyPortalHandshakeInput {
  response: string
  sharedSecret: string
}

export interface QueuePortalMessageInput {
  linkId: string
  direction: PortalMessageDirection
  type: PortalMessageType
  fromNodeId?: string
  toNodeId?: string
  subject?: string
  body: string
  payload?: Record<string, unknown>
  evidenceRefs?: EvidenceRef[]
  causalMessageIds?: string[]
  expiresAt?: string
}

export interface WorkAreaAccessRequest {
  nodeId: string
  workAreaId: string
  capability: Capability
  resourceId?: string
}

export interface WorkAreaAccessDecision extends WorkAreaAccessRequest {
  allowed: boolean
  reason?: string
}

export interface CreateClientSessionInput {
  subject: ClientSubject
  supervisedRootNodeIds: string[]
  allowedInterventions?: SupervisorCapability[]
  expiresAt?: string
}

export interface QueueClientInterventionInput {
  targetNodeId: string
  directive: NodeDirective
  reason: string
}