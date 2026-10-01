import { describe, expect, it } from 'vitest'

import {
  SCHEMA_VERSION,
  createInitialAppState,
  createUnconfiguredAppState,
  isAppState,
  recordWorkoutResult,
  type AppState,
} from '../domain'
import {
  CURRENT_STORAGE_KEY,
  LEGACY_STORAGE_KEYS,
  BackupValidationError,
  createImportPreview,
  deserializeAppState,
  eraseLocalState,
  loadLocalState,
  loadLocalStateWithMetadata,
  replaceStoredStateAfterRecovery,
  saveLocalState,
  serializeAppState,
  serializeStorageRecovery,
  validateBackupJson,
  type StorageAdapter,
} from '../storage/localState'

class MemoryStorage implements StorageAdapter {
  readonly values = new Map<string, string>()
  setCalls = 0
  failWrites = false

  getItem(key: string): string | null {
    return this.values.get(key) ?? null
  }

  setItem(key: string, value: string): void {
    this.setCalls += 1
    if (this.failWrites) throw new Error('quota')
    this.values.set(key, value)
  }

  removeItem(key: string): void {
    this.values.delete(key)
  }
}

function stateWithCompleteData(): AppState {
  let state = createInitialAppState({
    startDate: '2026-08-27',
    startingWeights: { backSquat: 500, benchPress: 220, deadlift: 205 },
    settings: { allowEarlyWorkouts: false },
  })
  state = recordWorkoutResult(state, {
    liftId: 'backSquat',
    result: 'failed',
    actualResultDate: '2026-08-27',
    topSingleCompleted: false,
  })
  state = recordWorkoutResult(state, {
    liftId: 'benchPress',
    result: 'completed',
    actualResultDate: '2026-08-27',
  })
  state = recordWorkoutResult(state, {
    liftId: 'deadlift',
    result: 'failed',
    actualResultDate: '2026-08-27',
    failureCause: 'incomplete',
  })
  return state
}

describe('current state persistence', () => {
  it('round-trips every state branch including checkpoints, history, scheduling, deadlift mode, and undo', () => {
    const state = stateWithCompleteData()
    const serialized = serializeAppState(state)
    const restored = deserializeAppState(serialized, '2026-08-27')

    expect(restored).toEqual(state)
    expect(restored).not.toBe(state)
    expect(restored.lifts.backSquat.failureCheckpoints).toEqual(
      state.lifts.backSquat.failureCheckpoints,
    )
    expect(restored.lifts.deadlift.frequencyMode).toBe('every3DaysAfterFirstFailure')
    expect(restored.lifts.deadlift.firstFailureDate).toBe('2026-08-27')
    expect(restored.undoSnapshot).toEqual(state.undoSnapshot)
    expect(isAppState(restored)).toBe(true)
  })

  it('saves and loads the current versioned key', () => {
    const storage = new MemoryStorage()
    const state = stateWithCompleteData()

    expect(saveLocalState(state, storage)).toBe(true)
    expect(storage.values.has(CURRENT_STORAGE_KEY)).toBe(true)
    expect(loadLocalState('2026-08-27', storage)).toEqual(state)
  })

  it('returns a fresh unconfigured state when storage is absent', () => {
    const state = loadLocalState('2026-12-31', null)

    expect(state).toEqual(createUnconfiguredAppState('2026-12-31'))
    expect(state.setupComplete).toBe(false)
  })

  it('does not throw or overwrite valid data when saving an invalid state', () => {
    const storage = new MemoryStorage()
    const state = stateWithCompleteData()
    expect(saveLocalState(state, storage)).toBe(true)
    const before = storage.getItem(CURRENT_STORAGE_KEY)

    const invalid = { ...state, schemaVersion: 999 } as unknown as AppState
    expect(saveLocalState(invalid, storage)).toBe(false)
    expect(storage.getItem(CURRENT_STORAGE_KEY)).toBe(before)
  })

  it('tolerates unavailable or quota-blocked storage', () => {
    const blocked: StorageAdapter = {
      getItem: () => {
        throw new Error('blocked')
      },
      setItem: () => {
        throw new Error('quota')
      },
      removeItem: () => {
        throw new Error('blocked')
      },
    }

    expect(saveLocalState(stateWithCompleteData(), blocked)).toBe(false)
    expect(() => eraseLocalState(blocked)).not.toThrow()
    expect(loadLocalState('2026-08-27', blocked)).toEqual(
      createUnconfiguredAppState('2026-08-27'),
    )
    const loadResult = loadLocalStateWithMetadata('2026-08-27', blocked)
    expect(loadResult.requiresRecovery).toBe(true)
    expect(loadResult.unreadableStoredPayloads).toHaveLength(1 + LEGACY_STORAGE_KEYS.length)
  })

  it('erases current and fallback keys so legacy data cannot reappear after reset', () => {
    const storage = new MemoryStorage()
    storage.values.set(CURRENT_STORAGE_KEY, '{}')
    LEGACY_STORAGE_KEYS.forEach((key) => storage.values.set(key, '{}'))
    storage.values.set('unrelated', 'keep')

    eraseLocalState(storage)

    expect(storage.values.get('unrelated')).toBe('keep')
    expect(storage.values.has(CURRENT_STORAGE_KEY)).toBe(false)
    LEGACY_STORAGE_KEYS.forEach((key) => expect(storage.values.has(key)).toBe(false))
  })
})

describe('backup validation and preview', () => {
  it('returns a useful summary without changing the state', () => {
    const state = stateWithCompleteData()
    const before = structuredClone(state)
    const preview = createImportPreview(state)

    expect(preview).toMatchObject({
      schemaVersion: SCHEMA_VERSION,
      setupComplete: true,
      startDate: '2026-08-27',
      totalHistoryEntries: 3,
      totalFailureCheckpoints: 2,
      deadliftFrequencyMode: 'every3DaysAfterFirstFailure',
      deadliftFirstFailureDate: '2026-08-27',
      hasUndoSnapshot: true,
    })
    expect(preview.lifts.backSquat).toMatchObject({
      topWeight: 450,
      volumeLevel: 1,
      checkpointCount: 1,
      historyCount: 1,
    })
    expect(state).toEqual(before)
  })

  it('prepares a valid import as an independent clone', () => {
    const current = stateWithCompleteData()
    const currentBefore = structuredClone(current)
    const result = validateBackupJson(serializeAppState(current), '2026-08-27')

    expect(result.ok).toBe(true)
    if (!result.ok) throw new Error(result.error)
    expect(result.migrated).toBe(false)
    expect(result.state).toEqual(current)
    result.state.lifts.backSquat.currentTopWeight = 999
    expect(current).toEqual(currentBefore)
  })

  it.each([
    ['', 'empty'],
    ['{not json', 'valid JSON'],
    [JSON.stringify({ schemaVersion: 99 }), 'newer'],
    [JSON.stringify({ schemaVersion: SCHEMA_VERSION, setupComplete: true }), 'startingConfiguration'],
    [JSON.stringify({ hello: 'world' }), 'recognized'],
  ])('rejects an invalid backup safely: %s', (json, expectedMessage) => {
    const current = stateWithCompleteData()
    const before = structuredClone(current)
    const result = validateBackupJson(json, '2026-08-27')

    expect(result.ok).toBe(false)
    if (result.ok) throw new Error('Expected rejection')
    expect(result.error).toContain(expectedMessage)
    expect(current).toEqual(before)
  })

  it('throws a typed error only from the explicit deserialize convenience API', () => {
    expect(() => deserializeAppState('{broken', '2026-08-27')).toThrow(
      BackupValidationError,
    )
  })

  it('accepts a labeled backup envelope while still validating its state', () => {
    const state = stateWithCompleteData()
    const result = validateBackupJson(
      JSON.stringify({
        format: 'auto-bulgarian-backup',
        backupVersion: 1,
        exportedAt: '2026-08-27T12:00:00-04:00',
        state,
      }),
      '2026-08-27',
    )

    expect(result.ok).toBe(true)
    if (result.ok) expect(result.state).toEqual(state)
  })
})

describe('fallback-key loading', () => {
  it('recovers from a legacy key without overwriting an unreadable current payload', () => {
    const storage = new MemoryStorage()
    const legacyKey = 'bulgarian-powerlifting-lite:v1'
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
      },
      program: { version: 1, generated: 'legacy program retained verbatim' },
      completion: { 'day-1:squat:top': true },
      selectedDay: 2,
    }
    storage.values.set(CURRENT_STORAGE_KEY, '{corrupt')
    storage.values.set(legacyKey, JSON.stringify(weeklyPlanner))

    const loaded = loadLocalStateWithMetadata('2026-08-27', storage)

    expect(loaded.sourceKey).toBe(legacyKey)
    expect(loaded.migrated).toBe(true)
    expect(loaded.requiresRecovery).toBe(true)
    expect(loaded.warnings[0]).toContain(CURRENT_STORAGE_KEY)
    expect(loaded.unreadableStoredPayloads).toEqual([
      expect.objectContaining({ key: CURRENT_STORAGE_KEY, rawValue: '{corrupt' }),
    ])
    expect(loaded.state.setupComplete).toBe(false)
    expect(loaded.state.archivedLegacyHistory).toHaveLength(1)
    expect(loaded.state.archivedLegacyHistory[0].original).toEqual(weeklyPlanner)
    expect(storage.getItem(legacyKey)).toBe(JSON.stringify(weeklyPlanner))
    expect(storage.getItem(CURRENT_STORAGE_KEY)).toBe('{corrupt')
    expect(storage.setCalls).toBe(0)
  })

  it('seamlessly saves a recognized legacy migration when no unreadable data exists', () => {
    const storage = new MemoryStorage()
    const legacyKey = 'bulgarian-powerlifting-lite:v1'
    storage.values.set(legacyKey, JSON.stringify({
      version: 1,
      draft: { bestSets: {}, unit: 'lb', trainingDays: 4 },
      completion: {},
      selectedDay: 0,
    }))

    const loaded = loadLocalStateWithMetadata('2026-08-27', storage)

    expect(loaded.requiresRecovery).toBe(false)
    expect(loaded.unreadableStoredPayloads).toEqual([])
    expect(isAppState(JSON.parse(storage.getItem(CURRENT_STORAGE_KEY) ?? 'null'))).toBe(true)
    expect(storage.getItem(legacyKey)).not.toBeNull()
  })

  it('can recheck a legacy payload without writing during the read', () => {
    const storage = new MemoryStorage()
    const legacyKey = 'bulgarian-powerlifting-lite:v1'
    storage.values.set(legacyKey, JSON.stringify({
      version: 1,
      draft: { bestSets: {}, unit: 'lb', trainingDays: 4 },
      completion: {},
      selectedDay: 0,
    }))

    const loaded = loadLocalStateWithMetadata('2026-08-27', storage, {
      persistMigratedState: false,
    })

    expect(loaded.migrated).toBe(true)
    expect(loaded.requiresRecovery).toBe(false)
    expect(storage.setCalls).toBe(0)
    expect(storage.getItem(CURRENT_STORAGE_KEY)).toBeNull()
  })

  it('reports a recovered legacy state when its automatic upgrade cannot be saved', () => {
    const storage = new MemoryStorage()
    const legacyKey = 'bulgarian-powerlifting-lite:v1'
    const legacyRaw = JSON.stringify({
      version: 1,
      draft: { bestSets: {}, unit: 'lb', trainingDays: 4 },
      completion: {},
      selectedDay: 0,
    })
    storage.values.set(legacyKey, legacyRaw)
    storage.failWrites = true

    const loaded = loadLocalStateWithMetadata('2026-08-27', storage)

    expect(loaded.sourceKey).toBe(legacyKey)
    expect(loaded.requiresRecovery).toBe(true)
    expect(loaded.unreadableStoredPayloads).toEqual([])
    expect(loaded.warnings).toContain(
      'Recovered data is valid, but it could not be saved to browser storage.',
    )
    expect(storage.getItem(legacyKey)).toBe(legacyRaw)
    expect(storage.getItem(CURRENT_STORAGE_KEY)).toBeNull()
  })

  it('exports exact unreadable raw values alongside the recovered state', () => {
    const storage = new MemoryStorage()
    storage.values.set(CURRENT_STORAGE_KEY, '{corrupt')
    const loaded = loadLocalStateWithMetadata('2026-08-27', storage)

    const recoveryJson = serializeStorageRecovery(loaded, '2026-08-27T17:00:00.000Z')
    const recovery = JSON.parse(recoveryJson) as Record<string, unknown>

    expect(recovery).toMatchObject({
      format: 'auto-bulgarian-storage-recovery',
      formatVersion: 1,
      exportedAt: '2026-08-27T17:00:00.000Z',
      unreadableStoredPayloads: [
        expect.objectContaining({ key: CURRENT_STORAGE_KEY, rawValue: '{corrupt' }),
      ],
      recoveredState: loaded.state,
    })
    expect(storage.getItem(CURRENT_STORAGE_KEY)).toBe('{corrupt')

    const validatedRecovery = validateBackupJson(recoveryJson, '2026-08-27')
    expect(validatedRecovery.ok).toBe(true)
    if (validatedRecovery.ok) expect(validatedRecovery.state).toEqual(loaded.state)
  })

  it('only replaces unreadable data after a successful explicit recovery write', () => {
    const storage = new MemoryStorage()
    const legacyKey = LEGACY_STORAGE_KEYS[0]
    storage.values.set(CURRENT_STORAGE_KEY, '{corrupt')
    storage.values.set(legacyKey, 'legacy-raw')
    const replacement = stateWithCompleteData()

    storage.failWrites = true
    expect(replaceStoredStateAfterRecovery(replacement, storage)).toBe(false)
    expect(storage.getItem(CURRENT_STORAGE_KEY)).toBe('{corrupt')
    expect(storage.getItem(legacyKey)).toBe('legacy-raw')

    storage.failWrites = false
    expect(replaceStoredStateAfterRecovery(replacement, storage)).toBe(true)
    expect(JSON.parse(storage.getItem(CURRENT_STORAGE_KEY) ?? 'null')).toEqual(replacement)
    expect(storage.getItem(legacyKey)).toBeNull()
  })
})
