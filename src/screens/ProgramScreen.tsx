import type { CSSProperties, KeyboardEvent } from 'react'
import { Icon } from '../components/Icon'
import { LIFTS, type GeneratedAccessory, type GeneratedMainLift, type GeneratedTrainingDay, type LiftRecord, type StrengthEstimate, type WeeklyProgram } from '../domain/types'

interface ProgramScreenProps {
  program: WeeklyProgram
  completion: Record<string, boolean>
  selectedDay: number
  onSelectDay: (index: number) => void
  onToggleSet: (id: string, complete: boolean) => void
  onResetDay: (day: GeneratedTrainingDay) => void
  onResetWeek: () => void
  onEditSetup: () => void
  onNotify: (message: string) => void
}

interface DayAction {
  id: string
  name: string
  detail: string
  weight?: number
  optional?: boolean
  reps: string | number
  kind: 'warmup' | 'top' | 'backoff' | 'accessory'
}

const LIFT_LABELS = {
  squat: 'Squat',
  bench: 'Bench press',
  deadlift: 'Deadlift',
} as const

function compact(value: number): string {
  return Number(value.toFixed(1)).toString()
}

function liftActions(lift: GeneratedMainLift): DayAction[] {
  return [
    ...lift.warmups.map((set) => ({
      id: set.id,
      name: 'Warm-up',
      detail: set.stage === 'starter' ? 'Starting weight' : `${set.stage} of top single`,
      weight: set.weight,
      reps: set.reps,
      kind: 'warmup' as const,
    })),
    {
      id: lift.topSingle.id,
      name: 'Technical top single',
      detail: `${Math.round(lift.topSingle.percentage * 100)}% of training max`,
      weight: lift.topSingle.weight,
      reps: 1,
      kind: 'top' as const,
    },
    ...lift.backoff.sets.map((set) => ({
      id: set.id,
      name: 'Backoff',
      detail: `Set ${set.setNumber} of ${lift.backoff.sets.length}`,
      weight: set.weight,
      reps: set.reps,
      kind: 'backoff' as const,
    })),
  ]
}

function accessoryActions(accessory: GeneratedAccessory): DayAction[] {
  return accessory.sets.map((set) => ({
    id: set.id,
    name: accessory.name,
    detail: `${accessory.optional ? 'Optional · ' : ''}Set ${set.setNumber} of ${accessory.sets.length}`,
    optional: accessory.optional,
    reps: set.reps,
    kind: 'accessory' as const,
  }))
}

function dayActions(day: GeneratedTrainingDay): DayAction[] {
  return [
    ...day.lifts.flatMap(liftActions),
    ...day.accessories.flatMap(accessoryActions),
  ]
}

function daySetIds(day: GeneratedTrainingDay): string[] {
  return dayActions(day).map((action) => action.id)
}

function estimateText(estimates: LiftRecord<StrengthEstimate>, unit: string): string[] {
  return LIFTS.map((lift) => {
    const estimate = estimates[lift]
    return `${LIFT_LABELS[lift]}: Epley ${compact(estimate.epley)} ${unit}; Brzycki ${compact(estimate.brzycki)} ${unit}; combined e1RM ${compact(estimate.combined)} ${unit}; training max ${compact(estimate.trainingMax)} ${unit}.`
  })
}

function programToText(program: WeeklyProgram): string {
  const lines = [
    'BULGARIAN POWERLIFTING 2.0 LITE',
    `${program.trainingDays}-day week · ${program.unit} · ${program.loadingIncrement} ${program.unit} loading jump`,
    '',
    'STRENGTH ESTIMATES',
    ...estimateText(program.estimates, program.unit),
    '',
  ]

  for (const day of program.days) {
    lines.push(`DAY ${day.dayNumber} · ${day.weekday.toUpperCase()} · ${day.title.toUpperCase()}`)
    for (const lift of day.lifts) {
      lines.push(lift.name)
      lines.push(`Warm-ups: ${lift.warmups.map((set) => `${set.weight} × ${set.reps}`).join(', ')}`)
      lines.push(`Technical top single: ${lift.topSingle.weight} × 1`)
      lines.push(`Backoff: ${lift.backoff.sets.length} × ${lift.backoff.reps} @ ${lift.backoff.weight}`)
    }
    if (day.accessories.length > 0) {
      lines.push('Accessories')
      for (const accessory of day.accessories) {
        lines.push(`${accessory.optional ? 'Optional ' : ''}${accessory.name}: ${accessory.sets.length} × ${accessory.sets[0]?.reps ?? ''}`)
      }
    }
    lines.push(day.coachingNote, '')
  }

  if (program.sportNote) lines.push(`SPORT NOTE: ${program.sportNote}`, '')
  lines.push('TRAINING RULES', ...program.guidance.map((rule) => `• ${rule}`))
  return lines.join('\n')
}

async function copyProgram(program: WeeklyProgram): Promise<void> {
  const text = programToText(program)
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text)
    return
  }

  const textarea = document.createElement('textarea')
  textarea.value = text
  textarea.style.position = 'fixed'
  textarea.style.opacity = '0'
  document.body.append(textarea)
  textarea.select()
  document.execCommand('copy')
  textarea.remove()
}

function StrengthDetails({ estimates, unit }: { estimates: LiftRecord<StrengthEstimate>; unit: string }) {
  return (
    <details className="strength-details">
      <summary>Strength estimates + formula comparison</summary>
      <div className="strength-table-wrap">
        <table className="strength-table">
          <thead>
            <tr>
              <th scope="col">Lift</th>
              <th scope="col">Epley</th>
              <th scope="col">Brzycki</th>
              <th scope="col">Combined</th>
              <th scope="col">92% TM</th>
            </tr>
          </thead>
          <tbody>
            {LIFTS.map((lift) => (
              <tr key={lift}>
                <th scope="row">{LIFT_LABELS[lift]}</th>
                <td>{compact(estimates[lift].epley)}</td>
                <td>{compact(estimates[lift].brzycki)}</td>
                <td>{compact(estimates[lift].combined)}</td>
                <td>{compact(estimates[lift].trainingMax)} {unit}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  )
}

function SetRows({ actions, completion, nextId, onToggleSet }: {
  actions: DayAction[]
  completion: Record<string, boolean>
  nextId?: string
  onToggleSet: (id: string, complete: boolean) => void
}) {
  return (
    <ul className="set-list">
      {actions.map((action) => {
        const complete = Boolean(completion[action.id])
        const classNames = [
          'set-row',
          complete ? 'set-row--complete' : '',
          action.id === nextId ? 'set-row--next' : '',
        ].filter(Boolean).join(' ')

        return (
          <li className={classNames} key={action.id}>
            <label className="set-check">
              <input
                checked={complete}
                onChange={(event) => onToggleSet(action.id, event.target.checked)}
                type="checkbox"
              />
              <span>
                <span className={`set-check__name ${action.kind === 'top' ? 'set-check__name--top' : ''}`}>
                  {action.name}
                  {action.optional ? <span className="set-check__optional">Optional</span> : null}
                </span>
                <span className="sr-only">. {action.detail}.</span>
              </span>
              <span className="set-check__load">
                {action.weight === undefined ? `${action.reps} reps` : `${action.weight} × ${action.reps}`}
              </span>
            </label>
          </li>
        )
      })}
    </ul>
  )
}

function PrintableProgram({ program }: { program: WeeklyProgram }) {
  return (
    <section className="print-program">
      <header className="print-program__header">
        <h1>Bulgarian Powerlifting 2.0 Lite</h1>
        <p>{program.trainingDays}-day week · {program.unit} · {program.loadingIncrement} {program.unit} loading jump</p>
      </header>
      <h2>Strength estimates</h2>
      <table className="print-estimates">
        <thead><tr><th>Lift</th><th>Epley</th><th>Brzycki</th><th>Combined</th><th>Training max</th></tr></thead>
        <tbody>
          {LIFTS.map((lift) => (
            <tr key={lift}>
              <th>{LIFT_LABELS[lift]}</th>
              <td>{compact(program.estimates[lift].epley)}</td>
              <td>{compact(program.estimates[lift].brzycki)}</td>
              <td>{compact(program.estimates[lift].combined)}</td>
              <td>{compact(program.estimates[lift].trainingMax)} {program.unit}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {program.days.map((day) => (
        <article className="print-day" key={day.id}>
          <h2>Day {day.dayNumber} · {day.weekday} · {day.title}</h2>
          {day.lifts.map((lift) => (
            <section className="print-lift" key={lift.lift}>
              <h3>{lift.name}</h3>
              <p><strong>Warm-ups:</strong> {lift.warmups.map((set) => `${set.weight} × ${set.reps}`).join(' · ')}</p>
              <p><strong>Technical top single:</strong> {lift.topSingle.weight} × 1</p>
              <p><strong>Backoff:</strong> {lift.backoff.sets.length} × {lift.backoff.reps} @ {lift.backoff.weight}</p>
            </section>
          ))}
          <p><strong>Accessories:</strong> {day.accessories.map((accessory) => `${accessory.optional ? 'Optional ' : ''}${accessory.name} ${accessory.sets.length} × ${accessory.sets[0]?.reps ?? ''}`).join(' · ')}</p>
          <p className="print-coaching">{day.coachingNote}</p>
        </article>
      ))}
      <h2>Training rules</h2>
      <ul>{program.guidance.map((rule) => <li key={rule}>{rule}</li>)}</ul>
      {program.sportNote ? <p><strong>Sport note:</strong> {program.sportNote}</p> : null}
    </section>
  )
}

export function ProgramScreen({
  program,
  completion,
  selectedDay,
  onSelectDay,
  onToggleSet,
  onResetDay,
  onResetWeek,
  onEditSetup,
  onNotify,
}: ProgramScreenProps) {
  const activeDay = program.days[selectedDay] ?? program.days[0]
  if (!activeDay) return null

  const actions = dayActions(activeDay)
  const nextAction = actions.find((action) => !completion[action.id])
  const completedToday = actions.filter((action) => completion[action.id]).length
  const nextLift = activeDay.lifts.find((lift) => liftActions(lift).some((action) => action.id === nextAction?.id))
  const nextLoadIsText = nextAction !== undefined && nextAction.weight === undefined
  const nextActionContext = nextAction
    ? nextLift ? `${nextLift.name} · ${nextAction.name}` : nextAction.name
    : ''

  const handleCopy = async () => {
    try {
      await copyProgram(program)
      onNotify('Program copied to your clipboard.')
    } catch {
      onNotify('Copy was blocked by this browser. Try Print instead.')
    }
  }

  const handleDayTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let nextIndex: number | undefined

    switch (event.key) {
      case 'ArrowRight':
        nextIndex = (index + 1) % program.days.length
        break
      case 'ArrowLeft':
        nextIndex = (index - 1 + program.days.length) % program.days.length
        break
      case 'Home':
        nextIndex = 0
        break
      case 'End':
        nextIndex = program.days.length - 1
        break
      default:
        return
    }

    event.preventDefault()
    onSelectDay(nextIndex)
    const tabs = event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
    tabs?.[nextIndex]?.focus()
  }

  return (
    <section aria-labelledby="program-heading" className="program-screen">
      <div className="program-header">
        <h1 className="screen-heading" id="program-heading">Your training week</h1>
        <div
          aria-label="Training days"
          className="day-tabs"
          role="tablist"
          style={{ '--day-count': program.days.length } as CSSProperties}
        >
          {program.days.map((day, index) => {
            const ids = daySetIds(day)
            const completed = ids.filter((id) => completion[id]).length
            const progress = ids.length > 0 ? `${(completed / ids.length) * 100}%` : '0%'

            return (
              <button
                aria-controls="active-workout"
                aria-selected={index === selectedDay}
                className="day-tab"
                id={`day-tab-${index}`}
                key={day.id}
                onClick={() => onSelectDay(index)}
                onKeyDown={(event) => handleDayTabKeyDown(event, index)}
                role="tab"
                tabIndex={index === selectedDay ? 0 : -1}
                type="button"
              >
                <span className="day-tab__label">D{day.dayNumber}</span>
                <span className="day-tab__count">{completed}/{ids.length}</span>
                <span aria-hidden="true" className="day-tab__progress"><span style={{ '--progress': progress } as CSSProperties} /></span>
              </button>
            )
          })}
        </div>
        <StrengthDetails estimates={program.estimates} unit={program.unit} />
      </div>

      <h2 className="active-day-title">Day {activeDay.dayNumber} · {activeDay.title}</h2>
      <p className="active-day-date">{activeDay.weekday[0]?.toUpperCase()}{activeDay.weekday.slice(1)} · Week 1 · {completedToday} of {actions.length} sets complete</p>

      <div aria-labelledby={`day-tab-${selectedDay}`} className="program-layout" id="active-workout" role="tabpanel">
        <aside className="program-side">
          <div className={`next-load ${nextAction ? '' : 'next-load--done'}`}>
            <div className="next-load__label">{nextAction ? 'Load next' : 'Day done'}</div>
            <div className={`next-load__weight ${nextLoadIsText ? 'next-load__weight--text' : ''}`}>
              {nextAction?.weight === undefined ? (nextAction ? 'Accessory' : <Icon name="check" size={54} />) : compact(nextAction.weight)}
              {nextAction?.weight !== undefined ? <span className="next-load__unit">{program.unit}</span> : null}
            </div>
            <p className="next-load__detail">
              {nextAction
                ? `${nextActionContext} · ${nextAction.reps} ${nextAction.reps === 1 ? 'rep' : 'reps'}`
                : 'Every set for this training day is checked off.'}
            </p>
          </div>

          <div className="program-actions">
            <button className="utility-button" onClick={() => onResetDay(activeDay)} type="button"><Icon name="reset" size={20} /> Reset today</button>
            <button className="utility-button" onClick={() => void handleCopy()} type="button"><Icon name="copy" size={20} /> Copy</button>
            <button className="utility-button" onClick={() => window.print()} type="button"><Icon name="print" size={20} /> Print</button>
          </div>
        </aside>

        <div className="program-workout">
          <div className="workout-rail">
            {activeDay.lifts.map((lift) => {
              const liftRows = liftActions(lift)
              return (
                <section className="workout-group" key={lift.lift}>
                  <div className="workout-group__header">
                    <h3 className="workout-group__title">{lift.name}</h3>
                  </div>
                  <p className="workout-group__summary">
                    Top single {lift.topSingle.weight} {program.unit} · Backoff {lift.backoff.weight} {program.unit}
                  </p>
                  <SetRows actions={liftRows} completion={completion} nextId={nextAction?.id} onToggleSet={onToggleSet} />
                </section>
              )
            })}

            <section className="workout-group">
              <div className="workout-group__header"><h3 className="workout-group__title">Accessories</h3></div>
              <SetRows
                actions={activeDay.accessories.flatMap(accessoryActions)}
                completion={completion}
                nextId={nextAction?.id}
                onToggleSet={onToggleSet}
              />
            </section>
          </div>

          <div className="coaching-note"><Icon name="info" size={28} /><span>{activeDay.coachingNote}</span></div>
          {program.sportNote ? <p className="sport-note">Sport adjustment: {program.sportNote}</p> : null}

          <section aria-labelledby="workout-rules-title" className="workout-rules">
            <div className="workout-rules__heading">
              <Icon name="info" size={28} />
              <div>
                <h3 id="workout-rules-title">Training rules</h3>
                <p>Keep every rep technical. The plan is a ceiling, not a test.</p>
              </div>
            </div>
            <ul>
              {program.guidance.map((rule) => <li key={rule}>{rule}</li>)}
            </ul>
          </section>

          <div className="program-footer-actions">
            <button className="outline-button" onClick={onEditSetup} type="button"><Icon name="edit" size={20} /> Edit best sets</button>
            <button className="outline-button" onClick={onResetWeek} type="button"><Icon name="reset" size={20} /> Reset entire week</button>
          </div>
        </div>
      </div>
      <PrintableProgram program={program} />
    </section>
  )
}
