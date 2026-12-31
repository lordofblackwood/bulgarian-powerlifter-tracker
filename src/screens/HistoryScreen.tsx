import { useMemo, useState } from 'react'
import { Icon } from '../components/Icon'
import {
  LIFT_IDS,
  LIFT_DISPLAY_NAMES,
  getCombinedHistory,
  type AppState,
  type DeadliftFrequencyMode,
  type FailureCheckpoint,
  type LiftId,
  type LocalDate,
  type WorkoutHistoryEntry,
  type WorkoutResult,
} from '../domain'

export interface HistoryScreenProps {
  state: AppState
}

type LiftFilter = LiftId | 'all'
type ResultFilter = WorkoutResult | 'all' | 'pr'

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

function resultLabel(result: WorkoutResult): string {
  return result === 'completed' ? 'Completed' : 'Failed / Incomplete'
}

function dueStatusLabel(entry: WorkoutHistoryEntry): string {
  if (entry.dueStatusAtResult === 'due') return 'Due'
  if (entry.dueStatusAtResult === 'overdue') return 'Overdue'
  return 'Early'
}

function completionLabel(value: boolean | null): string {
  if (value === null) return 'Not captured'
  return value ? 'Completed' : 'Incomplete'
}

function failureCauseLabel(entry: WorkoutHistoryEntry): string {
  if (entry.failureCause === 'topSingle') return 'Top single'
  if (entry.failureCause === 'backoff') return 'Backoff work'
  if (entry.failureCause === 'incomplete') return 'Incomplete prescription'
  return 'Not captured'
}

function frequencyLabel(mode: DeadliftFrequencyMode | null): string {
  if (mode === null) return 'Not applicable'
  return mode === 'dailyUntilFirstFailure'
    ? 'Daily until first failure'
    : 'Every 3 days after first failure'
}

function backoffSummary(entry: WorkoutHistoryEntry): string {
  if (entry.backoffWeight === null) return 'No backoff work'
  return `${formatWeight(entry.backoffWeight)} lb — ${entry.backoffSets}×${entry.backoffReps}`
}

function CheckpointStack({
  checkpoints,
  label,
}: {
  checkpoints: FailureCheckpoint[]
  label: string
}) {
  return (
    <div className="history-checkpoints">
      <h4>{label}</h4>
      {checkpoints.length === 0 ? (
        <p>None</p>
      ) : (
        <ol>
          {checkpoints.map((checkpoint, index) => (
            <li key={checkpoint.id}>
              <span>{formatWeight(checkpoint.weight)} lb → Level {checkpoint.restoreVolumeLevel}</span>
              <span>Failed {readableDate(checkpoint.failureDate)}</span>
              {index === checkpoints.length - 1 ? <strong>Next checkpoint</strong> : null}
            </li>
          ))}
        </ol>
      )}
    </div>
  )
}

function AuditRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  )
}

function HistoryEntry({ entry }: { entry: WorkoutHistoryEntry }) {
  const resultClass = entry.result === 'completed' ? 'completed' : 'failed'

  return (
    <details className={`history-entry history-entry--${resultClass}`}>
      <summary>
        <span className="history-entry__summary">
          <span className="history-entry__identity">
            <span className={`result-badge result-badge--${resultClass}`}>
              {resultLabel(entry.result)}
            </span>
            <span className="history-entry__lift">{entry.liftDisplayName}</span>
            <time dateTime={entry.actualResultDate}>{readableDate(entry.actualResultDate)}</time>
          </span>
          <span className="history-entry__load">
            <strong>{formatWeight(entry.topWeight)} lb</strong>
            <span>× 1</span>
          </span>
          <Icon className="history-entry__chevron" name="chevron" size={22} />
        </span>
      </summary>

      <div className="history-entry__audit">
        <section aria-labelledby={`${entry.id}-prescription`}>
          <h4 id={`${entry.id}-prescription`}>Attempted prescription</h4>
          <dl className="audit-grid">
            <AuditRow label="Top single" value={`${formatWeight(entry.topWeight)} lb × 1`} />
            <AuditRow label="Volume used" value={`Level ${entry.volumeLevelUsed}`} />
            <AuditRow label="Backoff" value={backoffSummary(entry)} />
            <AuditRow label="Total backoff reps" value={String(entry.totalBackoffReps)} />
            <AuditRow label="Top single status" value={completionLabel(entry.topSingleCompleted)} />
            <AuditRow
              label="Backoff status"
              value={entry.backoffWeight === null
                ? 'Not prescribed'
                : completionLabel(entry.backoffWorkCompleted)}
            />
            {entry.result === 'failed' ? (
              <AuditRow label="Failure detail" value={failureCauseLabel(entry)} />
            ) : null}
          </dl>
        </section>

        <section aria-labelledby={`${entry.id}-transition`}>
          <h4 id={`${entry.id}-transition`}>Program transition</h4>
          <dl className="audit-grid">
            <AuditRow
              label="Checkpoint created"
              value={entry.checkpointCreated
                ? `${formatWeight(entry.checkpointCreated.weight)} lb → Level ${entry.checkpointCreated.restoreVolumeLevel}`
                : 'None'}
            />
            <AuditRow
              label="Checkpoint reclaimed"
              value={entry.checkpointReclaimed
                ? `${formatWeight(entry.checkpointReclaimed.weight)} lb`
                : 'None'}
            />
            <AuditRow
              label="Next assigned top"
              value={`${formatWeight(entry.resultingNextWeight)} lb × 1`}
            />
            <AuditRow
              label="Next volume"
              value={`Level ${entry.stateAfter.currentVolumeLevel}`}
            />
            <AuditRow label="Workout timing" value={dueStatusLabel(entry)} />
            <AuditRow label="Previous due date" value={readableDate(entry.previousDueDate)} />
            <AuditRow label="Next due date" value={readableDate(entry.resultingNextDueDate)} />
            <AuditRow
              label="PR before"
              value={entry.personalRecordBefore === null
                ? 'None'
                : `${formatWeight(entry.personalRecordBefore)} lb`}
            />
            <AuditRow
              label="PR after"
              value={entry.personalRecordAfter === null
                ? 'None'
                : `${formatWeight(entry.personalRecordAfter)} lb`}
            />
          </dl>
        </section>

        <div className="history-entry__checkpoint-comparison">
          <CheckpointStack checkpoints={entry.checkpointStackBefore} label="Checkpoints before" />
          <CheckpointStack checkpoints={entry.checkpointStackAfter} label="Checkpoints after" />
        </div>

        {entry.liftId === 'deadlift' ? (
          <section aria-labelledby={`${entry.id}-frequency`}>
            <h4 id={`${entry.id}-frequency`}>Deadlift frequency</h4>
            <dl className="audit-grid">
              <AuditRow
                label="Before"
                value={frequencyLabel(entry.deadliftFrequencyModeBefore)}
              />
              <AuditRow
                label="After"
                value={frequencyLabel(entry.deadliftFrequencyModeAfter)}
              />
              <AuditRow
                label="Frequency changed"
                value={entry.triggeredDeadliftFrequencyTransition ? 'Yes' : 'No'}
              />
              <AuditRow
                label="First failure date before"
                value={entry.stateBefore.firstFailureDate
                  ? readableDate(entry.stateBefore.firstFailureDate)
                  : 'None'}
              />
              <AuditRow
                label="First failure date after"
                value={entry.stateAfter.firstFailureDate
                  ? readableDate(entry.stateAfter.firstFailureDate)
                  : 'None'}
              />
            </dl>
          </section>
        ) : null}
      </div>
    </details>
  )
}

export function HistoryScreen({ state }: HistoryScreenProps) {
  const [liftFilter, setLiftFilter] = useState<LiftFilter>('all')
  const [resultFilter, setResultFilter] = useState<ResultFilter>('all')

  const entries = useMemo(
    () => getCombinedHistory(state, {
      ...(liftFilter === 'all' ? {} : { liftId: liftFilter }),
      ...(resultFilter === 'completed' || resultFilter === 'failed' ? { result: resultFilter } : {}),
    })
      .filter(entry => resultFilter !== 'pr' || (
        entry.personalRecordAfter !== null &&
        (entry.personalRecordBefore === null || entry.personalRecordAfter > entry.personalRecordBefore)
      ))
      .filter(entry => !Object.values(state.activeWorkout?.results ?? {}).some(result => result.historyEntryId === entry.id)),
    [liftFilter, resultFilter, state],
  )

  return (
    <section aria-labelledby="history-heading" className="history-screen">
      <header className="screen-header">
        <div>
          <h1 className="screen-heading" id="history-heading">History</h1>
          <p className="screen-subheading">Every result and program transition, most recent first.</p>
        </div>
      </header>

      {state.workoutSessions.length > 0 ? (
        <section aria-label="Completed workouts" className="completed-workouts">
          <h2>Completed workouts</h2>
          {state.workoutSessions.map(session => (
            <article className="session-card" key={session.id}>
              <div className="session-card__heading">
                <h3>{readableDate(session.completedDate)}</h3>
                <span>{session.results.length} lifts logged</span>
              </div>
              <ul>
                {session.results.map(result => (
                  <li key={result.liftId}>
                    <span><strong>{LIFT_DISPLAY_NAMES[result.liftId]}</strong><small>
                      {formatWeight(result.prescription.topWeight)} lb × 1
                      {result.prescription.backoff.weight !== null
                        ? ` · Backoff ${result.prescription.backoff.sets}×${result.prescription.backoff.reps} at ${formatWeight(result.prescription.backoff.weight)} lb`
                        : ''}
                    </small></span>
                    <span className={`session-result session-result--${result.outcome}`}>
                      {result.outcome === 'completed' ? 'Done' : result.outcome === 'failed' ? 'Failed' : 'Skipped'}
                    </span>
                  </li>
                ))}
              </ul>
            </article>
          ))}
        </section>
      ) : null}

      <section aria-labelledby="personal-records-heading" className="personal-records">
        <div className="section-heading-with-icon">
          <Icon name="trophy" size={24} />
          <h2 id="personal-records-heading">Current PRs</h2>
        </div>
        <div className="personal-records__grid">
          {LIFT_IDS.map((liftId) => {
            const lift = state.lifts[liftId]
            return (
              <article className="pr-card" key={liftId}>
                <h3>{lift.displayName}</h3>
                <p>
                  {lift.personalRecord === null ? (
                    <span className="pr-card__empty">No completed top single yet</span>
                  ) : (
                    <>
                      <strong>{formatWeight(lift.personalRecord)}</strong>
                      <span>lb</span>
                    </>
                  )}
                </p>
              </article>
            )
          })}
        </div>
      </section>

      <section aria-labelledby="workout-history-heading" className="history-log">
        <div className="history-log__header">
          <h2 id="workout-history-heading">Workout results</h2>
          <p aria-live="polite">{entries.length} {entries.length === 1 ? 'result' : 'results'}</p>
        </div>

        <div aria-label="History filters" className="history-filters" role="group">
          <label>
            <span>Lift</span>
            <select
              onChange={(event) => setLiftFilter(event.target.value as LiftFilter)}
              value={liftFilter}
            >
              <option value="all">All lifts</option>
              <option value="backSquat">Back Squat</option>
              <option value="benchPress">Bench Press</option>
              <option value="deadlift">Deadlift</option>
            </select>
          </label>
          <label>
            <span>Result</span>
            <select
              onChange={(event) => setResultFilter(event.target.value as ResultFilter)}
              value={resultFilter}
            >
              <option value="all">All results</option>
              <option value="completed">Completed</option>
              <option value="failed">Failed / Incomplete</option>
              <option value="pr">New personal records</option>
            </select>
          </label>
        </div>

        {entries.length === 0 ? (
          <div className="empty-state">
            <Icon name="history" size={30} />
            <h3>No matching workouts</h3>
            <p>Record a workout or adjust the filters to see results here.</p>
          </div>
        ) : (
          <div className="history-entries">
            {entries.map((entry) => <HistoryEntry entry={entry} key={entry.id} />)}
          </div>
        )}
      </section>
    </section>
  )
}
