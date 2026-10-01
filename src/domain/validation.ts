import { assertLocalDate } from './dates'
import {
  LIFT_DISPLAY_NAMES,
  LIFT_IDS,
  SCHEMA_VERSION,
  type AppState,
  type AppStateSnapshot,
  type DeadliftFrequencyMode,
  type FailureCause,
  type LiftId,
  type WorkoutResult,
} from './types'
import { assertValidVolumeLevel, assertValidWeight, getBackoffPrescription, getLegacyBackoffPrescription } from './volume'

function assertRecord(value: unknown, field: string): asserts value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new TypeError(`${field} must be an object.`)
  }
}

function assertNonEmptyString(value: unknown, field: string): asserts value is string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new TypeError(`${field} must be a non-empty string.`)
  }
}

function assertBoolean(value: unknown, field: string): asserts value is boolean {
  if (typeof value !== 'boolean') throw new TypeError(`${field} must be a boolean.`)
}

function assertNullableBoolean(value: unknown, field: string): void {
  if (value !== null && typeof value !== 'boolean') {
    throw new TypeError(`${field} must be a boolean or null.`)
  }
}

function assertNullableWeight(value: unknown, field: string): void {
  if (value !== null) assertValidWeight(value, field)
}

function assertNonNegativeInteger(value: unknown, field: string): asserts value is number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new RangeError(`${field} must be a non-negative integer.`)
  }
}

function assertPositiveInteger(value: unknown, field: string): asserts value is number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) {
    throw new RangeError(`${field} must be a positive integer.`)
  }
}

function assertLiftId(value: unknown, field: string): asserts value is LiftId {
  if (!LIFT_IDS.includes(value as LiftId)) throw new RangeError(`${field} is invalid.`)
}

function assertWorkoutResult(value: unknown, field: string): asserts value is WorkoutResult {
  if (value !== 'completed' && value !== 'failed') throw new RangeError(`${field} is invalid.`)
}

function assertFailureCause(value: unknown, field: string): asserts value is FailureCause | null {
  if (value !== null && value !== 'topSingle' && value !== 'backoff' && value !== 'incomplete') {
    throw new RangeError(`${field} is invalid.`)
  }
}

function assertFrequencyMode(
  value: unknown,
  field: string,
): asserts value is DeadliftFrequencyMode | null {
  if (
    value !== null &&
    value !== 'dailyUntilFirstFailure' &&
    value !== 'every3DaysAfterFirstFailure'
  ) {
    throw new RangeError(`${field} is invalid.`)
  }
}

function validateCheckpoint(value: unknown, field: string): void {
  assertRecord(value, field)
  assertNonEmptyString(value.id, `${field}.id`)
  assertValidWeight(value.weight, `${field}.weight`)
  assertValidVolumeLevel(value.restoreVolumeLevel, `${field}.restoreVolumeLevel`)
  assertLocalDate(value.failureDate, `${field}.failureDate`)
}

function validateCheckpointArray(value: unknown, field: string): void {
  if (!Array.isArray(value)) throw new TypeError(`${field} must be an array.`)
  value.forEach((checkpoint, index) => validateCheckpoint(checkpoint, `${field}[${index}]`))

  const records = value as Array<Record<string, unknown>>
  if (new Set(records.map((checkpoint) => checkpoint.id)).size !== records.length) {
    throw new RangeError(`${field} checkpoint IDs must be unique.`)
  }
  if (new Set(records.map((checkpoint) => checkpoint.weight)).size !== records.length) {
    throw new RangeError(`${field} cannot contain duplicate checkpoint weights.`)
  }
}

function validateNullableCheckpoint(value: unknown, field: string): void {
  if (value !== null) validateCheckpoint(value, field)
}

function validateProgramSnapshot(value: unknown, field: string): void {
  assertRecord(value, field)
  assertValidWeight(value.currentTopWeight, `${field}.currentTopWeight`)
  assertValidVolumeLevel(value.currentVolumeLevel, `${field}.currentVolumeLevel`)
  validateCheckpointArray(value.failureCheckpoints, `${field}.failureCheckpoints`)
  assertLocalDate(value.nextDueDate, `${field}.nextDueDate`)
  assertNullableWeight(value.personalRecord, `${field}.personalRecord`)
  assertFrequencyMode(value.frequencyMode, `${field}.frequencyMode`)
  if (value.firstFailureDate !== null) {
    assertLocalDate(value.firstFailureDate, `${field}.firstFailureDate`)
  }
  if (value.frequencyMode === null && value.firstFailureDate !== null) {
    throw new RangeError(`${field} non-deadlift snapshot cannot have a first failure date.`)
  }
  if (value.frequencyMode === 'dailyUntilFirstFailure' && value.firstFailureDate !== null) {
    throw new RangeError(`${field} daily deadlift snapshot cannot have a first failure date.`)
  }
  if (value.frequencyMode === 'every3DaysAfterFirstFailure' && value.firstFailureDate === null) {
    throw new RangeError(`${field} every-three-days snapshot requires a first failure date.`)
  }
}

function validateHistoryEntry(value: unknown, expectedLiftId: LiftId, field: string): number {
  assertRecord(value, field)
  assertNonEmptyString(value.id, `${field}.id`)
  assertPositiveInteger(value.actionSequence, `${field}.actionSequence`)
  assertLocalDate(value.actualResultDate, `${field}.actualResultDate`)
  assertLiftId(value.liftId, `${field}.liftId`)
  if (value.liftId !== expectedLiftId) throw new RangeError(`${field}.liftId does not match its lift.`)
  assertNonEmptyString(value.liftDisplayName, `${field}.liftDisplayName`)
  assertWorkoutResult(value.result, `${field}.result`)
  assertFailureCause(value.failureCause, `${field}.failureCause`)
  if (value.result === 'completed' && value.failureCause !== null) {
    throw new RangeError(`${field} completed workout cannot have a failure cause.`)
  }

  assertValidWeight(value.topWeight, `${field}.topWeight`)
  assertValidVolumeLevel(value.volumeLevelUsed, `${field}.volumeLevelUsed`)
  assertNullableWeight(value.backoffWeight, `${field}.backoffWeight`)
  assertNonNegativeInteger(value.backoffSets, `${field}.backoffSets`)
  assertNonNegativeInteger(value.backoffReps, `${field}.backoffReps`)
  assertNonNegativeInteger(value.totalBackoffReps, `${field}.totalBackoffReps`)
  if (value.prescriptionVersion !== 1 && value.prescriptionVersion !== 2) {
    throw new RangeError(`${field}.prescriptionVersion is invalid.`)
  }
  const expectedBackoff = value.prescriptionVersion === 1
    ? getLegacyBackoffPrescription(value.topWeight, value.volumeLevelUsed)
    : getBackoffPrescription(value.topWeight, value.volumeLevelUsed, expectedLiftId)
  if (
    value.backoffWeight !== expectedBackoff.weight ||
    value.backoffSets !== expectedBackoff.sets ||
    value.backoffReps !== expectedBackoff.reps ||
    value.totalBackoffReps !== expectedBackoff.totalReps
  ) {
    throw new RangeError(`${field} has an invalid backoff prescription.`)
  }
  assertNullableBoolean(value.topSingleCompleted, `${field}.topSingleCompleted`)
  assertNullableBoolean(value.backoffWorkCompleted, `${field}.backoffWorkCompleted`)

  validateCheckpointArray(value.checkpointStackBefore, `${field}.checkpointStackBefore`)
  validateCheckpointArray(value.checkpointStackAfter, `${field}.checkpointStackAfter`)
  validateNullableCheckpoint(value.checkpointCreated, `${field}.checkpointCreated`)
  validateNullableCheckpoint(value.checkpointReclaimed, `${field}.checkpointReclaimed`)
  assertLocalDate(value.previousDueDate, `${field}.previousDueDate`)
  assertLocalDate(value.resultingNextDueDate, `${field}.resultingNextDueDate`)
  if (value.dueStatusAtResult !== 'due' && value.dueStatusAtResult !== 'overdue' && value.dueStatusAtResult !== 'notDue') {
    throw new RangeError(`${field}.dueStatusAtResult is invalid.`)
  }
  assertValidWeight(value.resultingNextWeight, `${field}.resultingNextWeight`)
  assertNullableWeight(value.personalRecordBefore, `${field}.personalRecordBefore`)
  assertNullableWeight(value.personalRecordAfter, `${field}.personalRecordAfter`)
  assertFrequencyMode(value.deadliftFrequencyModeBefore, `${field}.deadliftFrequencyModeBefore`)
  assertFrequencyMode(value.deadliftFrequencyModeAfter, `${field}.deadliftFrequencyModeAfter`)
  assertBoolean(
    value.triggeredDeadliftFrequencyTransition,
    `${field}.triggeredDeadliftFrequencyTransition`,
  )
  validateProgramSnapshot(value.stateBefore, `${field}.stateBefore`)
  validateProgramSnapshot(value.stateAfter, `${field}.stateAfter`)
  return value.actionSequence
}

function validateLift(value: unknown, expectedLiftId: LiftId, field: string): number[] {
  assertRecord(value, field)
  assertLiftId(value.id, `${field}.id`)
  if (value.id !== expectedLiftId) throw new RangeError(`${field}.id is invalid.`)
  if (value.displayName !== LIFT_DISPLAY_NAMES[expectedLiftId]) {
    throw new RangeError(`${field}.displayName is invalid.`)
  }
  assertValidWeight(value.currentTopWeight, `${field}.currentTopWeight`)
  assertValidVolumeLevel(value.currentVolumeLevel, `${field}.currentVolumeLevel`)
  validateCheckpointArray(value.failureCheckpoints, `${field}.failureCheckpoints`)
  assertLocalDate(value.nextDueDate, `${field}.nextDueDate`)
  assertNullableWeight(value.personalRecord, `${field}.personalRecord`)
  if (!Array.isArray(value.history)) throw new TypeError(`${field}.history must be an array.`)

  const sequences = value.history.map((entry, index) =>
    validateHistoryEntry(entry, expectedLiftId, `${field}.history[${index}]`),
  )
  for (let index = 1; index < sequences.length; index += 1) {
    if (sequences[index] <= sequences[index - 1]) {
      throw new RangeError(`${field}.history action sequences must be strictly increasing.`)
    }
  }

  if (expectedLiftId === 'deadlift') {
    assertFrequencyMode(value.frequencyMode, `${field}.frequencyMode`)
    if (value.frequencyMode === null) throw new RangeError(`${field}.frequencyMode is required.`)
    if (value.firstFailureDate !== null) {
      assertLocalDate(value.firstFailureDate, `${field}.firstFailureDate`)
    }
    if (value.frequencyMode === 'dailyUntilFirstFailure' && value.firstFailureDate !== null) {
      throw new RangeError(`${field} daily mode requires a null first failure date.`)
    }
    if (value.frequencyMode === 'every3DaysAfterFirstFailure' && value.firstFailureDate === null) {
      throw new RangeError(`${field} every-three-days mode requires a first failure date.`)
    }
  } else if ('frequencyMode' in value || 'firstFailureDate' in value) {
    throw new RangeError(`${field} cannot contain deadlift frequency fields.`)
  }

  return sequences
}

function validateArchivedLegacyHistory(value: unknown): void {
  if (!Array.isArray(value)) throw new TypeError('archivedLegacyHistory must be an array.')
  value.forEach((entry, index) => {
    const field = `archivedLegacyHistory[${index}]`
    assertRecord(entry, field)
    assertNonEmptyString(entry.id, `${field}.id`)
    assertNonEmptyString(entry.sourceLiftName, `${field}.sourceLiftName`)
    if (entry.reason !== 'zercherSquat' && entry.reason !== 'unrecognizedLegacy') {
      throw new RangeError(`${field}.reason is invalid.`)
    }
    // `original` intentionally accepts any JSON-compatible value.
    if (!('original' in entry)) throw new TypeError(`${field}.original is required.`)
  })
}

function validateMigrationNotes(value: unknown): void {
  if (!Array.isArray(value)) throw new TypeError('migrationNotes must be an array.')
  value.forEach((entry, index) => {
    const field = `migrationNotes[${index}]`
    assertRecord(entry, field)
    assertNonEmptyString(entry.id, `${field}.id`)
    assertNonEmptyString(entry.message, `${field}.message`)
  })
}

function validateWorkoutOutcome(value: unknown, field: string): void {
  if (value !== 'completed' && value !== 'failed' && value !== 'skipped') {
    throw new RangeError(`${field} is invalid.`)
  }
}

function validateWorkoutSessions(value: unknown, field: string): void {
  if (!Array.isArray(value)) throw new TypeError(`${field} must be an array.`)
  const ids = new Set<string>()
  value.forEach((session, index) => {
    const path = `${field}[${index}]`
    assertRecord(session, path)
    assertNonEmptyString(session.id, `${path}.id`)
    if (ids.has(session.id)) throw new RangeError(`${path}.id must be unique.`)
    ids.add(session.id)
    assertLocalDate(session.startedDate, `${path}.startedDate`)
    assertLocalDate(session.completedDate, `${path}.completedDate`)
    if (!Array.isArray(session.results) || session.results.length === 0) {
      throw new TypeError(`${path}.results must contain logged lifts.`)
    }
    const lifts = new Set<LiftId>()
    session.results.forEach((result, resultIndex) => {
      const resultPath = `${path}.results[${resultIndex}]`
      assertRecord(result, resultPath)
      assertLiftId(result.liftId, `${resultPath}.liftId`)
      if (lifts.has(result.liftId)) throw new RangeError(`${resultPath}.liftId must be unique.`)
      lifts.add(result.liftId)
      validateWorkoutOutcome(result.outcome, `${resultPath}.outcome`)
      assertLocalDate(result.recordedDate, `${resultPath}.recordedDate`)
      const prescription = result.prescription
      assertRecord(prescription, `${resultPath}.prescription`)
      assertValidWeight(prescription.topWeight)
      assertValidVolumeLevel(prescription.volumeLevel)
      const expected = getBackoffPrescription(prescription.topWeight, prescription.volumeLevel, result.liftId)
      assertRecord(prescription.backoff, `${resultPath}.prescription.backoff`)
      if (prescription.topSets !== 1 || prescription.topReps !== 1 ||
          prescription.backoff.weight !== expected.weight || prescription.backoff.sets !== expected.sets ||
          prescription.backoff.reps !== expected.reps || prescription.backoff.totalReps !== expected.totalReps) {
        throw new RangeError(`${resultPath} has an invalid prescription.`)
      }
    })
  })
}

function validateActiveWorkout(value: unknown, lifts: Record<string, unknown>, field: string): void {
  if (value === null) return
  assertRecord(value, field)
  assertLocalDate(value.date, `${field}.date`)
  if (!Array.isArray(value.liftIds) || value.liftIds.length === 0) {
    throw new TypeError(`${field}.liftIds must contain lifts.`)
  }
  const ids = value.liftIds
  ids.forEach(id => assertLiftId(id, `${field}.liftIds`))
  if (new Set(ids).size !== ids.length) throw new RangeError(`${field}.liftIds must be unique.`)
  assertRecord(value.results, `${field}.results`)
  for (const [id, result] of Object.entries(value.results)) {
    assertLiftId(id, `${field}.results key`)
    if (!ids.includes(id)) throw new RangeError(`${field} has a result for an excluded lift.`)
    assertRecord(result, `${field}.results.${id}`)
    validateWorkoutOutcome(result.outcome, `${field}.results.${id}.outcome`)
    assertLocalDate(result.recordedDate, `${field}.results.${id}.recordedDate`)
    validateLift(result.before, id, `${field}.results.${id}.before`)
    if (result.outcome === 'skipped') {
      if (result.historyEntryId !== null) throw new RangeError(`${field} skipped lifts cannot have progression history.`)
    } else {
      assertNonEmptyString(result.historyEntryId, `${field}.results.${id}.historyEntryId`)
      const current = lifts[id] as { history: Array<{ id: string; result: string }> }
      const entry = current.history.at(-1)
      if (entry?.id !== result.historyEntryId || entry.result !== result.outcome) {
        throw new RangeError(`${field} result does not match the lift's latest history entry.`)
      }
    }
  }
}

function validateStateCore(value: unknown, field: string): asserts value is AppStateSnapshot {
  assertRecord(value, field)
  if (value.schemaVersion !== SCHEMA_VERSION) {
    throw new RangeError(`${field}.schemaVersion is incompatible.`)
  }
  assertBoolean(value.setupComplete, `${field}.setupComplete`)

  assertRecord(value.startingConfiguration, `${field}.startingConfiguration`)
  assertLocalDate(
    value.startingConfiguration.startDate,
    `${field}.startingConfiguration.startDate`,
  )
  assertRecord(
    value.startingConfiguration.startingWeights,
    `${field}.startingConfiguration.startingWeights`,
  )
  for (const liftId of LIFT_IDS) {
    assertValidWeight(
      value.startingConfiguration.startingWeights[liftId],
      `${field}.startingConfiguration.startingWeights.${liftId}`,
    )
  }

  assertRecord(value.settings, `${field}.settings`)
  assertBoolean(value.settings.allowEarlyWorkouts, `${field}.settings.allowEarlyWorkouts`)
  assertPositiveInteger(value.nextActionSequence, `${field}.nextActionSequence`)
  validateArchivedLegacyHistory(value.archivedLegacyHistory)
  validateMigrationNotes(value.migrationNotes)

  assertRecord(value.lifts, `${field}.lifts`)
  const lifts = value.lifts
  const nextActionSequence = value.nextActionSequence
  const sequences = LIFT_IDS.flatMap((liftId) =>
    validateLift(lifts[liftId], liftId, `${field}.lifts.${liftId}`),
  )
  if (new Set(sequences).size !== sequences.length) {
    throw new RangeError(`${field} action sequences must be globally unique.`)
  }
  if (sequences.some((sequence) => sequence >= nextActionSequence)) {
    throw new RangeError(`${field}.nextActionSequence must exceed every history sequence.`)
  }
  validateActiveWorkout(value.activeWorkout, lifts, `${field}.activeWorkout`)
  validateWorkoutSessions(value.workoutSessions, `${field}.workoutSessions`)
}

export function validateAppState(value: unknown): asserts value is AppState {
  validateStateCore(value, 'App state')
  const record = value as unknown as Record<string, unknown>
  if (record.undoSnapshot !== null) {
    validateStateCore(record.undoSnapshot, 'App state undo snapshot')
  }
}

export function isAppState(value: unknown): value is AppState {
  try {
    validateAppState(value)
    return true
  } catch {
    return false
  }
}
