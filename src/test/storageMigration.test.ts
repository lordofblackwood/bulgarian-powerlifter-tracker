import { describe, expect, it } from 'vitest'

import { isAppState } from '../domain'
import { validateBackupJson } from '../storage/localState'

interface LegacyEntryOptions {
  actionSequence: number
  lift: string
  result: 'completed' | 'failed' | 'incomplete'
  date: string
  weight: number
  volume: number
}

function legacyEntry(options: LegacyEntryOptions): Record<string, unknown> {
  return {
    id: `legacy-${options.lift}-${options.actionSequence}`,
    actionSequence: options.actionSequence,
    actualResultDate: options.date,
    liftId: options.lift,
    liftDisplayName: options.lift,
    result: options.result,
    topWeight: options.weight,
    volumeLevelUsed: options.volume,
    previousDueDate: options.date,
    resultingNextDueDate: options.date,
  }
}

function legacyLift(
  currentTopWeight: number,
  nextDueDate: string,
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    currentTopWeight,
    currentVolumeLevel: 0,
    nextDueDate,
    personalRecord: null,
    history: [],
    ...overrides,
  }
}

function legacyState(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    schemaVersion: 1,
    setupComplete: true,
    startingConfiguration: {
      startDate: '2026-08-27',
      startingWeights: { squat: 135, bench: 220, deadlift: 185 },
    },
    settings: { allowEarlyWorkouts: false },
    lifts: {
      squat: legacyLift(135, '2026-08-27', { id: 'squat', displayName: 'Squat' }),
      bench: legacyLift(220, '2026-08-27', { id: 'bench', displayName: 'Bench Press' }),
      deadlift: legacyLift(185, '2026-08-27', {
        id: 'deadlift',
        displayName: 'Deadlift',
        frequencyMode: 'dailyUntilFirstFailure',
        firstFailureDate: null,
      }),
    },
    nextActionSequence: 1,
    undoSnapshot: null,
    ...overrides,
  }
}

function migrate(payload: unknown) {
  const result = validateBackupJson(JSON.stringify(payload), '2026-08-27')
  expect(result.ok).toBe(true)
  if (!result.ok) throw new Error(result.error)
  expect(result.migrated).toBe(true)
  expect(isAppState(result.state)).toBe(true)
  return result.state
}

describe('legacy Auto Bulgarian migration', () => {
  it('preserves generic squat, bench, deadlift, schedules, PRs, settings, and undo', () => {
    const undo = legacyState({
      nextActionSequence: 3,
      lifts: {
        squat: legacyLift(455, '2026-08-30', {
          id: 'squat',
          displayName: 'Squat',
          currentVolumeLevel: 2,
          personalRecord: 500,
        }),
        bench: legacyLift(235, '2026-08-30', { id: 'bench' }),
        deadlift: legacyLift(155, '2026-09-01', {
          id: 'deadlift',
          frequencyMode: 'every3DaysAfterFirstFailure',
          firstFailureDate: '2026-08-29',
        }),
      },
      undoSnapshot: null,
    })
    const payload = legacyState({
      nextActionSequence: 40,
      lifts: {
        squat: legacyLift(420, '2026-08-30', {
          id: 'squat',
          displayName: 'Squat',
          currentVolumeLevel: 3,
          personalRecord: 500,
          history: [
            legacyEntry({
              actionSequence: 1,
              lift: 'Squat',
              result: 'failed',
              date: '2026-08-27',
              weight: 500,
              volume: 0,
            }),
            legacyEntry({
              actionSequence: 2,
              lift: 'Squat',
              result: 'completed',
              date: '2026-08-28',
              weight: 450,
              volume: 1,
            }),
            legacyEntry({
              actionSequence: 3,
              lift: 'Squat',
              result: 'failed',
              date: '2026-08-29',
              weight: 470,
              volume: 1,
            }),
          ],
        }),
        bench: legacyLift(240, '2026-08-31', {
          id: 'bench',
          displayName: 'Bench Press',
          personalRecord: 230,
          history: [
            legacyEntry({
              actionSequence: 4,
              lift: 'Bench Press',
              result: 'completed',
              date: '2026-08-29',
              weight: 230,
              volume: 0,
            }),
          ],
        }),
        deadlift: legacyLift(155, '2026-09-01', {
          id: 'deadlift',
          displayName: 'Deadlift',
          currentVolumeLevel: 1,
          personalRecord: 195,
          frequencyMode: 'dailyUntilFirstFailure',
          firstFailureDate: null,
          history: [
            legacyEntry({
              actionSequence: 5,
              lift: 'Deadlift',
              result: 'failed',
              date: '2026-08-29',
              weight: 205,
              volume: 0,
            }),
          ],
        }),
      },
      undoSnapshot: undo,
    })

    const state = migrate(payload)

    expect(state.setupComplete).toBe(true)
    expect(state.startingConfiguration).toEqual({
      startDate: '2026-08-27',
      startingWeights: { backSquat: 135, benchPress: 220, deadlift: 185 },
    })
    expect(state.settings.allowEarlyWorkouts).toBe(false)
    expect(state.lifts.backSquat).toMatchObject({
      currentTopWeight: 420,
      currentVolumeLevel: 3,
      nextDueDate: '2026-08-30',
      personalRecord: 500,
    })
    expect(state.lifts.backSquat.history).toHaveLength(3)
    expect(state.lifts.benchPress).toMatchObject({
      currentTopWeight: 240,
      nextDueDate: '2026-08-31',
      personalRecord: 230,
    })
    expect(state.lifts.deadlift).toMatchObject({
      currentTopWeight: 155,
      currentVolumeLevel: 1,
      nextDueDate: '2026-09-01',
      frequencyMode: 'every3DaysAfterFirstFailure',
      firstFailureDate: '2026-08-29',
    })
    expect(state.nextActionSequence).toBe(40)
    expect(state.undoSnapshot?.lifts.backSquat).toMatchObject({
      currentTopWeight: 455,
      currentVolumeLevel: 2,
      personalRecord: 500,
    })
  })

  it('reconstructs nested checkpoints from effective history in LIFO order', () => {
    const payload = legacyState({
      lifts: {
        squat: legacyLift(390, '2026-09-05', {
          id: 'squat',
          currentVolumeLevel: 3,
          activePlateau: 500,
          history: [
            legacyEntry({
              actionSequence: 1,
              lift: 'Squat',
              result: 'failed',
              date: '2026-08-27',
              weight: 500,
              volume: 0,
            }),
            legacyEntry({
              actionSequence: 2,
              lift: 'Squat',
              result: 'failed',
              date: '2026-08-30',
              weight: 470,
              volume: 1,
            }),
            legacyEntry({
              actionSequence: 3,
              lift: 'Squat',
              result: 'failed',
              date: '2026-09-02',
              weight: 440,
              volume: 2,
            }),
          ],
        }),
        bench: legacyLift(220, '2026-08-27'),
        deadlift: legacyLift(185, '2026-08-27'),
      },
    })

    const state = migrate(payload)

    expect(
      state.lifts.backSquat.failureCheckpoints.map((checkpoint) => [
        checkpoint.weight,
        checkpoint.restoreVolumeLevel,
      ]),
    ).toEqual([
      [500, 0],
      [470, 1],
      [440, 2],
    ])
  })

  it('does not duplicate a repeated unresolved checkpoint and removes a reclaimed one', () => {
    const repeated = migrate(
      legacyState({
        lifts: {
          squat: legacyLift(420, '2026-09-01', {
            id: 'squat',
            currentVolumeLevel: 2,
            history: [
              legacyEntry({
                actionSequence: 1,
                lift: 'Squat',
                result: 'failed',
                date: '2026-08-27',
                weight: 470,
                volume: 1,
              }),
              legacyEntry({
                actionSequence: 2,
                lift: 'Squat',
                result: 'failed',
                date: '2026-08-31',
                weight: 470,
                volume: 1,
              }),
            ],
          }),
          bench: legacyLift(220, '2026-08-27'),
          deadlift: legacyLift(185, '2026-08-27'),
        },
      }),
    )
    expect(repeated.lifts.backSquat.failureCheckpoints).toHaveLength(1)
    expect(repeated.lifts.backSquat.failureCheckpoints[0]).toMatchObject({
      weight: 470,
      restoreVolumeLevel: 1,
      failureDate: '2026-08-27',
    })

    const reclaimed = migrate(
      legacyState({
        lifts: {
          squat: legacyLift(510, '2026-09-10', {
            id: 'squat',
            activePlateau: 500,
            history: [
              legacyEntry({
                actionSequence: 1,
                lift: 'Squat',
                result: 'failed',
                date: '2026-08-27',
                weight: 500,
                volume: 0,
              }),
              legacyEntry({
                actionSequence: 2,
                lift: 'Squat',
                result: 'completed',
                date: '2026-09-09',
                weight: 500,
                volume: 0,
              }),
            ],
          }),
          bench: legacyLift(220, '2026-08-27'),
          deadlift: legacyLift(185, '2026-08-27'),
        },
      }),
    )
    expect(reclaimed.lifts.backSquat.failureCheckpoints).toEqual([])
  })

  it('uses activePlateau as a best-supported fallback when history cannot reconstruct it', () => {
    const state = migrate(
      legacyState({
        lifts: {
          squat: legacyLift(450, '2026-08-28', {
            id: 'squat',
            currentVolumeLevel: 1,
            activePlateau: {
              weight: 500,
              restoreVolumeLevel: 0,
              failureDate: '2026-08-27',
            },
          }),
          bench: legacyLift(220, '2026-08-27'),
          deadlift: legacyLift(185, '2026-08-27'),
        },
      }),
    )

    expect(state.lifts.backSquat.failureCheckpoints).toEqual([
      expect.objectContaining({
        weight: 500,
        restoreVolumeLevel: 0,
        failureDate: '2026-08-27',
      }),
    ])
  })

  it('archives explicit Zercher state and initializes Back Squat without treating it as a PR', () => {
    const state = migrate(
      legacyState({
        startingConfiguration: {
          startDate: '2026-08-27',
          startingWeights: { zercherSquat: 315, bench: 220, deadlift: 185 },
        },
        lifts: {
          zercherSquat: legacyLift(365, '2026-08-30', {
            id: 'zercherSquat',
            displayName: 'Zercher Squat',
            personalRecord: 355,
            history: [
              legacyEntry({
                actionSequence: 1,
                lift: 'Zercher Squat',
                result: 'completed',
                date: '2026-08-27',
                weight: 355,
                volume: 0,
              }),
            ],
          }),
          bench: legacyLift(235, '2026-08-30', { personalRecord: 225 }),
          deadlift: legacyLift(195, '2026-08-30', { personalRecord: 185 }),
        },
      }),
    )

    expect(state.lifts.backSquat).toMatchObject({
      displayName: 'Back Squat',
      currentTopWeight: 135,
      currentVolumeLevel: 0,
      personalRecord: null,
      history: [],
      failureCheckpoints: [],
      nextDueDate: '2026-08-27',
    })
    expect(state.archivedLegacyHistory).toEqual([
      expect.objectContaining({
        sourceLiftName: 'Zercher Squat',
        reason: 'zercherSquat',
      }),
    ])
    expect(state.migrationNotes.some((note) => note.message.includes('Zercher'))).toBe(true)
    expect(state.lifts.benchPress.currentTopWeight).toBe(235)
    expect(state.lifts.deadlift.currentTopWeight).toBe(195)
  })

  it('preserves generic Back Squat history but archives mixed entries explicitly labeled Zercher', () => {
    const state = migrate(
      legacyState({
        lifts: {
          squat: legacyLift(330, '2026-08-29', {
            id: 'squat',
            displayName: 'Squat',
            personalRecord: 405,
            history: [
              legacyEntry({
                actionSequence: 1,
                lift: 'Squat',
                result: 'completed',
                date: '2026-08-27',
                weight: 315,
                volume: 0,
              }),
              legacyEntry({
                actionSequence: 2,
                lift: 'Zercher Squat',
                result: 'completed',
                date: '2026-08-28',
                weight: 405,
                volume: 0,
              }),
            ],
          }),
          bench: legacyLift(220, '2026-08-27'),
          deadlift: legacyLift(185, '2026-08-27'),
        },
      }),
    )

    expect(state.lifts.backSquat.history).toHaveLength(1)
    expect(state.lifts.backSquat.history[0].topWeight).toBe(315)
    expect(state.lifts.backSquat.personalRecord).toBe(315)
    expect(state.archivedLegacyHistory).toEqual([
      expect.objectContaining({ reason: 'zercherSquat' }),
    ])
  })

  it('preserves a distinct generic Squat PR while archiving Zercher history', () => {
    const state = migrate(
      legacyState({
        lifts: {
          squat: legacyLift(330, '2026-08-29', {
            id: 'squat',
            displayName: 'Squat',
            personalRecord: 455,
            history: [
              legacyEntry({
                actionSequence: 1,
                lift: 'Squat',
                result: 'completed',
                date: '2026-08-27',
                weight: 315,
                volume: 0,
              }),
              legacyEntry({
                actionSequence: 2,
                lift: 'Zercher Squat',
                result: 'completed',
                date: '2026-08-28',
                weight: 405,
                volume: 0,
              }),
            ],
          }),
          bench: legacyLift(220, '2026-08-27'),
          deadlift: legacyLift(185, '2026-08-27'),
        },
      }),
    )

    expect(state.lifts.backSquat.personalRecord).toBe(455)
    expect(state.lifts.backSquat.history.map((entry) => entry.topWeight)).toEqual([315])
    expect(state.archivedLegacyHistory).toEqual([
      expect.objectContaining({ reason: 'zercherSquat' }),
    ])
  })

  it('merges partial per-lift and root history without duplicating shared entries', () => {
    const sharedSquat = legacyEntry({
      actionSequence: 1,
      lift: 'Squat',
      result: 'completed',
      date: '2026-08-27',
      weight: 315,
      volume: 0,
    })
    const rootSquat = legacyEntry({
      actionSequence: 2,
      lift: 'Squat',
      result: 'completed',
      date: '2026-08-28',
      weight: 325,
      volume: 0,
    })
    const rootBench = legacyEntry({
      actionSequence: 3,
      lift: 'Bench Press',
      result: 'completed',
      date: '2026-08-27',
      weight: 220,
      volume: 0,
    })
    const state = migrate(
      legacyState({
        lifts: {
          squat: legacyLift(335, '2026-08-29', { history: [sharedSquat] }),
          bench: legacyLift(230, '2026-08-28', { history: [] }),
          deadlift: legacyLift(185, '2026-08-27'),
        },
        history: [{ ...sharedSquat }, rootSquat, rootBench],
      }),
    )

    expect(state.lifts.backSquat.history.map((entry) => entry.topWeight)).toEqual([315, 325])
    expect(state.lifts.benchPress.history.map((entry) => entry.topWeight)).toEqual([220])
    expect(state.lifts.backSquat.history.map((entry) => entry.id)).toEqual([
      'legacy-Squat-1',
      'legacy-Squat-2',
    ])
  })

  it('infers deadlift mode from the earliest effective failure and stays daily without one', () => {
    const afterFailure = migrate(
      legacyState({
        lifts: {
          squat: legacyLift(135, '2026-08-27'),
          bench: legacyLift(220, '2026-08-27'),
          deadlift: legacyLift(175, '2026-09-04', {
            frequencyMode: 'dailyUntilFirstFailure',
            history: [
              legacyEntry({
                actionSequence: 1,
                lift: 'Deadlift',
                result: 'completed',
                date: '2026-08-27',
                weight: 185,
                volume: 0,
              }),
              legacyEntry({
                actionSequence: 2,
                lift: 'Deadlift',
                result: 'incomplete',
                date: '2026-08-29',
                weight: 205,
                volume: 0,
              }),
              legacyEntry({
                actionSequence: 3,
                lift: 'Deadlift',
                result: 'failed',
                date: '2026-09-01',
                weight: 175,
                volume: 1,
              }),
            ],
          }),
        },
      }),
    )
    expect(afterFailure.lifts.deadlift.frequencyMode).toBe('every3DaysAfterFirstFailure')
    expect(afterFailure.lifts.deadlift.firstFailureDate).toBe('2026-08-29')
    expect(afterFailure.lifts.deadlift.history).toMatchObject([
      {
        deadliftFrequencyModeBefore: 'dailyUntilFirstFailure',
        deadliftFrequencyModeAfter: 'dailyUntilFirstFailure',
        triggeredDeadliftFrequencyTransition: false,
        stateBefore: {
          frequencyMode: 'dailyUntilFirstFailure',
          firstFailureDate: null,
        },
        stateAfter: {
          frequencyMode: 'dailyUntilFirstFailure',
          firstFailureDate: null,
        },
      },
      {
        deadliftFrequencyModeBefore: 'dailyUntilFirstFailure',
        deadliftFrequencyModeAfter: 'every3DaysAfterFirstFailure',
        triggeredDeadliftFrequencyTransition: true,
        stateBefore: {
          frequencyMode: 'dailyUntilFirstFailure',
          firstFailureDate: null,
        },
        stateAfter: {
          frequencyMode: 'every3DaysAfterFirstFailure',
          firstFailureDate: '2026-08-29',
        },
      },
      {
        deadliftFrequencyModeBefore: 'every3DaysAfterFirstFailure',
        deadliftFrequencyModeAfter: 'every3DaysAfterFirstFailure',
        triggeredDeadliftFrequencyTransition: false,
        stateBefore: {
          frequencyMode: 'every3DaysAfterFirstFailure',
          firstFailureDate: '2026-08-29',
        },
        stateAfter: {
          frequencyMode: 'every3DaysAfterFirstFailure',
          firstFailureDate: '2026-08-29',
        },
      },
    ])

    const noFailure = migrate(
      legacyState({
        lifts: {
          squat: legacyLift(135, '2026-08-27'),
          bench: legacyLift(220, '2026-08-27'),
          deadlift: legacyLift(205, '2026-08-29', {
            frequencyMode: 'every3DaysAfterFirstFailure',
            firstFailureDate: '2026-08-20',
            history: [
              legacyEntry({
                actionSequence: 1,
                lift: 'Deadlift',
                result: 'completed',
                date: '2026-08-27',
                weight: 185,
                volume: 0,
              }),
            ],
          }),
        },
      }),
    )
    expect(noFailure.lifts.deadlift.frequencyMode).toBe('dailyUntilFirstFailure')
    expect(noFailure.lifts.deadlift.firstFailureDate).toBeNull()
  })

  it('migrates each lift independently without leaking checkpoints, volume, or schedules', () => {
    const state = migrate(
      legacyState({
        lifts: {
          squat: legacyLift(450, '2026-08-30', {
            id: 'squat',
            currentVolumeLevel: 1,
            activePlateau: {
              weight: 500,
              restoreVolumeLevel: 0,
              failureDate: '2026-08-27',
            },
          }),
          bench: legacyLift(275, '2026-09-02', {
            id: 'bench',
            currentVolumeLevel: 4,
            personalRecord: 265,
          }),
          deadlift: legacyLift(315, '2026-09-05', {
            id: 'deadlift',
            currentVolumeLevel: 2,
            personalRecord: 305,
          }),
        },
      }),
    )

    expect(state.lifts.backSquat.failureCheckpoints).toHaveLength(1)
    expect(state.lifts.backSquat.currentVolumeLevel).toBe(1)
    expect(state.lifts.benchPress).toMatchObject({
      currentTopWeight: 275,
      currentVolumeLevel: 4,
      nextDueDate: '2026-09-02',
      personalRecord: 265,
      failureCheckpoints: [],
    })
    expect(state.lifts.deadlift).toMatchObject({
      currentTopWeight: 315,
      currentVolumeLevel: 2,
      nextDueDate: '2026-09-05',
      personalRecord: 305,
      failureCheckpoints: [],
      frequencyMode: 'dailyUntilFirstFailure',
      firstFailureDate: null,
    })
  })
})

describe('replaced weekly-planner migration', () => {
  it('archives the full v1 payload without reinterpreting incompatible training semantics', () => {
    const weeklyPlanner = {
      version: 1,
      draft: {
        bestSets: {
          squat: { weight: '315', reps: '5', date: '2026-06-01' },
          bench: { weight: '225', reps: '5', date: '' },
          deadlift: { weight: '405', reps: '3', date: '' },
        },
        unit: 'lb',
        trainingDays: 4,
        lowerBodySport: true,
      },
      program: {
        version: 1,
        bestSets: { squat: { weight: 315, reps: 5 } },
        days: [{ id: 'day-1', title: 'Legacy generated day' }],
      },
      completion: { 'day-1:squat:top': true },
      selectedDay: 0,
    }

    const state = migrate(weeklyPlanner)

    expect(state.setupComplete).toBe(false)
    expect(state.lifts.backSquat.currentTopWeight).toBe(135)
    expect(state.lifts.benchPress.currentTopWeight).toBe(220)
    expect(state.lifts.deadlift.currentTopWeight).toBe(185)
    expect(state.archivedLegacyHistory).toHaveLength(1)
    expect(state.archivedLegacyHistory[0]).toMatchObject({
      sourceLiftName: 'Bulgarian Powerlifting 2.0 Lite weekly planner',
      reason: 'unrecognizedLegacy',
      original: weeklyPlanner,
    })
    expect(state.migrationNotes[0].message).toContain('incompatible')
  })
})
