import { describe, expect, it } from 'vitest'
import {
  SCHEMA_VERSION, createInitialAppState, correctLiftState, getLiftPrescription,
  getLegacyBackoffPrescription, recordWorkoutResult, undoLastWorkout,
  type AppState, type AppStateSnapshot, type WorkoutHistoryEntry,
} from '../domain'
import {
  CURRENT_STORAGE_KEY, loadLocalStateWithMetadata, validateBackupJson, exportBackupJson,
} from '../storage/localState'

// Represent a real v2 save: old prescriptions, no prescription-version field,
// and a complete undo snapshot. The current state is intentionally mid-rebuild.
function v2Fixture() {
  let state = createInitialAppState({ startDate: '2026-08-27' })
  state = recordWorkoutResult(state, { liftId: 'benchPress', result: 'completed', actualResultDate: '2026-08-27' })
  state = correctLiftState(state, 'backSquat', { currentTopWeight: 300, currentVolumeLevel: 2 })
  state = recordWorkoutResult(state, { liftId: 'backSquat', result: 'failed', actualResultDate: '2026-08-27' })
  const legacySnapshot = (snapshot: AppStateSnapshot) => ({
    ...snapshot,
    schemaVersion: 2,
    lifts: Object.fromEntries(Object.entries(snapshot.lifts).map(([id, lift]) => [id, {
      ...lift,
      history: lift.history.map((entry: WorkoutHistoryEntry) => {
        const legacy = getLegacyBackoffPrescription(entry.topWeight, entry.volumeLevelUsed)
        const historical = { ...entry } as Partial<typeof entry>
        delete historical.prescriptionVersion
        return {
          ...historical, backoffWeight: legacy.weight, backoffSets: legacy.sets,
          backoffReps: legacy.reps, totalBackoffReps: legacy.totalReps,
          backoffWorkCompleted: legacy.weight === null ? null : entry.backoffWorkCompleted,
        }
      }),
    }])),
  })
  return {
    ...legacySnapshot(state),
    undoSnapshot: legacySnapshot(state.undoSnapshot!),
  }
}

function importV2(payload: unknown): AppState {
  const result = validateBackupJson(JSON.stringify(payload), '2026-10-01')
  expect(result.ok).toBe(true)
  if (!result.ok) throw new Error(result.error)
  expect(result.migrated).toBe(true)
  expect(result.sourceSchemaVersion).toBe(2)
  return result.state
}

describe('daily baseline upgrade', () => {
  it('preserves v2 history, live levels, checkpoints, due dates and usable undo', () => {
    const fixture = v2Fixture()
    const original = JSON.stringify(fixture)
    const state = importV2(fixture)
    expect(JSON.stringify(fixture)).toBe(original)
    expect(state.schemaVersion).toBe(SCHEMA_VERSION)
    expect(state.lifts.backSquat).toMatchObject({
      currentTopWeight: 250, currentVolumeLevel: 3, nextDueDate: '2026-08-28',
      failureCheckpoints: [{ weight: 300, restoreVolumeLevel: 2 }],
    })
    expect(state.lifts.backSquat.history[0]).toMatchObject({
      prescriptionVersion: 1, topWeight: 300, backoffWeight: 250,
      backoffSets: 2, backoffReps: 1, totalBackoffReps: 2,
    })
    expect(state.lifts.benchPress.history[0]).toMatchObject({
      prescriptionVersion: 1, backoffWeight: null, backoffSets: 0, backoffReps: 0,
    })
    expect(getLiftPrescription(state.lifts.backSquat).backoff).toEqual({
      weight: 210, sets: 1, reps: 3, totalReps: 3,
    })
    const undone = undoLastWorkout(state)
    expect(undone.lifts.backSquat.currentVolumeLevel).toBe(2)
    expect(undone.lifts.backSquat.currentTopWeight).toBe(300)
    expect(undone.lifts.backSquat.history).toHaveLength(0)
    expect(getLiftPrescription(undone.lifts.backSquat).backoff).toEqual({
      weight: 255, sets: 3, reps: 2, totalReps: 6,
    })
    expect(undone.lifts.benchPress.history[0].backoffWeight).toBeNull()
  })

  it('round-trips a mixture of old and new workouts', () => {
    const upgraded = importV2(v2Fixture())
    const state = recordWorkoutResult(upgraded, {
      liftId: 'backSquat', result: 'completed', actualResultDate: '2026-08-28',
    })
    expect(state.lifts.backSquat.history.map(entry => entry.prescriptionVersion)).toEqual([1, 2])
    const backup = validateBackupJson(exportBackupJson(state), '2026-10-01')
    expect(backup.ok).toBe(true)
    if (backup.ok) expect(backup.state).toEqual(state)
  })

  it('loads the v2 browser key and saves the upgrade without overwriting the source', () => {
    const source = JSON.stringify(v2Fixture())
    const values = new Map([['auto-bulgarian:state:v2', source]])
    const loaded = loadLocalStateWithMetadata('2026-10-01', {
      getItem: key => values.get(key) ?? null,
      setItem: (key, value) => { values.set(key, value) },
      removeItem: key => { values.delete(key) },
    })
    expect(loaded.requiresRecovery).toBe(false)
    expect(loaded.migrated).toBe(true)
    expect(loaded.state.setupComplete).toBe(true)
    expect(values.get('auto-bulgarian:state:v2')).toBe(source)
    expect(values.has(CURRENT_STORAGE_KEY)).toBe(true)
  })

  it('rejects damaged v2 prescriptions instead of rewriting history', () => {
    const fixture = v2Fixture()
    fixture.lifts.backSquat.history[0].backoffSets = 99
    expect(validateBackupJson(JSON.stringify(fixture), '2026-10-01').ok).toBe(false)
  })

  it('rejects damaged v3 prescriptions and missing prescription versions', () => {
    const state = importV2(v2Fixture())
    state.lifts.backSquat.history[0].backoffReps = 99
    expect(validateBackupJson(JSON.stringify(state), '2026-10-01').ok).toBe(false)
    const fixture = importV2(v2Fixture())
    delete (fixture.lifts.backSquat.history[0] as Partial<typeof fixture.lifts.backSquat.history[0]>).prescriptionVersion
    expect(validateBackupJson(JSON.stringify(fixture), '2026-10-01').ok).toBe(false)
  })
})
