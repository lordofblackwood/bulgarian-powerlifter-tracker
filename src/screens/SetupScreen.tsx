import { useRef, useState, type FormEvent } from 'react'
import { Icon } from '../components/Icon'
import {
  DEFAULT_STARTING_WEIGHTS,
  LIFT_DISPLAY_NAMES,
  isLocalDate,
  todayLocalDate,
  type LiftId,
  type LocalDate,
} from '../domain'

export type StartingWeights = Record<LiftId, number>

export interface SetupSubmission {
  startDate: LocalDate
  startingWeights: StartingWeights
}

export interface SetupScreenProps {
  initialStartDate?: LocalDate
  initialWeights?: Partial<StartingWeights>
  isSubmitting?: boolean
  onSubmit: (submission: SetupSubmission) => void
}

type WeightDrafts = Record<LiftId, string>
type SetupErrors = Partial<Record<LiftId | 'startDate', string>>

const LIFT_FIELDS: ReadonlyArray<{ id: LiftId; label: string }> = [
  { id: 'backSquat', label: LIFT_DISPLAY_NAMES.backSquat },
  { id: 'benchPress', label: LIFT_DISPLAY_NAMES.benchPress },
  { id: 'deadlift', label: LIFT_DISPLAY_NAMES.deadlift },
]

function initialWeightDrafts(initialWeights?: Partial<StartingWeights>): WeightDrafts {
  return {
    backSquat: String(initialWeights?.backSquat ?? DEFAULT_STARTING_WEIGHTS.backSquat),
    benchPress: String(initialWeights?.benchPress ?? DEFAULT_STARTING_WEIGHTS.benchPress),
    deadlift: String(initialWeights?.deadlift ?? DEFAULT_STARTING_WEIGHTS.deadlift),
  }
}

function validateWeight(value: string, liftLabel: string): string | undefined {
  const weight = Number(value)
  if (value.trim() === '' || !Number.isFinite(weight)) {
    return `Enter a valid starting weight for ${liftLabel}.`
  }
  if (weight < 45) return 'Starting weight must be at least 45 lb.'
  return undefined
}

export function SetupScreen({
  initialStartDate,
  initialWeights,
  isSubmitting = false,
  onSubmit,
}: SetupScreenProps) {
  const [weights, setWeights] = useState<WeightDrafts>(() => initialWeightDrafts(initialWeights))
  const [startDate, setStartDate] = useState<string>(() => initialStartDate ?? todayLocalDate())
  const [errors, setErrors] = useState<SetupErrors>({})
  const formRef = useRef<HTMLFormElement>(null)

  const updateWeight = (liftId: LiftId, value: string) => {
    setWeights((current) => ({ ...current, [liftId]: value }))
    setErrors((current) => ({ ...current, [liftId]: undefined }))
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()

    const nextErrors: SetupErrors = {}
    for (const lift of LIFT_FIELDS) {
      nextErrors[lift.id] = validateWeight(weights[lift.id], lift.label)
    }
    if (!isLocalDate(startDate)) {
      nextErrors.startDate = 'Choose a valid program start date.'
    }

    setErrors(nextErrors)
    if (Object.values(nextErrors).some(Boolean)) {
      requestAnimationFrame(() => {
        formRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus()
      })
      return
    }

    onSubmit({
      startDate: startDate as LocalDate,
      startingWeights: {
        backSquat: Number(weights.backSquat),
        benchPress: Number(weights.benchPress),
        deadlift: Number(weights.deadlift),
      },
    })
  }

  return (
    <section aria-labelledby="setup-heading" className="setup-screen">
      <header className="screen-header">
        <div>
          <h1 className="screen-heading" id="setup-heading">Set your starting weights</h1>
          <p className="screen-subheading">
            The app will prescribe every workout and adjust automatically from your results.
          </p>
        </div>
      </header>

      <form className="setup-form" noValidate onSubmit={handleSubmit} ref={formRef}>
        <div className="setup-lifts">
          {LIFT_FIELDS.map((lift) => {
            const error = errors[lift.id]
            const hintId = `${lift.id}-weight-hint`
            const errorId = `${lift.id}-weight-error`

            return (
              <label className="field setup-lift-field" key={lift.id}>
                <span className="field__label">{lift.label}</span>
                <span className="field__control-wrap">
                  <input
                    aria-describedby={`${hintId}${error ? ` ${errorId}` : ''}`}
                    aria-invalid={Boolean(error)}
                    className="field__control field__control--weight"
                    disabled={isSubmitting}
                    id={`${lift.id}-weight`}
                    inputMode="decimal"
                    min="45"
                    onChange={(event) => updateWeight(lift.id, event.target.value)}
                    required
                    step="5"
                    type="number"
                    value={weights[lift.id]}
                  />
                  <span aria-hidden="true" className="field__suffix">lb</span>
                </span>
                <span className="field__hint" id={hintId}>
                  5-lb increments are easiest to load; other valid weights are accepted.
                </span>
                {error ? <span className="field__error" id={errorId}>{error}</span> : null}
              </label>
            )
          })}
        </div>

        <label className="field setup-date-field">
          <span className="field__label">Program start date</span>
          <span className="field__control-wrap">
            <Icon name="calendar" size={20} />
            <input
              aria-describedby={errors.startDate ? 'start-date-hint start-date-error' : 'start-date-hint'}
              aria-invalid={Boolean(errors.startDate)}
              className="field__control"
              disabled={isSubmitting}
              id="program-start-date"
              onChange={(event) => {
                setStartDate(event.target.value)
                setErrors((current) => ({ ...current, startDate: undefined }))
              }}
              required
              type="date"
              value={startDate}
            />
          </span>
          <span className="field__hint" id="start-date-hint">
            All three lifts will be due on this date.
          </span>
          {errors.startDate ? <span className="field__error" id="start-date-error">{errors.startDate}</span> : null}
        </label>

        <button className="primary-button setup-submit" disabled={isSubmitting} type="submit">
          <Icon name="barbell" size={22} />
          {isSubmitting ? 'Starting…' : 'Start program'}
        </button>
        <p className="privacy-note"><Icon name="lock" size={17} /> Your data stays on this device.</p>
      </form>
    </section>
  )
}
