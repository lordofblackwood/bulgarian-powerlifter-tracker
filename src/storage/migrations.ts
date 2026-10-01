import {
  DEFAULT_STARTING_WEIGHTS,
  LIFT_DISPLAY_NAMES,
  SCHEMA_VERSION,
  createAppStateSnapshot,
  getLegacyBackoffPrescription,
  getDueStatus,
  isAppState,
  isLocalDate,
  type AppState,
  type AppStateSnapshot,
  type ArchivedLegacyHistoryEntry,
  type DeadliftFrequencyMode,
  type FailureCause,
  type FailureCheckpoint,
  type LiftId,
  type LiftProgramStateSnapshot,
  type LiftState,
  type LocalDate,
  type MigrationNote,
  type WorkoutHistoryEntry,
  type WorkoutResult,
} from '../domain'

type UnknownRecord = Record<string, unknown>

export interface StateMigrationResult {
  state: AppState
  sourceSchemaVersion: number | null
  warnings: string[]
}

interface HistoryMigrationResult {
  history: WorkoutHistoryEntry[]
  archived: ArchivedLegacyHistoryEntry[]
}

interface MigrationContext {
  archiveCounter: number
  checkpointCounter: number
  historyCounter: number
  noteCounter: number
}

const LEGACY_WEEKLY_PLANNER_NAME = 'Bulgarian Powerlifting 2.0 Lite weekly planner'

function isRecord(value: unknown): value is UnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function hasOwn(record: UnknownRecord, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key)
}

function firstDefined(record: UnknownRecord, keys: readonly string[]): unknown {
  for (const key of keys) {
    if (hasOwn(record, key) && record[key] !== undefined) return record[key]
  }
  return undefined
}

function firstRecord(record: UnknownRecord, keys: readonly string[]): UnknownRecord | undefined {
  const value = firstDefined(record, keys)
  return isRecord(value) ? value : undefined
}

function finiteNumber(...values: unknown[]): number | undefined {
  return values.find(
    (value): value is number => typeof value === 'number' && Number.isFinite(value),
  )
}

function validWeight(...values: unknown[]): number | undefined {
  return values.find(
    (value): value is number =>
      typeof value === 'number' && Number.isFinite(value) && value >= 45,
  )
}

function validVolume(...values: unknown[]): number | undefined {
  return values.find(
    (value): value is number =>
      typeof value === 'number' && Number.isInteger(value) && value >= 0,
  )
}

function validPositiveInteger(...values: unknown[]): number | undefined {
  return values.find(
    (value): value is number =>
      typeof value === 'number' && Number.isInteger(value) && value > 0,
  )
}

function validDate(...values: unknown[]): LocalDate | undefined {
  return values.find(isLocalDate)
}

function validNullablePr(value: unknown): number | null | undefined {
  if (value === null) return null
  return validWeight(value)
}

function nonEmptyString(...values: unknown[]): string | undefined {
  return values.find(
    (value): value is string => typeof value === 'string' && value.trim().length > 0,
  )
}

function jsonSafeCopy(value: unknown): unknown {
  try {
    return JSON.parse(JSON.stringify(value)) as unknown
  } catch {
    return String(value)
  }
}

function createBaseState(today: LocalDate): AppState {
  const createLift = <T extends LiftId>(id: T): LiftState & { id: T } => ({
    id,
    displayName: LIFT_DISPLAY_NAMES[id],
    currentTopWeight: DEFAULT_STARTING_WEIGHTS[id],
    currentVolumeLevel: 0,
    failureCheckpoints: [],
    nextDueDate: today,
    personalRecord: null,
    history: [],
  })

  return {
    schemaVersion: SCHEMA_VERSION,
    setupComplete: false,
    startingConfiguration: {
      startDate: today,
      startingWeights: { ...DEFAULT_STARTING_WEIGHTS },
    },
    lifts: {
      backSquat: createLift('backSquat'),
      benchPress: createLift('benchPress'),
      deadlift: {
        ...createLift('deadlift'),
        frequencyMode: 'dailyUntilFirstFailure',
        firstFailureDate: null,
      },
    },
    settings: { allowEarlyWorkouts: true },
    nextActionSequence: 1,
    archivedLegacyHistory: [],
    migrationNotes: [],
    activeWorkout: null,
    workoutSessions: [],
    undoSnapshot: null,
  }
}

function nextArchiveId(context: MigrationContext): string {
  context.archiveCounter += 1
  return `legacy-archive-${context.archiveCounter}`
}

function nextCheckpointId(context: MigrationContext, liftId: LiftId): string {
  context.checkpointCounter += 1
  return `migrated-${liftId}-checkpoint-${context.checkpointCounter}`
}

function nextHistoryId(context: MigrationContext, liftId: LiftId): string {
  context.historyCounter += 1
  return `migrated-${liftId}-history-${context.historyCounter}`
}

function addNote(
  state: AppState,
  context: MigrationContext,
  message: string,
): MigrationNote {
  context.noteCounter += 1
  const note = { id: `migration-note-${context.noteCounter}`, message }
  state.migrationNotes.push(note)
  return note
}

function archive(
  context: MigrationContext,
  sourceLiftName: string,
  reason: ArchivedLegacyHistoryEntry['reason'],
  original: unknown,
): ArchivedLegacyHistoryEntry {
  return {
    id: nextArchiveId(context),
    sourceLiftName,
    reason,
    original: jsonSafeCopy(original),
  }
}

function parseLiftId(value: unknown): LiftId | 'zercherSquat' | undefined {
  if (typeof value !== 'string') return undefined
  const normalized = value.toLowerCase().replace(/[^a-z]/g, '')
  if (normalized.includes('zercher')) return 'zercherSquat'
  if (normalized === 'backsquat' || normalized === 'squat') return 'backSquat'
  if (normalized === 'bench' || normalized === 'benchpress') return 'benchPress'
  if (normalized === 'deadlift') return 'deadlift'
  return undefined
}

function sourceLiftId(record: UnknownRecord): LiftId | 'zercherSquat' | undefined {
  for (const key of ['displayName', 'liftDisplayName', 'name', 'exercise', 'lift', 'liftId', 'id']) {
    if (parseLiftId(record[key]) === 'zercherSquat') return 'zercherSquat'
  }
  return parseLiftId(
    firstDefined(record, [
      'liftId',
      'lift',
      'id',
      'displayName',
      'liftDisplayName',
      'name',
      'exercise',
    ]),
  )
}

function isExplicitZercher(value: unknown, sourceKey?: string): boolean {
  if (sourceKey && parseLiftId(sourceKey) === 'zercherSquat') return true
  return isRecord(value) && sourceLiftId(value) === 'zercherSquat'
}

function parseResult(record: UnknownRecord): WorkoutResult | undefined {
  const raw = firstDefined(record, ['result', 'status', 'outcome'])
  if (typeof raw === 'string') {
    const normalized = raw.toLowerCase().replace(/[^a-z]/g, '')
    if (['completed', 'complete', 'success', 'successful', 'passed'].includes(normalized)) {
      return 'completed'
    }
    if (
      ['failed', 'failure', 'incomplete', 'failedincomplete', 'missed'].includes(normalized)
    ) {
      return 'failed'
    }
  }
  const completed = firstDefined(record, ['completed', 'wasCompleted', 'success'])
  if (typeof completed === 'boolean') return completed ? 'completed' : 'failed'
  return undefined
}

function parseFailureCause(record: UnknownRecord, result: WorkoutResult): FailureCause | null {
  if (result === 'completed') return null
  const raw = firstDefined(record, ['failureCause', 'failedPart', 'cause'])
  if (typeof raw !== 'string') return 'incomplete'
  const normalized = raw.toLowerCase().replace(/[^a-z]/g, '')
  if (normalized.includes('backoff')) return 'backoff'
  if (normalized.includes('top') || normalized.includes('single')) return 'topSingle'
  return 'incomplete'
}

function parseFrequencyMode(value: unknown): DeadliftFrequencyMode | undefined {
  if (value === 'dailyUntilFirstFailure' || value === 'every3DaysAfterFirstFailure') {
    return value
  }
  if (typeof value !== 'string') return undefined
  const normalized = value.toLowerCase().replace(/[^a-z0-9]/g, '')
  if (normalized.includes('every3') || normalized.includes('threeday')) {
    return 'every3DaysAfterFirstFailure'
  }
  if (normalized.includes('daily')) return 'dailyUntilFirstFailure'
  return undefined
}

function parseCheckpoint(
  value: unknown,
  liftId: LiftId,
  fallbackDate: LocalDate,
  context: MigrationContext,
): FailureCheckpoint | null {
  if (!isRecord(value)) return null
  const weight = validWeight(
    firstDefined(value, ['weight', 'failedWeight', 'checkpointWeight', 'topWeight']),
  )
  const restoreVolumeLevel = validVolume(
    firstDefined(value, [
      'restoreVolumeLevel',
      'volumeLevel',
      'restoreVolume',
      'volumeLevelUsed',
    ]),
  )
  if (weight === undefined || restoreVolumeLevel === undefined) return null
  return {
    id: nonEmptyString(value.id) ?? nextCheckpointId(context, liftId),
    weight,
    restoreVolumeLevel,
    failureDate:
      validDate(firstDefined(value, ['failureDate', 'date', 'actualResultDate'])) ?? fallbackDate,
  }
}

function parseCheckpointStack(
  value: unknown,
  liftId: LiftId,
  fallbackDate: LocalDate,
  context: MigrationContext,
): FailureCheckpoint[] {
  if (!Array.isArray(value)) return []
  const checkpoints: FailureCheckpoint[] = []
  for (const candidate of value) {
    const checkpoint = parseCheckpoint(candidate, liftId, fallbackDate, context)
    if (checkpoint && !checkpoints.some((entry) => entry.weight === checkpoint.weight)) {
      if (checkpoints.some((entry) => entry.id === checkpoint.id)) {
        do {
          checkpoint.id = nextCheckpointId(context, liftId)
        } while (checkpoints.some((entry) => entry.id === checkpoint.id))
      }
      checkpoints.push(checkpoint)
    }
  }
  return checkpoints
}

function readCheckpointStackField(
  record: UnknownRecord,
  keys: readonly string[],
  liftId: LiftId,
  fallbackDate: LocalDate,
  context: MigrationContext,
): FailureCheckpoint[] | undefined {
  for (const key of keys) {
    const value = record[key]
    if (Array.isArray(value)) {
      return parseCheckpointStack(value, liftId, fallbackDate, context)
    }
  }
  return undefined
}

function parseSnapshot(
  value: unknown,
  fallback: LiftProgramStateSnapshot,
  liftId: LiftId,
  context: MigrationContext,
): LiftProgramStateSnapshot {
  const record = isRecord(value) ? value : {}
  const checkpoints =
    readCheckpointStackField(
      record,
      ['failureCheckpoints', 'checkpointStack', 'checkpoints'],
      liftId,
      fallback.nextDueDate,
      context,
    ) ?? fallback.failureCheckpoints.map((checkpoint) => ({ ...checkpoint }))
  const frequencyMode =
    liftId === 'deadlift'
      ? (parseFrequencyMode(record.frequencyMode) ?? fallback.frequencyMode)
      : null

  return {
    currentTopWeight:
      validWeight(
        firstDefined(record, ['currentTopWeight', 'currentWeight', 'topWeight']),
      ) ?? fallback.currentTopWeight,
    currentVolumeLevel:
      validVolume(firstDefined(record, ['currentVolumeLevel', 'volumeLevel'])) ??
      fallback.currentVolumeLevel,
    failureCheckpoints: checkpoints,
    nextDueDate:
      validDate(firstDefined(record, ['nextDueDate', 'dueDate'])) ?? fallback.nextDueDate,
    personalRecord:
      validNullablePr(firstDefined(record, ['personalRecord', 'pr'])) ?? fallback.personalRecord,
    frequencyMode,
    firstFailureDate:
      liftId === 'deadlift'
        ? (validDate(firstDefined(record, ['firstFailureDate'])) ?? fallback.firstFailureDate)
        : null,
  }
}

function parseHistoryEntry(
  value: unknown,
  expectedLiftId: LiftId,
  index: number,
  fallbackDueDate: LocalDate,
  context: MigrationContext,
): WorkoutHistoryEntry | null {
  if (!isRecord(value)) return null
  const parsedLiftId = sourceLiftId(value)
  if (parsedLiftId === 'zercherSquat') return null
  if (parsedLiftId && parsedLiftId !== expectedLiftId) return null

  const prescription = firstRecord(value, ['prescription', 'workout', 'attemptedPrescription']) ?? {}
  const topWeight = validWeight(
    firstDefined(value, ['topWeight', 'assignedTopWeight', 'weight', 'weightUsed']),
    firstDefined(prescription, ['topWeight', 'weight']),
  )
  const volumeLevelUsed = validVolume(
    firstDefined(value, ['volumeLevelUsed', 'volumeLevel', 'currentVolumeLevel']),
    firstDefined(prescription, ['volumeLevel', 'volumeLevelUsed']),
  )
  const result = parseResult(value)
  const actualResultDate = validDate(
    firstDefined(value, ['actualResultDate', 'resultDate', 'date', 'performedDate']),
  )
  if (
    topWeight === undefined ||
    volumeLevelUsed === undefined ||
    result === undefined ||
    actualResultDate === undefined
  ) {
    return null
  }

  const computedBackoff = getLegacyBackoffPrescription(topWeight, volumeLevelUsed)
  const backoffWeight = computedBackoff.weight
  const backoffSets = computedBackoff.sets
  const backoffReps = computedBackoff.reps

  const checkpointStackBefore =
    readCheckpointStackField(
      value,
      ['checkpointStackBefore', 'failureCheckpointsBefore'],
      expectedLiftId,
      actualResultDate,
      context,
    ) ?? []
  const checkpointStackAfter =
    readCheckpointStackField(
      value,
      ['checkpointStackAfter', 'failureCheckpointsAfter'],
      expectedLiftId,
      actualResultDate,
      context,
    ) ?? []

  const stateBeforeRecord = firstRecord(value, ['stateBefore', 'beforeState', 'before'])
  const stateAfterRecord = firstRecord(value, ['stateAfter', 'afterState', 'after'])
  const previousDueDate =
    validDate(
      firstDefined(value, ['previousDueDate', 'dueDate']),
      stateBeforeRecord?.nextDueDate,
    ) ?? fallbackDueDate
  const resultingNextDueDate =
    validDate(
      firstDefined(value, ['resultingNextDueDate', 'nextDueDate']),
      stateAfterRecord?.nextDueDate,
    ) ?? actualResultDate
  const resultingNextWeight =
    validWeight(
      firstDefined(value, ['resultingNextWeight', 'nextWeight']),
      stateAfterRecord?.currentTopWeight,
    ) ?? (result === 'completed' ? topWeight + 10 : Math.max(45, topWeight - 50))

  const personalRecordBefore =
    validNullablePr(firstDefined(value, ['personalRecordBefore', 'prBefore'])) ??
    validNullablePr(stateBeforeRecord?.personalRecord) ??
    null
  const personalRecordAfter =
    validNullablePr(firstDefined(value, ['personalRecordAfter', 'prAfter'])) ??
    validNullablePr(stateAfterRecord?.personalRecord) ??
    (result === 'completed'
      ? Math.max(personalRecordBefore ?? 0, topWeight)
      : personalRecordBefore)

  const modeBefore =
    expectedLiftId === 'deadlift'
      ? (parseFrequencyMode(
          firstDefined(value, ['deadliftFrequencyModeBefore', 'frequencyModeBefore']),
        ) ?? parseFrequencyMode(stateBeforeRecord?.frequencyMode) ?? 'dailyUntilFirstFailure')
      : null
  const modeAfter =
    expectedLiftId === 'deadlift'
      ? (parseFrequencyMode(
          firstDefined(value, ['deadliftFrequencyModeAfter', 'frequencyModeAfter']),
        ) ??
        parseFrequencyMode(stateAfterRecord?.frequencyMode) ??
        (result === 'failed' ? 'every3DaysAfterFirstFailure' : modeBefore))
      : null
  const firstFailureBefore =
    expectedLiftId === 'deadlift'
      ? (validDate(stateBeforeRecord?.firstFailureDate) ?? null)
      : null
  const firstFailureAfter =
    expectedLiftId === 'deadlift'
      ? (validDate(stateAfterRecord?.firstFailureDate) ??
        (result === 'failed' ? actualResultDate : firstFailureBefore))
      : null

  const beforeFallback: LiftProgramStateSnapshot = {
    currentTopWeight: topWeight,
    currentVolumeLevel: volumeLevelUsed,
    failureCheckpoints: checkpointStackBefore,
    nextDueDate: previousDueDate,
    personalRecord: personalRecordBefore,
    frequencyMode: modeBefore,
    firstFailureDate: firstFailureBefore,
  }
  const afterFallback: LiftProgramStateSnapshot = {
    currentTopWeight: resultingNextWeight,
    currentVolumeLevel:
      validVolume(stateAfterRecord?.currentVolumeLevel) ??
      (result === 'failed' ? volumeLevelUsed + 1 : volumeLevelUsed),
    failureCheckpoints: checkpointStackAfter,
    nextDueDate: resultingNextDueDate,
    personalRecord: personalRecordAfter,
    frequencyMode: modeAfter,
    firstFailureDate: firstFailureAfter,
  }

  const rawTopSingleCompleted = firstDefined(value, [
    'topSingleCompleted',
    'completedTopSingle',
  ])
  const rawBackoffCompleted = firstDefined(value, [
    'backoffWorkCompleted',
    'completedBackoffWork',
  ])
  const actionSequence =
    validPositiveInteger(firstDefined(value, ['actionSequence', 'sequence'])) ?? index + 1

  return {
    id: nonEmptyString(value.id) ?? nextHistoryId(context, expectedLiftId),
    prescriptionVersion: 1,
    actionSequence,
    actualResultDate,
    liftId: expectedLiftId,
    liftDisplayName: LIFT_DISPLAY_NAMES[expectedLiftId],
    result,
    failureCause: parseFailureCause(value, result),
    topWeight,
    volumeLevelUsed,
    backoffWeight,
    backoffSets,
    backoffReps,
    totalBackoffReps: backoffSets * backoffReps,
    topSingleCompleted:
      result === 'completed'
        ? true
        : typeof rawTopSingleCompleted === 'boolean'
          ? rawTopSingleCompleted
          : null,
    backoffWorkCompleted:
      volumeLevelUsed === 0
        ? null
        : result === 'completed'
          ? true
          : typeof rawBackoffCompleted === 'boolean'
            ? rawBackoffCompleted
            : null,
    checkpointStackBefore,
    checkpointStackAfter,
    checkpointCreated: parseCheckpoint(
      firstDefined(value, ['checkpointCreated', 'createdCheckpoint']),
      expectedLiftId,
      actualResultDate,
      context,
    ),
    checkpointReclaimed: parseCheckpoint(
      firstDefined(value, ['checkpointReclaimed', 'reclaimedCheckpoint']),
      expectedLiftId,
      actualResultDate,
      context,
    ),
    previousDueDate,
    resultingNextDueDate,
    dueStatusAtResult: getDueStatus(previousDueDate, actualResultDate),
    resultingNextWeight,
    personalRecordBefore,
    personalRecordAfter,
    deadliftFrequencyModeBefore: modeBefore,
    deadliftFrequencyModeAfter: modeAfter,
    triggeredDeadliftFrequencyTransition:
      expectedLiftId === 'deadlift' &&
      modeBefore === 'dailyUntilFirstFailure' &&
      modeAfter === 'every3DaysAfterFirstFailure',
    stateBefore: parseSnapshot(stateBeforeRecord, beforeFallback, expectedLiftId, context),
    stateAfter: parseSnapshot(stateAfterRecord, afterFallback, expectedLiftId, context),
  }
}

function entryIsExplicitZercher(value: unknown): boolean {
  if (!isRecord(value)) return false
  return sourceLiftId(value) === 'zercherSquat'
}

function migrateHistory(
  value: unknown,
  liftId: LiftId,
  fallbackDueDate: LocalDate,
  context: MigrationContext,
): HistoryMigrationResult {
  if (!Array.isArray(value)) return { history: [], archived: [] }
  const history: WorkoutHistoryEntry[] = []
  const archived: ArchivedLegacyHistoryEntry[] = []

  value.forEach((entry, index) => {
    if (liftId === 'backSquat' && entryIsExplicitZercher(entry)) {
      archived.push(archive(context, 'Zercher Squat', 'zercherSquat', entry))
      return
    }
    const migrated = parseHistoryEntry(entry, liftId, index, fallbackDueDate, context)
    if (migrated) {
      history.push(migrated)
    } else {
      const sourceName =
        (isRecord(entry) &&
          nonEmptyString(
            firstDefined(entry, ['liftDisplayName', 'displayName', 'lift', 'liftId']),
          )) || LIFT_DISPLAY_NAMES[liftId]
      archived.push(archive(context, sourceName, 'unrecognizedLegacy', entry))
    }
  })

  history.sort(
    (left, right) =>
      left.actionSequence - right.actionSequence ||
      left.actualResultDate.localeCompare(right.actualResultDate),
  )
  const usedSequences = new Set<number>()
  let nextSequence = 1
  for (const entry of history) {
    if (usedSequences.has(entry.actionSequence)) {
      while (usedSequences.has(nextSequence)) nextSequence += 1
      entry.actionSequence = nextSequence
    }
    usedSequences.add(entry.actionSequence)
    nextSequence = Math.max(nextSequence, entry.actionSequence + 1)
  }

  if (liftId === 'deadlift') {
    normalizeDeadliftHistoryFrequency(history)
  }

  return { history, archived }
}

function normalizeDeadliftHistoryFrequency(history: WorkoutHistoryEntry[]): void {
  let frequencyMode: DeadliftFrequencyMode = 'dailyUntilFirstFailure'
  let firstFailureDate: LocalDate | null = null

  for (const entry of history) {
    entry.deadliftFrequencyModeBefore = frequencyMode
    entry.stateBefore.frequencyMode = frequencyMode
    entry.stateBefore.firstFailureDate = firstFailureDate

    const triggeredTransition =
      frequencyMode === 'dailyUntilFirstFailure' && entry.result === 'failed'
    if (triggeredTransition) {
      frequencyMode = 'every3DaysAfterFirstFailure'
      firstFailureDate = entry.actualResultDate
    }

    entry.deadliftFrequencyModeAfter = frequencyMode
    entry.triggeredDeadliftFrequencyTransition = triggeredTransition
    entry.stateAfter.frequencyMode = frequencyMode
    entry.stateAfter.firstFailureDate = firstFailureDate
  }
}

function checkpointStackFromLatestHistory(
  rawHistory: unknown,
  liftId: LiftId,
  fallbackDate: LocalDate,
  context: MigrationContext,
): FailureCheckpoint[] | undefined {
  if (!Array.isArray(rawHistory)) return undefined
  const candidates = rawHistory
    .map((entry, index) => ({ entry, index }))
    .filter((candidate): candidate is { entry: UnknownRecord; index: number } =>
      isRecord(candidate.entry),
    )
    .sort((left, right) => {
      const leftSequence =
        validPositiveInteger(
          firstDefined(left.entry, ['actionSequence', 'sequence']),
        ) ?? left.index + 1
      const rightSequence =
        validPositiveInteger(
          firstDefined(right.entry, ['actionSequence', 'sequence']),
        ) ?? right.index + 1
      return rightSequence - leftSequence
    })

  for (const { entry } of candidates) {
    const direct = readCheckpointStackField(
      entry,
      ['checkpointStackAfter', 'failureCheckpointsAfter'],
      liftId,
      fallbackDate,
      context,
    )
    if (direct) return direct
    const after = firstRecord(entry, ['stateAfter', 'afterState', 'after'])
    if (after) {
      const nested = readCheckpointStackField(
        after,
        ['failureCheckpoints', 'checkpointStack', 'checkpoints'],
        liftId,
        fallbackDate,
        context,
      )
      if (nested) return nested
    }
  }
  return undefined
}

function replayCheckpointStack(
  history: readonly WorkoutHistoryEntry[],
  liftId: LiftId,
  context: MigrationContext,
): FailureCheckpoint[] {
  const checkpoints: FailureCheckpoint[] = []
  const chronological = [...history].sort(
    (left, right) =>
      left.actionSequence - right.actionSequence ||
      left.actualResultDate.localeCompare(right.actualResultDate),
  )
  for (const entry of chronological) {
    if (entry.result === 'failed') {
      if (!checkpoints.some((checkpoint) => checkpoint.weight === entry.topWeight)) {
        checkpoints.push({
          id: nextCheckpointId(context, liftId),
          weight: entry.topWeight,
          restoreVolumeLevel: entry.volumeLevelUsed,
          failureDate: entry.actualResultDate,
        })
      }
    } else if (checkpoints.at(-1)?.weight === entry.topWeight) {
      checkpoints.pop()
    }
  }
  return checkpoints
}

function plateauCheckpoint(
  plateau: unknown,
  history: readonly WorkoutHistoryEntry[],
  currentVolumeLevel: number,
  liftId: LiftId,
  fallbackDate: LocalDate,
  context: MigrationContext,
): FailureCheckpoint | null {
  const plateauRecord = isRecord(plateau) ? plateau : undefined
  const weight = validWeight(
    plateau,
    plateauRecord &&
      firstDefined(plateauRecord, ['weight', 'failedWeight', 'checkpointWeight']),
  )
  if (weight === undefined) return null
  const matchingFailure = [...history]
    .reverse()
    .find((entry) => entry.result === 'failed' && entry.topWeight === weight)
  return {
    id:
      (plateauRecord && nonEmptyString(plateauRecord.id)) ??
      nextCheckpointId(context, liftId),
    weight,
    restoreVolumeLevel:
      matchingFailure?.volumeLevelUsed ??
      (plateauRecord &&
        validVolume(
          firstDefined(plateauRecord, [
            'restoreVolumeLevel',
            'volumeLevel',
            'volumeLevelUsed',
          ]),
        )) ??
      Math.max(0, currentVolumeLevel - 1),
    failureDate:
      matchingFailure?.actualResultDate ??
      (plateauRecord &&
        validDate(firstDefined(plateauRecord, ['failureDate', 'date']))) ??
      fallbackDate,
  }
}

function plateauWasReclaimed(
  checkpoint: FailureCheckpoint,
  history: readonly WorkoutHistoryEntry[],
): boolean {
  const chronological = [...history].sort(
    (left, right) => left.actionSequence - right.actionSequence,
  )
  let lastFailureIndex = -1
  chronological.forEach((entry, index) => {
    if (entry.result === 'failed' && entry.topWeight === checkpoint.weight) {
      lastFailureIndex = index
    }
  })
  return (
    lastFailureIndex >= 0 &&
    chronological
      .slice(lastFailureIndex + 1)
      .some((entry) => entry.result === 'completed' && entry.topWeight === checkpoint.weight)
  )
}

function readHistorySource(
  liftRecord: UnknownRecord,
  root: UnknownRecord,
  liftId: LiftId,
): unknown[] {
  const liftHistory = Array.isArray(liftRecord.history) ? liftRecord.history : []
  const rootHistory = Array.isArray(root.history)
    ? root.history.filter((entry) => {
        if (!isRecord(entry)) return false
        const id = sourceLiftId(entry)
        return id === liftId || (liftId === 'backSquat' && id === 'zercherSquat')
      })
    : []
  const merged: unknown[] = []
  const seenKeys = new Set<string>()

  for (const entry of [...liftHistory, ...rootHistory]) {
    const keys = legacyHistoryDeduplicationKeys(entry, liftId)
    if (keys.some((key) => seenKeys.has(key))) continue
    merged.push(entry)
    keys.forEach((key) => seenKeys.add(key))
  }

  return merged
}

function legacyHistoryDeduplicationKeys(value: unknown, liftId: LiftId): string[] {
  if (!isRecord(value)) return []
  const keys: string[] = []
  const id = nonEmptyString(value.id)
  if (id) keys.push(`id:${id}`)

  const source = sourceLiftId(value) ?? liftId
  const sequence = validPositiveInteger(firstDefined(value, ['actionSequence', 'sequence']))
  if (sequence !== undefined) keys.push(`sequence:${source}:${sequence}`)

  if (!id && sequence === undefined) {
    const date = validDate(
      firstDefined(value, ['actualResultDate', 'resultDate', 'date', 'performedDate']),
    )
    const prescription = firstRecord(value, ['prescription', 'workout', 'attemptedPrescription'])
    const weight = validWeight(
      firstDefined(value, ['topWeight', 'assignedTopWeight', 'weight', 'weightUsed']),
      prescription && firstDefined(prescription, ['topWeight', 'weight']),
    )
    const volume = validVolume(
      firstDefined(value, ['volumeLevelUsed', 'volumeLevel', 'currentVolumeLevel']),
      prescription && firstDefined(prescription, ['volumeLevel', 'volumeLevelUsed']),
    )
    const result = parseResult(value)
    if (date && weight !== undefined && volume !== undefined && result) {
      keys.push(`workout:${source}:${date}:${weight}:${volume}:${result}`)
    }
  }

  return keys
}

function archivedCompletedZercherWeights(
  archived: readonly ArchivedLegacyHistoryEntry[],
): Set<number> {
  const weights = new Set<number>()
  for (const entry of archived) {
    if (entry.reason !== 'zercherSquat' || !isRecord(entry.original)) continue
    if (parseResult(entry.original) !== 'completed') continue
    const prescription = firstRecord(entry.original, [
      'prescription',
      'workout',
      'attemptedPrescription',
    ])
    const weight = validWeight(
      firstDefined(entry.original, ['topWeight', 'assignedTopWeight', 'weight', 'weightUsed']),
      prescription && firstDefined(prescription, ['topWeight', 'weight']),
    )
    if (weight !== undefined) weights.add(weight)
  }
  return weights
}

function migrateLift(
  source: UnknownRecord | undefined,
  root: UnknownRecord,
  liftId: LiftId,
  startDate: LocalDate,
  context: MigrationContext,
): { lift: LiftState; archived: ArchivedLegacyHistoryEntry[] } {
  const base = createBaseState(startDate).lifts[liftId]
  if (!source) return { lift: base, archived: [] }

  const nextDueDate =
    validDate(firstDefined(source, ['nextDueDate', 'dueDate', 'scheduledDate'])) ?? startDate
  const rawHistory = readHistorySource(source, root, liftId)
  const migratedHistory = migrateHistory(rawHistory, liftId, nextDueDate, context)
  const currentTopWeight =
    validWeight(
      firstDefined(source, [
        'currentTopWeight',
        'currentWeight',
        'assignedTopWeight',
        'topWeight',
        'weight',
      ]),
    ) ?? base.currentTopWeight
  const currentVolumeLevel =
    validVolume(
      firstDefined(source, ['currentVolumeLevel', 'volumeLevel', 'currentVolume']),
    ) ?? 0

  const directStack = readCheckpointStackField(
    source,
    ['failureCheckpoints', 'checkpoints'],
    liftId,
    nextDueDate,
    context,
  )
  const historyStack = checkpointStackFromLatestHistory(
    rawHistory,
    liftId,
    nextDueDate,
    context,
  )
  let failureCheckpoints =
    directStack ?? historyStack ?? replayCheckpointStack(migratedHistory.history, liftId, context)
  if (failureCheckpoints.length === 0 && !hasOwn(source, 'failureCheckpoints')) {
    const plateau = firstDefined(source, ['activePlateau', 'plateau', 'failedPlateau'])
    const fallback = plateauCheckpoint(
      plateau,
      migratedHistory.history,
      currentVolumeLevel,
      liftId,
      nextDueDate,
      context,
    )
    if (fallback && !plateauWasReclaimed(fallback, migratedHistory.history)) {
      failureCheckpoints = [fallback]
    }
  }

  const explicitPr = validNullablePr(firstDefined(source, ['personalRecord', 'pr']))
  const historyPr = migratedHistory.history.reduce<number | null>(
    (highest, entry) =>
      entry.result === 'completed' && (highest === null || entry.topWeight > highest)
        ? entry.topWeight
        : highest,
    null,
  )
  const zercherPrWeights = archivedCompletedZercherWeights(migratedHistory.archived)
  const personalRecord =
    zercherPrWeights.size === 0
      ? (explicitPr ?? historyPr)
      : explicitPr !== undefined &&
          explicitPr !== null &&
          !zercherPrWeights.has(explicitPr)
        ? Math.max(explicitPr, historyPr ?? 0)
        : historyPr

  return {
    lift: {
      id: liftId,
      displayName: LIFT_DISPLAY_NAMES[liftId],
      currentTopWeight,
      currentVolumeLevel,
      failureCheckpoints,
      nextDueDate,
      personalRecord,
      history: migratedHistory.history,
    },
    archived: migratedHistory.archived,
  }
}

function findLiftSource(
  root: UnknownRecord,
  keys: readonly string[],
): { key: string; value: UnknownRecord } | undefined {
  const lifts = isRecord(root.lifts) ? root.lifts : root
  for (const key of keys) {
    const value = lifts[key]
    if (isRecord(value)) return { key, value }
  }
  if (Array.isArray(root.lifts)) {
    for (const candidate of root.lifts) {
      if (!isRecord(candidate)) continue
      const parsed = sourceLiftId(candidate)
      if (keys.some((key) => parseLiftId(key) === parsed)) {
        return { key: String(firstDefined(candidate, ['id', 'displayName', 'name']) ?? parsed), value: candidate }
      }
    }
  }
  return undefined
}

function preserveExistingArchives(
  value: unknown,
  context: MigrationContext,
): ArchivedLegacyHistoryEntry[] {
  if (!Array.isArray(value)) return []
  return value.map((entry) => {
    if (isRecord(entry)) {
      const reason =
        entry.reason === 'zercherSquat' || entry.reason === 'unrecognizedLegacy'
          ? entry.reason
          : 'unrecognizedLegacy'
      return {
        id: nonEmptyString(entry.id) ?? nextArchiveId(context),
        sourceLiftName: nonEmptyString(entry.sourceLiftName) ?? 'Legacy data',
        reason,
        original: jsonSafeCopy(entry.original),
      }
    }
    return archive(context, 'Legacy data', 'unrecognizedLegacy', entry)
  })
}

function preserveExistingNotes(value: unknown, context: MigrationContext): MigrationNote[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((entry) => {
    if (isRecord(entry) && typeof entry.message === 'string' && entry.message.trim()) {
      context.noteCounter += 1
      return [
        {
          id: nonEmptyString(entry.id) ?? `migration-note-${context.noteCounter}`,
          message: entry.message,
        },
      ]
    }
    return []
  })
}

function snapshotOf(state: AppState): AppStateSnapshot {
  return createAppStateSnapshot(state)
}

function migrateLegacyUndo(
  value: unknown,
  today: LocalDate,
): AppStateSnapshot | null {
  const candidate = isRecord(value)
    ? (firstDefined(value, ['state', 'previousState', 'snapshot']) ?? value)
    : value
  if (!isRecord(candidate) || !isRecord(candidate.lifts)) return null
  if (candidate.schemaVersion === 2) {
    const result = migrateV2State({ ...candidate, undoSnapshot: null })
    return result ? snapshotOf(result.state) : null
  }
  if (candidate.schemaVersion === SCHEMA_VERSION) {
    const possibleState = hasOwn(candidate, 'undoSnapshot')
      ? candidate
      : { ...candidate, undoSnapshot: null }
    return isAppState(possibleState) ? createAppStateSnapshot(possibleState) : null
  }
  const result = migrateLegacyAppState(candidate, today, false)
  return result ? snapshotOf(result.state) : null
}

function normalizeGlobalActionSequences(state: AppState): void {
  const allEntries = (['backSquat', 'benchPress', 'deadlift'] as const).flatMap(
    (liftId) => state.lifts[liftId].history,
  )
  const sequences = allEntries.map((entry) => entry.actionSequence)
  if (new Set(sequences).size !== sequences.length) {
    allEntries
      .sort(
        (left, right) =>
          left.actionSequence - right.actionSequence ||
          left.actualResultDate.localeCompare(right.actualResultDate) ||
          left.liftId.localeCompare(right.liftId),
      )
      .forEach((entry, index) => {
        entry.actionSequence = index + 1
      })
  }
  for (const liftId of ['backSquat', 'benchPress', 'deadlift'] as const) {
    state.lifts[liftId].history.sort(
      (left, right) => left.actionSequence - right.actionSequence,
    )
  }
}

function migrateLegacyAppState(
  root: UnknownRecord,
  today: LocalDate,
  includeUndo: boolean,
): StateMigrationResult | null {
  if (!isRecord(root.lifts) && !Array.isArray(root.lifts)) return null
  if (root.schemaVersion === SCHEMA_VERSION) return null

  const context: MigrationContext = {
    archiveCounter: 0,
    checkpointCounter: 0,
    historyCounter: 0,
    noteCounter: 0,
  }
  const startingConfiguration = firstRecord(root, ['startingConfiguration', 'configuration', 'setup'])
  const startingWeights =
    (startingConfiguration && firstRecord(startingConfiguration, ['startingWeights', 'weights'])) ?? {}
  const startDate =
    validDate(
      startingConfiguration?.startDate,
      root.startDate,
      firstRecord(root, ['settings'])?.startDate,
    ) ?? today
  const state = createBaseState(startDate)
  state.archivedLegacyHistory = preserveExistingArchives(root.archivedLegacyHistory, context)
  state.migrationNotes = preserveExistingNotes(root.migrationNotes, context)

  const backSquatSource = findLiftSource(root, ['backSquat', 'squat'])
  const zercherSource = findLiftSource(root, ['zercherSquat', 'zercher'])
  const selectedBackSquat =
    backSquatSource && !isExplicitZercher(backSquatSource.value, backSquatSource.key)
      ? backSquatSource
      : undefined
  const explicitZercher =
    zercherSource ??
    (backSquatSource && isExplicitZercher(backSquatSource.value, backSquatSource.key)
      ? backSquatSource
      : undefined)
  const benchSource = findLiftSource(root, ['benchPress', 'bench'])
  const deadliftSource = findLiftSource(root, ['deadlift'])

  const migratedBackSquat = migrateLift(
    selectedBackSquat?.value,
    root,
    'backSquat',
    startDate,
    context,
  )
  const migratedBench = migrateLift(
    benchSource?.value,
    root,
    'benchPress',
    startDate,
    context,
  )
  const migratedDeadlift = migrateLift(
    deadliftSource?.value,
    root,
    'deadlift',
    startDate,
    context,
  )
  state.lifts.backSquat = { ...migratedBackSquat.lift, id: 'backSquat' }
  state.lifts.benchPress = { ...migratedBench.lift, id: 'benchPress' }

  const earliestDeadliftFailure = migratedDeadlift.lift.history
    .filter((entry) => entry.result === 'failed')
    .sort(
      (left, right) =>
        left.actionSequence - right.actionSequence ||
        left.actualResultDate.localeCompare(right.actualResultDate),
    )[0]
  state.lifts.deadlift = {
    ...migratedDeadlift.lift,
    id: 'deadlift',
    frequencyMode: earliestDeadliftFailure
      ? 'every3DaysAfterFirstFailure'
      : 'dailyUntilFirstFailure',
    firstFailureDate: earliestDeadliftFailure?.actualResultDate ?? null,
  }
  state.archivedLegacyHistory.push(
    ...migratedBackSquat.archived,
    ...migratedBench.archived,
    ...migratedDeadlift.archived,
  )

  if (explicitZercher) {
    const rawHistory =
      Array.isArray(explicitZercher.value.history) && explicitZercher.value.history.length > 0
        ? explicitZercher.value.history
        : [explicitZercher.value]
    rawHistory.forEach((entry) => {
      state.archivedLegacyHistory.push(
        archive(context, 'Zercher Squat', 'zercherSquat', entry),
      )
    })
    addNote(
      state,
      context,
      'Archived legacy Zercher Squat data and initialized Back Squat at 135 lb because they are different exercises.',
    )
  }

  state.startingConfiguration.startingWeights = {
    backSquat:
      validWeight(
        firstDefined(startingWeights, ['backSquat', 'squat']),
        selectedBackSquat &&
          firstDefined(selectedBackSquat.value, ['startingWeight', 'initialWeight']),
      ) ?? DEFAULT_STARTING_WEIGHTS.backSquat,
    benchPress:
      validWeight(
        firstDefined(startingWeights, ['benchPress', 'bench']),
        benchSource && firstDefined(benchSource.value, ['startingWeight', 'initialWeight']),
      ) ?? DEFAULT_STARTING_WEIGHTS.benchPress,
    deadlift:
      validWeight(
        firstDefined(startingWeights, ['deadlift']),
        deadliftSource && firstDefined(deadliftSource.value, ['startingWeight', 'initialWeight']),
      ) ?? DEFAULT_STARTING_WEIGHTS.deadlift,
  }
  state.setupComplete =
    typeof root.setupComplete === 'boolean'
      ? root.setupComplete
      : Boolean(selectedBackSquat || benchSource || deadliftSource)
  const settings = firstRecord(root, ['settings'])
  state.settings.allowEarlyWorkouts =
    typeof settings?.allowEarlyWorkouts === 'boolean' ? settings.allowEarlyWorkouts : true

  normalizeGlobalActionSequences(state)
  const maxActionSequence = Math.max(
    0,
    ...(['backSquat', 'benchPress', 'deadlift'] as const).flatMap((liftId) =>
      state.lifts[liftId].history.map((entry) => entry.actionSequence),
    ),
  )
  state.nextActionSequence = Math.max(
    validPositiveInteger(root.nextActionSequence) ?? 1,
    maxActionSequence + 1,
  )
  if (includeUndo) {
    state.undoSnapshot = migrateLegacyUndo(root.undoSnapshot, today)
  }
  addNote(
    state,
    context,
    `Migrated Auto Bulgarian data from schema version ${String(root.schemaVersion ?? root.version ?? 'unknown')}.`,
  )

  return {
    state,
    sourceSchemaVersion:
      finiteNumber(root.schemaVersion, root.version) ?? null,
    warnings: state.migrationNotes.map((note) => note.message),
  }
}

function looksLikeWeeklyPlannerV1(value: UnknownRecord): boolean {
  return (
    value.version === 1 &&
    isRecord(value.draft) &&
    (isRecord(value.completion) || value.completion === undefined) &&
    !hasOwn(value, 'lifts')
  )
}

function migrateWeeklyPlannerV1(
  value: UnknownRecord,
  today: LocalDate,
): StateMigrationResult {
  const context: MigrationContext = {
    archiveCounter: 0,
    checkpointCounter: 0,
    historyCounter: 0,
    noteCounter: 0,
  }
  const state = createBaseState(today)
  state.archivedLegacyHistory.push(
    archive(context, LEGACY_WEEKLY_PLANNER_NAME, 'unrecognizedLegacy', value),
  )
  addNote(
    state,
    context,
    'Archived the complete legacy weekly-planner payload. Its estimated-max and generated-week semantics are incompatible with the automatic progression state machine, so it was not reinterpreted as workout results.',
  )
  return {
    state,
    sourceSchemaVersion: 1,
    warnings: state.migrationNotes.map((note) => note.message),
  }
}

/** Upgrade v2 without recalculating history, checkpoints, or the undo snapshot. */
function migrateV2State(value: UnknownRecord): StateMigrationResult | null {
  const state = jsonSafeCopy(value)
  if (!isRecord(state)) return null

  const upgradeSnapshot = (snapshot: UnknownRecord): boolean => {
    if (snapshot.schemaVersion !== 2 || !isRecord(snapshot.lifts)) return false
    snapshot.schemaVersion = SCHEMA_VERSION
    snapshot.activeWorkout = null
    snapshot.workoutSessions = []
    for (const liftId of ['backSquat', 'benchPress', 'deadlift']) {
      const lift = snapshot.lifts[liftId]
      if (!isRecord(lift) || !Array.isArray(lift.history)) return false
      for (const entry of lift.history) {
        if (!isRecord(entry)) return false
        entry.prescriptionVersion = 1
      }
    }
    return true
  }

  if (!upgradeSnapshot(state)) return null
  if (state.undoSnapshot !== null) {
    if (!isRecord(state.undoSnapshot) || !upgradeSnapshot(state.undoSnapshot)) return null
  }
  if (!isAppState(state)) return null
  return { state, sourceSchemaVersion: 2, warnings: [] }
}

/** Current-schema corruption is rejected by the persistence layer before migration. */
export function migrateLegacyState(
  value: unknown,
  today: LocalDate,
): StateMigrationResult | null {
  if (!isRecord(value)) return null
  if (value.schemaVersion === 2) return migrateV2State(value)
  if (looksLikeWeeklyPlannerV1(value)) return migrateWeeklyPlannerV1(value, today)
  return migrateLegacyAppState(value, today, true)
}
