import { assertLocalDate, getDueStatus } from './dates'
import { cloneAppState, createAppStateSnapshot, transitionWorkoutResult } from './state'
import { LIFT_IDS, type AppState, type LiftId, type LiftStates, type LocalDate, type RecordWorkoutResultInput } from './types'
import { getLiftPrescription } from './volume'

export function workoutLiftIds(state: AppState, today: LocalDate): LiftId[] {
  return state.activeWorkout?.liftIds ?? LIFT_IDS.filter(id => getDueStatus(state.lifts[id].nextDueDate, today) !== 'notDue')
}

export function canCompleteWorkout(state: AppState): boolean {
  const active = state.activeWorkout
  return active !== null && active.liftIds.length > 0 && active.liftIds.every(id => active.results[id])
}

export function logWorkoutLift(
  state: AppState,
  input: RecordWorkoutResultInput | { liftId: LiftId; result: 'skipped'; actualResultDate: LocalDate },
): AppState {
  assertLocalDate(input.actualResultDate, 'Result date')
  if (!LIFT_IDS.includes(input.liftId)) throw new RangeError('Lift is invalid.')
  if (state.activeWorkout?.results[input.liftId]) throw new RangeError('Undo this lift’s result before logging it again.')
  const ids = workoutLiftIds(state, input.actualResultDate)
  if (!ids.includes(input.liftId) && !state.settings.allowEarlyWorkouts) {
    throw new RangeError('This lift is not due yet.')
  }
  const before = structuredClone(state.lifts[input.liftId])
  const transition = input.result === 'skipped' ? null : transitionWorkoutResult(state, input)
  const next = transition?.state ?? cloneAppState(state)
  return {
    ...next,
    undoSnapshot: null,
    activeWorkout: {
      date: state.activeWorkout?.date ?? input.actualResultDate,
      liftIds: ids.includes(input.liftId) ? [...ids] : [...ids, input.liftId],
      results: {
        ...state.activeWorkout?.results,
        [input.liftId]: {
          before, outcome: input.result, recordedDate: input.actualResultDate,
          historyEntryId: transition?.historyEntry.id ?? null,
        },
      },
    },
  }
}

export function undoWorkoutLift(state: AppState, liftId: LiftId): AppState {
  const logged = state.activeWorkout?.results[liftId]
  if (!logged || !state.activeWorkout) return state
  const results = { ...state.activeWorkout.results }
  delete results[liftId]
  return {
    ...state,
    lifts: { ...state.lifts, [liftId]: structuredClone(logged.before) } as LiftStates,
    activeWorkout: { ...state.activeWorkout, results },
    undoSnapshot: null,
  }
}

export function resetWorkoutLog(state: AppState): AppState {
  let next = state
  for (const liftId of LIFT_IDS) next = undoWorkoutLift(next, liftId)
  return { ...next, activeWorkout: null, undoSnapshot: null }
}

export function completeWorkout(state: AppState, today: LocalDate): AppState {
  assertLocalDate(today, 'Completion date')
  if (!canCompleteWorkout(state) || !state.activeWorkout) {
    throw new RangeError('Log or skip every lift in this workout before completing it.')
  }
  const active = state.activeWorkout
  return {
    ...state,
    activeWorkout: null,
    workoutSessions: [{
      id: `session-${today}-${state.workoutSessions.length + 1}`,
      startedDate: active.date,
      completedDate: today,
      results: active.liftIds.map(liftId => {
        const logged = active.results[liftId]!
        return { liftId, outcome: logged.outcome, recordedDate: logged.recordedDate, prescription: getLiftPrescription(logged.before) }
      }),
    }, ...state.workoutSessions],
    // Undo completion reopens the logged session; per-lift Undo can then correct it.
    undoSnapshot: createAppStateSnapshot(state),
  }
}
