import { afterEach, describe, expect, it, vi } from 'vitest'

import { generateProgram } from '../domain/program'
import type { GenerateProgramInput } from '../domain/types'
import { loadLocalState, type LocalAppState } from '../storage/localState'

const STORAGE_KEY = 'bulgarian-powerlifting-lite:v1'

const input: GenerateProgramInput = {
  bestSets: {
    squat: { weight: 315, reps: 5, date: '2026-06-01', competitionStyle: true },
    bench: { weight: 225, reps: 5, competitionStyle: true },
    deadlift: { weight: 405, reps: 3 },
  },
  unit: 'lb',
  trainingDays: 4,
  preferredFirstDay: 'monday',
  loadingIncrement: 5,
  lowerBodySport: false,
}

const draft: LocalAppState['draft'] = {
  bestSets: {
    squat: { weight: '315', reps: '5', date: '2026-06-01', competitionStyle: true },
    bench: { weight: '225', reps: '5', date: '', competitionStyle: true },
    deadlift: { weight: '405', reps: '3', date: '', competitionStyle: false },
  },
  unit: 'lb',
  trainingDays: 4,
  preferredFirstDay: 'monday',
  loadingIncrement: '5',
  lowerBodySport: false,
  bodyWeight: '',
}

function loadSaved(value: unknown): LocalAppState {
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (key: string) => key === STORAGE_KEY ? JSON.stringify(value) : null,
    },
  })
  return loadLocalState()
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('persisted program recovery', () => {
  it('preserves a valid generated v1 program', () => {
    const program = generateProgram(input)
    const saved: LocalAppState = {
      version: 1,
      draft,
      program,
      completion: { [program.days[0].lifts[0].warmups[0].id]: true },
      selectedDay: 3,
    }

    expect(loadSaved(saved)).toEqual(saved)
  })

  it.each([
    ['missing estimates', (program: Record<string, any>) => { delete program.estimates.squat }],
    ['invalid day', (program: Record<string, any>) => { program.days[0] = null }],
    ['invalid lift sets', (program: Record<string, any>) => { program.days[0].lifts[0].warmups = null }],
    ['invalid accessory set', (program: Record<string, any>) => { program.days[0].accessories[0].sets[0].id = 42 }],
  ])('discards a nested program with %s and recovers the setup draft', (_label, corrupt) => {
    const program = structuredClone(generateProgram(input)) as unknown as Record<string, any>
    corrupt(program)

    const loaded = loadSaved({
      version: 1,
      draft,
      program,
      completion: { stale: true },
      selectedDay: 3,
    })

    expect(loaded.program).toBeUndefined()
    expect(loaded.draft).toEqual(draft)
    expect(loaded.selectedDay).toBe(0)
  })
})
