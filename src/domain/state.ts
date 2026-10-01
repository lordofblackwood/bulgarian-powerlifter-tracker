import { addLocalCalendarDays, assertLocalDate, getDueStatus, todayLocalDate } from './dates'
import {
  DEFAULT_STARTING_WEIGHTS,
  LIFT_DISPLAY_NAMES,
  LIFT_IDS,
  SCHEMA_VERSION,
  type AppState,
  type AppStateSnapshot,
  type CreateAppStateOptions,
  type DeadliftFrequencyMode,
  type DeadliftState,
  type EditableFailureCheckpoint,
  type FailureCause,
  type FailureCheckpoint,
  type HistoryFilters,
  type LiftId,
  type LiftProgramStateSnapshot,
  type LiftState,
  type LiftStateCorrection,
  type LiftStates,
  type LocalDate,
  type RecordWorkoutResultInput,
  type ResetLiftOptions,
  type WorkoutHistoryEntry,
  type WorkoutTransition,
} from './types'
import {
  FAILURE_REDUCTION,
  MINIMUM_WEIGHT,
  SUCCESS_INCREMENT,
  assertValidVolumeLevel,
  assertValidWeight,
  getLiftPrescription,
} from './volume'

function copyCheckpoint(checkpoint: FailureCheckpoint): FailureCheckpoint {
  return { ...checkpoint }
}

function copyCheckpoints(checkpoints: readonly FailureCheckpoint[]): FailureCheckpoint[] {
  return checkpoints.map(copyCheckpoint)
}

function cloneJsonValue<T>(value: T): T {
  return structuredClone(value)
}

export function cloneAppState(state: AppState): AppState {
  return cloneJsonValue(state)
}

export function createAppStateSnapshot(state: AppState): AppStateSnapshot {
  const {
    schemaVersion,
    setupComplete,
    startingConfiguration,
    lifts,
    settings,
    nextActionSequence,
    archivedLegacyHistory,
    migrationNotes,
    activeWorkout,
    workoutSessions,
  } = state

  return cloneJsonValue({
    schemaVersion,
    setupComplete,
    startingConfiguration,
    lifts,
    settings,
    nextActionSequence,
    archivedLegacyHistory,
    migrationNotes,
    activeWorkout,
    workoutSessions,
  })
}

function createBaseLiftState<T extends Exclude<LiftId, 'deadlift'>>(
  id: T,
  startingWeight: number,
  startDate: LocalDate,
): LiftState & { id: T } {
  return {
    id,
    displayName: LIFT_DISPLAY_NAMES[id],
    currentTopWeight: startingWeight,
    currentVolumeLevel: 0,
    failureCheckpoints: [],
    nextDueDate: startDate,
    personalRecord: null,
    history: [],
  }
}

function createDeadliftState(startingWeight: number, startDate: LocalDate): DeadliftState {
  return {
    id: 'deadlift',
    displayName: LIFT_DISPLAY_NAMES.deadlift,
    currentTopWeight: startingWeight,
    currentVolumeLevel: 0,
    failureCheckpoints: [],
    nextDueDate: startDate,
    personalRecord: null,
    history: [],
    frequencyMode: 'dailyUntilFirstFailure',
    firstFailureDate: null,
  }
}

function createState(options: CreateAppStateOptions, setupComplete: boolean): AppState {
  const startDate = options.startDate ?? todayLocalDate()
  assertLocalDate(startDate, 'Program start date')

  const startingWeights = {
    ...DEFAULT_STARTING_WEIGHTS,
    ...options.startingWeights,
  }
  for (const liftId of LIFT_IDS) {
    assertValidWeight(startingWeights[liftId], `${LIFT_DISPLAY_NAMES[liftId]} starting weight`)
  }

  const lifts: LiftStates = {
    backSquat: createBaseLiftState('backSquat', startingWeights.backSquat, startDate),
    benchPress: createBaseLiftState('benchPress', startingWeights.benchPress, startDate),
    deadlift: createDeadliftState(startingWeights.deadlift, startDate),
  }

  return {
    schemaVersion: SCHEMA_VERSION,
    setupComplete,
    startingConfiguration: {
      startDate,
      startingWeights: { ...startingWeights },
    },
    lifts,
    settings: {
      allowEarlyWorkouts: options.settings?.allowEarlyWorkouts ?? true,
    },
    nextActionSequence: 1,
    archivedLegacyHistory: [],
    migrationNotes: [],
    activeWorkout: null,
    workoutSessions: [],
    undoSnapshot: null,
  }
}

export function createInitialAppState(options: CreateAppStateOptions = {}): AppState {
  return createState(options, true)
}

export function createUnconfiguredAppState(today: LocalDate = todayLocalDate()): AppState {
  return createState({ startDate: today }, false)
}

export function getLiftState(state: AppState | AppStateSnapshot, liftId: LiftId): LiftState {
  return state.lifts[liftId]
}

export function isDeadliftState(lift: LiftState): lift is DeadliftState {
  return lift.id === 'deadlift'
}

export function getNextCheckpoint(lift: LiftState): FailureCheckpoint | null {
  const checkpoint = lift.failureCheckpoints.at(-1)
  return checkpoint ? copyCheckpoint(checkpoint) : null
}

export function getHighestUnresolvedCheckpoint(lift: LiftState): FailureCheckpoint | null {
  const checkpoint = lift.failureCheckpoints.reduce<FailureCheckpoint | null>(
    (highest, candidate) => highest === null || candidate.weight > highest.weight ? candidate : highest,
    null,
  )
  return checkpoint ? copyCheckpoint(checkpoint) : null
}

function snapshotLiftState(lift: LiftState): LiftProgramStateSnapshot {
  const deadlift = isDeadliftState(lift) ? lift : null
  return {
    currentTopWeight: lift.currentTopWeight,
    currentVolumeLevel: lift.currentVolumeLevel,
    failureCheckpoints: copyCheckpoints(lift.failureCheckpoints),
    nextDueDate: lift.nextDueDate,
    personalRecord: lift.personalRecord,
    frequencyMode: deadlift?.frequencyMode ?? null,
    firstFailureDate: deadlift?.firstFailureDate ?? null,
  }
}

function validateResultDetails(
  input: RecordWorkoutResultInput,
  hasBackoff: boolean,
): void {
  if (!hasBackoff && input.backoffWorkCompleted !== undefined) {
    throw new RangeError('Backoff completion detail is invalid when no backoff was prescribed.')
  }

  if (input.result === 'completed') {
    if (input.topSingleCompleted === false || input.backoffWorkCompleted === false) {
      throw new RangeError('A completed workout cannot contain an incomplete required portion.')
    }
    if (input.failureCause !== undefined) {
      throw new RangeError('A completed workout cannot have a failure cause.')
    }
    return
  }

  if (input.failureCause === 'backoff' && !hasBackoff) {
    throw new RangeError('Backoff work cannot cause failure when no backoff was prescribed.')
  }
  if (input.failureCause === 'backoff' && input.topSingleCompleted === false) {
    throw new RangeError('A backoff failure requires the top single to have been completed.')
  }
  if (input.failureCause === 'topSingle' && input.topSingleCompleted === true) {
    throw new RangeError('A top-single failure cannot mark the top single completed.')
  }
  if (input.failureCause === 'backoff' && input.backoffWorkCompleted === true) {
    throw new RangeError('A backoff failure cannot mark the backoff work completed.')
  }
  if (input.result === 'failed' && input.backoffWorkCompleted === true) {
    throw new RangeError('A failed workout cannot mark all prescribed backoff work completed.')
  }
  if (input.topSingleCompleted === true && !hasBackoff) {
    throw new RangeError('A failed workout cannot mark its only required portion completed.')
  }
}

function normalizeFailureCause(
  input: RecordWorkoutResultInput,
  hasBackoff: boolean,
): FailureCause | null {
  if (input.result === 'completed') return null
  if (input.failureCause) return input.failureCause
  if (input.topSingleCompleted === false) return 'topSingle'
  if (hasBackoff && input.topSingleCompleted === true && input.backoffWorkCompleted === false) {
    return 'backoff'
  }
  return 'incomplete'
}

function normalizedCompletionDetails(
  input: RecordWorkoutResultInput,
  hasBackoff: boolean,
): { topSingleCompleted: boolean | null; backoffWorkCompleted: boolean | null } {
  if (input.result === 'completed') {
    return {
      topSingleCompleted: true,
      backoffWorkCompleted: hasBackoff ? true : null,
    }
  }

  return {
    topSingleCompleted: input.topSingleCompleted ?? null,
    backoffWorkCompleted: hasBackoff ? (input.backoffWorkCompleted ?? null) : null,
  }
}

function createCheckpoint(
  liftId: LiftId,
  actionSequence: number,
  weight: number,
  restoreVolumeLevel: number,
  failureDate: LocalDate,
): FailureCheckpoint {
  return {
    id: `${liftId}-checkpoint-${actionSequence}`,
    weight,
    restoreVolumeLevel,
    failureDate,
  }
}

function nextDeadliftState(
  lift: LiftState,
  result: RecordWorkoutResultInput['result'],
  resultDate: LocalDate,
): {
  beforeMode: DeadliftFrequencyMode | null
  afterMode: DeadliftFrequencyMode | null
  firstFailureDate: LocalDate | null
  transitioned: boolean
  scheduleInterval: 1 | 3
} {
  if (!isDeadliftState(lift)) {
    return {
      beforeMode: null,
      afterMode: null,
      firstFailureDate: null,
      transitioned: false,
      scheduleInterval: 1,
    }
  }

  const transitioned = result === 'failed' && lift.frequencyMode === 'dailyUntilFirstFailure'
  const afterMode: DeadliftFrequencyMode = transitioned
    ? 'every3DaysAfterFirstFailure'
    : lift.frequencyMode

  return {
    beforeMode: lift.frequencyMode,
    afterMode,
    firstFailureDate: transitioned ? resultDate : lift.firstFailureDate,
    transitioned,
    scheduleInterval: afterMode === 'dailyUntilFirstFailure' ? 1 : 3,
  }
}

/**
 * Applies one completed or failed/incomplete workout without mutating the input.
 * The last checkpoint is always the next checkpoint to reclaim.
 */
export function transitionWorkoutResult(
  state: AppState,
  input: RecordWorkoutResultInput,
): WorkoutTransition {
  if (!LIFT_IDS.includes(input.liftId)) throw new RangeError('Lift is invalid.')
  if (input.result !== 'completed' && input.result !== 'failed') {
    throw new RangeError('Workout result must be completed or failed.')
  }
  assertLocalDate(input.actualResultDate, 'Actual result date')
  if (!Number.isInteger(state.nextActionSequence) || state.nextActionSequence < 1) {
    throw new RangeError('Next action sequence must be a positive integer.')
  }

  const previousLift = state.lifts[input.liftId]
  assertValidWeight(previousLift.currentTopWeight, 'Current top weight')
  assertValidVolumeLevel(previousLift.currentVolumeLevel)
  const prescription = getLiftPrescription(previousLift)
  const hasBackoff = prescription.backoff.sets > 0
  validateResultDetails(input, hasBackoff)

  const beforeState = snapshotLiftState(previousLift)
  const checkpoints = copyCheckpoints(previousLift.failureCheckpoints)
  let checkpointCreated: FailureCheckpoint | null = null
  let checkpointReclaimed: FailureCheckpoint | null = null
  let nextWeight: number
  let nextVolumeLevel: number
  let personalRecord = previousLift.personalRecord

  if (input.result === 'failed') {
    const existingCheckpoint = checkpoints.find(
      (checkpoint) => checkpoint.weight === previousLift.currentTopWeight,
    )
    if (!existingCheckpoint) {
      checkpointCreated = createCheckpoint(
        input.liftId,
        state.nextActionSequence,
        previousLift.currentTopWeight,
        previousLift.currentVolumeLevel,
        input.actualResultDate,
      )
      checkpoints.push(checkpointCreated)
    }

    nextWeight = Math.max(MINIMUM_WEIGHT, previousLift.currentTopWeight - FAILURE_REDUCTION)
    nextVolumeLevel = previousLift.currentVolumeLevel + 1
  } else {
    personalRecord = Math.max(personalRecord ?? 0, previousLift.currentTopWeight)
    nextWeight = previousLift.currentTopWeight + SUCCESS_INCREMENT
    nextVolumeLevel = previousLift.currentVolumeLevel

    const currentCheckpoint = checkpoints.at(-1)
    if (currentCheckpoint?.weight === previousLift.currentTopWeight) {
      checkpointReclaimed = copyCheckpoint(currentCheckpoint)
      checkpoints.pop()
      // Normally the checkpoint workout already uses this level. At the 45-lb
      // floor a retry can carry a higher temporary layer, so restore explicitly.
      nextVolumeLevel = currentCheckpoint.restoreVolumeLevel
    }

    const nextCheckpoint = checkpoints.at(-1)
    if (nextCheckpoint && nextWeight >= nextCheckpoint.weight) {
      nextWeight = nextCheckpoint.weight
      nextVolumeLevel = nextCheckpoint.restoreVolumeLevel
    }
  }

  const deadlift = nextDeadliftState(previousLift, input.result, input.actualResultDate)
  const nextDueDate = addLocalCalendarDays(input.actualResultDate, deadlift.scheduleInterval)

  const nextLiftWithoutHistory: LiftState = {
    ...previousLift,
    currentTopWeight: nextWeight,
    currentVolumeLevel: nextVolumeLevel,
    failureCheckpoints: checkpoints,
    nextDueDate,
    personalRecord,
    ...(isDeadliftState(previousLift)
      ? {
          frequencyMode: deadlift.afterMode as DeadliftFrequencyMode,
          firstFailureDate: deadlift.firstFailureDate,
        }
      : {}),
  }
  const afterState = snapshotLiftState(nextLiftWithoutHistory)
  const completionDetails = normalizedCompletionDetails(input, hasBackoff)

  const historyEntry: WorkoutHistoryEntry = {
    id: `workout-${state.nextActionSequence}`,
    prescriptionVersion: 2,
    actionSequence: state.nextActionSequence,
    actualResultDate: input.actualResultDate,
    liftId: input.liftId,
    liftDisplayName: previousLift.displayName,
    result: input.result,
    failureCause: normalizeFailureCause(input, hasBackoff),
    topWeight: prescription.topWeight,
    volumeLevelUsed: prescription.volumeLevel,
    backoffWeight: prescription.backoff.weight,
    backoffSets: prescription.backoff.sets,
    backoffReps: prescription.backoff.reps,
    totalBackoffReps: prescription.backoff.totalReps,
    ...completionDetails,
    checkpointStackBefore: copyCheckpoints(previousLift.failureCheckpoints),
    checkpointStackAfter: copyCheckpoints(checkpoints),
    checkpointCreated: checkpointCreated ? copyCheckpoint(checkpointCreated) : null,
    checkpointReclaimed: checkpointReclaimed ? copyCheckpoint(checkpointReclaimed) : null,
    previousDueDate: previousLift.nextDueDate,
    resultingNextDueDate: nextDueDate,
    dueStatusAtResult: getDueStatus(previousLift.nextDueDate, input.actualResultDate),
    resultingNextWeight: nextWeight,
    personalRecordBefore: previousLift.personalRecord,
    personalRecordAfter: personalRecord,
    deadliftFrequencyModeBefore: deadlift.beforeMode,
    deadliftFrequencyModeAfter: deadlift.afterMode,
    triggeredDeadliftFrequencyTransition: deadlift.transitioned,
    stateBefore: beforeState,
    stateAfter: afterState,
  }

  const nextLift = {
    ...nextLiftWithoutHistory,
    history: [...previousLift.history, historyEntry],
  }

  const nextState: AppState = {
    ...state,
    lifts: {
      ...state.lifts,
      [input.liftId]: nextLift,
    } as LiftStates,
    nextActionSequence: state.nextActionSequence + 1,
    undoSnapshot: createAppStateSnapshot(state),
  }

  return { state: nextState, historyEntry }
}

export function recordWorkoutResult(
  state: AppState,
  input: RecordWorkoutResultInput,
): AppState {
  return transitionWorkoutResult(state, input).state
}

export function canUndoLastWorkout(state: AppState): boolean {
  return state.undoSnapshot !== null
}

export function undoLastWorkout(state: AppState): AppState {
  if (!state.undoSnapshot) return state
  return {
    ...cloneJsonValue(state.undoSnapshot),
    undoSnapshot: null,
  }
}

export function getCombinedHistory(
  state: AppState | AppStateSnapshot,
  filters: HistoryFilters = {},
): WorkoutHistoryEntry[] {
  return LIFT_IDS.flatMap((liftId) => state.lifts[liftId].history)
    .filter((entry) => filters.liftId === undefined || entry.liftId === filters.liftId)
    .filter((entry) => filters.result === undefined || entry.result === filters.result)
    .sort((left, right) => right.actionSequence - left.actionSequence)
}

function correctedCheckpoints(
  liftId: LiftId,
  checkpoints: readonly EditableFailureCheckpoint[],
): FailureCheckpoint[] {
  const result = checkpoints.map((checkpoint, index) => {
    assertValidWeight(checkpoint.weight, `Checkpoint ${index + 1} weight`)
    assertValidVolumeLevel(
      checkpoint.restoreVolumeLevel,
      `Checkpoint ${index + 1} restore volume level`,
    )
    assertLocalDate(checkpoint.failureDate, `Checkpoint ${index + 1} failure date`)
    return {
      id:
        checkpoint.id?.trim() ||
        `manual-${liftId}-${checkpoint.failureDate}-${checkpoint.weight}-${index + 1}`,
      weight: checkpoint.weight,
      restoreVolumeLevel: checkpoint.restoreVolumeLevel,
      failureDate: checkpoint.failureDate,
    }
  })

  if (new Set(result.map((checkpoint) => checkpoint.id)).size !== result.length) {
    throw new RangeError('Checkpoint IDs must be unique.')
  }
  if (new Set(result.map((checkpoint) => checkpoint.weight)).size !== result.length) {
    throw new RangeError('Only one unresolved checkpoint may exist at a given weight.')
  }
  return result
}

/** Applies a confirmed advanced correction and invalidates any stale workout undo. */
export function correctLiftState(
  state: AppState,
  liftId: LiftId,
  correction: LiftStateCorrection,
): AppState {
  if (state.activeWorkout) throw new RangeError('Complete or reset the current workout before correcting a lift.')
  if (!LIFT_IDS.includes(liftId)) throw new RangeError('Lift is invalid.')
  const previous = state.lifts[liftId]
  const currentTopWeight = correction.currentTopWeight ?? previous.currentTopWeight
  const currentVolumeLevel = correction.currentVolumeLevel ?? previous.currentVolumeLevel
  const nextDueDate = correction.nextDueDate ?? previous.nextDueDate
  assertValidWeight(currentTopWeight, 'Corrected top weight')
  assertValidVolumeLevel(currentVolumeLevel, 'Corrected volume level')
  assertLocalDate(nextDueDate, 'Corrected next due date')

  const failureCheckpoints = correction.failureCheckpoints
    ? correctedCheckpoints(liftId, correction.failureCheckpoints)
    : copyCheckpoints(previous.failureCheckpoints)

  if (liftId !== 'deadlift' && (
    correction.frequencyMode !== undefined || correction.firstFailureDate !== undefined
  )) {
    throw new RangeError('Deadlift frequency fields can only be corrected for deadlift.')
  }

  let nextLift: LiftState = {
    ...previous,
    currentTopWeight,
    currentVolumeLevel,
    failureCheckpoints,
    nextDueDate,
  }

  if (liftId === 'deadlift') {
    const previousDeadlift = previous as DeadliftState
    const frequencyMode = correction.frequencyMode ?? previousDeadlift.frequencyMode
    const firstFailureDate = correction.firstFailureDate === undefined
      ? previousDeadlift.firstFailureDate
      : correction.firstFailureDate

    if (frequencyMode === 'dailyUntilFirstFailure') {
      if (firstFailureDate !== null) {
        throw new RangeError('Daily-until-first-failure mode requires a null first failure date.')
      }
    } else {
      assertLocalDate(firstFailureDate, 'Deadlift first failure date')
    }

    nextLift = {
      ...nextLift,
      id: 'deadlift',
      frequencyMode,
      firstFailureDate,
    } as DeadliftState
  }

  return {
    ...state,
    lifts: { ...state.lifts, [liftId]: nextLift } as LiftStates,
    undoSnapshot: null,
  }
}

/** Resets only one lift; all other lift state and history remain untouched. */
export function resetLift(
  state: AppState,
  liftId: LiftId,
  options: ResetLiftOptions = {},
): AppState {
  if (state.activeWorkout) throw new RangeError('Complete or reset the current workout before resetting a lift.')
  if (!LIFT_IDS.includes(liftId)) throw new RangeError('Lift is invalid.')
  const startingWeight = options.startingWeight
    ?? state.startingConfiguration.startingWeights[liftId]
  const dueDate = options.dueDate ?? state.startingConfiguration.startDate
  assertValidWeight(startingWeight, 'Reset starting weight')
  assertLocalDate(dueDate, 'Reset due date')

  const nextLift = liftId === 'deadlift'
    ? createDeadliftState(startingWeight, dueDate)
    : createBaseLiftState(liftId, startingWeight, dueDate)

  const startingConfiguration = options.updateStartingConfiguration
    ? {
        ...state.startingConfiguration,
        startingWeights: {
          ...state.startingConfiguration.startingWeights,
          [liftId]: startingWeight,
        },
      }
    : state.startingConfiguration

  return {
    ...state,
    startingConfiguration,
    lifts: { ...state.lifts, [liftId]: nextLift } as LiftStates,
    undoSnapshot: null,
  }
}

/** Completely resets the app to first-run setup with fresh defaults. */
export function resetEntireProgram(
  _state: AppState,
  options: CreateAppStateOptions = {},
): AppState {
  return createState({ ...options, startDate: options.startDate ?? todayLocalDate() }, false)
}
