import {
  LIFT_IDS,
  SCHEMA_VERSION,
  cloneAppState,
  createUnconfiguredAppState,
  isAppState,
  todayLocalDate,
  validateAppState,
  type AppState,
  type DeadliftFrequencyMode,
  type LiftId,
  type LocalDate,
} from '../domain'
import { migrateLegacyState, type StateMigrationResult } from './migrations'

export const CURRENT_STORAGE_KEY = `auto-bulgarian:state:v${SCHEMA_VERSION}`

/** Keys used by prerelease builds and by the replaced weekly-planner application. */
export const LEGACY_STORAGE_KEYS = [
  'auto-bulgarian:state:v2',
  'auto-bulgarian:state:v1',
  'auto-bulgarian:v1',
  'auto-bulgarian',
  'bulgarian-powerlifting-lite:v1',
] as const

export interface StorageAdapter {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

export interface ImportPreviewLift {
  liftId: LiftId
  topWeight: number
  volumeLevel: number
  nextDueDate: LocalDate
  personalRecord: number | null
  checkpointCount: number
  historyCount: number
}

export interface ImportPreview {
  schemaVersion: number
  setupComplete: boolean
  startDate: LocalDate
  lifts: Record<LiftId, ImportPreviewLift>
  totalHistoryEntries: number
  totalFailureCheckpoints: number
  deadliftFrequencyMode: DeadliftFrequencyMode
  deadliftFirstFailureDate: LocalDate | null
  hasUndoSnapshot: boolean
  archivedLegacyEntryCount: number
  migrationNoteCount: number
}

export interface BackupValidationSuccess {
  ok: true
  state: AppState
  preview: ImportPreview
  migrated: boolean
  sourceSchemaVersion: number | null
  warnings: string[]
}

export interface BackupValidationFailure {
  ok: false
  error: string
}

export type BackupValidationResult = BackupValidationSuccess | BackupValidationFailure

export interface LocalStateLoadResult {
  state: AppState
  sourceKey: string | null
  migrated: boolean
  warnings: string[]
  requiresRecovery: boolean
  unreadableStoredPayloads: UnreadableStoredPayload[]
}

export interface LocalStateLoadOptions {
  /** Defaults to true. Set false for a read-only availability recheck. */
  persistMigratedState?: boolean
}

export interface UnreadableStoredPayload {
  key: string
  rawValue: string | null
  problem: string
}

interface ParsedStateSuccess {
  ok: true
  state: AppState
  migrated: boolean
  sourceSchemaVersion: number | null
  warnings: string[]
}

interface ParsedStateFailure {
  ok: false
  error: string
}

type ParsedStateResult = ParsedStateSuccess | ParsedStateFailure

export class BackupValidationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'BackupValidationError'
  }
}

function browserStorage(): StorageAdapter | null {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function unwrapBackupEnvelope(value: unknown): unknown {
  if (!isRecord(value)) return value
  if (value.format === 'auto-bulgarian-storage-recovery' && 'recoveredState' in value) {
    return value.recoveredState
  }
  if (!('state' in value)) return value
  if (
    value.format === 'auto-bulgarian-backup' ||
    value.kind === 'auto-bulgarian-backup' ||
    value.backupVersion !== undefined
  ) {
    return value.state
  }
  return value
}

function validationMessage(value: unknown): string {
  try {
    validateAppState(value)
    return 'Backup is valid.'
  } catch (error) {
    return error instanceof Error ? error.message : 'Backup state is invalid.'
  }
}

function parseStateValue(value: unknown, today: LocalDate): ParsedStateResult {
  const candidate = unwrapBackupEnvelope(value)
  if (isAppState(candidate)) {
    return {
      ok: true,
      state: cloneAppState(candidate),
      migrated: false,
      sourceSchemaVersion: SCHEMA_VERSION,
      warnings: [],
    }
  }

  if (isRecord(candidate)) {
    const version = candidate.schemaVersion
    if (typeof version === 'number' && version > SCHEMA_VERSION) {
      return {
        ok: false,
        error: `This backup uses schema version ${version}, which is newer than this app supports.`,
      }
    }
    if (version === SCHEMA_VERSION) {
      return { ok: false, error: validationMessage(candidate) }
    }
  }

  let migration: StateMigrationResult | null
  try {
    migration = migrateLegacyState(candidate, today)
  } catch {
    migration = null
  }
  if (!migration) {
    return {
      ok: false,
      error: 'This file is not a recognized Auto Bulgarian backup.',
    }
  }
  if (!isAppState(migration.state)) {
    return {
      ok: false,
      error: `Legacy data could not be migrated safely: ${validationMessage(migration.state)}`,
    }
  }
  return {
    ok: true,
    state: cloneAppState(migration.state),
    migrated: true,
    sourceSchemaVersion: migration.sourceSchemaVersion,
    warnings: [...migration.warnings],
  }
}

function parseJson(json: string, today: LocalDate): ParsedStateResult {
  if (json.trim().length === 0) return { ok: false, error: 'The backup file is empty.' }
  let value: unknown
  try {
    value = JSON.parse(json) as unknown
  } catch {
    return { ok: false, error: 'The backup file is not valid JSON.' }
  }
  return parseStateValue(value, today)
}

export function createImportPreview(state: AppState): ImportPreview {
  validateAppState(state)
  const lifts = Object.fromEntries(
    LIFT_IDS.map((liftId) => {
      const lift = state.lifts[liftId]
      return [
        liftId,
        {
          liftId,
          topWeight: lift.currentTopWeight,
          volumeLevel: lift.currentVolumeLevel,
          nextDueDate: lift.nextDueDate,
          personalRecord: lift.personalRecord,
          checkpointCount: lift.failureCheckpoints.length,
          historyCount: lift.history.length,
        },
      ]
    }),
  ) as Record<LiftId, ImportPreviewLift>

  return {
    schemaVersion: state.schemaVersion,
    setupComplete: state.setupComplete,
    startDate: state.startingConfiguration.startDate,
    lifts,
    totalHistoryEntries: LIFT_IDS.reduce(
      (total, liftId) => total + state.lifts[liftId].history.length,
      0,
    ),
    totalFailureCheckpoints: LIFT_IDS.reduce(
      (total, liftId) => total + state.lifts[liftId].failureCheckpoints.length,
      0,
    ),
    deadliftFrequencyMode: state.lifts.deadlift.frequencyMode,
    deadliftFirstFailureDate: state.lifts.deadlift.firstFailureDate,
    hasUndoSnapshot: state.undoSnapshot !== null,
    archivedLegacyEntryCount: state.archivedLegacyHistory.length,
    migrationNoteCount: state.migrationNotes.length,
  }
}

/** Produces the complete user-owned backup without touching browser storage. */
export function serializeAppState(state: AppState): string {
  validateAppState(state)
  return JSON.stringify(state, null, 2)
}

export const exportBackupJson = serializeAppState

/**
 * Creates a user-downloadable recovery bundle without interpreting or dropping
 * unreadable raw values. It also includes the valid state currently available
 * in memory, which may be a migrated fallback or a fresh setup state.
 */
export function serializeStorageRecovery(
  loadResult: LocalStateLoadResult,
  exportedAt = new Date().toISOString(),
): string {
  validateAppState(loadResult.state)
  return JSON.stringify(
    {
      format: 'auto-bulgarian-storage-recovery',
      formatVersion: 1,
      exportedAt,
      sourceKey: loadResult.sourceKey,
      warnings: [...loadResult.warnings],
      unreadableStoredPayloads: loadResult.unreadableStoredPayloads.map((entry) => ({
        ...entry,
      })),
      recoveredState: cloneAppState(loadResult.state),
    },
    null,
    2,
  )
}

/**
 * Parses and validates a backup. The returned state is a fresh clone and this
 * function never writes storage or mutates the currently loaded state.
 */
export function validateBackupJson(
  json: string,
  today: LocalDate = todayLocalDate(),
): BackupValidationResult {
  const parsed = parseJson(json, today)
  if (!parsed.ok) return parsed
  const state = cloneAppState(parsed.state)
  return {
    ...parsed,
    state,
    preview: createImportPreview(state),
  }
}

export const prepareBackupImport = validateBackupJson
export const importBackupJson = validateBackupJson

export function deserializeAppState(
  json: string,
  today: LocalDate = todayLocalDate(),
): AppState {
  const result = validateBackupJson(json, today)
  if (!result.ok) throw new BackupValidationError(result.error)
  return cloneAppState(result.state)
}

export function saveLocalState(
  state: AppState,
  storage: StorageAdapter | null = browserStorage(),
): boolean {
  if (!storage || !isAppState(state)) return false
  try {
    storage.setItem(CURRENT_STORAGE_KEY, serializeAppState(state))
    return true
  } catch {
    // Private browsing, storage policies, or a full quota must not crash a workout.
    return false
  }
}

/**
 * Explicit recovery action: write the validated replacement first, then remove
 * fallback keys. If the write fails, every existing raw payload remains intact.
 */
export function replaceStoredStateAfterRecovery(
  state: AppState,
  storage: StorageAdapter | null = browserStorage(),
): boolean {
  if (!storage || !isAppState(state)) return false
  try {
    storage.setItem(CURRENT_STORAGE_KEY, serializeAppState(state))
  } catch {
    return false
  }
  for (const key of LEGACY_STORAGE_KEYS) {
    try {
      storage.removeItem(key)
    } catch {
      // The valid current state takes precedence; stale fallback cleanup can wait.
    }
  }
  return true
}

export function loadLocalStateWithMetadata(
  today: LocalDate = todayLocalDate(),
  storage: StorageAdapter | null = browserStorage(),
  options: LocalStateLoadOptions = {},
): LocalStateLoadResult {
  if (!storage) {
    return {
      state: createUnconfiguredAppState(today),
      sourceKey: null,
      migrated: false,
      warnings: ['Browser storage is unavailable.'],
      requiresRecovery: true,
      unreadableStoredPayloads: [
        {
          key: CURRENT_STORAGE_KEY,
          rawValue: null,
          problem: 'Browser storage is unavailable.',
        },
      ],
    }
  }

  const keys = [CURRENT_STORAGE_KEY, ...LEGACY_STORAGE_KEYS]
  const readWarnings: string[] = []
  const unreadableStoredPayloads: UnreadableStoredPayload[] = []
  for (const key of keys) {
    let raw: string | null
    try {
      raw = storage.getItem(key)
    } catch {
      const problem = `Could not read browser storage key ${key}.`
      readWarnings.push(problem)
      unreadableStoredPayloads.push({ key, rawValue: null, problem })
      continue
    }
    if (raw === null) continue
    const parsed = parseJson(raw, today)
    if (!parsed.ok) {
      const problem = `${key}: ${parsed.error}`
      readWarnings.push(problem)
      unreadableStoredPayloads.push({ key, rawValue: raw, problem })
      continue
    }

    const migrated = parsed.migrated || key !== CURRENT_STORAGE_KEY
    let requiresRecovery = unreadableStoredPayloads.length > 0
    if (
      migrated &&
      !requiresRecovery &&
      options.persistMigratedState !== false &&
      !saveLocalState(parsed.state, storage)
    ) {
      readWarnings.push('Recovered data is valid, but it could not be saved to browser storage.')
      requiresRecovery = true
    }
    return {
      state: cloneAppState(parsed.state),
      sourceKey: key,
      migrated,
      warnings: [...readWarnings, ...parsed.warnings],
      requiresRecovery,
      unreadableStoredPayloads,
    }
  }

  return {
    state: createUnconfiguredAppState(today),
    sourceKey: null,
    migrated: false,
    warnings: readWarnings,
    requiresRecovery: unreadableStoredPayloads.length > 0,
    unreadableStoredPayloads,
  }
}

export function loadLocalState(
  today: LocalDate = todayLocalDate(),
  storage: StorageAdapter | null = browserStorage(),
): AppState {
  return loadLocalStateWithMetadata(today, storage).state
}

/** Removes current and fallback keys so a reset cannot accidentally re-import legacy data. */
export function eraseLocalState(
  storage: StorageAdapter | null = browserStorage(),
): void {
  if (!storage) return
  for (const key of [CURRENT_STORAGE_KEY, ...LEGACY_STORAGE_KEYS]) {
    try {
      storage.removeItem(key)
    } catch {
      // The in-memory reset remains usable even when persistent storage is blocked.
    }
  }
}
