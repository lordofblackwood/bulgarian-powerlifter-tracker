import type { DueStatus, LocalDate } from './types'

const LOCAL_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

export function isLocalDate(value: unknown): value is LocalDate {
  if (typeof value !== 'string') return false
  const match = LOCAL_DATE_PATTERN.exec(value)
  if (!match) return false

  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const candidate = new Date(year, month - 1, day, 12)

  return (
    candidate.getFullYear() === year &&
    candidate.getMonth() === month - 1 &&
    candidate.getDate() === day
  )
}

export function assertLocalDate(value: unknown, field = 'Date'): asserts value is LocalDate {
  if (!isLocalDate(value)) {
    throw new RangeError(`${field} must be a valid local calendar date in YYYY-MM-DD format.`)
  }
}

export function formatLocalDate(date: Date): LocalDate {
  if (Number.isNaN(date.getTime())) throw new RangeError('Date must be valid.')
  const year = String(date.getFullYear()).padStart(4, '0')
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function todayLocalDate(now = new Date()): LocalDate {
  return formatLocalDate(now)
}

function parts(value: LocalDate): [number, number, number] {
  assertLocalDate(value)
  return [Number(value.slice(0, 4)), Number(value.slice(5, 7)), Number(value.slice(8, 10))]
}

export function addLocalCalendarDays(value: LocalDate, days: number): LocalDate {
  if (!Number.isInteger(days)) throw new RangeError('Calendar-day offset must be an integer.')
  const [year, month, day] = parts(value)
  return formatLocalDate(new Date(year, month - 1, day + days, 12))
}

export function compareLocalDates(left: LocalDate, right: LocalDate): -1 | 0 | 1 {
  assertLocalDate(left, 'Left date')
  assertLocalDate(right, 'Right date')
  if (left === right) return 0
  return left < right ? -1 : 1
}

export function calendarDayDifference(from: LocalDate, to: LocalDate): number {
  const [fromYear, fromMonth, fromDay] = parts(from)
  const [toYear, toMonth, toDay] = parts(to)
  const fromUtc = Date.UTC(fromYear, fromMonth - 1, fromDay)
  const toUtc = Date.UTC(toYear, toMonth - 1, toDay)
  return Math.round((toUtc - fromUtc) / 86_400_000)
}

export function getDueStatus(nextDueDate: LocalDate, today: LocalDate): DueStatus {
  const comparison = compareLocalDates(nextDueDate, today)
  if (comparison < 0) return 'overdue'
  if (comparison === 0) return 'due'
  return 'notDue'
}
