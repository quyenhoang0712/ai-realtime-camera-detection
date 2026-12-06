import type { SpatialAnchorId } from '../spatial/terminalEnvironment'
import type { TeachingActionId } from '../tutor/adaptiveTutor'
import { DEFAULT_INTERNAL_STATE, type PipInternalState } from './internalState'

export const PIP_MEMORY_SCHEMA_VERSION = 2
const MAX_TEACHING_HISTORY = 30
const MAX_VOLUNTARY_FEEDBACK = 50
const MAX_DECISION_LOG = 24

export interface VoluntaryFeedbackRecord {
  timestamp: number
  helpful: boolean
  contextTag: string
}

export interface TeachingHistoryRecord {
  timestamp: number
  topic: string
  style: TeachingActionId
  outcome: 'completed' | 'helpful' | 'neutral'
}

export interface InteractionPatternStats {
  clicks: number
  headPats: number
  hovers: number
  pokeSpams: number
  hideAndSeekFinds: number
  restRequests: number
}

export interface PipLongTermMemoryState {
  memorySchemaVersion: number
  internalState: PipInternalState
  anchorVisits: Partial<Record<SpatialAnchorId, number>>
  interactionPatterns: InteractionPatternStats
  teachingHistory: TeachingHistoryRecord[]
  voluntaryFeedback: VoluntaryFeedbackRecord[]
  preferredGuidanceStyle: TeachingActionId
  lastInteractionMs: number
}

export function createInitialLongTermMemory(nowMs = Date.now()): PipLongTermMemoryState {
  return {
    memorySchemaVersion: PIP_MEMORY_SCHEMA_VERSION,
    internalState: { ...DEFAULT_INTERNAL_STATE },
    anchorVisits: { top_right: 1 },
    interactionPatterns: {
      clicks: 0,
      headPats: 0,
      hovers: 0,
      pokeSpams: 0,
      hideAndSeekFinds: 0,
      restRequests: 0,
    },
    teachingHistory: [],
    voluntaryFeedback: [],
    preferredGuidanceStyle: 'short_hint',
    lastInteractionMs: nowMs,
  }
}

/**
 * Phase 8: Bounded Long-Term Memory with non-destructive schema migration.
 * Never stores passwords, tokens, raw command arguments, or PII.
 */
export class PipLongTermMemory {
  private state: PipLongTermMemoryState

  constructor(nowMs = Date.now()) {
    this.state = createInitialLongTermMemory(nowMs)
  }

  recordAnchorVisit(anchor: SpatialAnchorId): void {
    this.state.anchorVisits[anchor] = (this.state.anchorVisits[anchor] ?? 0) + 1
  }

  recordPattern(kind: keyof InteractionPatternStats, nowMs = Date.now()): void {
    this.state.interactionPatterns[kind] += 1
    this.state.lastInteractionMs = nowMs
  }

  recordTeaching(record: TeachingHistoryRecord): void {
    this.state.teachingHistory.push(record)
    if (this.state.teachingHistory.length > MAX_TEACHING_HISTORY) {
      this.state.teachingHistory.shift()
    }
    if (record.outcome === 'completed' || record.outcome === 'helpful') {
      this.state.preferredGuidanceStyle = record.style
    }
  }

  recordVoluntaryFeedback(helpful: boolean, contextTag: string, nowMs = Date.now()): void {
    this.state.voluntaryFeedback.push({ timestamp: nowMs, helpful, contextTag })
    if (this.state.voluntaryFeedback.length > MAX_VOLUNTARY_FEEDBACK) {
      this.state.voluntaryFeedback.shift()
    }
    this.state.lastInteractionMs = nowMs
  }

  syncInternalState(internal: PipInternalState): void {
    this.state.internalState = { ...internal }
  }

  getTopAnchors(limit = 3): { anchor: SpatialAnchorId; visits: number }[] {
    return (Object.entries(this.state.anchorVisits) as [SpatialAnchorId, number][])
      .sort((a, b) => b[1] - a[1])
      .slice(0, limit)
      .map(([anchor, visits]) => ({ anchor, visits }))
  }

  getState(): PipLongTermMemoryState {
    return structuredClone(this.state)
  }

  reset(nowMs = Date.now()): void {
    this.state = createInitialLongTermMemory(nowMs)
  }

  /**
   * Non-destructive migration from V1/V3 persisted payloads into V4 Schema v2.
   */
  importState(raw: unknown): boolean {
    if (!raw || typeof raw !== 'object') return false
    const d = raw as Partial<PipLongTermMemoryState>
    const migrated = createInitialLongTermMemory(Date.now())

    if (d.internalState && typeof d.internalState === 'object') {
      migrated.internalState = { ...DEFAULT_INTERNAL_STATE, ...d.internalState }
    }
    if (d.anchorVisits && typeof d.anchorVisits === 'object') {
      migrated.anchorVisits = { ...d.anchorVisits }
    }
    if (d.interactionPatterns && typeof d.interactionPatterns === 'object') {
      migrated.interactionPatterns = { ...migrated.interactionPatterns, ...d.interactionPatterns }
    }
    if (Array.isArray(d.teachingHistory)) {
      migrated.teachingHistory = d.teachingHistory.slice(-MAX_TEACHING_HISTORY)
    }
    if (Array.isArray(d.voluntaryFeedback)) {
      migrated.voluntaryFeedback = d.voluntaryFeedback.slice(-MAX_VOLUNTARY_FEEDBACK)
    }
    if (typeof d.preferredGuidanceStyle === 'string') {
      migrated.preferredGuidanceStyle = d.preferredGuidanceStyle as TeachingActionId
    }
    if (typeof d.lastInteractionMs === 'number') {
      migrated.lastInteractionMs = d.lastInteractionMs
    }

    this.state = migrated
    return true
  }
}

export { MAX_DECISION_LOG }
