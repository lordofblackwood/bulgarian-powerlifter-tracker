import { describe, expect, it } from 'vitest'

import {
  getBackoffPrescription,
  getLegacyBackoffPrescription,
  getLiftPrescription,
  createInitialAppState,
  type LiftId,
} from '../domain'

describe('daily baseline backoff ladders', () => {
  it.each([
    [0, 1, 2, 3],
    [1, 2, 2, 3],
    [2, 3, 2, 3],
    [3, 1, 3, 4],
    [4, 2, 3, 4],
    [5, 3, 3, 4],
    [6, 1, 4, 5],
    [25, 2, 10, 11],
  ])('maps level %i to %i sets with squat/bench starting reps', (level, sets, squatReps, benchReps) => {
    expect(getBackoffPrescription(365, level, 'backSquat')).toEqual({
      weight: 310, sets, reps: squatReps, totalReps: sets * squatReps,
    })
    expect(getBackoffPrescription(365, level, 'benchPress')).toEqual({
      weight: 310, sets, reps: benchReps, totalReps: sets * benchReps,
    })
  })

  it.each([
    [0, 0, 0, 0], [1, 1, 1, 1], [2, 2, 1, 2], [3, 3, 1, 3],
    [4, 1, 2, 2], [6, 3, 2, 6], [7, 1, 3, 3], [25, 1, 9, 9],
  ])('preserves the original deadlift ladder at level %i', (level, sets, reps, totalReps) => {
    expect(getBackoffPrescription(365, level, 'deadlift')).toEqual({
      weight: level === 0 ? null : 315, sets, reps, totalReps,
    })
  })

  it('uses 85% rounded down to 5 lb and respects the minimum load', () => {
    expect(getBackoffPrescription(220, 0, 'benchPress').weight).toBe(185)
    expect(getBackoffPrescription(135, 0, 'backSquat').weight).toBe(110)
    for (const liftId of ['backSquat', 'benchPress', 'deadlift'] as const) {
      expect(getBackoffPrescription(45, 5, liftId).weight).toBe(45)
    }
  })

  it('prescribes one top single plus the daily baseline immediately', () => {
    const state = createInitialAppState({ startDate: '2026-08-27' })
    expect(getLiftPrescription(state.lifts.backSquat)).toEqual({
      topWeight: 135, topSets: 1, topReps: 1, volumeLevel: 0,
      backoff: { weight: 110, sets: 1, reps: 2, totalReps: 2 },
    })
    expect(getLiftPrescription(state.lifts.benchPress).backoff).toEqual({
      weight: 185, sets: 1, reps: 3, totalReps: 3,
    })
  })

  it('retains the legacy calculation for historical workouts', () => {
    expect(getLegacyBackoffPrescription(300, 0)).toEqual({
      weight: null, sets: 0, reps: 0, totalReps: 0,
    })
    expect(getLegacyBackoffPrescription(300, 2)).toEqual({
      weight: 250, sets: 2, reps: 1, totalReps: 2,
    })
  })

  it.each([[44, 0], [100, -1], [100, 1.5], [Number.NaN, 1]])(
    'rejects invalid input (%s, %s) for every lift', (weight, level) => {
      for (const liftId of ['backSquat', 'benchPress', 'deadlift'] as LiftId[]) {
        expect(() => getBackoffPrescription(weight, level, liftId)).toThrow(RangeError)
      }
    },
  )
})
