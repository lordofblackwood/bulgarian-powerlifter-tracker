import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { BottomNav, type AppScreen } from './components/BottomNav'
import { Icon } from './components/Icon'
import { ModalDialog } from './components/ModalDialog'
import { PwaPrompt } from './components/PwaPrompt'
import {
  calendarDayDifference,
  canUndoLastWorkout,
  correctLiftState,
  createInitialAppState,
  createUnconfiguredAppState,
  getCombinedHistory,
  getLiftPrescription,
  resetLift,
  todayLocalDate,
  logWorkoutLift,
  undoWorkoutLift,
  resetWorkoutLog,
  completeWorkout,
  undoLastWorkout,
  type AppState,
  type LiftId,
  type LiftStateCorrection,
  type LocalDate,
  type RecordWorkoutResultInput,
  type WorkoutTransition,
} from './domain'
import { HistoryScreen } from './screens/HistoryScreen'
import { SettingsScreen } from './screens/SettingsScreen'
import { SetupScreen, type SetupSubmission } from './screens/SetupScreen'
import { TodayScreen } from './screens/TodayScreen'
import {
  eraseLocalState,
  exportBackupJson,
  loadLocalStateWithMetadata,
  replaceStoredStateAfterRecovery,
  saveLocalState,
  serializeStorageRecovery,
  validateBackupJson,
  type LocalStateLoadResult,
} from './storage/localState'

interface PendingImport {
  state: AppState
  migrated: boolean
  warnings: string[]
}

type StorageIssue =
  | { kind: 'load'; loadResult: LocalStateLoadResult }
  | { kind: 'write'; message: string }

function mergeRecoveryMetadata(
  previous: LocalStateLoadResult,
  latest: LocalStateLoadResult,
): LocalStateLoadResult {
  const unreadableStoredPayloads = [
    ...previous.unreadableStoredPayloads,
    ...latest.unreadableStoredPayloads,
  ].filter((entry, index, entries) => entries.findIndex((candidate) =>
    candidate.key === entry.key &&
    candidate.rawValue === entry.rawValue &&
    candidate.problem === entry.problem,
  ) === index)

  return {
    ...previous,
    warnings: [...new Set([...previous.warnings, ...latest.warnings])],
    requiresRecovery: true,
    unreadableStoredPayloads,
  }
}

const STORAGE_NOTICE_STYLE = {
  width: 'min(calc(100% - 2rem), 72rem)',
  margin: '1rem auto 0',
  padding: '1rem',
  color: '#f8fafc',
  background: '#241514',
  border: '1px solid #f97316',
  borderRadius: '1rem',
  boxShadow: '0 0.75rem 2rem rgb(0 0 0 / 25%)',
} satisfies CSSProperties

const STORAGE_NOTICE_ACTIONS_STYLE = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: '0.6rem',
  marginTop: '0.9rem',
} satisfies CSSProperties

const DOWNLOAD_URL_REVOKE_DELAY_MS = 30_000

const DATE_FORMATTER = new Intl.DateTimeFormat(undefined, {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
})

function readableDate(value: LocalDate): string {
  const year = Number(value.slice(0, 4))
  const month = Number(value.slice(5, 7))
  const day = Number(value.slice(8, 10))
  return DATE_FORMATTER.format(new Date(year, month - 1, day, 12))
}

function compactWeight(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)))
}

function useLocalToday(): LocalDate {
  const [today, setToday] = useState<LocalDate>(() => todayLocalDate())

  useEffect(() => {
    let timer = 0

    const scheduleMidnightRefresh = () => {
      const now = new Date()
      const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
      timer = window.setTimeout(() => {
        setToday(todayLocalDate())
        scheduleMidnightRefresh()
      }, nextMidnight.getTime() - now.getTime() + 250)
    }

    scheduleMidnightRefresh()
    return () => window.clearTimeout(timer)
  }, [])

  return today
}

function useOnlineStatus(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine)

  useEffect(() => {
    const handleOnline = () => setOnline(true)
    const handleOffline = () => setOnline(false)
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])

  return online
}

function nextWorkoutMessage(transition: WorkoutTransition, today: LocalDate): string {
  const { historyEntry, state } = transition
  const nextLift = state.lifts[historyEntry.liftId]
  const prescription = getLiftPrescription(nextLift)
  const dayDifference = calendarDayDifference(today, nextLift.nextDueDate)
  const duePhrase = dayDifference === 1
    ? 'tomorrow'
    : `on ${readableDate(nextLift.nextDueDate)}`
  const backoffPhrase = prescription.backoff.weight === null
    ? ''
    : ` plus ${compactWeight(prescription.backoff.weight)} lb ${prescription.backoff.sets}×${prescription.backoff.reps}`
  const transitionPhrase = historyEntry.triggeredDeadliftFrequencyTransition
    ? ' Frequency changed to every 3 days.'
    : ''
  const resultPhrase = historyEntry.result === 'completed' ? 'completed' : 'incomplete'

  return `${historyEntry.liftDisplayName} ${resultPhrase}. Next: ${compactWeight(prescription.topWeight)}×1${backoffPhrase} ${duePhrase}.${transitionPhrase}`
}

function AppHeader({ online, today }: { online: boolean; today: LocalDate }) {
  return (
    <header className="app-header">
      <div aria-label="Auto Bulgarian" className="brand">
        <span aria-hidden="true" className="brand-mark"><Icon name="barbell" size={21} /></span>
        <span>Auto Bulgarian</span>
      </div>
      <div className="app-header__meta">
        <time className="app-header__date" dateTime={today}>{readableDate(today)}</time>
        <span aria-hidden="true">·</span>
        <span className="local-status">{online ? 'On this device' : 'Offline'}</span>
      </div>
    </header>
  )
}

function downloadJsonFile(json: string, filename: string): void {
  const blob = new Blob([json], { type: 'application/json' })
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  document.body.append(anchor)
  try {
    anchor.click()
  } finally {
    anchor.remove()
    window.setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_URL_REVOKE_DELAY_MS)
  }
}

function StorageSafetyNotice({
  issue,
  onDownload,
  onReplace,
  onRetry,
}: {
  issue: StorageIssue
  onDownload: () => void
  onReplace: () => void
  onRetry: () => void
}) {
  const loadIssue = issue.kind === 'load' ? issue.loadResult : null
  const details = issue.kind === 'load' ? issue.loadResult.warnings : [issue.message]
  const hasUnreadableData = (loadIssue?.unreadableStoredPayloads.length ?? 0) > 0

  return (
    <aside aria-live="assertive" role="alert" style={STORAGE_NOTICE_STYLE}>
      <p className="section-label">Data safety</p>
      <h2>
        {loadIssue
          ? hasUnreadableData ? 'Saved data needs attention' : 'Recovered data is not saved'
          : 'Changes are not being saved'}
      </h2>
      <p>
        {loadIssue
          ? hasUnreadableData
            ? 'Auto Bulgarian paused automatic saving because some stored data could not be read safely. Nothing unreadable has been overwritten.'
            : 'Your recovered program is open, but the browser rejected the upgraded save. Automatic saving remains paused until you choose how to proceed.'
          : 'Your current program is still open, but the browser rejected the latest save. Download a backup or retry before closing the app.'}
      </p>
      <details>
        <summary>Technical details</summary>
        <ul className="migration-note-list">
          {details.map((detail, index) => <li key={`${index}:${detail}`}>{detail}</li>)}
        </ul>
      </details>
      <div style={STORAGE_NOTICE_ACTIONS_STYLE}>
        <button className="outline-button" onClick={onDownload} type="button">
          {loadIssue ? 'Download recovery copy' : 'Download current backup'}
        </button>
        <button className="outline-button" onClick={onRetry} type="button">
          {loadIssue ? 'Check storage again' : 'Try saving again'}
        </button>
        {loadIssue ? (
          <button className="danger-button" onClick={onReplace} type="button">
            {hasUnreadableData ? 'Replace saved data with this program' : 'Save recovered program'}
          </button>
        ) : null}
      </div>
    </aside>
  )
}

function ImportConfirmation({
  pending,
  onCancel,
  onConfirm,
}: {
  pending: PendingImport
  onCancel: () => void
  onConfirm: () => void
}) {
  const historyCount = getCombinedHistory(pending.state).length
  const checkpointCount = Object.values(pending.state.lifts)
    .reduce((total, lift) => total + lift.failureCheckpoints.length, 0)

  return (
    <ModalDialog
      ariaDescribedBy="import-confirm-description"
      ariaLabelledBy="import-confirm-title"
      className="modal-panel"
      onDismiss={onCancel}
    >
      <p className="section-label">Validated backup</p>
      <h2 id="import-confirm-title">Replace current data?</h2>
      <p id="import-confirm-description">
        Review this backup summary. Your current program is not changed unless you confirm.
      </p>
      <dl className="import-preview-list">
        <div><dt>Program start</dt><dd>{readableDate(pending.state.startingConfiguration.startDate)}</dd></div>
        <div><dt>Workout history</dt><dd>{historyCount} results</dd></div>
        <div><dt>Completed workouts</dt><dd>{pending.state.workoutSessions.length}</dd></div>
        <div><dt>Current workout</dt><dd>{pending.state.activeWorkout ? `${Object.keys(pending.state.activeWorkout.results).length} lifts logged` : 'None'}</dd></div>
        <div><dt>Failure checkpoints</dt><dd>{checkpointCount}</dd></div>
        <div><dt>Deadlift frequency</dt><dd>{pending.state.lifts.deadlift.frequencyMode === 'dailyUntilFirstFailure' ? 'Daily until first failure' : 'Every 3 days'}</dd></div>
        <div><dt>Undo snapshot</dt><dd>{pending.state.undoSnapshot ? 'Included' : 'None'}</dd></div>
        <div><dt>Legacy archive</dt><dd>{pending.state.archivedLegacyHistory.length} entries</dd></div>
      </dl>
      {pending.migrated ? <p className="import-note">This backup was safely migrated to the current schema.</p> : null}
      {pending.warnings.length > 0 ? (
        <ul className="migration-note-list">
          {pending.warnings.map((warning) => <li key={warning}>{warning}</li>)}
        </ul>
      ) : null}
      <div className="modal-actions">
        <button
          className="outline-button"
          data-modal-initial-focus
          onClick={onCancel}
          type="button"
        >
          Keep current data
        </button>
        <button className="danger-button" onClick={onConfirm} type="button">Replace with backup</button>
      </div>
    </ModalDialog>
  )
}

function GlobalUndoButton({
  disabled,
  onUndo,
  reopensSession,
}: {
  disabled: boolean
  onUndo: () => void
  reopensSession: boolean
}) {
  return (
    <button
      aria-label={reopensSession ? 'Reopen last workout' : 'Undo the last workout action'}
      className="undo-button global-undo-button"
      disabled={disabled}
      onClick={onUndo}
      type="button"
    >
      <Icon name="undo" size={20} />
      {reopensSession ? 'Reopen last workout' : 'Undo last workout'}
    </button>
  )
}

export default function App() {
  const today = useLocalToday()
  const online = useOnlineStatus()
  const [initialLoad] = useState(() => loadLocalStateWithMetadata(today))
  const [appState, setAppState] = useState<AppState>(() => initialLoad.state)
  const stateRef = useRef(appState)
  const actionLockRef = useRef(false)
  const [screen, setScreen] = useState<AppScreen>('today')
  const [toast, setToast] = useState('')
  const [isBusy, setIsBusy] = useState(false)
  const [resetLogOpen, setResetLogOpen] = useState(false)
  const [pendingImport, setPendingImport] = useState<PendingImport | null>(null)
  const [storageIssue, setStorageIssue] = useState<StorageIssue | null>(() =>
    initialLoad.requiresRecovery ? { kind: 'load', loadResult: initialLoad } : null,
  )

  const commitState = (next: AppState) => {
    stateRef.current = next
    setAppState(next)
  }

  useEffect(() => {
    if (storageIssue) return undefined
    if (!saveLocalState(appState)) {
      const timer = window.setTimeout(() => {
        setStorageIssue((current) => current ?? {
          kind: 'write',
          message: 'Browser storage is unavailable, full, or blocked by privacy settings.',
        })
      }, 0)
      return () => window.clearTimeout(timer)
    }
    return undefined
  }, [appState, storageIssue])

  useEffect(() => {
    if (!toast) return
    const timer = window.setTimeout(() => setToast(''), 4200)
    return () => window.clearTimeout(timer)
  }, [toast])

  useLayoutEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
  }, [screen, appState.setupComplete])

  const brieflyLockActions = () => {
    actionLockRef.current = true
    setIsBusy(true)
    window.setTimeout(() => {
      actionLockRef.current = false
      setIsBusy(false)
    }, 220)
  }

  const startProgram = (submission: SetupSubmission) => {
    try {
      const next = createInitialAppState(submission)
      commitState(next)
      setScreen('today')
      setToast('Program started. All three lifts are ready on the selected date.')
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Could not start the program.')
    }
  }

  const recordResult = (input: RecordWorkoutResultInput) => {
    if (actionLockRef.current) return
    try {
      const next = logWorkoutLift(stateRef.current, input)
      commitState(next)
      const historyEntry = next.lifts[input.liftId].history.at(-1)!
      setToast(nextWorkoutMessage({ state: next, historyEntry }, today))
      brieflyLockActions()
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Could not record that result.')
    }
  }

  const skipLift = (liftId: LiftId) => {
    if (actionLockRef.current) return
    try {
      commitState(logWorkoutLift(stateRef.current, { liftId, result: 'skipped', actualResultDate: today }))
      setToast('Skipped. Your weight, volume, and schedule are unchanged.')
      brieflyLockActions()
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Could not skip the lift.')
    }
  }

  const undoLift = (liftId: LiftId) => {
    if (actionLockRef.current) return
    commitState(undoWorkoutLift(stateRef.current, liftId))
    setToast('Lift result undone. Its previous prescription is restored.')
    brieflyLockActions()
  }

  const finishWorkout = () => {
    if (actionLockRef.current) return
    try {
      commitState(completeWorkout(stateRef.current, today))
      setScreen('history')
      setToast('Workout completed and saved.')
      brieflyLockActions()
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Could not complete the workout.')
    }
  }

  const resetLog = () => {
    commitState(resetWorkoutLog(stateRef.current))
    setResetLogOpen(false)
    setToast('Workout log reset. Its progression changes were undone.')
  }

  const undoWorkout = () => {
    if (actionLockRef.current || stateRef.current.undoSnapshot === null) return
    const next = undoLastWorkout(stateRef.current)
    commitState(next)
    setScreen('today')
    setToast(next.activeWorkout ? 'Workout reopened. Use Undo on a lift to change its result.' : 'Last workout action undone. The previous prescription and schedule are restored.')
    brieflyLockActions()
  }

  const applyCorrection = (liftId: LiftId, correction: LiftStateCorrection) => {
    try {
      const next = correctLiftState(stateRef.current, liftId, correction)
      commitState(next)
      setToast(`${next.lifts[liftId].displayName} corrected. Workout undo was cleared.`)
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Could not apply that correction.')
    }
  }

  const resetOneLift = (liftId: LiftId) => {
    try {
      const next = resetLift(stateRef.current, liftId, { dueDate: today })
      commitState(next)
      setToast(`${next.lifts[liftId].displayName} reset and due today.`)
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Could not reset that lift.')
    }
  }

  const resetProgram = () => {
    eraseLocalState()
    const next = createUnconfiguredAppState(today)
    commitState(next)
    setScreen('today')
    setToast('Program reset. Enter starting weights when you are ready.')
  }

  const retryStorage = () => {
    if (storageIssue?.kind === 'load') {
      const reloaded = loadLocalStateWithMetadata(today, undefined, {
        persistMigratedState: false,
      })
      if (reloaded.requiresRecovery) {
        setStorageIssue({
          kind: 'load',
          loadResult: mergeRecoveryMetadata(storageIssue.loadResult, reloaded),
        })
        setToast('Saved data still needs attention. Nothing was overwritten.')
        return
      }

      if (JSON.stringify(stateRef.current) !== JSON.stringify(storageIssue.loadResult.state)) {
        const warning = 'Browser storage can be read again, but the program shown changed while automatic saving was paused. Download a recovery copy, then explicitly save this program if it should replace the stored copy.'
        setStorageIssue({
          kind: 'load',
          loadResult: {
            ...storageIssue.loadResult,
            warnings: [...new Set([...storageIssue.loadResult.warnings, warning])],
          },
        })
        setToast('Storage is readable again. Your in-memory changes were kept and nothing was overwritten.')
        return
      }

      commitState(reloaded.state)
      setStorageIssue(null)
      setToast('Browser storage is available again.')
      return
    }

    if (saveLocalState(stateRef.current)) {
      setStorageIssue(null)
      setToast('Your latest program state is saved.')
    } else {
      setToast('Browser storage is still unavailable. Keep this page open or download a backup.')
    }
  }

  const replaceUnreadableStorage = () => {
    if (storageIssue?.kind !== 'load') return
    const loadResult = storageIssue.loadResult
    if (replaceStoredStateAfterRecovery(stateRef.current)) {
      setStorageIssue(null)
      setToast(
        loadResult.unreadableStoredPayloads.length > 0
          ? 'Saved browser data was replaced with the program currently shown.'
          : 'The recovered program is now saved.',
      )
    } else {
      const warning = 'The browser rejected the recovery write. Existing stored data was left untouched.'
      setStorageIssue({
        kind: 'load',
        loadResult: {
          ...loadResult,
          warnings: [...new Set([...loadResult.warnings, warning])],
        },
      })
      setToast('Could not replace saved data. Download a backup before closing the app.')
    }
  }

  const downloadStorageRecovery = () => {
    try {
      if (storageIssue?.kind === 'load') {
        const recoveryJson = serializeStorageRecovery({
          ...storageIssue.loadResult,
          state: stateRef.current,
        })
        downloadJsonFile(recoveryJson, `auto-bulgarian-storage-recovery-${today}.json`)
        setToast(
          storageIssue.loadResult.unreadableStoredPayloads.length > 0
            ? 'Recovery copy downloaded. It includes the unreadable raw data and current program.'
            : 'Recovery copy downloaded. It includes the recovered program and storage warning.',
        )
      } else {
        downloadJsonFile(
          exportBackupJson(stateRef.current),
          `auto-bulgarian-backup-${today}.json`,
        )
        setToast('Current in-memory backup downloaded.')
      }
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Could not download the recovery file.')
    }
  }

  const exportBackup = () => {
    try {
      const json = exportBackupJson(stateRef.current)
      downloadJsonFile(json, `auto-bulgarian-backup-${today}.json`)
      setToast('Backup exported.')
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Could not export the backup.')
    }
  }

  const prepareImport = async (file: File) => {
    setIsBusy(true)
    try {
      const json = await file.text()
      const result = validateBackupJson(json, today)
      if (!result.ok) {
        setToast(result.error)
        return
      }
      setPendingImport({
        state: result.state,
        migrated: result.migrated,
        warnings: result.warnings,
      })
    } catch (error) {
      setToast(error instanceof Error ? error.message : 'Could not read that backup file.')
    } finally {
      setIsBusy(false)
    }
  }

  const confirmImport = () => {
    if (!pendingImport) return
    commitState(pendingImport.state)
    setScreen(pendingImport.state.setupComplete ? 'today' : 'settings')
    setPendingImport(null)
    setToast('Backup imported. All current data was replaced with the validated backup.')
  }

  return (
    <div className={`app-shell${appState.setupComplete ? ' app-shell--configured' : ''}`}>
      <AppHeader online={online} today={today} />
      {appState.setupComplete ? <BottomNav active={screen} onChange={setScreen} /> : null}

      {storageIssue ? (
        <StorageSafetyNotice
          issue={storageIssue}
          onDownload={downloadStorageRecovery}
          onReplace={replaceUnreadableStorage}
          onRetry={retryStorage}
        />
      ) : null}

      <main className="app-main" id="app-main" tabIndex={-1}>
        {!appState.setupComplete ? (
          <SetupScreen
            initialStartDate={appState.startingConfiguration.startDate}
            initialWeights={appState.startingConfiguration.startingWeights}
            isSubmitting={isBusy}
            onSubmit={startProgram}
          />
        ) : null}

        {appState.setupComplete && screen === 'today' ? (
          <TodayScreen
            isBusy={isBusy}
            onRecordResult={recordResult}
            onSkip={skipLift}
            onUndoLift={undoLift}
            onComplete={finishWorkout}
            onResetLog={() => setResetLogOpen(true)}
            state={appState}
            today={today}
          />
        ) : null}

        {appState.setupComplete && screen === 'history' ? <HistoryScreen state={appState} /> : null}

        {appState.setupComplete && screen === 'settings' ? (
          <SettingsScreen
            onApplyCorrection={applyCorrection}
            onExport={exportBackup}
            onImportFile={(file) => void prepareImport(file)}
            onNotify={setToast}
            onResetLift={resetOneLift}
            onResetProgram={resetProgram}
            state={appState}
          />
        ) : null}
      </main>

      {appState.setupComplete ? (
        <GlobalUndoButton
          disabled={isBusy || appState.activeWorkout !== null || !canUndoLastWorkout(appState)}
          onUndo={undoWorkout}
          reopensSession={Boolean(appState.undoSnapshot?.activeWorkout)}
        />
      ) : null}
      <PwaPrompt />

      {resetLogOpen ? (
        <ModalDialog ariaLabelledBy="reset-log-heading" ariaDescribedBy="reset-log-description" className="modal-panel" onDismiss={() => setResetLogOpen(false)}>
          <h2 id="reset-log-heading">Reset this workout?</h2>
          <p id="reset-log-description">This clears the current log and undoes its weight, volume, and schedule changes. Completed workouts are kept.</p>
          <div className="modal-actions">
            <button className="outline-button" data-modal-initial-focus onClick={() => setResetLogOpen(false)} type="button">Keep workout</button>
            <button className="danger-button" onClick={resetLog} type="button">Reset log</button>
          </div>
        </ModalDialog>
      ) : null}

      {pendingImport ? (
        <ImportConfirmation
          onCancel={() => setPendingImport(null)}
          onConfirm={confirmImport}
          pending={pendingImport}
        />
      ) : null}

      {toast ? <div aria-live="polite" className="toast" role="status">{toast}</div> : null}
    </div>
  )
}
