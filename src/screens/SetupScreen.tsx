import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Icon } from '../components/Icon'
import { LIFTS, WEEKDAYS, type GenerateProgramInput, type Lift, type LiftRecord, type StrengthEstimate, type TrainingDays, type Unit, type Weekday } from '../domain/types'
import type { LiftDraft, SetupDraft } from '../storage/localState'

const LIFT_LABELS: LiftRecord<string> = {
  squat: 'Squat',
  bench: 'Bench press',
  deadlift: 'Deadlift',
}

const LIFT_PLACEHOLDERS: Record<Unit, LiftRecord<string>> = {
  lb: { squat: '315', bench: '225', deadlift: '405' },
  kg: { squat: '140', bench: '100', deadlift: '180' },
}

const WEEKDAY_LABELS: Record<Weekday, string> = {
  monday: 'Monday',
  tuesday: 'Tuesday',
  wednesday: 'Wednesday',
  thursday: 'Thursday',
  friday: 'Friday',
  saturday: 'Saturday',
  sunday: 'Sunday',
}

type ValidationErrors = Record<string, string>

interface SetupScreenProps {
  draft: SetupDraft
  estimates?: LiftRecord<StrengthEstimate>
  onChange: (draft: SetupDraft) => void
  onGenerate: (input: GenerateProgramInput) => void
}

function compactNumber(value: number): string {
  return Number(value.toFixed(1)).toString()
}

function convertDraftValue(value: string, nextUnit: Unit): string {
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed <= 0) return value
  const converted = nextUnit === 'kg' ? parsed * 0.45359237 : parsed / 0.45359237
  return compactNumber(converted)
}

function formatLocalInputDate(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function parseLocalInputDate(value: string): Date | undefined {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!match) return undefined

  const year = Number(match[1])
  const month = Number(match[2]) - 1
  const day = Number(match[3])
  const date = new Date(year, month, day)

  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month ||
    date.getDate() !== day
  ) return undefined

  return date
}

function dateBounds() {
  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const oldestYear = today.getFullYear() - 1
  const lastDayOfOldestMonth = new Date(oldestYear, today.getMonth() + 1, 0).getDate()
  const oldest = new Date(
    oldestYear,
    today.getMonth(),
    Math.min(today.getDate(), lastDayOfOldestMonth),
  )

  return {
    min: formatLocalInputDate(oldest),
    max: formatLocalInputDate(today),
    today,
    oldest,
  }
}

function useCurrentDateBounds() {
  const [bounds, setBounds] = useState(dateBounds)

  useEffect(() => {
    let timeout: number

    const scheduleRefresh = () => {
      const now = new Date()
      const nextMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1)
      timeout = window.setTimeout(() => {
        setBounds(dateBounds())
        scheduleRefresh()
      }, nextMidnight.getTime() - now.getTime() + 100)
    }

    scheduleRefresh()
    return () => window.clearTimeout(timeout)
  }, [])

  return bounds
}

function validateDraft(draft: SetupDraft): ValidationErrors {
  const errors: ValidationErrors = {}
  const bounds = dateBounds()

  for (const lift of LIFTS) {
    const bestSet = draft.bestSets[lift]
    const weight = Number(bestSet.weight)
    const reps = Number(bestSet.reps)

    if (!Number.isFinite(weight) || weight <= 0) {
      errors[`${lift}.weight`] = `Enter your best ${LIFT_LABELS[lift].toLowerCase()} weight.`
    }
    if (!Number.isInteger(reps) || reps < 1 || reps > 12) {
      errors[`${lift}.reps`] = 'Use a whole number from 1 to 12.'
    }
    if (bestSet.date) {
      const performed = parseLocalInputDate(bestSet.date)
      if (!performed || performed > bounds.today) {
        errors[`${lift}.date`] = 'Choose today or an earlier date.'
      } else if (performed < bounds.oldest) {
        errors[`${lift}.date`] = 'Use a set performed within the past year.'
      }
    }
  }

  const loadingIncrement = Number(draft.loadingIncrement)
  if (!Number.isFinite(loadingIncrement) || loadingIncrement <= 0) {
    errors.loadingIncrement = 'Enter the smallest total weight jump you can load.'
  }

  if (draft.bodyWeight) {
    const bodyWeight = Number(draft.bodyWeight)
    if (!Number.isFinite(bodyWeight) || bodyWeight <= 0) {
      errors.bodyWeight = 'Enter a positive body weight or leave it blank.'
    }
  }

  return errors
}

export function SetupScreen({ draft, estimates, onChange, onGenerate }: SetupScreenProps) {
  const [errors, setErrors] = useState<ValidationErrors>({})
  const formRef = useRef<HTMLFormElement>(null)
  const bounds = useCurrentDateBounds()

  const updateLift = (lift: Lift, patch: Partial<LiftDraft>) => {
    onChange({
      ...draft,
      bestSets: {
        ...draft.bestSets,
        [lift]: { ...draft.bestSets[lift], ...patch },
      },
    })
    setErrors((current) => {
      const next = { ...current }
      for (const key of Object.keys(patch)) delete next[`${lift}.${key}`]
      return next
    })
  }

  const changeUnit = (unit: Unit) => {
    if (unit === draft.unit) return

    onChange({
      ...draft,
      unit,
      loadingIncrement: unit === 'lb' ? '5' : '2.5',
      bodyWeight: convertDraftValue(draft.bodyWeight, unit),
      bestSets: {
        squat: { ...draft.bestSets.squat, weight: convertDraftValue(draft.bestSets.squat.weight, unit) },
        bench: { ...draft.bestSets.bench, weight: convertDraftValue(draft.bestSets.bench.weight, unit) },
        deadlift: { ...draft.bestSets.deadlift, weight: convertDraftValue(draft.bestSets.deadlift.weight, unit) },
      },
    })
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const nextErrors = validateDraft(draft)
    setErrors(nextErrors)

    if (Object.keys(nextErrors).length > 0) {
      requestAnimationFrame(() => {
        formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
      })
      return
    }

    onGenerate({
      bestSets: {
        squat: {
          weight: Number(draft.bestSets.squat.weight),
          reps: Number(draft.bestSets.squat.reps),
          ...(draft.bestSets.squat.date ? { date: draft.bestSets.squat.date } : {}),
          competitionStyle: draft.bestSets.squat.competitionStyle,
        },
        bench: {
          weight: Number(draft.bestSets.bench.weight),
          reps: Number(draft.bestSets.bench.reps),
          ...(draft.bestSets.bench.date ? { date: draft.bestSets.bench.date } : {}),
          competitionStyle: draft.bestSets.bench.competitionStyle,
        },
        deadlift: {
          weight: Number(draft.bestSets.deadlift.weight),
          reps: Number(draft.bestSets.deadlift.reps),
          ...(draft.bestSets.deadlift.date ? { date: draft.bestSets.deadlift.date } : {}),
          competitionStyle: draft.bestSets.deadlift.competitionStyle,
        },
      },
      unit: draft.unit,
      trainingDays: draft.trainingDays,
      preferredFirstDay: draft.preferredFirstDay,
      loadingIncrement: Number(draft.loadingIncrement),
      lowerBodySport: draft.lowerBodySport,
      ...(draft.bodyWeight ? { bodyWeight: Number(draft.bodyWeight) } : {}),
    })
  }

  return (
    <section aria-labelledby="setup-heading">
      <h1 className="screen-heading" id="setup-heading">Build your week</h1>
      <p className="screen-subheading">Three lifts. One focused week.</p>

      <form noValidate onSubmit={handleSubmit} ref={formRef}>
        <div className="load-rail">
          {LIFTS.map((lift) => {
            const bestSet = draft.bestSets[lift]
            const liftErrors = {
              weight: errors[`${lift}.weight`],
              reps: errors[`${lift}.reps`],
              date: errors[`${lift}.date`],
            }

            return (
              <fieldset className="lift-fieldset rail-section" key={lift}>
                <legend className="lift-fieldset__legend">
                  <strong>{LIFT_LABELS[lift]}</strong>
                  {estimates ? (
                    <span className="lift-fieldset__estimate">
                      TM {compactNumber(estimates[lift].trainingMax)} {draft.unit}
                    </span>
                  ) : null}
                </legend>
                <div className="input-grid">
                  <label className="field">
                    <span className="field__label">Weight</span>
                    <span className="field__control-wrap">
                      <input
                        aria-invalid={Boolean(liftErrors.weight)}
                        aria-describedby={liftErrors.weight ? `${lift}-weight-error` : undefined}
                        className="field__control field__control--numeric"
                        inputMode="decimal"
                        min="0"
                        onChange={(event) => updateLift(lift, { weight: event.target.value })}
                        placeholder={LIFT_PLACEHOLDERS[draft.unit][lift]}
                        step="any"
                        type="number"
                        value={bestSet.weight}
                      />
                      <span className="field__suffix">{draft.unit}</span>
                    </span>
                    {liftErrors.weight ? <span className="field__error" id={`${lift}-weight-error`}>{liftErrors.weight}</span> : null}
                  </label>

                  <label className="field">
                    <span className="field__label">Reps</span>
                    <input
                      aria-invalid={Boolean(liftErrors.reps)}
                      aria-describedby={liftErrors.reps ? `${lift}-reps-error` : undefined}
                      className="field__control field__control--numeric field__control--reps"
                      inputMode="numeric"
                      max="12"
                      min="1"
                      onChange={(event) => updateLift(lift, { reps: event.target.value })}
                      placeholder="5"
                      step="1"
                      type="number"
                      value={bestSet.reps}
                    />
                    {liftErrors.reps ? <span className="field__error" id={`${lift}-reps-error`}>{liftErrors.reps}</span> : null}
                  </label>

                  <label className="field field--wide">
                    <span className="field__label">Date (optional)</span>
                    <input
                      aria-invalid={Boolean(liftErrors.date)}
                      aria-describedby={liftErrors.date ? `${lift}-date-error` : undefined}
                      className="field__control"
                      max={bounds.max}
                      min={bounds.min}
                      onChange={(event) => updateLift(lift, { date: event.target.value })}
                      type="date"
                      value={bestSet.date}
                    />
                    {liftErrors.date ? <span className="field__error" id={`${lift}-date-error`}>{liftErrors.date}</span> : null}
                  </label>

                  <label className="check-line">
                    <input
                      checked={bestSet.competitionStyle}
                      onChange={(event) => updateLift(lift, { competitionStyle: event.target.checked })}
                      type="checkbox"
                    />
                    <span>Competition style</span>
                  </label>
                </div>
              </fieldset>
            )
          })}
        </div>

        {estimates ? (
          <div aria-label="Strength estimates" className="estimate-strip">
            {LIFTS.map((lift) => (
              <div className="estimate-strip__item" key={lift}>
                <span className="estimate-strip__label">{LIFT_LABELS[lift]} e1RM</span>
                <span className="estimate-strip__value">{compactNumber(estimates[lift].combined)} {draft.unit}</span>
              </div>
            ))}
            <div className="estimate-strip__item">
              <span className="estimate-strip__label">Training max basis</span>
              <span className="estimate-strip__value estimate-strip__value--accent">92%</span>
            </div>
          </div>
        ) : null}

        <div className="setup-options">
          <div className="option-row">
            <p className="option-row__label" id="unit-label">Unit</p>
            <div aria-labelledby="unit-label" className="segmented option-row__control" role="group">
              {(['lb', 'kg'] as const).map((unit) => (
                <button aria-pressed={draft.unit === unit} key={unit} onClick={() => changeUnit(unit)} type="button">
                  {unit}
                </button>
              ))}
            </div>
          </div>

          <div className="option-row">
            <p className="option-row__label" id="days-label">Training days</p>
            <div aria-labelledby="days-label" className="segmented option-row__control" role="group">
              {([3, 4] as TrainingDays[]).map((days) => (
                <button
                  aria-pressed={draft.trainingDays === days}
                  key={days}
                  onClick={() => onChange({ ...draft, trainingDays: days })}
                  type="button"
                >
                  {days}
                </button>
              ))}
            </div>
          </div>

          <label className="option-row">
            <span className="option-row__label">First training day</span>
            <select
              className="select-control option-row__control"
              onChange={(event) => onChange({ ...draft, preferredFirstDay: event.target.value as Weekday })}
              value={draft.preferredFirstDay}
            >
              {WEEKDAYS.map((day) => <option key={day} value={day}>{WEEKDAY_LABELS[day]}</option>)}
            </select>
          </label>

          <label className="option-row">
            <span className="option-row__label">Smallest total weight jump</span>
            <span className="field option-row__control">
              <span className="field__control-wrap">
                <input
                  aria-invalid={Boolean(errors.loadingIncrement)}
                  aria-describedby={errors.loadingIncrement ? 'loading-increment-error' : undefined}
                  className="compact-input"
                  inputMode="decimal"
                  min="0"
                  onChange={(event) => {
                    onChange({ ...draft, loadingIncrement: event.target.value })
                    setErrors((current) => ({ ...current, loadingIncrement: '' }))
                  }}
                  step="any"
                  type="number"
                  value={draft.loadingIncrement}
                />
                <span className="field__suffix">{draft.unit}</span>
              </span>
              {errors.loadingIncrement ? <span className="field__error" id="loading-increment-error">{errors.loadingIncrement}</span> : null}
            </span>
          </label>

          <label className="option-row">
            <span className="option-row__label">I run or play a lower-body sport</span>
            <span className="option-row__control">
              <input
                aria-label="Reduce backoff volume for another lower-body sport"
                checked={draft.lowerBodySport}
                className="toggle"
                onChange={(event) => onChange({ ...draft, lowerBodySport: event.target.checked })}
                type="checkbox"
              />
            </span>
          </label>

          <label className="option-row">
            <span className="option-row__label">Body weight (optional)</span>
            <span className="field option-row__control">
              <span className="field__control-wrap">
                <input
                  aria-invalid={Boolean(errors.bodyWeight)}
                  aria-describedby={errors.bodyWeight ? 'body-weight-error' : undefined}
                  className="compact-input"
                  inputMode="decimal"
                  min="0"
                  onChange={(event) => {
                    onChange({ ...draft, bodyWeight: event.target.value })
                    setErrors((current) => ({ ...current, bodyWeight: '' }))
                  }}
                  placeholder={draft.unit === 'lb' ? '185' : '84'}
                  step="any"
                  type="number"
                  value={draft.bodyWeight}
                />
                <span className="field__suffix">{draft.unit}</span>
              </span>
              {errors.bodyWeight ? <span className="field__error" id="body-weight-error">{errors.bodyWeight}</span> : null}
            </span>
          </label>
        </div>

        <button className="primary-button" type="submit">Generate my week</button>
        <p className="privacy-note"><Icon name="lock" size={17} /> Saved only on this device.</p>
      </form>
    </section>
  )
}
