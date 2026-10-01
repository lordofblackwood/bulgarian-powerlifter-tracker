import { describe, expect, it } from 'vitest'
import { createInitialAppState, correctLiftState, recordWorkoutResult, undoLastWorkout, logWorkoutLift, completeWorkout } from '../domain'
import { normalizeHistory, readSourceState, validateSnapshot } from '../../public/powerlevel/history.mjs'

function ready() {
  return correctLiftState(createInitialAppState({ startDate: '2026-09-09' }), 'backSquat', {
    currentTopWeight: 350, currentVolumeLevel: 15,
  })
}

describe('completed rep-set evidence for Powerlevel', () => {
  it('syncs real completed backoff history with per-set reps and leaves the top single intact', () => {
    const state = recordWorkoutResult(ready(), {
      liftId: 'backSquat', actualResultDate: '2026-09-09', result: 'completed',
    })
    const snapshot = normalizeHistory('bulgarian', state)
    expect(snapshot.events).toHaveLength(1)
    expect(snapshot.events[0]).toMatchObject({ weight: 350, reps: 1, singleCompleted: true,
      repSet: { weight: 295, reps: 7 } })
    expect(validateSnapshot(snapshot, 'bulgarian')).toBe(snapshot)
  })

  it('a failed backoff cannot supply an estimate while its completed single remains proven', () => {
    const state = recordWorkoutResult(ready(), {
      liftId: 'backSquat', actualResultDate: '2026-09-09', result: 'failed',
      topSingleCompleted: true, backoffWorkCompleted: false, failureCause: 'backoff',
    })
    const event = normalizeHistory('bulgarian', state).events[0]
    expect(event.singleCompleted).toBe(true)
    expect(event.repSet).toBeUndefined()
  })

  it('prescriptions and undone sets never become synced potential evidence', () => {
    const state = ready()
    expect(normalizeHistory('bulgarian', state).events).toHaveLength(0)
    const logged = recordWorkoutResult(state, {
      liftId: 'backSquat', actualResultDate: '2026-09-09', result: 'completed',
    })
    expect(normalizeHistory('bulgarian', undoLastWorkout(logged)).events).toHaveLength(0)
  })

  it('keeps version 2 historical rep-set evidence readable', () => {
    const state = recordWorkoutResult(ready(), {
      liftId: 'backSquat', actualResultDate: '2026-09-09', result: 'completed',
    })
    state.schemaVersion = 2
    Object.assign(state.lifts.backSquat.history[0], { backoffWeight: 300, backoffReps: 5 })
    expect(normalizeHistory('bulgarian', state).events[0].repSet).toEqual({ weight: 300, reps: 5 })
  })

  it('syncs results only after workout completion and removes reopened results', () => {
    let state = logWorkoutLift(ready(), { liftId: 'backSquat', result: 'completed', actualResultDate: '2026-09-09' })
    expect(normalizeHistory('bulgarian', state).events).toHaveLength(0)
    state = logWorkoutLift(state, { liftId: 'benchPress', result: 'skipped', actualResultDate: '2026-09-09' })
    state = logWorkoutLift(state, { liftId: 'deadlift', result: 'skipped', actualResultDate: '2026-09-09' })
    state = completeWorkout(state, '2026-09-09')
    expect(normalizeHistory('bulgarian', state).events).toHaveLength(1)
    expect(normalizeHistory('bulgarian', undoLastWorkout(state)).events).toHaveLength(0)
  })

  it('prefers the current saved state and falls back to version 2 before migration', () => {
    const entries = new Map([['auto-bulgarian:state:v2', 'old']])
    const storage = { getItem: key => entries.get(key) ?? null }
    expect(readSourceState('bulgarian', storage)).toBe('old')
    entries.set('auto-bulgarian:state:v3', 'new')
    expect(readSourceState('bulgarian', storage)).toBe('new')
    expect(readSourceState('accessory', storage)).toBeNull()
  })
})
