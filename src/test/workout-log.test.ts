import { describe, expect, it } from 'vitest'
import {
  canCompleteWorkout, completeWorkout, correctLiftState, createInitialAppState,
  getLiftPrescription, isAppState, logWorkoutLift, resetWorkoutLog,
  undoLastWorkout, undoWorkoutLift, workoutLiftIds, type AppState, type LiftId,
} from '../domain'
import { exportBackupJson, validateBackupJson } from '../storage/localState'

const date = '2026-10-01'
const initial = () => createInitialAppState({ startDate: date })
const log = (state: AppState, liftId: LiftId, result: 'completed' | 'failed' | 'skipped') =>
  logWorkoutLift(state, { liftId, result, actualResultDate: date })

function finishedLog() {
  let state = log(initial(), 'backSquat', 'completed')
  state = log(state, 'benchPress', 'failed')
  return log(state, 'deadlift', 'skipped')
}

describe('accessory-style workout logging', () => {
  it('updates next prescriptions immediately and requires all included results to finish', () => {
    const start = initial()
    expect(canCompleteWorkout(start)).toBe(false)
    expect(() => completeWorkout(start, date)).toThrow()
    const state = log(start, 'backSquat', 'completed')
    expect(workoutLiftIds(state, date)).toEqual(['backSquat', 'benchPress', 'deadlift'])
    expect(state.lifts.backSquat.currentTopWeight).toBe(145)
    expect(state.activeWorkout?.results.backSquat?.before.currentTopWeight).toBe(135)
    expect(canCompleteWorkout(state)).toBe(false)
    expect(() => completeWorkout(state, date)).toThrow()
    expect(() => log(state, 'backSquat', 'failed')).toThrow(/Undo/)
    expect(start.activeWorkout).toBeNull()
    expect(isAppState(state)).toBe(true)
  })

  it('undoes any logged lift while preserving other lifts and their changes', () => {
    const logged = finishedLog()
    const undone = undoWorkoutLift(logged, 'backSquat')
    expect(undone.lifts.backSquat).toEqual(initial().lifts.backSquat)
    expect(undone.lifts.benchPress).toEqual(logged.lifts.benchPress)
    expect(undone.activeWorkout?.results.benchPress?.outcome).toBe('failed')
    expect(undone.activeWorkout?.results.deadlift?.outcome).toBe('skipped')
    expect(canCompleteWorkout(undone)).toBe(false)
    expect(isAppState(undone)).toBe(true)
    const relogged = log(undone, 'backSquat', 'failed')
    expect(relogged.lifts.backSquat.currentTopWeight).toBe(85)
    expect(getLiftPrescription(relogged.lifts.backSquat).backoff).toMatchObject({ sets: 2, reps: 2 })
    expect(isAppState(relogged)).toBe(true)
  })

  it('skips without changing a lift or triggering deadlift frequency changes', () => {
    const start = initial()
    const state = log(start, 'deadlift', 'skipped')
    expect(state.lifts).toEqual(start.lifts)
    expect(state.nextActionSequence).toBe(start.nextActionSequence)
    expect(state.activeWorkout?.results.deadlift?.historyEntryId).toBeNull()
    expect(undoWorkoutLift(state, 'deadlift').lifts).toEqual(start.lifts)
  })

  it('restores the deadlift frequency transition and all current progression on reset', () => {
    let state = log(initial(), 'deadlift', 'failed')
    state = log(state, 'benchPress', 'failed')
    expect(state.lifts.deadlift.frequencyMode).toBe('every3DaysAfterFirstFailure')
    const reset = resetWorkoutLog(state)
    expect(reset.lifts).toEqual(initial().lifts)
    expect(reset.activeWorkout).toBeNull()
    expect(isAppState(reset)).toBe(true)
  })

  it('completes a session exactly once with original prescriptions and skipped results', () => {
    const logged = finishedLog()
    expect(canCompleteWorkout(logged)).toBe(true)
    const completed = completeWorkout(logged, date)
    expect(completed.activeWorkout).toBeNull()
    expect(completed.workoutSessions).toHaveLength(1)
    expect(completed.workoutSessions[0].results).toMatchObject([
      { liftId: 'backSquat', outcome: 'completed', prescription: { topWeight: 135, backoff: { sets: 1, reps: 2 } } },
      { liftId: 'benchPress', outcome: 'failed', prescription: { topWeight: 220, backoff: { sets: 1, reps: 3 } } },
      { liftId: 'deadlift', outcome: 'skipped', prescription: { topWeight: 185 } },
    ])
    expect(() => completeWorkout(completed, date)).toThrow()
    expect(isAppState(completed)).toBe(true)
    const reopened = undoLastWorkout(completed)
    expect(reopened.activeWorkout).toEqual(logged.activeWorkout)
    expect(reopened.workoutSessions).toHaveLength(0)
    expect(isAppState(reopened)).toBe(true)
  })

  it('keeps finished sessions when resetting a later log', () => {
    const completed = completeWorkout(finishedLog(), date)
    const next = log(completed, 'backSquat', 'failed')
    const reset = resetWorkoutLog(next)
    expect(reset.workoutSessions).toEqual(completed.workoutSessions)
    expect(reset.lifts).toEqual(completed.lifts)
  })

  it('excludes non-due deadlifts, but can explicitly include an early one', () => {
    const start = correctLiftState(initial(), 'deadlift', { nextDueDate: '2026-10-03' })
    expect(workoutLiftIds(start, date)).toEqual(['backSquat', 'benchPress'])
    let state = log(start, 'backSquat', 'completed')
    state = log(state, 'benchPress', 'completed')
    expect(canCompleteWorkout(state)).toBe(true)
    state = log(state, 'deadlift', 'completed')
    expect(workoutLiftIds(state, date)).toHaveLength(3)
    expect(canCompleteWorkout(state)).toBe(true)
    expect(() => log({ ...start, settings: { allowEarlyWorkouts: false } }, 'deadlift', 'completed')).toThrow(/not due/)
  })

  it('round-trips unfinished logs, skips, sessions and completion undo in backups', () => {
    for (const state of [finishedLog(), completeWorkout(finishedLog(), date)]) {
      const backup = validateBackupJson(exportBackupJson(state), '2026-10-02')
      expect(backup.ok).toBe(true)
      if (backup.ok) {
        expect(backup.state).toEqual(state)
        if (backup.state.activeWorkout) {
          expect(canCompleteWorkout(backup.state)).toBe(true)
          expect(isAppState(completeWorkout(backup.state, '2026-10-02'))).toBe(true)
        }
      }
    }
  })

  it('prevents stale per-lift undo by disallowing corrections during a workout', () => {
    expect(() => correctLiftState(finishedLog(), 'benchPress', { currentTopWeight: 999 })).toThrow(/Complete or reset/)
  })
})
