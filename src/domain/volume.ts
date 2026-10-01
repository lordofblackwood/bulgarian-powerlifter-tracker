import type { BackoffPrescription, LiftId, LiftState, WorkoutPrescription } from './types'

export const MINIMUM_WEIGHT = 45
export const SUCCESS_INCREMENT = 10
export const FAILURE_REDUCTION = 50

export function assertValidWeight(value: unknown, field = 'Weight'): asserts value is number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < MINIMUM_WEIGHT) {
    throw new RangeError(`${field} must be a finite number of at least ${MINIMUM_WEIGHT} lb.`)
  }
}

export function assertValidVolumeLevel(
  value: unknown,
  field = 'Volume level',
): asserts value is number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new RangeError(`${field} must be a non-negative integer.`)
  }
}

/** The original ladder is retained to validate workouts recorded before the update. */
export function getLegacyBackoffPrescription(
  topWeight: number,
  volumeLevel: number,
): BackoffPrescription {
  assertValidWeight(topWeight, 'Top weight')
  assertValidVolumeLevel(volumeLevel)

  if (volumeLevel === 0) {
    return { weight: null, sets: 0, reps: 0, totalReps: 0 }
  }

  const sets = ((volumeLevel - 1) % 3) + 1
  const reps = Math.floor((volumeLevel - 1) / 3) + 1
  return {
    weight: Math.max(MINIMUM_WEIGHT, topWeight - FAILURE_REDUCTION),
    sets,
    reps,
    totalReps: sets * reps,
  }
}

export function getBackoffPrescription(
  topWeight: number,
  volumeLevel: number,
  liftId: LiftId,
): BackoffPrescription {
  assertValidWeight(topWeight, 'Top weight')
  assertValidVolumeLevel(volumeLevel)

  if (liftId === 'deadlift') return getLegacyBackoffPrescription(topWeight, volumeLevel)

  const sets = (volumeLevel % 3) + 1
  const reps = Math.floor(volumeLevel / 3) + (liftId === 'backSquat' ? 2 : 3)
  return {
    // Use the top single assigned for this workout, rounded down to loadable plates.
    weight: Math.max(MINIMUM_WEIGHT, Math.floor((topWeight * 0.85) / 5) * 5),
    sets,
    reps,
    totalReps: sets * reps,
  }
}

export function getLiftPrescription(lift: LiftState): WorkoutPrescription {
  return {
    topWeight: lift.currentTopWeight,
    topSets: 1,
    topReps: 1,
    volumeLevel: lift.currentVolumeLevel,
    backoff: getBackoffPrescription(lift.currentTopWeight, lift.currentVolumeLevel, lift.id),
  }
}
