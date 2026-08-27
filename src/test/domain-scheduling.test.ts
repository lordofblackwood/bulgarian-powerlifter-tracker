import { describe, expect, it } from 'vitest'

import {
  addLocalCalendarDays,
  calendarDayDifference,
  compareLocalDates,
  createInitialAppState,
  formatLocalDate,
  getDueStatus,
  recordWorkoutResult,
  transitionWorkoutResult,
  type AppState,
} from '../domain'

function complete(state: AppState, liftId: 'backSquat' | 'benchPress' | 'deadlift', date: string) {
  return recordWorkoutResult(state, {
    liftId,
    result: 'completed',
    actualResultDate: date,
  })
}

function fail(state: AppState, liftId: 'backSquat' | 'benchPress' | 'deadlift', date: string) {
  return recordWorkoutResult(state, {
    liftId,
    result: 'failed',
    actualResultDate: date,
  })
}

describe('browser-local calendar helpers', () => {
  it('formats from local date fields instead of UTC slicing', () => {
    const lateLocalTime = new Date(2026, 7, 27, 23, 59)
    expect(formatLocalDate(lateLocalTime)).toBe('2026-08-27')
  })

  it('adds local calendar days through month, year, and leap-day boundaries', () => {
    expect(addLocalCalendarDays('2026-08-31', 1)).toBe('2026-09-01')
    expect(addLocalCalendarDays('2026-12-31', 1)).toBe('2027-01-01')
    expect(addLocalCalendarDays('2028-02-28', 1)).toBe('2028-02-29')
    expect(addLocalCalendarDays('2028-02-29', 1)).toBe('2028-03-01')
    expect(addLocalCalendarDays('2026-03-09', -1)).toBe('2026-03-08')
  })

  it('compares due dates and calculates calendar-day distance', () => {
    expect(compareLocalDates('2026-08-27', '2026-08-28')).toBe(-1)
    expect(getDueStatus('2026-08-26', '2026-08-27')).toBe('overdue')
    expect(getDueStatus('2026-08-27', '2026-08-27')).toBe('due')
    expect(getDueStatus('2026-08-28', '2026-08-27')).toBe('notDue')
    expect(calendarDayDifference('2026-08-27', '2026-09-01')).toBe(5)
  })

  it.each(['2026-02-29', '2026-13-01', '2026-00-10', '08/27/2026', '']) (
    'rejects invalid local date %s',
    (value) => expect(() => addLocalCalendarDays(value, 1)).toThrow(RangeError),
  )
})

describe('daily Back Squat and Bench scheduling', () => {
  it.each(['backSquat', 'benchPress'] as const)(
    'schedules %s from the actual result date for completed and failed workouts',
    (liftId) => {
      const start = createInitialAppState({ startDate: '2026-08-27' })
      const completed = complete(start, liftId, '2026-08-29')
      const failed = fail(start, liftId, '2026-08-29')
      expect(completed.lifts[liftId].nextDueDate).toBe('2026-08-30')
      expect(failed.lifts[liftId].nextDueDate).toBe('2026-08-30')
      expect(completed.lifts[liftId].history[0].dueStatusAtResult).toBe('overdue')
    },
  )

  it('does not create backlog or progress state merely because days were missed', () => {
    const start = createInitialAppState({ startDate: '2026-08-27' })
    expect(getDueStatus(start.lifts.backSquat.nextDueDate, '2026-08-30')).toBe('overdue')
    expect(start.lifts.backSquat).toMatchObject({
      currentTopWeight: 135,
      currentVolumeLevel: 0,
      nextDueDate: '2026-08-27',
      history: [],
    })

    const recorded = complete(start, 'backSquat', '2026-08-30')
    expect(recorded.lifts.backSquat).toMatchObject({
      currentTopWeight: 145,
      nextDueDate: '2026-08-31',
    })
    expect(recorded.lifts.backSquat.history).toHaveLength(1)
  })

  it('supports a secondary early workout and schedules from its actual date', () => {
    let state = createInitialAppState({ startDate: '2026-08-27' })
    state = complete(state, 'benchPress', '2026-08-27')
    const early = transitionWorkoutResult(state, {
      liftId: 'benchPress',
      result: 'completed',
      actualResultDate: '2026-08-27',
    })
    expect(early.historyEntry.dueStatusAtResult).toBe('notDue')
    expect(early.state.lifts.benchPress.nextDueDate).toBe('2026-08-28')
  })
})

describe('deadlift frequency state machine', () => {
  it('matches the exact first-failure regression sequence', () => {
    let state = createInitialAppState({ startDate: '2026-08-27' })
    expect(state.lifts.deadlift).toMatchObject({
      currentTopWeight: 185,
      nextDueDate: '2026-08-27',
      frequencyMode: 'dailyUntilFirstFailure',
      firstFailureDate: null,
    })

    state = complete(state, 'deadlift', '2026-08-27')
    expect(state.lifts.deadlift).toMatchObject({
      currentTopWeight: 195,
      nextDueDate: '2026-08-28',
      frequencyMode: 'dailyUntilFirstFailure',
    })

    state = complete(state, 'deadlift', '2026-08-28')
    expect(state.lifts.deadlift).toMatchObject({
      currentTopWeight: 205,
      nextDueDate: '2026-08-29',
      frequencyMode: 'dailyUntilFirstFailure',
    })

    state = fail(state, 'deadlift', '2026-08-29')
    expect(state.lifts.deadlift).toMatchObject({
      currentTopWeight: 155,
      currentVolumeLevel: 1,
      nextDueDate: '2026-09-01',
      frequencyMode: 'every3DaysAfterFirstFailure',
      firstFailureDate: '2026-08-29',
      failureCheckpoints: [{ weight: 205, restoreVolumeLevel: 0 }],
    })
    expect(state.lifts.deadlift.history.at(-1)).toMatchObject({
      triggeredDeadliftFrequencyTransition: true,
      deadliftFrequencyModeBefore: 'dailyUntilFirstFailure',
      deadliftFrequencyModeAfter: 'every3DaysAfterFirstFailure',
    })

    state = complete(state, 'deadlift', '2026-09-01')
    expect(state.lifts.deadlift).toMatchObject({
      currentTopWeight: 165,
      currentVolumeLevel: 1,
      nextDueDate: '2026-09-04',
      frequencyMode: 'every3DaysAfterFirstFailure',
      failureCheckpoints: [{ weight: 205, restoreVolumeLevel: 0 }],
    })
  })

  it('keeps every-three-days mode after later failure and after reclaiming all checkpoints', () => {
    let state = createInitialAppState({
      startDate: '2026-08-27',
      startingWeights: { deadlift: 95 },
    })
    state = fail(state, 'deadlift', '2026-08-27') // 45 V1, checkpoint 95
    state = complete(state, 'deadlift', '2026-08-30') // 55
    state = complete(state, 'deadlift', '2026-09-02') // 65
    state = complete(state, 'deadlift', '2026-09-05') // 75
    state = complete(state, 'deadlift', '2026-09-08') // 85
    state = complete(state, 'deadlift', '2026-09-11') // 95 V0
    state = complete(state, 'deadlift', '2026-09-14') // reclaim ->105
    expect(state.lifts.deadlift.failureCheckpoints).toEqual([])
    expect(state.lifts.deadlift.frequencyMode).toBe('every3DaysAfterFirstFailure')
    expect(state.lifts.deadlift.nextDueDate).toBe('2026-09-17')

    state = fail(state, 'deadlift', '2026-09-17')
    expect(state.lifts.deadlift.frequencyMode).toBe('every3DaysAfterFirstFailure')
    expect(state.lifts.deadlift.firstFailureDate).toBe('2026-08-27')
    expect(state.lifts.deadlift.nextDueDate).toBe('2026-09-20')
    expect(state.lifts.deadlift.history.at(-1)?.triggeredDeadliftFrequencyTransition).toBe(false)
  })

  it('leaves missed deadlift workouts overdue in either mode without creating backlog', () => {
    const daily = createInitialAppState({ startDate: '2026-08-27' })
    expect(getDueStatus(daily.lifts.deadlift.nextDueDate, '2026-09-10')).toBe('overdue')
    expect(daily.lifts.deadlift.history).toEqual([])

    const everyThree = fail(daily, 'deadlift', '2026-08-27')
    expect(getDueStatus(everyThree.lifts.deadlift.nextDueDate, '2026-09-10')).toBe('overdue')
    expect(everyThree.lifts.deadlift.history).toHaveLength(1)
    const recorded = complete(everyThree, 'deadlift', '2026-09-10')
    expect(recorded.lifts.deadlift.nextDueDate).toBe('2026-09-13')
    expect(recorded.lifts.deadlift.history).toHaveLength(2)
  })

  it('prescribes exactly 915 lb on November 8 after the no-failure daily trajectory', () => {
    let state = createInitialAppState({ startDate: '2026-08-27' })
    let date = '2026-08-27'

    while (date < '2026-11-08') {
      state = complete(state, 'deadlift', date)
      date = addLocalCalendarDays(date, 1)
    }

    expect(date).toBe('2026-11-08')
    expect(state.lifts.deadlift.currentTopWeight).toBe(915)
    expect(state.lifts.deadlift.nextDueDate).toBe('2026-11-08')
    expect(state.lifts.deadlift.frequencyMode).toBe('dailyUntilFirstFailure')
    expect(state.lifts.deadlift.history).toHaveLength(73)
  })
})
