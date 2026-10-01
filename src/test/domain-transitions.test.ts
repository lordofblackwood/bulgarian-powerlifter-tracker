import { describe, expect, it } from 'vitest'

import {
  addLocalCalendarDays,
  cloneAppState,
  correctLiftState,
  createInitialAppState,
  getHighestUnresolvedCheckpoint,
  getLiftPrescription,
  getNextCheckpoint,
  recordWorkoutResult,
  transitionWorkoutResult,
  type AppState,
  type LiftId,
  type WorkoutResult,
} from '../domain'

function configuredState(
  weight = 500,
  volumeLevel = 0,
  liftId: LiftId = 'backSquat',
): AppState {
  return correctLiftState(
    createInitialAppState({ startDate: '2026-08-27' }),
    liftId,
    { currentTopWeight: weight, currentVolumeLevel: volumeLevel },
  )
}

function result(
  state: AppState,
  liftId: LiftId,
  workoutResult: WorkoutResult,
  actualResultDate: string,
): AppState {
  return recordWorkoutResult(state, {
    liftId,
    result: workoutResult,
    actualResultDate,
  })
}

function completeTo(
  state: AppState,
  liftId: LiftId,
  finalCompletedWeight: number,
  firstDate = '2026-08-28',
): AppState {
  let next = state
  let date = firstDate
  while (next.lifts[liftId].currentTopWeight <= finalCompletedWeight) {
    next = result(next, liftId, 'completed', date)
    date = addLocalCalendarDays(date, liftId === 'deadlift' && next.lifts.deadlift.frequencyMode === 'every3DaysAfterFirstFailure' ? 3 : 1)
  }
  return next
}

describe('success and failure transitions', () => {
  it.each(['backSquat', 'benchPress'] as const)(
    'advances %s through three sets and resets to one higher-rep set after failure', (liftId) => {
      let state = configuredState(500, 0, liftId)
      const initialReps = liftId === 'backSquat' ? 2 : 3
      for (const [level, sets, reps] of [
        [0, 1, initialReps], [1, 2, initialReps], [2, 3, initialReps], [3, 1, initialReps + 1],
      ]) {
        expect(getLiftPrescription(state.lifts[liftId])).toMatchObject({
          topWeight: 500 - level * 50,
          volumeLevel: level,
          backoff: { sets, reps },
        })
        if (level < 3) state = result(state, liftId, 'failed', addLocalCalendarDays('2026-08-27', level))
      }
    },
  )

  it('adds exactly 10 lb on success and updates the PR only for overall completion', () => {
    const start = configuredState(300)
    const failed = result(start, 'backSquat', 'failed', '2026-08-27')
    expect(failed.lifts.backSquat.personalRecord).toBeNull()

    const completed = result(start, 'backSquat', 'completed', '2026-08-27')
    expect(completed.lifts.backSquat.currentTopWeight).toBe(310)
    expect(completed.lifts.backSquat.personalRecord).toBe(300)
  })

  it('subtracts exactly 50 lb on failure, adds one volume layer, and clamps at 45', () => {
    const ordinary = result(configuredState(300, 4), 'backSquat', 'failed', '2026-08-27')
    expect(ordinary.lifts.backSquat).toMatchObject({
      currentTopWeight: 250,
      currentVolumeLevel: 5,
    })

    const floor = result(configuredState(80), 'backSquat', 'failed', '2026-08-27')
    expect(floor.lifts.backSquat).toMatchObject({
      currentTopWeight: 45,
      currentVolumeLevel: 1,
    })
  })

  it('treats top failure and incomplete backoff as the same state transition', () => {
    const start = configuredState(300, 2)
    const topFailure = transitionWorkoutResult(start, {
      liftId: 'backSquat',
      result: 'failed',
      actualResultDate: '2026-08-27',
      topSingleCompleted: false,
      failureCause: 'topSingle',
    })
    const backoffFailure = transitionWorkoutResult(start, {
      liftId: 'backSquat',
      result: 'failed',
      actualResultDate: '2026-08-27',
      topSingleCompleted: true,
      backoffWorkCompleted: false,
      failureCause: 'backoff',
    })

    expect(topFailure.state.lifts.backSquat.currentTopWeight).toBe(250)
    expect(backoffFailure.state.lifts.backSquat.currentTopWeight).toBe(250)
    expect(topFailure.state.lifts.backSquat.currentVolumeLevel).toBe(3)
    expect(backoffFailure.state.lifts.backSquat.currentVolumeLevel).toBe(3)
    expect(topFailure.historyEntry.failureCause).toBe('topSingle')
    expect(backoffFailure.historyEntry.failureCause).toBe('backoff')
    expect(backoffFailure.historyEntry).toMatchObject({
      topSingleCompleted: true,
      backoffWorkCompleted: false,
      backoffWeight: 255,
      backoffSets: 3,
      backoffReps: 2,
    })
  })

  it('rejects Completed when a required portion is marked incomplete', () => {
    expect(() => transitionWorkoutResult(configuredState(300, 1), {
      liftId: 'backSquat',
      result: 'completed',
      actualResultDate: '2026-08-27',
      backoffWorkCompleted: false,
    })).toThrow(RangeError)
  })

  it('rejects contradictory captured failure details while keeping basic failure optional', () => {
    const withBackoff = configuredState(300, 1)

    expect(() => transitionWorkoutResult(withBackoff, {
      liftId: 'backSquat',
      result: 'failed',
      actualResultDate: '2026-08-27',
      failureCause: 'topSingle',
      topSingleCompleted: true,
    })).toThrow(RangeError)
    expect(() => transitionWorkoutResult(withBackoff, {
      liftId: 'backSquat',
      result: 'failed',
      actualResultDate: '2026-08-27',
      failureCause: 'backoff',
      topSingleCompleted: true,
      backoffWorkCompleted: true,
    })).toThrow(RangeError)
    expect(() => transitionWorkoutResult(configuredState(300, 0, 'deadlift'), {
      liftId: 'deadlift',
      result: 'failed',
      actualResultDate: '2026-08-27',
      topSingleCompleted: true,
    })).toThrow(RangeError)

    expect(() => transitionWorkoutResult(withBackoff, {
      liftId: 'backSquat',
      result: 'failed',
      actualResultDate: '2026-08-27',
    })).not.toThrow()
  })

  it('is deterministic and does not mutate its input', () => {
    const start = configuredState(300, 1)
    const before = cloneAppState(start)
    const first = transitionWorkoutResult(start, {
      liftId: 'backSquat',
      result: 'failed',
      actualResultDate: '2026-08-27',
    })
    const second = transitionWorkoutResult(start, {
      liftId: 'backSquat',
      result: 'failed',
      actualResultDate: '2026-08-27',
    })

    expect(start).toEqual(before)
    expect(first).toEqual(second)
    expect(first.historyEntry.id).toBe('workout-1')
    expect(first.historyEntry.checkpointCreated?.id).toBe('backSquat-checkpoint-1')
  })
})

describe('failure checkpoint stack', () => {
  it('implements the exact single-checkpoint reclaim sequence', () => {
    let state = result(configuredState(500), 'backSquat', 'failed', '2026-08-27')
    expect(state.lifts.backSquat).toMatchObject({ currentTopWeight: 450, currentVolumeLevel: 1 })
    expect(state.lifts.backSquat.failureCheckpoints).toMatchObject([
      { weight: 500, restoreVolumeLevel: 0 },
    ])

    state = completeTo(state, 'backSquat', 490)
    expect(state.lifts.backSquat).toMatchObject({ currentTopWeight: 500, currentVolumeLevel: 0 })
    expect(state.lifts.backSquat.failureCheckpoints).toHaveLength(1)

    state = result(state, 'backSquat', 'completed', '2026-09-02')
    expect(state.lifts.backSquat).toMatchObject({ currentTopWeight: 510, currentVolumeLevel: 0 })
    expect(getLiftPrescription(state.lifts.backSquat).backoff).toMatchObject({ sets: 1, reps: 2 })
    expect(state.lifts.backSquat.failureCheckpoints).toEqual([])
    expect(state.lifts.backSquat.history.at(-1)?.checkpointReclaimed?.weight).toBe(500)
  })

  it('implements the exact nested LIFO reclaim sequence', () => {
    let state = result(configuredState(500), 'backSquat', 'failed', '2026-08-27')
    state = result(state, 'backSquat', 'completed', '2026-08-28') // 450 -> 460
    state = result(state, 'backSquat', 'completed', '2026-08-29') // 460 -> 470
    state = result(state, 'backSquat', 'failed', '2026-08-30') // 470 -> 420 V2

    expect(state.lifts.backSquat.failureCheckpoints.map(({ weight, restoreVolumeLevel }) => ({
      weight,
      restoreVolumeLevel,
    }))).toEqual([
      { weight: 500, restoreVolumeLevel: 0 },
      { weight: 470, restoreVolumeLevel: 1 },
    ])
    expect(state.lifts.backSquat).toMatchObject({ currentTopWeight: 420, currentVolumeLevel: 2 })

    state = completeTo(state, 'backSquat', 460, '2026-08-31')
    expect(state.lifts.backSquat).toMatchObject({ currentTopWeight: 470, currentVolumeLevel: 1 })

    state = result(state, 'backSquat', 'completed', '2026-09-05')
    expect(state.lifts.backSquat).toMatchObject({ currentTopWeight: 480, currentVolumeLevel: 1 })
    expect(state.lifts.backSquat.failureCheckpoints.map((checkpoint) => checkpoint.weight)).toEqual([500])

    state = result(state, 'backSquat', 'completed', '2026-09-06')
    state = result(state, 'backSquat', 'completed', '2026-09-07')
    expect(state.lifts.backSquat).toMatchObject({ currentTopWeight: 500, currentVolumeLevel: 0 })
    state = result(state, 'backSquat', 'completed', '2026-09-08')
    expect(state.lifts.backSquat).toMatchObject({ currentTopWeight: 510, currentVolumeLevel: 0 })
    expect(state.lifts.backSquat.failureCheckpoints).toEqual([])
  })

  it('supports deep nesting and restores V2, V1, then V0 at the exact weights', () => {
    let state = result(configuredState(500), 'backSquat', 'failed', '2026-08-27')
    state = result(state, 'backSquat', 'completed', '2026-08-28')
    state = result(state, 'backSquat', 'completed', '2026-08-29')
    state = result(state, 'backSquat', 'failed', '2026-08-30') // fail 470 V1
    state = result(state, 'backSquat', 'completed', '2026-08-31') // 420 -> 430
    state = result(state, 'backSquat', 'completed', '2026-09-01') // 430 -> 440
    state = result(state, 'backSquat', 'failed', '2026-09-02') // fail 440 V2

    expect(state.lifts.backSquat.failureCheckpoints.map((checkpoint) => [
      checkpoint.weight,
      checkpoint.restoreVolumeLevel,
    ])).toEqual([[500, 0], [470, 1], [440, 2]])
    expect(state.lifts.backSquat).toMatchObject({ currentTopWeight: 390, currentVolumeLevel: 3 })

    state = completeTo(state, 'backSquat', 430, '2026-09-03')
    expect(state.lifts.backSquat).toMatchObject({ currentTopWeight: 440, currentVolumeLevel: 2 })
    state = result(state, 'backSquat', 'completed', '2026-09-08')
    expect(state.lifts.backSquat).toMatchObject({ currentTopWeight: 450, currentVolumeLevel: 2 })
    state = completeTo(state, 'backSquat', 460, '2026-09-09')
    expect(state.lifts.backSquat).toMatchObject({ currentTopWeight: 470, currentVolumeLevel: 1 })
    state = result(state, 'backSquat', 'completed', '2026-09-11')
    state = completeTo(state, 'backSquat', 490, '2026-09-12')
    expect(state.lifts.backSquat).toMatchObject({ currentTopWeight: 500, currentVolumeLevel: 0 })
  })

  it('does not duplicate or overwrite an unresolved checkpoint on repeated failure', () => {
    let state = result(configuredState(470, 1), 'backSquat', 'failed', '2026-08-27')
    const original = state.lifts.backSquat.failureCheckpoints[0]
    state = completeTo(state, 'backSquat', 460, '2026-08-28')
    expect(state.lifts.backSquat).toMatchObject({ currentTopWeight: 470, currentVolumeLevel: 1 })
    state = result(state, 'backSquat', 'failed', '2026-09-02')

    expect(state.lifts.backSquat.failureCheckpoints).toEqual([original])
    expect(state.lifts.backSquat).toMatchObject({ currentTopWeight: 420, currentVolumeLevel: 2 })
    expect(state.lifts.backSquat.history.at(-1)?.checkpointCreated).toBeNull()
  })

  it('clamps an overshooting tentative success to the innermost checkpoint', () => {
    const state = correctLiftState(configuredState(465, 2), 'backSquat', {
      failureCheckpoints: [{
        id: 'checkpoint-470',
        weight: 470,
        restoreVolumeLevel: 1,
        failureDate: '2026-08-01',
      }],
    })
    const completed = result(state, 'backSquat', 'completed', '2026-08-27')
    expect(completed.lifts.backSquat).toMatchObject({ currentTopWeight: 470, currentVolumeLevel: 1 })
  })

  it('at the 45-lb floor restores a checkpoint stored level after successful reclaim', () => {
    let state = result(configuredState(45), 'backSquat', 'failed', '2026-08-27')
    expect(state.lifts.backSquat).toMatchObject({ currentTopWeight: 45, currentVolumeLevel: 1 })
    state = result(state, 'backSquat', 'failed', '2026-08-28')
    expect(state.lifts.backSquat).toMatchObject({ currentTopWeight: 45, currentVolumeLevel: 2 })
    expect(state.lifts.backSquat.failureCheckpoints).toHaveLength(1)

    state = result(state, 'backSquat', 'completed', '2026-08-29')
    expect(state.lifts.backSquat).toMatchObject({ currentTopWeight: 55, currentVolumeLevel: 0 })
    expect(state.lifts.backSquat.failureCheckpoints).toEqual([])
  })

  it('derives next and highest unresolved checkpoints independently', () => {
    const state = correctLiftState(configuredState(420, 3), 'backSquat', {
      failureCheckpoints: [
        { id: '500', weight: 500, restoreVolumeLevel: 0, failureDate: '2026-08-01' },
        { id: '470', weight: 470, restoreVolumeLevel: 1, failureDate: '2026-08-05' },
        { id: '440', weight: 440, restoreVolumeLevel: 2, failureDate: '2026-08-10' },
      ],
    })
    expect(getNextCheckpoint(state.lifts.backSquat)?.weight).toBe(440)
    expect(getHighestUnresolvedCheckpoint(state.lifts.backSquat)?.weight).toBe(500)
  })
})
