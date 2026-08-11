import {
  LIFTS,
  WEEKDAYS,
  type BestSet,
  type GeneratedAccessory,
  type GeneratedAccessorySet,
  type GeneratedBackoffSet,
  type GeneratedBackoffWork,
  type GeneratedMainLift,
  type GeneratedTopSingle,
  type GeneratedTrainingDay,
  type GeneratedWarmupSet,
  type Lift,
  type LiftRecord,
  type StrengthEstimate,
  type TrainingDays,
  type Unit,
  type WeeklyProgram,
} from '../domain/types'

const STORAGE_KEY = 'bulgarian-powerlifting-lite:v1'

export interface LiftDraft {
  weight: string
  reps: string
  date: string
  competitionStyle: boolean
}

export interface SetupDraft {
  bestSets: LiftRecord<LiftDraft>
  unit: Unit
  trainingDays: TrainingDays
  preferredFirstDay: (typeof WEEKDAYS)[number]
  loadingIncrement: string
  lowerBodySport: boolean
  bodyWeight: string
}

export interface LocalAppState {
  version: 1
  draft: SetupDraft
  program?: WeeklyProgram
  completion: Record<string, boolean>
  selectedDay: number
}

const emptyLift = (): LiftDraft => ({
  weight: '',
  reps: '',
  date: '',
  competitionStyle: false,
})

export const DEFAULT_DRAFT: SetupDraft = {
  bestSets: {
    squat: emptyLift(),
    bench: emptyLift(),
    deadlift: emptyLift(),
  },
  unit: 'lb',
  trainingDays: 4,
  preferredFirstDay: 'monday',
  loadingIncrement: '5',
  lowerBodySport: false,
  bodyWeight: '',
}

export const DEFAULT_LOCAL_STATE: LocalAppState = {
  version: 1,
  draft: DEFAULT_DRAFT,
  completion: {},
  selectedDay: 0,
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function readBoolean(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback
}

function sanitizeLiftDraft(value: unknown): LiftDraft {
  const record = isRecord(value) ? value : {}
  return {
    weight: readString(record.weight),
    reps: readString(record.reps),
    date: readString(record.date),
    competitionStyle: readBoolean(record.competitionStyle),
  }
}

function sanitizeDraft(value: unknown): SetupDraft {
  const record = isRecord(value) ? value : {}
  const bestSets = isRecord(record.bestSets) ? record.bestSets : {}
  const unit = record.unit === 'kg' ? 'kg' : 'lb'
  const trainingDays: TrainingDays = record.trainingDays === 3 ? 3 : 4
  const preferredFirstDay = WEEKDAYS.includes(record.preferredFirstDay as (typeof WEEKDAYS)[number])
    ? (record.preferredFirstDay as (typeof WEEKDAYS)[number])
    : 'monday'

  return {
    bestSets: {
      squat: sanitizeLiftDraft(bestSets.squat),
      bench: sanitizeLiftDraft(bestSets.bench),
      deadlift: sanitizeLiftDraft(bestSets.deadlift),
    },
    unit,
    trainingDays,
    preferredFirstDay,
    loadingIncrement: readString(record.loadingIncrement, unit === 'lb' ? '5' : '2.5'),
    lowerBodySport: readBoolean(record.lowerBodySport),
    bodyWeight: readString(record.bodyWeight),
  }
}

function sanitizeCompletion(value: unknown): Record<string, boolean> {
  if (!isRecord(value)) return {}

  return Object.fromEntries(
    Object.entries(value).filter((entry): entry is [string, boolean] => typeof entry[1] === 'boolean'),
  )
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value)
}

function isPositiveNumber(value: unknown): value is number {
  return isFiniteNumber(value) && value > 0
}

function isPositiveInteger(value: unknown): value is number {
  return Number.isInteger(value) && isPositiveNumber(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function isLift(value: unknown): value is Lift {
  return LIFTS.includes(value as Lift)
}

function isWeekday(value: unknown): value is (typeof WEEKDAYS)[number] {
  return WEEKDAYS.includes(value as (typeof WEEKDAYS)[number])
}

function isBestSet(value: unknown): value is BestSet {
  if (!isRecord(value)) return false
  return (
    isPositiveNumber(value.weight) &&
    Number.isInteger(value.reps) &&
    (value.reps as number) >= 1 &&
    (value.reps as number) <= 12 &&
    (value.date === undefined || typeof value.date === 'string') &&
    (value.competitionStyle === undefined || typeof value.competitionStyle === 'boolean')
  )
}

function isStrengthEstimate(value: unknown): value is StrengthEstimate {
  if (!isRecord(value)) return false
  return (
    isPositiveNumber(value.epley) &&
    isPositiveNumber(value.brzycki) &&
    isPositiveNumber(value.combined) &&
    isPositiveNumber(value.trainingMax)
  )
}

function isLiftRecord<T>(
  value: unknown,
  predicate: (entry: unknown) => entry is T,
): value is LiftRecord<T> {
  return isRecord(value) && LIFTS.every((lift) => predicate(value[lift]))
}

function isWarmupSet(value: unknown): value is GeneratedWarmupSet {
  if (!isRecord(value)) return false
  return (
    isNonEmptyString(value.id) &&
    value.kind === 'warmup' &&
    isPositiveInteger(value.setNumber) &&
    ['starter', '40%', '55%', '70%', '80%'].includes(value.stage as string) &&
    isPositiveNumber(value.weight) &&
    isPositiveInteger(value.reps) &&
    value.isTopSingle === false
  )
}

function isTopSingle(value: unknown): value is GeneratedTopSingle {
  if (!isRecord(value)) return false
  return (
    isNonEmptyString(value.id) &&
    value.kind === 'top' &&
    value.setNumber === 1 &&
    isPositiveNumber(value.weight) &&
    value.reps === 1 &&
    isFiniteNumber(value.percentage) &&
    value.percentage > 0 &&
    value.percentage <= 1
  )
}

function isBackoffSet(value: unknown): value is GeneratedBackoffSet {
  if (!isRecord(value)) return false
  return (
    isNonEmptyString(value.id) &&
    value.kind === 'backoff' &&
    isPositiveInteger(value.setNumber) &&
    isPositiveNumber(value.weight) &&
    isPositiveInteger(value.reps)
  )
}

function isBackoffWork(value: unknown): value is GeneratedBackoffWork {
  if (!isRecord(value)) return false
  return (
    isFiniteNumber(value.percentage) &&
    value.percentage > 0 &&
    value.percentage <= 1 &&
    isPositiveNumber(value.weight) &&
    isPositiveInteger(value.reps) &&
    Array.isArray(value.sets) &&
    value.sets.length > 0 &&
    value.sets.every(isBackoffSet)
  )
}

function isMainLift(value: unknown): value is GeneratedMainLift {
  if (!isRecord(value)) return false
  return (
    isLift(value.lift) &&
    isNonEmptyString(value.name) &&
    Array.isArray(value.warmups) &&
    value.warmups.length > 0 &&
    value.warmups.every(isWarmupSet) &&
    isTopSingle(value.topSingle) &&
    isBackoffWork(value.backoff)
  )
}

function isAccessorySet(value: unknown): value is GeneratedAccessorySet {
  if (!isRecord(value)) return false
  return (
    isNonEmptyString(value.id) &&
    value.kind === 'accessory' &&
    isPositiveInteger(value.setNumber) &&
    isNonEmptyString(value.reps)
  )
}

function isAccessory(value: unknown): value is GeneratedAccessory {
  if (!isRecord(value)) return false
  return (
    isNonEmptyString(value.name) &&
    typeof value.optional === 'boolean' &&
    Array.isArray(value.sets) &&
    value.sets.length > 0 &&
    value.sets.every(isAccessorySet)
  )
}

function isTrainingDay(value: unknown): value is GeneratedTrainingDay {
  if (!isRecord(value)) return false
  return (
    isNonEmptyString(value.id) &&
    isPositiveInteger(value.dayNumber) &&
    isWeekday(value.weekday) &&
    isNonEmptyString(value.title) &&
    Array.isArray(value.lifts) &&
    value.lifts.length > 0 &&
    value.lifts.every(isMainLift) &&
    Array.isArray(value.accessories) &&
    value.accessories.every(isAccessory) &&
    isNonEmptyString(value.coachingNote)
  )
}

function looksLikeProgram(value: unknown): value is WeeklyProgram {
  if (!isRecord(value)) return false
  return (
    value.version === 1 &&
    (value.unit === 'lb' || value.unit === 'kg') &&
    (value.trainingDays === 3 || value.trainingDays === 4) &&
    isWeekday(value.preferredFirstDay) &&
    isPositiveNumber(value.loadingIncrement) &&
    typeof value.lowerBodySport === 'boolean' &&
    (value.bodyWeight === undefined || isPositiveNumber(value.bodyWeight)) &&
    isLiftRecord(value.bestSets, isBestSet) &&
    isLiftRecord(value.estimates, isStrengthEstimate) &&
    Array.isArray(value.days) &&
    value.days.length === value.trainingDays &&
    value.days.every(isTrainingDay) &&
    Array.isArray(value.guidance) &&
    value.guidance.length > 0 &&
    value.guidance.every(isNonEmptyString) &&
    (value.sportNote === undefined || typeof value.sportNote === 'string')
  )
}

export function loadLocalState(): LocalAppState {
  if (typeof window === 'undefined') return DEFAULT_LOCAL_STATE

  try {
    const raw = window.localStorage.getItem(STORAGE_KEY)
    if (!raw) return DEFAULT_LOCAL_STATE
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed) || parsed.version !== 1) return DEFAULT_LOCAL_STATE

    const program = looksLikeProgram(parsed.program) ? parsed.program : undefined
    const maxDay = Math.max(0, (program?.days.length ?? 1) - 1)
    const selectedDay =
      typeof parsed.selectedDay === 'number' && Number.isInteger(parsed.selectedDay)
        ? Math.min(maxDay, Math.max(0, parsed.selectedDay))
        : 0

    return {
      version: 1,
      draft: sanitizeDraft(parsed.draft),
      ...(program ? { program } : {}),
      completion: sanitizeCompletion(parsed.completion),
      selectedDay,
    }
  } catch {
    return DEFAULT_LOCAL_STATE
  }
}

export function saveLocalState(state: LocalAppState): void {
  if (typeof window === 'undefined') return

  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state))
  } catch {
    // Storage can be unavailable in private browsing or under a strict quota.
  }
}

export function eraseLocalState(): void {
  if (typeof window === 'undefined') return

  try {
    window.localStorage.removeItem(STORAGE_KEY)
  } catch {
    // The in-memory reset still succeeds even if browser storage is unavailable.
  }
}

export function cloneDefaultDraft(): SetupDraft {
  return {
    ...DEFAULT_DRAFT,
    bestSets: Object.fromEntries(
      LIFTS.map((lift) => [lift, { ...DEFAULT_DRAFT.bestSets[lift] }]),
    ) as LiftRecord<LiftDraft>,
  }
}
