import type {
  EvidenceRef,
  KnowledgeGraphEdge,
  KnowledgeGraphNode,
  KnowledgeGraphSnapshot,
  WorkNode,
  WorkNodeAlignmentCheckpoint,
  WorkNodeAlignmentContract,
  WorkNodeAttentionPoint,
  WorkNodeTaskContract,
} from './types.ts'

type MetadataCarrier = { metadata?: Record<string, unknown> }

export const WORK_NODE_ALIGNMENT_METADATA_KEY = 'alignmentContract'
export const KNOWLEDGE_GRAPH_METADATA_KEY = 'knowledgeGraph'

export function isWorkNodeAlignmentContract(value: unknown): value is WorkNodeAlignmentContract {
  if (!isRecord(value)) return false
  return typeof value.version === 'string'
    && typeof value.scenario === 'string'
    && (value.nodeId === undefined || typeof value.nodeId === 'string')
    && typeof value.objective === 'string'
    && isWorkNodeTaskContract(value.task)
    && Array.isArray(value.attentionPoints)
    && value.attentionPoints.every(isWorkNodeAttentionPoint)
    && Array.isArray(value.checkpoints)
    && value.checkpoints.every(isWorkNodeAlignmentCheckpoint)
    && typeof value.updatedAt === 'string'
    && isOptionalRecord(value.metadata)
}

export function isKnowledgeGraphSnapshot(value: unknown): value is KnowledgeGraphSnapshot {
  if (!isRecord(value)) return false
  return typeof value.version === 'string'
    && typeof value.scenario === 'string'
    && Array.isArray(value.nodes)
    && value.nodes.every(isKnowledgeGraphNode)
    && Array.isArray(value.edges)
    && value.edges.every(isKnowledgeGraphEdge)
    && typeof value.updatedAt === 'string'
    && isOptionalRecord(value.metadata)
}

export function readWorkNodeAlignment(carrier: MetadataCarrier): WorkNodeAlignmentContract | null {
  const value = carrier.metadata?.[WORK_NODE_ALIGNMENT_METADATA_KEY]
  return isWorkNodeAlignmentContract(value) ? cloneJson(value) : null
}

export function writeWorkNodeAlignmentMetadata(
  metadata: Record<string, unknown> | undefined,
  alignment: WorkNodeAlignmentContract | null,
): Record<string, unknown> | undefined {
  return writeMetadataEntry(metadata, WORK_NODE_ALIGNMENT_METADATA_KEY, alignment)
}

export function readKnowledgeGraphSnapshot(carrier: MetadataCarrier): KnowledgeGraphSnapshot | null {
  const value = carrier.metadata?.[KNOWLEDGE_GRAPH_METADATA_KEY]
  return isKnowledgeGraphSnapshot(value) ? cloneJson(value) : null
}

export function writeKnowledgeGraphMetadata(
  metadata: Record<string, unknown> | undefined,
  graph: KnowledgeGraphSnapshot | null,
): Record<string, unknown> | undefined {
  return writeMetadataEntry(metadata, KNOWLEDGE_GRAPH_METADATA_KEY, graph)
}

export function getNodeAttentionPoints(node: Pick<WorkNode, 'metadata'>): WorkNodeAttentionPoint[] {
  return readWorkNodeAlignment(node)?.attentionPoints ?? []
}

function writeMetadataEntry<T>(
  metadata: Record<string, unknown> | undefined,
  key: string,
  value: T | null,
): Record<string, unknown> | undefined {
  const next = metadata ? { ...metadata } : {}
  if (value === null) {
    delete next[key]
    return Object.keys(next).length > 0 ? next : undefined
  }
  next[key] = cloneJson(value)
  return next
}

function isWorkNodeTaskContract(value: unknown): value is WorkNodeTaskContract {
  if (!isRecord(value)) return false
  return typeof value.summary === 'string'
    && isStringArray(value.deliverables)
    && isStringArray(value.upstreamInputs)
    && isStringArray(value.downstreamConsumers)
    && isOptionalStringArray(value.definitionOfDone)
    && isOptionalStringArray(value.relatedGraphNodeIds)
    && isOptionalRecord(value.metadata)
}

function isWorkNodeAttentionPoint(value: unknown): value is WorkNodeAttentionPoint {
  if (!isRecord(value)) return false
  return typeof value.id === 'string'
    && typeof value.title === 'string'
    && isAlignmentSeverity(value.severity)
    && (value.summary === undefined || typeof value.summary === 'string')
    && isOptionalStringArray(value.triggers)
    && isOptionalStringArray(value.requiredActions)
    && isOptionalStringArray(value.relatedNodeIds)
    && isOptionalStringArray(value.relatedAreaIds)
    && isOptionalEvidenceRefArray(value.evidenceRefs)
    && isOptionalRecord(value.metadata)
}

function isWorkNodeAlignmentCheckpoint(value: unknown): value is WorkNodeAlignmentCheckpoint {
  if (!isRecord(value)) return false
  return typeof value.id === 'string'
    && typeof value.title === 'string'
    && isAlignmentCadence(value.cadence)
    && typeof value.producerNodeId === 'string'
    && isStringArray(value.consumerNodeIds)
    && isOptionalStringArray(value.requiredArtifacts)
    && isOptionalStringArray(value.blockedByAttentionIds)
    && isOptionalRecord(value.metadata)
}

function isKnowledgeGraphNode(value: unknown): value is KnowledgeGraphNode {
  if (!isRecord(value)) return false
  return typeof value.id === 'string'
    && isKnowledgeGraphNodeKind(value.kind)
    && typeof value.title === 'string'
    && (value.summary === undefined || typeof value.summary === 'string')
    && isOptionalGraphStatus(value.status)
    && (value.sourceNodeId === undefined || typeof value.sourceNodeId === 'string')
    && (value.sourceAreaId === undefined || typeof value.sourceAreaId === 'string')
    && isOptionalEvidenceRefArray(value.evidenceRefs)
    && isOptionalStringArray(value.tags)
    && isOptionalRecord(value.metadata)
}

function isKnowledgeGraphEdge(value: unknown): value is KnowledgeGraphEdge {
  if (!isRecord(value)) return false
  return typeof value.id === 'string'
    && isKnowledgeGraphEdgeKind(value.kind)
    && typeof value.fromId === 'string'
    && typeof value.toId === 'string'
    && (value.summary === undefined || typeof value.summary === 'string')
    && (value.weight === undefined || typeof value.weight === 'number')
    && isOptionalRecord(value.metadata)
}

function isAlignmentSeverity(value: unknown): boolean {
  return value === 'info' || value === 'watch' || value === 'risk' || value === 'blocker'
}

function isAlignmentCadence(value: unknown): boolean {
  return value === 'manual' || value === 'event' || value === 'daily' || value === 'weekly'
}

function isKnowledgeGraphNodeKind(value: unknown): boolean {
  return value === 'objective'
    || value === 'source'
    || value === 'decision'
    || value === 'constraint'
    || value === 'risk'
    || value === 'attention'
    || value === 'task'
    || value === 'owner'
    || value === 'delivery'
    || value === 'metric'
}

function isKnowledgeGraphEdgeKind(value: unknown): boolean {
  return value === 'depends-on'
    || value === 'derived-from'
    || value === 'evidenced-by'
    || value === 'assigned-to'
    || value === 'blocks'
    || value === 'feeds'
    || value === 'delivers-to'
    || value === 'measures'
    || value === 'mitigates'
    || value === 'supersedes'
    || value === 'belongs-to'
}

function isOptionalGraphStatus(value: unknown): boolean {
  return value === undefined
    || value === 'pending'
    || value === 'active'
    || value === 'blocked'
    || value === 'completed'
    || value === 'failed'
    || value === 'suspended'
    || value === 'revised'
    || value === 'recycled'
    || value === 'draft'
    || value === 'archived'
}

function isOptionalEvidenceRefArray(value: unknown): value is EvidenceRef[] | undefined {
  return value === undefined || (Array.isArray(value) && value.every(isEvidenceRef))
}

function isEvidenceRef(value: unknown): value is EvidenceRef {
  if (!isRecord(value)) return false
  return typeof value.resourceId === 'string'
    && (value.locator === undefined || typeof value.locator === 'string')
    && (value.excerpt === undefined || typeof value.excerpt === 'string')
    && (value.confidence === undefined || typeof value.confidence === 'number')
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string')
}

function isOptionalStringArray(value: unknown): value is string[] | undefined {
  return value === undefined || isStringArray(value)
}

function isOptionalRecord(value: unknown): value is Record<string, unknown> | undefined {
  return value === undefined || isRecord(value)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T
}