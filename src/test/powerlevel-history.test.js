import { describe, expect, it } from 'vitest'
import { createInitialAppState, correctLiftState, recordWorkoutResult, undoLastWorkout } from '../domain'
import { normalizeHistory, validateSnapshot } from '../../public/powerlevel/history.mjs'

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
      repSet: { weight: 300, reps: 5 } })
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
})
