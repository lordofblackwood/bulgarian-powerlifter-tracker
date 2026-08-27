import { useRef, useState, type FormEvent } from 'react'
import { ModalDialog } from '../components/ModalDialog'
import {
  LIFT_DISPLAY_NAMES,
  LIFT_IDS,
  isLocalDate,
  type AppState,
  type DeadliftFrequencyMode,
  type EditableFailureCheckpoint,
  type LiftId,
  type LiftStateCorrection,
} from '../domain'

interface SettingsScreenProps {
  state: AppState
  onApplyCorrection: (liftId: LiftId, correction: LiftStateCorrection) => void
  onExport: () => void
  onImportFile: (file: File) => void
  onResetLift: (liftId: LiftId) => void
  onResetProgram: () => void
  onNotify: (message: string) => void
}

interface CheckpointDraft {
  id?: string
  weight: string
  restoreVolumeLevel: string
  failureDate: string
}

interface CorrectionDraft {
  currentTopWeight: string
  currentVolumeLevel: string
  nextDueDate: string
  frequencyMode: DeadliftFrequencyMode
  firstFailureDate: string
  failureCheckpoints: CheckpointDraft[]
}

type PendingAction =
  | { kind: 'correction'; liftId: LiftId; correction: LiftStateCorrection }
  | { kind: 'resetLift'; liftId: LiftId }
  | { kind: 'resetProgram' }

function draftForLift(state: AppState, liftId: LiftId): CorrectionDraft {
  const lift = state.lifts[liftId]
  const isDeadlift = liftId === 'deadlift'
  return {
    currentTopWeight: String(lift.currentTopWeight),
    currentVolumeLevel: String(lift.currentVolumeLevel),
    nextDueDate: lift.nextDueDate,
    frequencyMode: isDeadlift ? state.lifts.deadlift.frequencyMode : 'dailyUntilFirstFailure',
    firstFailureDate: isDeadlift ? state.lifts.deadlift.firstFailureDate ?? '' : '',
    failureCheckpoints: lift.failureCheckpoints.map((checkpoint) => ({
      id: checkpoint.id,
      weight: String(checkpoint.weight),
      restoreVolumeLevel: String(checkpoint.restoreVolumeLevel),
      failureDate: checkpoint.failureDate,
    })),
  }
}

function correctionFromDraft(
  draft: CorrectionDraft,
  liftId: LiftId,
): { correction?: LiftStateCorrection; error?: string } {
  const currentTopWeight = Number(draft.currentTopWeight)
  const currentVolumeLevel = Number(draft.currentVolumeLevel)

  if (draft.currentTopWeight.trim() === '' || !Number.isFinite(currentTopWeight) || currentTopWeight < 45) {
    return { error: 'Top weight must be at least 45 lb.' }
  }
  if (
    draft.currentVolumeLevel.trim() === '' ||
    !Number.isInteger(currentVolumeLevel) ||
    currentVolumeLevel < 0
  ) {
    return { error: 'Volume level must be a non-negative whole number.' }
  }
  if (!isLocalDate(draft.nextDueDate)) {
    return { error: 'Choose a valid next due date.' }
  }

  const checkpoints: EditableFailureCheckpoint[] = []
  const seenWeights = new Set<number>()
  for (const checkpoint of draft.failureCheckpoints) {
    const weight = Number(checkpoint.weight)
    const restoreVolumeLevel = Number(checkpoint.restoreVolumeLevel)
    if (checkpoint.weight.trim() === '' || !Number.isFinite(weight) || weight < 45) {
      return { error: 'Every checkpoint weight must be at least 45 lb.' }
    }
    if (
      checkpoint.restoreVolumeLevel.trim() === '' ||
      !Number.isInteger(restoreVolumeLevel) ||
      restoreVolumeLevel < 0
    ) {
      return { error: 'Every checkpoint restore level must be a non-negative whole number.' }
    }
    if (!isLocalDate(checkpoint.failureDate)) {
      return { error: 'Every checkpoint needs a valid failure date.' }
    }
    if (seenWeights.has(weight)) {
      return { error: 'Checkpoint weights must be unique within a lift.' }
    }
    seenWeights.add(weight)
    checkpoints.push({
      ...(checkpoint.id ? { id: checkpoint.id } : {}),
      weight,
      restoreVolumeLevel,
      failureDate: checkpoint.failureDate,
    })
  }

  if (liftId === 'deadlift') {
    const firstFailureDate = draft.firstFailureDate || null
    if (firstFailureDate !== null && !isLocalDate(firstFailureDate)) {
      return { error: 'Choose a valid first deadlift failure date.' }
    }
    if (draft.frequencyMode === 'dailyUntilFirstFailure' && firstFailureDate !== null) {
      return { error: 'Daily deadlift mode requires an empty first-failure date.' }
    }
    if (draft.frequencyMode === 'every3DaysAfterFirstFailure' && firstFailureDate === null) {
      return { error: 'Every-three-days mode requires the first failure date.' }
    }

    return {
      correction: {
        currentTopWeight,
        currentVolumeLevel,
        nextDueDate: draft.nextDueDate,
        failureCheckpoints: checkpoints,
        frequencyMode: draft.frequencyMode,
        firstFailureDate,
      },
    }
  }

  return {
    correction: {
      currentTopWeight,
      currentVolumeLevel,
      nextDueDate: draft.nextDueDate,
      failureCheckpoints: checkpoints,
    },
  }
}

function CheckpointEditor({
  checkpoint,
  index,
  onChange,
  onRemove,
}: {
  checkpoint: CheckpointDraft
  index: number
  onChange: (checkpoint: CheckpointDraft) => void
  onRemove: () => void
}) {
  return (
    <fieldset className="checkpoint-editor">
      <legend>Checkpoint {index + 1}</legend>
      <label className="field">
        <span>Weight</span>
        <span className="field-control-wrap">
          <input
            inputMode="decimal"
            min="45"
            onChange={(event) => onChange({ ...checkpoint, weight: event.target.value })}
            required
            step="5"
            type="number"
            value={checkpoint.weight}
          />
          <span className="field-suffix">lb</span>
        </span>
      </label>
      <label className="field">
        <span>Restore volume</span>
        <input
          inputMode="numeric"
          min="0"
          onChange={(event) => onChange({ ...checkpoint, restoreVolumeLevel: event.target.value })}
          required
          step="1"
          type="number"
          value={checkpoint.restoreVolumeLevel}
        />
      </label>
      <label className="field checkpoint-editor__date">
        <span>Failure date</span>
        <input
          onInput={(event) => onChange({ ...checkpoint, failureDate: event.currentTarget.value })}
          required
          type="date"
          value={checkpoint.failureDate}
        />
      </label>
      <button className="text-button text-button--danger" onClick={onRemove} type="button">
        Remove checkpoint
      </button>
    </fieldset>
  )
}

function CorrectionEditor({
  state,
  liftId,
  onCancel,
  onSubmit,
}: {
  state: AppState
  liftId: LiftId
  onCancel: () => void
  onSubmit: (correction: LiftStateCorrection) => void
}) {
  const [draft, setDraft] = useState(() => draftForLift(state, liftId))
  const [error, setError] = useState('')

  const updateCheckpoint = (index: number, checkpoint: CheckpointDraft) => {
    setDraft((current) => ({
      ...current,
      failureCheckpoints: current.failureCheckpoints.map((item, itemIndex) =>
        itemIndex === index ? checkpoint : item,
      ),
    }))
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const parsed = correctionFromDraft(draft, liftId)
    if (!parsed.correction) {
      setError(parsed.error ?? 'Review the correction fields.')
      return
    }
    onSubmit(parsed.correction)
  }

  return (
    <form className="correction-editor" noValidate onSubmit={submit}>
      <div className="correction-editor__heading">
        <div>
          <p className="section-label">Advanced correction</p>
          <h3>{LIFT_DISPLAY_NAMES[liftId]}</h3>
        </div>
        <button className="text-button" onClick={onCancel} type="button">Close</button>
      </div>

      <div className="form-grid">
        <label className="field">
          <span>Assigned top weight</span>
          <span className="field-control-wrap">
            <input
              inputMode="decimal"
              min="45"
              onChange={(event) => setDraft((current) => ({ ...current, currentTopWeight: event.target.value }))}
              required
              step="5"
              type="number"
              value={draft.currentTopWeight}
            />
            <span className="field-suffix">lb</span>
          </span>
        </label>
        <label className="field">
          <span>Volume level</span>
          <input
            inputMode="numeric"
            min="0"
            onChange={(event) => setDraft((current) => ({ ...current, currentVolumeLevel: event.target.value }))}
            required
            step="1"
            type="number"
            value={draft.currentVolumeLevel}
          />
        </label>
        <label className="field form-grid__wide">
          <span>Next due date</span>
          <input
            onInput={(event) => {
              const nextDueDate = event.currentTarget.value
              setDraft((current) => ({ ...current, nextDueDate }))
            }}
            required
            type="date"
            value={draft.nextDueDate}
          />
        </label>
      </div>

      {liftId === 'deadlift' ? (
        <div className="form-grid correction-editor__deadlift">
          <label className="field form-grid__wide">
            <span>Deadlift frequency mode</span>
            <select
              onChange={(event) => {
                const frequencyMode = event.target.value as DeadliftFrequencyMode
                setDraft((current) => ({
                  ...current,
                  frequencyMode,
                  firstFailureDate: frequencyMode === 'dailyUntilFirstFailure'
                    ? ''
                    : current.firstFailureDate,
                }))
              }}
              value={draft.frequencyMode}
            >
              <option value="dailyUntilFirstFailure">Daily until first failure</option>
              <option value="every3DaysAfterFirstFailure">Every 3 days after first failure</option>
            </select>
          </label>
          <label className="field form-grid__wide">
            <span>First failure date</span>
            <input
              disabled={draft.frequencyMode === 'dailyUntilFirstFailure'}
              onInput={(event) => {
                const firstFailureDate = event.currentTarget.value
                setDraft((current) => ({ ...current, firstFailureDate }))
              }}
              required={draft.frequencyMode === 'every3DaysAfterFirstFailure'}
              type="date"
              value={draft.firstFailureDate}
            />
          </label>
        </div>
      ) : null}

      <section className="checkpoint-section" aria-labelledby={`${liftId}-checkpoints-heading`}>
        <div className="settings-section-heading">
          <div>
            <p className="section-label">Failure stack</p>
            <h4 id={`${liftId}-checkpoints-heading`}>Checkpoints</h4>
          </div>
          <button
            className="outline-button outline-button--small"
            onClick={() => setDraft((current) => ({
              ...current,
              failureCheckpoints: [
                ...current.failureCheckpoints,
                {
                  weight: current.currentTopWeight,
                  restoreVolumeLevel: current.currentVolumeLevel,
                  failureDate: current.nextDueDate,
                },
              ],
            }))}
            type="button"
          >
            Add checkpoint
          </button>
        </div>
        {draft.failureCheckpoints.length === 0 ? (
          <p className="empty-note">No unresolved checkpoints.</p>
        ) : (
          <div className="checkpoint-editor-list">
            {draft.failureCheckpoints.map((checkpoint, index) => (
              <CheckpointEditor
                checkpoint={checkpoint}
                index={index}
                key={checkpoint.id ?? `new-${index}`}
                onChange={(next) => updateCheckpoint(index, next)}
                onRemove={() => setDraft((current) => ({
                  ...current,
                  failureCheckpoints: current.failureCheckpoints.filter((_, itemIndex) => itemIndex !== index),
                }))}
              />
            ))}
          </div>
        )}
      </section>

      {error ? <p className="form-error" role="alert">{error}</p> : null}
      <div className="form-actions">
        <button className="outline-button" onClick={onCancel} type="button">Cancel</button>
        <button className="primary-button" type="submit">Review correction</button>
      </div>
    </form>
  )
}

export function SettingsScreen({
  state,
  onApplyCorrection,
  onExport,
  onImportFile,
  onResetLift,
  onResetProgram,
  onNotify,
}: SettingsScreenProps) {
  const [editingLift, setEditingLift] = useState<LiftId | null>(null)
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null)
  const importInputRef = useRef<HTMLInputElement>(null)

  const confirmPendingAction = () => {
    if (!pendingAction) return
    if (pendingAction.kind === 'correction') {
      onApplyCorrection(pendingAction.liftId, pendingAction.correction)
      setEditingLift(null)
    } else if (pendingAction.kind === 'resetLift') {
      onResetLift(pendingAction.liftId)
    } else {
      onResetProgram()
    }
    setPendingAction(null)
  }

  const checkForUpdate = async () => {
    if (!('serviceWorker' in navigator)) {
      onNotify('Service workers are not available in this browser.')
      return
    }
    try {
      const registration = await navigator.serviceWorker.getRegistration()
      if (!registration) {
        onNotify('Offline mode activates after the production app is loaded.')
        return
      }
      await registration.update()
      onNotify('Update check complete.')
    } catch {
      onNotify('Could not check for an update while offline.')
    }
  }

  const pendingTitle = pendingAction?.kind === 'correction'
    ? `Apply correction to ${LIFT_DISPLAY_NAMES[pendingAction.liftId]}?`
    : pendingAction?.kind === 'resetLift'
      ? `Reset ${LIFT_DISPLAY_NAMES[pendingAction.liftId]}?`
      : 'Reset the entire program?'

  const pendingDescription = pendingAction?.kind === 'correction'
    ? 'This replaces the current prescription, schedule, and checkpoint stack for this lift. History is preserved.'
    : pendingAction?.kind === 'resetLift'
      ? 'This clears this lift’s history, PR, checkpoints, and progression, then makes its configured starting weight due today.'
      : 'This permanently removes all workout history and returns the app to first-run setup.'

  return (
    <section aria-labelledby="settings-heading" className="screen settings-screen">
      <header className="screen-title-row">
        <div>
          <p className="section-label">Local-first controls</p>
          <h1 id="settings-heading">Settings</h1>
        </div>
      </header>

      <section aria-labelledby="data-heading" className="settings-section">
        <div className="settings-section-heading">
          <div>
            <p className="section-label">Your data</p>
            <h2 id="data-heading">Backup &amp; restore</h2>
          </div>
          <span className="local-only-label">Stored on this device</span>
        </div>
        <p className="settings-copy">
          Export a complete JSON backup, including history, schedules, checkpoints, deadlift frequency, and undo state.
        </p>
        <div className="settings-action-list">
          <button className="settings-action" onClick={onExport} type="button">
            <span><strong>Export backup</strong><small>Download all Auto Bulgarian data</small></span>
            <span aria-hidden="true">↓</span>
          </button>
          <button className="settings-action" onClick={() => importInputRef.current?.click()} type="button">
            <span><strong>Import backup</strong><small>Validate and preview before replacing data</small></span>
            <span aria-hidden="true">↑</span>
          </button>
          <input
            accept="application/json,.json"
            aria-label="Choose JSON backup file"
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (file) onImportFile(file)
              event.target.value = ''
            }}
            ref={importInputRef}
            tabIndex={-1}
            type="file"
          />
        </div>
      </section>

      <section aria-labelledby="corrections-heading" className="settings-section">
        <div className="settings-section-heading">
          <div>
            <p className="section-label">Use sparingly</p>
            <h2 id="corrections-heading">Advanced corrections</h2>
          </div>
        </div>
        <p className="settings-copy">Correct imported or mistyped state without changing the workout rules.</p>
        <div className="lift-setting-list">
          {LIFT_IDS.map((liftId) => {
            const lift = state.lifts[liftId]
            return (
              <button
                className="lift-setting-row"
                key={liftId}
                onClick={() => setEditingLift(liftId)}
                type="button"
              >
                <span><strong>{LIFT_DISPLAY_NAMES[liftId]}</strong><small>Next due {lift.nextDueDate}</small></span>
                <span className="lift-setting-row__value">{lift.currentTopWeight} lb · V{lift.currentVolumeLevel}</span>
              </button>
            )
          })}
        </div>
        {editingLift ? (
          <CorrectionEditor
            key={editingLift}
            liftId={editingLift}
            onCancel={() => setEditingLift(null)}
            onSubmit={(correction) => setPendingAction({ kind: 'correction', liftId: editingLift, correction })}
            state={state}
          />
        ) : null}
      </section>

      {state.migrationNotes.length > 0 || state.archivedLegacyHistory.length > 0 ? (
        <section aria-labelledby="migration-heading" className="settings-section">
          <div className="settings-section-heading">
            <div>
              <p className="section-label">Preserved data</p>
              <h2 id="migration-heading">Migration archive</h2>
            </div>
          </div>
          <p className="settings-copy">
            {state.archivedLegacyHistory.length} legacy entr{state.archivedLegacyHistory.length === 1 ? 'y' : 'ies'} archived.
          </p>
          {state.migrationNotes.length > 0 ? (
            <ul className="migration-note-list">
              {state.migrationNotes.map((note) => <li key={note.id}>{note.message}</li>)}
            </ul>
          ) : null}
        </section>
      ) : null}

      <section aria-labelledby="reset-heading" className="settings-section settings-section--danger">
        <div className="settings-section-heading">
          <div>
            <p className="section-label">Destructive actions</p>
            <h2 id="reset-heading">Reset options</h2>
          </div>
        </div>
        <div className="reset-lift-grid">
          {LIFT_IDS.map((liftId) => (
            <button
              className="danger-outline-button"
              key={liftId}
              onClick={() => setPendingAction({ kind: 'resetLift', liftId })}
              type="button"
            >
              Reset {LIFT_DISPLAY_NAMES[liftId]}
            </button>
          ))}
        </div>
        <button className="danger-button danger-button--full" onClick={() => setPendingAction({ kind: 'resetProgram' })} type="button">
          Reset entire program
        </button>
      </section>

      <section aria-labelledby="about-heading" className="settings-section settings-section--quiet">
        <div>
          <p className="section-label">Auto Bulgarian</p>
          <h2 id="about-heading">Offline &amp; private</h2>
        </div>
        <p className="settings-copy">No account, backend, analytics, or API key. Training data stays in this browser.</p>
        <button className="outline-button" onClick={() => void checkForUpdate()} type="button">Check for app update</button>
      </section>

      {pendingAction ? (
        <ModalDialog
          ariaDescribedBy="confirm-action-description"
          ariaLabelledBy="confirm-action-title"
          className="modal-panel confirm-dialog"
          onDismiss={() => setPendingAction(null)}
        >
          <p className="section-label">Confirm change</p>
          <h2 id="confirm-action-title">{pendingTitle}</h2>
          <p id="confirm-action-description">{pendingDescription}</p>
          <div className="modal-actions">
            <button
              className="outline-button"
              data-modal-initial-focus
              onClick={() => setPendingAction(null)}
              type="button"
            >
              Cancel
            </button>
            <button
              className={pendingAction.kind === 'correction' ? 'primary-button' : 'danger-button'}
              onClick={confirmPendingAction}
              type="button"
            >
              {pendingAction.kind === 'correction' ? 'Apply correction' : 'Confirm reset'}
            </button>
          </div>
        </ModalDialog>
      ) : null}
    </section>
  )
}
