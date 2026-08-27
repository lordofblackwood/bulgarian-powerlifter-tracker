import { describe, expect, it } from 'vitest'

import {
  getBackoffPrescription,
  getLiftPrescription,
  createInitialAppState,
} from '../domain'

describe('the indefinite backoff-volume ladder', () => {
  it.each([
    [0, 0, 0, 0],
    [1, 1, 1, 1],
    [2, 2, 1, 2],
    [3, 3, 1, 3],
    [4, 1, 2, 2],
    [6, 3, 2, 6],
    [7, 1, 3, 3],
    [9, 3, 3, 9],
    [10, 1, 4, 4],
    [12, 3, 4, 12],
    [13, 1, 5, 5],
    [25, 1, 9, 9],
  ])('maps level %i to %i sets of %i (%i total)', (level, sets, reps, totalReps) => {
    expect(getBackoffPrescription(365, level)).toEqual({
      weight: level === 0 ? null : 315,
      sets,
      reps,
      totalReps,
    })
  })

  it('clamps backoff weight at 45 lb', () => {
    expect(getBackoffPrescription(80, 1)).toEqual({
      weight: 45,
      sets: 1,
      reps: 1,
      totalReps: 1,
    })
    expect(getBackoffPrescription(45, 12).weight).toBe(45)
  })

  it('prescribes exactly one top single and no required warmups', () => {
    const state = createInitialAppState({ startDate: '2026-08-27' })
    expect(getLiftPrescription(state.lifts.backSquat)).toEqual({
      topWeight: 135,
      topSets: 1,
      topReps: 1,
      volumeLevel: 0,
      backoff: { weight: null, sets: 0, reps: 0, totalReps: 0 },
    })
  })

  it.each([
    [44, 0],
    [100, -1],
    [100, 1.5],
    [Number.NaN, 1],
  ])('rejects invalid prescription input (%s, %s)', (weight, level) => {
    expect(() => getBackoffPrescription(weight, level)).toThrow(RangeError)
  })
})
