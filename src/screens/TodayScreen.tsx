import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Icon } from '../components/Icon'
import {
  LIFT_IDS,
  canCompleteWorkout,
  workoutLiftIds,
  getDueStatus,
  getHighestUnresolvedCheckpoint,
  getLiftPrescription,
  getNextCheckpoint,
  type AppState,
  type DueStatus,
  type FailureCause,
  type LiftId,
  type LiftState,
  type LoggedLift,
  type LocalDate,
  type RecordWorkoutResultInput,
  type WorkoutPrescription,
} from '../domain'

export interface TodayScreenProps {
  state: AppState
  today: LocalDate
  isBusy?: boolean
  onRecordResult: (input: RecordWorkoutResultInput) => void
  onSkip: (liftId: LiftId) => void
  onUndoLift: (liftId: LiftId) => void
  onComplete: () => void
  onResetLog: () => void
}

type FailureDetailChoice = FailureCause | 'notSpecified'

interface LiftCardProps {
  isBusy: boolean
  isEarlyExpanded: boolean
  lift: LiftState
  logged?: LoggedLift
  included: boolean
  allowEarly: boolean
  onOpenFailureDetails: (liftId: LiftId) => void
  onRecordResult: (input: RecordWorkoutResultInput) => void
  onToggleEarly: (liftId: LiftId) => void
  onSkip: (liftId: LiftId) => void
  onUndoLift: (liftId: LiftId) => void
  status: DueStatus
  today: LocalDate
}

interface PrescriptionProps {
  compact?: boolean
  lift: LiftState
  prescription: WorkoutPrescription
}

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

function formatWeight(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(2)))
}

function frequencyLabel(lift: LiftState): string | null {
  if (lift.id !== 'deadlift' || !('frequencyMode' in lift)) return null
  return lift.frequencyMode === 'dailyUntilFirstFailure'
    ? 'Daily until first failure'
    : 'Every 3 days'
}

function statusLabel(status: DueStatus, dueDate: LocalDate): string {
  if (status === 'due') return 'Due today'
  if (status === 'overdue') return `Overdue since ${readableDate(dueDate)}`
  return `Next due ${readableDate(dueDate)}`
}

const PLATE_SIZES = [45, 35, 25, 10, 5, 2.5]

function plateCounts(total: number): number[] | null {
  if (total % 5 !== 0) return null
  let remaining = (total - 45) / 2
  return PLATE_SIZES.map(size => {
    const count = Math.floor(remaining / size)
    remaining -= count * size
    return count
  })
}

function plateList(counts: number[], unloading = false): string {
  const groups = counts.flatMap((count, index) =>
    count > 0 ? [`${count} × ${PLATE_SIZES[index]} lb`] : [],
  )
  return (unloading ? groups.reverse() : groups).join(' + ')
}

function platesPerSide(total: number): string {
  const counts = plateCounts(total)
  if (!counts) return `${(total - 45) / 2} lb per side (requires other plate sizes)`
  return plateList(counts) || 'Empty bar'
}

function backoffChange(top: number, backoff: number): string {
  if (top === backoff) return 'Keep the bar as loaded.'
  const from = plateCounts(top)
  const to = plateCounts(backoff)
  if (!from || !to) return `Reduce the load by ${(top - backoff) / 2} lb per side.`

  // Only the matching innermost plates can stay in place during the change.
  const firstChange = from.findIndex((count, index) => count !== to[index])
  const kept = from.map((count, index) =>
    index < firstChange ? count : index === firstChange ? Math.min(count, to[index]) : 0,
  )
  const remove = plateList(from.map((count, index) => count - kept[index]), true)
  const add = plateList(to.map((count, index) => count - kept[index]))
  return [remove && `Remove ${remove}.`, add && `Add ${add}.`].filter(Boolean).join(' ')
}

function Prescription({ compact = false, lift, prescription }: PrescriptionProps) {
  const checkpoint = getNextCheckpoint(lift)
  const highest = getHighestUnresolvedCheckpoint(lift)
  const deadliftFrequency = frequencyLabel(lift)
  const backoff = prescription.backoff

  return (
    <div className={`prescription${compact ? ' prescription--compact' : ''}`}>
      <div className="prescription__top">
        <span className="prescription__label">{compact ? 'Next single' : 'Top single'}</span>
        <p className="prescription__weight">
          <strong>{formatWeight(prescription.topWeight)}</strong>
          <span>lb</span>
        </p>
        <p className="prescription__scheme">1×1</p>
      </div>

      <dl className="prescription__details">
        <div>
          <dt>Backoff</dt>
          <dd>
            {backoff.weight === null
              ? 'No backoff work'
              : `${formatWeight(backoff.weight)} lb — ${backoff.sets}×${backoff.reps}`}
          </dd>
        </div>
        <div>
          <dt>Volume</dt>
          <dd>Level {prescription.volumeLevel}</dd>
        </div>
        {backoff.weight !== null ? (
          <div>
            <dt>Total backoff reps</dt>
            <dd>{backoff.totalReps}</dd>
          </div>
        ) : null}
        {checkpoint ? (
          <div>
            <dt>Next checkpoint</dt>
            <dd>{formatWeight(checkpoint.weight)} lb at Level {checkpoint.restoreVolumeLevel}</dd>
          </div>
        ) : null}
        {highest && highest.id !== checkpoint?.id ? (
          <div>
            <dt>Highest checkpoint</dt>
            <dd>{formatWeight(highest.weight)} lb at Level {highest.restoreVolumeLevel}</dd>
          </div>
        ) : null}
        {deadliftFrequency ? (
          <div>
            <dt>Deadlift frequency</dt>
            <dd>{deadliftFrequency}</dd>
          </div>
        ) : null}
      </dl>
      <details className="plate-guide">
        <summary>Plates per side</summary>
        <p>Using a 45 lb bar and 45, 35, 25, 10, 5 and 2.5 lb plates.</p>
        <p><strong>Top single ({prescription.topWeight} lb)</strong> · {platesPerSide(prescription.topWeight)}</p>
        {backoff.weight !== null && (
          <>
            <p><strong>Backoff ({backoff.weight} lb)</strong> · {platesPerSide(backoff.weight)}</p>
            <p><strong>Change per side</strong> · {backoffChange(prescription.topWeight, backoff.weight)}</p>
          </>
        )}
      </details>
    </div>
  )
}

function WorkoutActions({
  disabled,
  liftId,
  liftName,
  onOpenFailureDetails,
  onRecordResult,
  onSkip,
  today,
}: {
  disabled: boolean
  liftId: LiftId
  liftName: string
  onOpenFailureDetails: (liftId: LiftId) => void
  onRecordResult: (input: RecordWorkoutResultInput) => void
  onSkip: (liftId: LiftId) => void
  today: LocalDate
}) {
  return (
    <div className="workout-result-actions">
      <div className="workout-result-actions__primary">
        <button
          aria-label={`${liftName}: Completed`}
          className="result-button result-button--completed"
          disabled={disabled}
          onClick={() => onRecordResult({
            actualResultDate: today,
            liftId,
            result: 'completed',
          })}
          type="button"
        >
          <Icon name="check" size={24} />
          Done
        </button>
        <button
          aria-label={`${liftName}: Failed or incomplete`}
          className="result-button result-button--failed"
          disabled={disabled}
          onClick={() => onRecordResult({
            actualResultDate: today,
            liftId,
            result: 'failed',
          })}
          type="button"
        >
          <Icon name="x" size={24} />
          Failed
        </button>
        <button aria-label={`${liftName}: Skip`} className="result-button result-button--skip" disabled={disabled} onClick={() => onSkip(liftId)} type="button">Skip</button>
      </div>
      <button
        aria-label={`${liftName}: Record failure with optional details`}
        className="text-button workout-result-actions__details"
        disabled={disabled}
        onClick={() => onOpenFailureDetails(liftId)}
        type="button"
      >
        Add failure details
      </button>
    </div>
  )
}

function LiftCard({
  isBusy,
  isEarlyExpanded,
  lift,
  logged,
  included,
  allowEarly,
  onOpenFailureDetails,
  onRecordResult,
  onToggleEarly,
  onSkip,
  onUndoLift,
  status,
  today,
}: LiftCardProps) {
  const prescription = getLiftPrescription(lift)
  const loggedBackoff = logged ? getLiftPrescription(logged.before).backoff : null
  const isActionable = included || isEarlyExpanded
  const compact = Boolean(logged) || (status === 'notDue' && !isEarlyExpanded)
  const headingId = `${lift.id}-card-heading`

  return (
    <article
      aria-labelledby={headingId}
      className={`lift-card lift-card--${status}${compact ? ' lift-card--compact' : ''}`}
    >
      <header className="lift-card__header">
        <div>
          <p className={`status-badge status-badge--${status}`}>
            {statusLabel(status, lift.nextDueDate)}
          </p>
          <h2 id={headingId}>{lift.displayName}</h2>
        </div>
        {status === 'overdue' ? <Icon className="lift-card__status-icon" name="warning" size={26} /> : null}
        {status === 'notDue' ? <Icon className="lift-card__status-icon" name="clock" size={25} /> : null}
      </header>

      <Prescription compact={compact} lift={lift} prescription={prescription} />

      {logged ? (
        <div className={`logged-state logged-state--${logged.outcome}`}>
          <span>
            {logged.outcome === 'completed' ? '✓ Done' : logged.outcome === 'failed' ? '✗ Failed' : '— Skipped'}
            {' · '}{formatWeight(logged.before.currentTopWeight)} lb × 1
            {loggedBackoff?.weight != null ? (
              <small>Backoff: {loggedBackoff.sets}×{loggedBackoff.reps} at {loggedBackoff.weight} lb</small>
            ) : null}
          </span>
          <button aria-label={`${lift.displayName}: Undo result`} className="link-button" disabled={isBusy} onClick={() => onUndoLift(lift.id)} type="button">Undo</button>
        </div>
      ) : isActionable ? (
        <WorkoutActions
          disabled={isBusy}
          liftId={lift.id}
          liftName={lift.displayName}
          onOpenFailureDetails={onOpenFailureDetails}
          onRecordResult={onRecordResult}
          onSkip={onSkip}
          today={today}
        />
      ) : allowEarly ? (
        <button
          aria-label={`${lift.displayName}: Record an early workout`}
          className="secondary-button early-workout-button"
          disabled={isBusy}
          onClick={() => onToggleEarly(lift.id)}
          type="button"
        >
          Record an early workout
        </button>
      ) : null}

      {status === 'notDue' && isEarlyExpanded ? (
        <button
          aria-label={`${lift.displayName}: Cancel early workout`}
          className="text-button early-workout-cancel"
          disabled={isBusy}
          onClick={() => onToggleEarly(lift.id)}
          type="button"
        >
          Cancel early workout
        </button>
      ) : null}
    </article>
  )
}

export function TodayScreen({
  state,
  today,
  isBusy = false,
  onRecordResult,
  onSkip,
  onUndoLift,
  onComplete,
  onResetLog,
}: TodayScreenProps) {
  const [earlyLiftId, setEarlyLiftId] = useState<LiftId | null>(null)
  const [failureLiftId, setFailureLiftId] = useState<LiftId | null>(null)
  const [failureDetail, setFailureDetail] = useState<FailureDetailChoice>('notSpecified')
  const failureDialogRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const dialog = failureDialogRef.current
    if (!dialog) return

    if (failureLiftId && !dialog.open) {
      if (typeof dialog.showModal === 'function') dialog.showModal()
      else dialog.setAttribute('open', '')
    } else if (!failureLiftId && dialog.open) {
      if (typeof dialog.close === 'function') dialog.close()
      else dialog.removeAttribute('open')
    }
  }, [failureLiftId])

  const selectedFailureLift = failureLiftId ? state.lifts[failureLiftId] : null
  const selectedFailurePrescription = selectedFailureLift
    ? getLiftPrescription(selectedFailureLift)
    : null
  const includedIds = workoutLiftIds(state, today)
  const loggedCount = Object.keys(state.activeWorkout?.results ?? {}).length
  const liftCards = LIFT_IDS
    .map((liftId) => {
      const lift = state.lifts[liftId]
      return {
        lift,
        status: getDueStatus(lift.nextDueDate, today),
      }
    })

  const openFailureDetails = (liftId: LiftId) => {
    setFailureDetail('notSpecified')
    setFailureLiftId(liftId)
  }

  const closeFailureDetails = () => setFailureLiftId(null)

  const recordAndCollapse = (input: RecordWorkoutResultInput) => {
    onRecordResult(input)
    setEarlyLiftId(null)
  }

  const handleDetailedFailure = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!failureLiftId) return

    const input: RecordWorkoutResultInput = {
      actualResultDate: today,
      liftId: failureLiftId,
      result: 'failed',
    }

    if (failureDetail === 'topSingle') {
      input.failureCause = 'topSingle'
      input.topSingleCompleted = false
      if (selectedFailurePrescription && selectedFailurePrescription.backoff.weight !== null) {
        input.backoffWorkCompleted = false
      }
    } else if (failureDetail === 'backoff') {
      input.failureCause = 'backoff'
      input.topSingleCompleted = true
      input.backoffWorkCompleted = false
    } else if (failureDetail === 'incomplete') {
      input.failureCause = 'incomplete'
    }

    recordAndCollapse(input)
    closeFailureDetails()
  }

  return (
    <section aria-labelledby="today-heading" className="today-screen">
      <header className="screen-header today-header">
        <div>
          <time className="today-date" dateTime={state.activeWorkout?.date ?? today}>{readableDate(state.activeWorkout?.date ?? today)}</time>
          <h1 className="screen-heading" id="today-heading">Today</h1>
          <p className="screen-subheading">Log each lift, then complete your workout.</p>
        </div>
      </header>

      <section aria-label="Workout progress" className="workout-summary">
        <div>
          <p className="workout-summary__count" aria-live="polite">{loggedCount}/{includedIds.length}</p>
          <p className="workout-summary__label">{includedIds.length ? 'lifts logged' : 'No lifts due. Your next prescriptions are below.'}</p>
        </div>
        <div className="workout-summary__actions">
          <button className="primary-button" disabled={isBusy || !canCompleteWorkout(state)} onClick={onComplete} type="button">Complete workout</button>
          <button className="outline-button" disabled={isBusy || !state.activeWorkout} onClick={onResetLog} type="button">Reset log</button>
        </div>
      </section>

      <div className="today-lifts">
        {liftCards.map(({ lift, status }) => (
          <LiftCard
            isBusy={isBusy}
            isEarlyExpanded={earlyLiftId === lift.id}
            key={lift.id}
            lift={lift}
            logged={state.activeWorkout?.results[lift.id]}
            included={includedIds.includes(lift.id)}
            allowEarly={state.settings.allowEarlyWorkouts}
            onOpenFailureDetails={openFailureDetails}
            onRecordResult={recordAndCollapse}
            onSkip={onSkip}
            onUndoLift={onUndoLift}
            onToggleEarly={(id) => setEarlyLiftId((current) => current === id ? null : id)}
            status={status}
            today={today}
          />
        ))}
      </div>

      <dialog
        aria-labelledby="failure-details-heading"
        className="failure-dialog"
        onCancel={closeFailureDetails}
        onClose={closeFailureDetails}
        ref={failureDialogRef}
      >
        <form className="failure-dialog__form" onSubmit={handleDetailedFailure}>
          <header className="failure-dialog__header">
            <div>
              <p className="eyebrow">Optional detail</p>
              <h2 id="failure-details-heading">
                {selectedFailureLift?.displayName ?? 'Workout'} incomplete
              </h2>
            </div>
            <button
              aria-label="Close failure details"
              className="icon-button"
              onClick={closeFailureDetails}
              type="button"
            >
              <Icon name="close" />
            </button>
          </header>

          <p>
            Details improve the audit trail but never change the failure transition. You can leave
            this unspecified.
          </p>

          <fieldset className="failure-detail-options">
            <legend>What happened?</legend>
            <label>
              <input
                checked={failureDetail === 'notSpecified'}
                name="failure-detail"
                onChange={() => setFailureDetail('notSpecified')}
                type="radio"
              />
              Not specified
            </label>
            <label>
              <input
                checked={failureDetail === 'topSingle'}
                name="failure-detail"
                onChange={() => setFailureDetail('topSingle')}
                type="radio"
              />
              Top single was not completed
            </label>
            {selectedFailurePrescription && selectedFailurePrescription.backoff.weight !== null ? (
              <label>
                <input
                  checked={failureDetail === 'backoff'}
                  name="failure-detail"
                  onChange={() => setFailureDetail('backoff')}
                  type="radio"
                />
                Top single completed; backoff work was incomplete
              </label>
            ) : null}
            <label>
              <input
                checked={failureDetail === 'incomplete'}
                name="failure-detail"
                onChange={() => setFailureDetail('incomplete')}
                type="radio"
              />
              Workout stopped before the full prescription was complete
            </label>
          </fieldset>

          <div className="failure-dialog__actions">
            <button className="result-button result-button--failed" disabled={isBusy} type="submit">
              Record Failed / Incomplete
            </button>
            <button className="secondary-button" onClick={closeFailureDetails} type="button">
              Cancel
            </button>
          </div>
        </form>
      </dialog>
    </section>
  )
}
