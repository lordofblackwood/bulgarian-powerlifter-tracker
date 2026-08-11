import { roundToIncrement } from "./strength";
import type { Lift, Unit, WarmupRampSet } from "./types";

interface WarmupOptions {
  lift: Lift;
  topWeight: number;
  unit: Unit;
  loadingIncrement: number;
}

const WARMUP_STAGES = [
  { stage: "40%", percentage: 0.4, reps: 5 },
  { stage: "55%", percentage: 0.55, reps: 3 },
  { stage: "70%", percentage: 0.7, reps: 2 },
  { stage: "80%", percentage: 0.8, reps: 1 },
] as const;

function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function appendIncreasing(
  ramp: WarmupRampSet[],
  candidate: WarmupRampSet,
  topWeight: number,
): void {
  if (candidate.weight <= 0 || candidate.weight > topWeight) return;

  const previous = ramp.at(-1);
  if (previous === undefined) {
    ramp.push(candidate);
    return;
  }

  if (candidate.weight === previous.weight) {
    // The later stage is closer to the top single and uses no more warm-up volume.
    ramp[ramp.length - 1] = candidate;
  } else if (candidate.weight > previous.weight) {
    ramp.push(candidate);
  }
}

function deadliftStarter(topWeight: number, unit: Unit, loadingIncrement: number): number {
  const [minimum, maximum] = unit === "lb" ? [95, 135] : [40, 60];
  const desired = clamp(topWeight * 0.2, minimum, maximum);
  const fortyPercent = roundToIncrement(topWeight * 0.4, loadingIncrement);
  return Math.min(roundToIncrement(desired, loadingIncrement), fortyPercent);
}

/**
 * Builds an ascending ramp whose percentages are based on today's rounded top
 * single. The final item is marked as the technical top single.
 */
export function generateWarmupRamp(options: WarmupOptions): WarmupRampSet[] {
  const { lift, unit, loadingIncrement } = options;
  if (!Number.isFinite(options.topWeight) || options.topWeight <= 0) {
    throw new RangeError("Top weight must be a positive finite number.");
  }

  const topWeight = Math.max(
    loadingIncrement,
    roundToIncrement(options.topWeight, loadingIncrement),
  );
  const ramp: WarmupRampSet[] = [];

  const starterWeight =
    lift === "deadlift"
      ? deadliftStarter(topWeight, unit, loadingIncrement)
      : unit === "lb"
        ? 45
        : 20;

  if (starterWeight < topWeight) {
    appendIncreasing(
      ramp,
      {
        stage: "starter",
        weight: starterWeight,
        reps: lift === "deadlift" ? 5 : 10,
        isTopSingle: false,
      },
      topWeight,
    );
  }

  for (const stage of WARMUP_STAGES) {
    appendIncreasing(
      ramp,
      {
        stage: stage.stage,
        weight: roundToIncrement(topWeight * stage.percentage, loadingIncrement),
        reps: stage.reps,
        isTopSingle: false,
      },
      topWeight,
    );
  }

  appendIncreasing(
    ramp,
    { stage: "top", weight: topWeight, reps: 1, isTopSingle: true },
    topWeight,
  );

  return ramp;
}

export function generateWarmupSets(options: WarmupOptions): WarmupRampSet[] {
  return generateWarmupRamp(options).filter((set) => !set.isTopSingle);
}
