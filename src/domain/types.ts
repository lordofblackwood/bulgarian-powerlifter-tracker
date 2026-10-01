export const SCHEMA_VERSION = 3 as const

export const LIFT_IDS = ['backSquat', 'benchPress', 'deadlift'] as const
export type LiftId = (typeof LIFT_IDS)[number]

export const LIFT_DISPLAY_NAMES: Record<LiftId, string> = {
  backSquat: 'Back Squat',
  benchPress: 'Bench Press',
  deadlift: 'Deadlift',
}

export const DEFAULT_STARTING_WEIGHTS: Record<LiftId, number> = {
  backSquat: 135,
  benchPress: 220,
  deadlift: 185,
}

/** A browser-local calendar date encoded as YYYY-MM-DD. */
export type LocalDate = string

export type WorkoutResult = 'completed' | 'failed'
export type FailureCause = 'topSingle' | 'backoff' | 'incomplete'
export type DueStatus = 'due' | 'overdue' | 'notDue'

export type DeadliftFrequencyMode =
  | 'dailyUntilFirstFailure'
  | 'every3DaysAfterFirstFailure'

export interface FailureCheckpoint {
  id: string
  weight: number
  restoreVolumeLevel: number
  failureDate: LocalDate
}

export interface BackoffPrescription {
  weight: number | null
  sets: number
  reps: number
  totalReps: number
}

export interface WorkoutPrescription {
  topWeight: number
  topSets: 1
  topReps: 1
  volumeLevel: number
  backoff: BackoffPrescription
}

/** Non-historical state copied into each history entry for a complete audit trail. */
export interface LiftProgramStateSnapshot {
  currentTopWeight: number
  currentVolumeLevel: number
  failureCheckpoints: FailureCheckpoint[]
  nextDueDate: LocalDate
  personalRecord: number | null
  frequencyMode: DeadliftFrequencyMode | null
  firstFailureDate: LocalDate | null
}

export interface WorkoutHistoryEntry {
  /** 1: original ladder; 2: daily squat doubles and bench triples at level zero. */
  prescriptionVersion: 1 | 2
  id: string
  actionSequence: number
  actualResultDate: LocalDate
  liftId: LiftId
  liftDisplayName: string
  result: WorkoutResult
  failureCause: FailureCause | null

  topWeight: number
  volumeLevelUsed: number
  backoffWeight: number | null
  backoffSets: number
  backoffReps: number
  totalBackoffReps: number
  topSingleCompleted: boolean | null
  backoffWorkCompleted: boolean | null

  checkpointStackBefore: FailureCheckpoint[]
  checkpointStackAfter: FailureCheckpoint[]
  checkpointCreated: FailureCheckpoint | null
  checkpointReclaimed: FailureCheckpoint | null

  previousDueDate: LocalDate
  resultingNextDueDate: LocalDate
  dueStatusAtResult: DueStatus
  resultingNextWeight: number
  personalRecordBefore: number | null
  personalRecordAfter: number | null

  deadliftFrequencyModeBefore: DeadliftFrequencyMode | null
  deadliftFrequencyModeAfter: DeadliftFrequencyMode | null
  triggeredDeadliftFrequencyTransition: boolean

  stateBefore: LiftProgramStateSnapshot
  stateAfter: LiftProgramStateSnapshot
}

export interface LiftState {
  id: LiftId
  displayName: string
  currentTopWeight: number
  currentVolumeLevel: number
  failureCheckpoints: FailureCheckpoint[]
  nextDueDate: LocalDate
  personalRecord: number | null
  history: WorkoutHistoryEntry[]
}

export interface DeadliftState extends LiftState {
  id: 'deadlift'
  frequencyMode: DeadliftFrequencyMode
  firstFailureDate: LocalDate | null
}

export interface LiftStates {
  backSquat: LiftState & { id: 'backSquat' }
  benchPress: LiftState & { id: 'benchPress' }
  deadlift: DeadliftState
}

export interface StartingConfiguration {
  startDate: LocalDate
  startingWeights: Record<LiftId, number>
}

export interface AppSettings {
  allowEarlyWorkouts: boolean
}

export interface ArchivedLegacyHistoryEntry {
  id: string
  sourceLiftName: string
  reason: 'zercherSquat' | 'unrecognizedLegacy'
  original: unknown
}

export interface MigrationNote {
  id: string
  message: string
}

export interface AppStateSnapshot {
  schemaVersion: typeof SCHEMA_VERSION
  setupComplete: boolean
  startingConfiguration: StartingConfiguration
  lifts: LiftStates
  settings: AppSettings
  nextActionSequence: number
  archivedLegacyHistory: ArchivedLegacyHistoryEntry[]
  migrationNotes: MigrationNote[]
  activeWorkout: ActiveWorkout | null
  workoutSessions: WorkoutSession[]
}

export type WorkoutOutcome = WorkoutResult | 'skipped'

export interface LoggedLift {
  outcome: WorkoutOutcome
  recordedDate: LocalDate
  before: LiftState | DeadliftState
  historyEntryId: string | null
}

export interface ActiveWorkout {
  date: LocalDate
  liftIds: LiftId[]
  results: Partial<Record<LiftId, LoggedLift>>
}

export interface WorkoutSession {
  id: string
  startedDate: LocalDate
  completedDate: LocalDate
  results: Array<{
    liftId: LiftId
    outcome: WorkoutOutcome
    recordedDate: LocalDate
    prescription: WorkoutPrescription
  }>
}

export interface AppState extends AppStateSnapshot {
  undoSnapshot: AppStateSnapshot | null
}

export interface CreateAppStateOptions {
  startDate?: LocalDate
  startingWeights?: Partial<Record<LiftId, number>>
  settings?: Partial<AppSettings>
}

export interface RecordWorkoutResultInput {
  liftId: LiftId
  result: WorkoutResult
  actualResultDate: LocalDate
  /** Optional failure detail. A completed result is always normalized to true. */
  topSingleCompleted?: boolean
  /** Optional failure detail. Null when no backoff work was prescribed. */
  backoffWorkCompleted?: boolean
  failureCause?: FailureCause
}

export interface WorkoutTransition {
  state: AppState
  historyEntry: WorkoutHistoryEntry
}

export interface HistoryFilters {
  liftId?: LiftId
  result?: WorkoutResult
}

export interface EditableFailureCheckpoint {
  id?: string
  weight: number
  restoreVolumeLevel: number
  failureDate: LocalDate
}

export interface LiftStateCorrection {
  currentTopWeight?: number
  currentVolumeLevel?: number
  nextDueDate?: LocalDate
  failureCheckpoints?: EditableFailureCheckpoint[]
  frequencyMode?: DeadliftFrequencyMode
  firstFailureDate?: LocalDate | null
}

export interface ResetLiftOptions {
  dueDate?: LocalDate
  startingWeight?: number
  updateStartingConfiguration?: boolean
}
