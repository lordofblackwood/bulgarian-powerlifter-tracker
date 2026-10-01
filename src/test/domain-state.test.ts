import { describe, expect, it } from 'vitest'

import {
  DEFAULT_STARTING_WEIGHTS,
  SCHEMA_VERSION,
  canUndoLastWorkout,
  cloneAppState,
  correctLiftState,
  createAppStateSnapshot,
  createInitialAppState,
  createUnconfiguredAppState,
  getCombinedHistory,
  isAppState,
  recordWorkoutResult,
  resetEntireProgram,
  resetLift,
  transitionWorkoutResult,
  undoLastWorkout,
  validateAppState,
  type AppState,
  type LiftId,
} from '../domain'

function completed(state: AppState, liftId: LiftId, date: string): AppState {
  return recordWorkoutResult(state, {
    liftId,
    result: 'completed',
    actualResultDate: date,
  })
}

function failed(state: AppState, liftId: LiftId, date: string): AppState {
  return recordWorkoutResult(state, {
    liftId,
    result: 'failed',
    actualResultDate: date,
  })
}

describe('state construction and lift independence', () => {
  it('uses the exact defaults and makes all lifts due on the selected start date', () => {
    const state = createInitialAppState({ startDate: '2026-08-27' })
    expect(state.schemaVersion).toBe(SCHEMA_VERSION)
    expect(state.setupComplete).toBe(true)
    expect(state.startingConfiguration.startingWeights).toEqual(DEFAULT_STARTING_WEIGHTS)
    expect(state.lifts.backSquat.currentTopWeight).toBe(135)
    expect(state.lifts.benchPress.currentTopWeight).toBe(220)
    expect(state.lifts.deadlift.currentTopWeight).toBe(185)
    expect(Object.values(state.lifts).map((lift) => lift.nextDueDate)).toEqual([
      '2026-08-27',
      '2026-08-27',
      '2026-08-27',
    ])
  })

  it('creates first-run state without claiming setup is complete', () => {
    const state = createUnconfiguredAppState('2026-08-27')
    expect(state.setupComplete).toBe(false)
    expect(state.undoSnapshot).toBeNull()
    expect(state.settings.allowEarlyWorkouts).toBe(true)
  })

  it.each(['backSquat', 'benchPress', 'deadlift'] as const)(
    '%s success changes no other lift state',
    (liftId) => {
      const start = createInitialAppState({ startDate: '2026-08-27' })
      const beforeOthers = Object.fromEntries(
        Object.entries(start.lifts).filter(([id]) => id !== liftId),
      )
      const next = completed(start, liftId, '2026-08-27')
      const afterOthers = Object.fromEntries(
        Object.entries(next.lifts).filter(([id]) => id !== liftId),
      )
      expect(afterOthers).toEqual(beforeOthers)
    },
  )

  it.each(['backSquat', 'benchPress', 'deadlift'] as const)(
    '%s failure and checkpoint creation change no other lift state',
    (liftId) => {
      const start = createInitialAppState({ startDate: '2026-08-27' })
      const otherIds = (['backSquat', 'benchPress', 'deadlift'] as const).filter((id) => id !== liftId)
      const next = failed(start, liftId, '2026-08-27')
      for (const otherId of otherIds) expect(next.lifts[otherId]).toEqual(start.lifts[otherId])
    },
  )

  it.each(['backSquat', 'benchPress', 'deadlift'] as const)(
    '%s checkpoint reclamation changes no other lift state',
    (liftId) => {
      const initial = createInitialAppState({ startDate: '2026-08-27' })
      const weight = initial.lifts[liftId].currentTopWeight
      const start = correctLiftState(initial, liftId, {
        failureCheckpoints: [{
          id: `${liftId}-existing-checkpoint`,
          weight,
          restoreVolumeLevel: 0,
          failureDate: '2026-08-01',
        }],
      })
      const otherIds = (['backSquat', 'benchPress', 'deadlift'] as const).filter((id) => id !== liftId)
      const next = completed(start, liftId, '2026-08-27')

      expect(next.lifts[liftId].failureCheckpoints).toEqual([])
      for (const otherId of otherIds) expect(next.lifts[otherId]).toEqual(start.lifts[otherId])
    },
  )

  it.each(['backSquat', 'benchPress', 'deadlift'] as const)(
    '%s result and undo restore all lifts without cross-lift drift',
    (liftId) => {
      const start = createInitialAppState({ startDate: '2026-08-27' })
      const changed = failed(start, liftId, '2026-08-27')
      expect(undoLastWorkout(changed)).toEqual({
        ...createAppStateSnapshot(start),
        undoSnapshot: null,
      })
    },
  )

  it('maintains globally monotonic deterministic action sequence across independent lifts', () => {
    let state = createInitialAppState({ startDate: '2026-08-27' })
    state = completed(state, 'benchPress', '2026-08-27')
    state = failed(state, 'deadlift', '2026-08-27')
    state = completed(state, 'backSquat', '2026-08-27')

    expect(state.lifts.benchPress.history[0].actionSequence).toBe(1)
    expect(state.lifts.deadlift.history[0].actionSequence).toBe(2)
    expect(state.lifts.backSquat.history[0].actionSequence).toBe(3)
    expect(state.nextActionSequence).toBe(4)
    expect(getCombinedHistory(state).map((entry) => entry.actionSequence)).toEqual([3, 2, 1])
  })
})

describe('history audit and filtering', () => {
  it('records the complete before-and-after audit fields', () => {
    const transition = transitionWorkoutResult(
      correctLiftState(createInitialAppState({ startDate: '2026-08-27' }), 'backSquat', {
        currentTopWeight: 300,
        currentVolumeLevel: 2,
      }),
      {
        liftId: 'backSquat',
        result: 'failed',
        actualResultDate: '2026-08-29',
        topSingleCompleted: true,
        backoffWorkCompleted: false,
        failureCause: 'backoff',
      },
    )

    expect(transition.historyEntry).toMatchObject({
      id: 'workout-1',
      actionSequence: 1,
      actualResultDate: '2026-08-29',
      liftId: 'backSquat',
      liftDisplayName: 'Back Squat',
      result: 'failed',
      failureCause: 'backoff',
      topWeight: 300,
      volumeLevelUsed: 2,
      backoffWeight: 255,
      backoffSets: 3,
      backoffReps: 2,
      totalBackoffReps: 6,
      topSingleCompleted: true,
      backoffWorkCompleted: false,
      previousDueDate: '2026-08-27',
      resultingNextDueDate: '2026-08-30',
      dueStatusAtResult: 'overdue',
      resultingNextWeight: 250,
      checkpointCreated: { weight: 300, restoreVolumeLevel: 2, failureDate: '2026-08-29' },
      checkpointReclaimed: null,
      personalRecordBefore: null,
      personalRecordAfter: null,
      deadliftFrequencyModeBefore: null,
      deadliftFrequencyModeAfter: null,
      triggeredDeadliftFrequencyTransition: false,
      stateBefore: { currentTopWeight: 300, currentVolumeLevel: 2 },
      stateAfter: { currentTopWeight: 250, currentVolumeLevel: 3 },
    })
    expect(transition.historyEntry.checkpointStackBefore).toEqual([])
    expect(transition.historyEntry.checkpointStackAfter).toHaveLength(1)
  })

  it('filters combined history by lift and result, newest first', () => {
    let state = createInitialAppState({ startDate: '2026-08-27' })
    state = completed(state, 'backSquat', '2026-08-27')
    state = failed(state, 'benchPress', '2026-08-27')
    state = failed(state, 'backSquat', '2026-08-28')
    state = completed(state, 'deadlift', '2026-08-27')

    expect(getCombinedHistory(state, { liftId: 'backSquat' }).map((entry) => entry.actionSequence)).toEqual([3, 1])
    expect(getCombinedHistory(state, { result: 'failed' }).map((entry) => entry.actionSequence)).toEqual([3, 2])
    expect(getCombinedHistory(state, { liftId: 'benchPress', result: 'completed' })).toEqual([])
  })
})

describe('one-step exact undo', () => {
  it('undoes ordinary success including PR, history, weight, sequence, and due date', () => {
    const start = createInitialAppState({ startDate: '2026-08-27' })
    const changed = completed(start, 'backSquat', '2026-08-27')
    expect(canUndoLastWorkout(changed)).toBe(true)
    expect(undoLastWorkout(changed)).toEqual({ ...createAppStateSnapshot(start), undoSnapshot: null })
  })

  it('undoes failure and removes its checkpoint and volume layer', () => {
    const start = createInitialAppState({ startDate: '2026-08-27' })
    const changed = failed(start, 'benchPress', '2026-08-27')
    expect(changed.lifts.benchPress.failureCheckpoints).toHaveLength(1)
    expect(undoLastWorkout(changed)).toEqual({ ...createAppStateSnapshot(start), undoSnapshot: null })
  })

  it('undoes nested checkpoint creation without touching the outer checkpoint', () => {
    let state = correctLiftState(createInitialAppState({ startDate: '2026-08-27' }), 'backSquat', {
      currentTopWeight: 470,
      currentVolumeLevel: 1,
      failureCheckpoints: [{
        id: 'outer-500',
        weight: 500,
        restoreVolumeLevel: 0,
        failureDate: '2026-08-01',
      }],
    })
    const before = cloneAppState(state)
    state = failed(state, 'backSquat', '2026-08-27')
    expect(state.lifts.backSquat.failureCheckpoints.map((checkpoint) => checkpoint.weight)).toEqual([500, 470])
    expect(undoLastWorkout(state)).toEqual({ ...createAppStateSnapshot(before), undoSnapshot: null })
  })

  it('undoes checkpoint reclamation and restores the checkpoint and its prescription', () => {
    let state = correctLiftState(createInitialAppState({ startDate: '2026-08-27' }), 'backSquat', {
      currentTopWeight: 500,
      currentVolumeLevel: 0,
      failureCheckpoints: [{
        id: 'checkpoint-500',
        weight: 500,
        restoreVolumeLevel: 0,
        failureDate: '2026-08-01',
      }],
    })
    const before = cloneAppState(state)
    state = completed(state, 'backSquat', '2026-08-27')
    expect(state.lifts.backSquat.failureCheckpoints).toEqual([])
    expect(undoLastWorkout(state)).toEqual({ ...createAppStateSnapshot(before), undoSnapshot: null })
  })

  it('undoes the first deadlift failure back to daily mode and null firstFailureDate', () => {
    const start = createInitialAppState({ startDate: '2026-08-27' })
    const changed = failed(start, 'deadlift', '2026-08-27')
    expect(changed.lifts.deadlift.frequencyMode).toBe('every3DaysAfterFirstFailure')
    const undone = undoLastWorkout(changed)
    expect(undone.lifts.deadlift).toMatchObject({
      frequencyMode: 'dailyUntilFirstFailure',
      firstFailureDate: null,
      nextDueDate: '2026-08-27',
    })
  })

  it('undoes a later deadlift result without incorrectly restoring daily mode', () => {
    let state = createInitialAppState({ startDate: '2026-08-27' })
    state = failed(state, 'deadlift', '2026-08-27')
    const beforeLater = cloneAppState(state)
    state = completed(state, 'deadlift', '2026-08-30')
    const undone = undoLastWorkout(state)
    expect(undone).toEqual({ ...createAppStateSnapshot(beforeLater), undoSnapshot: null })
    expect(undone.lifts.deadlift.frequencyMode).toBe('every3DaysAfterFirstFailure')
    expect(undone.lifts.deadlift.firstFailureDate).toBe('2026-08-27')
  })

  it('returns the same state when no undo is available', () => {
    const state = createInitialAppState({ startDate: '2026-08-27' })
    expect(canUndoLastWorkout(state)).toBe(false)
    expect(undoLastWorkout(state)).toBe(state)
  })
})

describe('advanced corrections and resets', () => {
  it('corrects all allowed lift fields and clears a stale undo snapshot', () => {
    let state = completed(
      createInitialAppState({ startDate: '2026-08-27' }),
      'deadlift',
      '2026-08-27',
    )
    state = correctLiftState(state, 'deadlift', {
      currentTopWeight: 405,
      currentVolumeLevel: 3,
      nextDueDate: '2026-09-10',
      frequencyMode: 'every3DaysAfterFirstFailure',
      firstFailureDate: '2026-09-01',
      failureCheckpoints: [
        { weight: 500, restoreVolumeLevel: 0, failureDate: '2026-09-01' },
        { weight: 470, restoreVolumeLevel: 1, failureDate: '2026-09-05' },
      ],
    })
    expect(state.lifts.deadlift).toMatchObject({
      currentTopWeight: 405,
      currentVolumeLevel: 3,
      nextDueDate: '2026-09-10',
      frequencyMode: 'every3DaysAfterFirstFailure',
      firstFailureDate: '2026-09-01',
    })
    expect(state.lifts.deadlift.failureCheckpoints.map((checkpoint) => checkpoint.weight)).toEqual([500, 470])
    expect(state.undoSnapshot).toBeNull()
  })

  it('rejects duplicate checkpoint weights and inconsistent deadlift mode fields', () => {
    const state = createInitialAppState({ startDate: '2026-08-27' })
    expect(() => correctLiftState(state, 'backSquat', {
      failureCheckpoints: [
        { weight: 500, restoreVolumeLevel: 0, failureDate: '2026-08-01' },
        { weight: 500, restoreVolumeLevel: 1, failureDate: '2026-08-02' },
      ],
    })).toThrow(RangeError)

    expect(() => correctLiftState(state, 'deadlift', {
      frequencyMode: 'every3DaysAfterFirstFailure',
      firstFailureDate: null,
    })).toThrow(RangeError)
  })

  it('resets one lift without altering the other two', () => {
    let state = createInitialAppState({ startDate: '2026-08-27' })
    state = failed(state, 'backSquat', '2026-08-27')
    state = completed(state, 'benchPress', '2026-08-27')
    const benchBefore = cloneAppState(state).lifts.benchPress
    const deadliftBefore = cloneAppState(state).lifts.deadlift

    state = resetLift(state, 'backSquat', {
      startingWeight: 155,
      dueDate: '2026-09-01',
      updateStartingConfiguration: true,
    })
    expect(state.lifts.backSquat).toMatchObject({
      currentTopWeight: 155,
      currentVolumeLevel: 0,
      nextDueDate: '2026-09-01',
      personalRecord: null,
      failureCheckpoints: [],
      history: [],
    })
    expect(state.startingConfiguration.startingWeights.backSquat).toBe(155)
    expect(state.lifts.benchPress).toEqual(benchBefore)
    expect(state.lifts.deadlift).toEqual(deadliftBefore)
  })

  it('a complete deadlift reset is the only normal reset that restores daily mode', () => {
    let state = failed(
      createInitialAppState({ startDate: '2026-08-27' }),
      'deadlift',
      '2026-08-27',
    )
    state = resetLift(state, 'deadlift', { dueDate: '2026-09-01' })
    expect(state.lifts.deadlift).toMatchObject({
      frequencyMode: 'dailyUntilFirstFailure',
      firstFailureDate: null,
      nextDueDate: '2026-09-01',
      currentTopWeight: 185,
    })
  })

  it('resetEntireProgram returns fresh first-run defaults and clears all data', () => {
    const state = failed(
      createInitialAppState({ startDate: '2026-08-27' }),
      'deadlift',
      '2026-08-27',
    )
    state.archivedLegacyHistory.push({
      id: 'legacy-1',
      sourceLiftName: 'Zercher Squat',
      reason: 'zercherSquat',
      original: { weight: 300 },
    })
    const reset = resetEntireProgram(state, { startDate: '2026-09-10' })
    expect(reset.setupComplete).toBe(false)
    expect(reset.startingConfiguration).toEqual({
      startDate: '2026-09-10',
      startingWeights: DEFAULT_STARTING_WEIGHTS,
    })
    expect(getCombinedHistory(reset)).toEqual([])
    expect(reset.archivedLegacyHistory).toEqual([])
    expect(reset.undoSnapshot).toBeNull()
  })
})

describe('schema validation and persistence-ready cloning', () => {
  it('accepts complete nested state including a persistent undo snapshot', () => {
    let state = createInitialAppState({ startDate: '2026-08-27' })
    state = failed(state, 'backSquat', '2026-08-27')
    state = failed(state, 'deadlift', '2026-08-27')
    expect(isAppState(state)).toBe(true)
    expect(() => validateAppState(state)).not.toThrow()

    const reloaded = JSON.parse(JSON.stringify(state))
    expect(isAppState(reloaded)).toBe(true)
    expect(reloaded).toEqual(state)
  })

  it('rejects malformed, incompatible, and structurally incomplete states', () => {
    const valid = createInitialAppState({ startDate: '2026-08-27' })
    expect(isAppState({ ...valid, schemaVersion: 999 })).toBe(false)
    expect(isAppState({ ...valid, lifts: { ...valid.lifts, deadlift: null } })).toBe(false)
    expect(isAppState({ ...valid, nextActionSequence: 0 })).toBe(false)
    expect(isAppState({ ...valid, startingConfiguration: { ...valid.startingConfiguration, startDate: 'bad' } })).toBe(false)
  })

  it('deep-clones state so backup/undo callers cannot mutate the source', () => {
    const state = failed(
      createInitialAppState({ startDate: '2026-08-27' }),
      'backSquat',
      '2026-08-27',
    )
    const clone = cloneAppState(state)
    clone.lifts.backSquat.failureCheckpoints[0].weight = 999
    expect(state.lifts.backSquat.failureCheckpoints[0].weight).toBe(135)
  })
})
