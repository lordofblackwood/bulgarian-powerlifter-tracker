import type { BestSet, LiftRecord, StrengthEstimate } from "./types";

function requirePositiveFinite(value: number, field: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${field} must be a positive finite number.`);
  }
}

function requireValidReps(reps: number): void {
  if (!Number.isInteger(reps) || reps < 1 || reps > 12) {
    throw new RangeError("Repetitions must be a whole number from 1 to 12.");
  }
}

export function validateBestSet(bestSet: BestSet): void {
  requirePositiveFinite(bestSet.weight, "Weight");
  requireValidReps(bestSet.reps);
}

export function calculateEpley(weight: number, reps: number): number {
  requirePositiveFinite(weight, "Weight");
  requireValidReps(reps);
  return reps === 1 ? weight : weight * (1 + reps / 30);
}

export function calculateBrzycki(weight: number, reps: number): number {
  requirePositiveFinite(weight, "Weight");
  requireValidReps(reps);
  return reps === 1 ? weight : (weight * 36) / (37 - reps);
}

export function calculateTrainingMax(estimatedOneRepMax: number): number {
  requirePositiveFinite(estimatedOneRepMax, "Estimated one-repetition maximum");
  return estimatedOneRepMax * 0.92;
}

export function calculateStrengthEstimate(bestSet: BestSet): StrengthEstimate {
  validateBestSet(bestSet);

  const epley = calculateEpley(bestSet.weight, bestSet.reps);
  const brzycki = calculateBrzycki(bestSet.weight, bestSet.reps);
  const combined = (epley + brzycki) / 2;

  return {
    epley,
    brzycki,
    combined,
    trainingMax: calculateTrainingMax(combined),
  };
}

export function calculateStrengthEstimates(
  bestSets: LiftRecord<BestSet>,
): LiftRecord<StrengthEstimate> {
  return {
    squat: calculateStrengthEstimate(bestSets.squat),
    bench: calculateStrengthEstimate(bestSets.bench),
    deadlift: calculateStrengthEstimate(bestSets.deadlift),
  };
}

function decimalPlaces(value: number): number {
  const [coefficient, exponentText] = value.toString().toLowerCase().split("e");
  const exponent = exponentText === undefined ? 0 : Number(exponentText);
  const fractionLength = coefficient.split(".")[1]?.length ?? 0;
  return Math.max(0, fractionLength - exponent);
}

/** Rounds to the nearest total bar-weight jump. Positive half-steps round up. */
export function roundToIncrement(value: number, increment: number): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError("Load must be a non-negative finite number.");
  }
  requirePositiveFinite(increment, "Loading increment");

  const roundedSteps = Math.round(value / increment + Number.EPSILON);
  const precision = Math.min(decimalPlaces(increment), 10);
  const rounded = Number((roundedSteps * increment).toFixed(precision));
  return Object.is(rounded, -0) ? 0 : rounded;
}
