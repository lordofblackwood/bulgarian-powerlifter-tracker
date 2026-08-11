import { calculateStrengthEstimates, roundToIncrement } from "./strength";
import { getProgramTemplate } from "./templates";
import {
  WEEKDAYS,
  type AccessoryTemplate,
  type BestSet,
  type GenerateProgramInput,
  type GeneratedAccessory,
  type GeneratedMainLift,
  type GeneratedTrainingDay,
  type GeneratedWarmupSet,
  type Lift,
  type LiftRecord,
  type LiftTemplate,
  type TrainingDays,
  type Weekday,
  type WeeklyProgram,
  type WarmupStage,
} from "./types";
import { generateWarmupSets } from "./warmups";

export const COACHING_NOTE =
  "Stop before the prescribed top single if your technique changes substantially, you experience sharp pain, or a warm-up becomes an unexpected grinder.";

export const TRAINING_GUIDANCE = [
  "Do not miss repetitions intentionally.",
  "Do not turn the technical top single into a true maximum.",
  "Do not increase the prescribed weight during the first week.",
  "Stop if you experience sharp or escalating pain.",
  "Reduce the weight by approximately 5–10% when warm-ups are unexpectedly slow or technically poor.",
  "Begin with one generated week before increasing frequency or intensity.",
] as const;

export const SPORT_NOTE =
  "Place the heaviest lower-body day so it does not immediately precede your hardest running, basketball, or other lower-body sport day.";

const DAY_OFFSETS: Record<TrainingDays, readonly number[]> = {
  3: [0, 2, 4],
  4: [0, 1, 3, 5],
};

const LIFT_NAMES: Record<Lift, string> = {
  squat: "Squat",
  bench: "Bench press",
  deadlift: "Deadlift",
};

const STAGE_IDS: Record<WarmupStage, string> = {
  starter: "starter",
  "40%": "40pct",
  "55%": "55pct",
  "70%": "70pct",
  "80%": "80pct",
  top: "top",
};

function validateProgramInput(input: GenerateProgramInput): void {
  if (input.unit !== "lb" && input.unit !== "kg") {
    throw new RangeError("Unit must be pounds or kilograms.");
  }
  if (input.trainingDays !== 3 && input.trainingDays !== 4) {
    throw new RangeError("Training days must be 3 or 4.");
  }
  if (!WEEKDAYS.includes(input.preferredFirstDay)) {
    throw new RangeError("Preferred first training day is invalid.");
  }
  if (!Number.isFinite(input.loadingIncrement) || input.loadingIncrement <= 0) {
    throw new RangeError("Loading increment must be a positive finite number.");
  }
  if (
    input.bodyWeight !== undefined &&
    (!Number.isFinite(input.bodyWeight) || input.bodyWeight <= 0)
  ) {
    throw new RangeError("Body weight must be a positive finite number when provided.");
  }
}

function cloneBestSets(bestSets: LiftRecord<BestSet>): LiftRecord<BestSet> {
  return {
    squat: { ...bestSets.squat },
    bench: { ...bestSets.bench },
    deadlift: { ...bestSets.deadlift },
  };
}

export function scheduleWeekdays(
  firstDay: Weekday,
  trainingDays: TrainingDays,
): Weekday[] {
  const firstIndex = WEEKDAYS.indexOf(firstDay);
  if (firstIndex < 0) throw new RangeError("Preferred first training day is invalid.");

  return DAY_OFFSETS[trainingDays].map(
    (offset) => WEEKDAYS[(firstIndex + offset) % WEEKDAYS.length],
  );
}

function roundedPrescription(load: number, increment: number): number {
  return Math.max(increment, roundToIncrement(load, increment));
}

function adjustedBackoffSets(
  template: LiftTemplate,
  dayIndex: number,
  finalDayIndex: number,
  lowerBodySport: boolean,
): number {
  if (!lowerBodySport) return template.backoff.sets;

  const shouldReduce =
    template.lift === "squat" ||
    (template.lift === "deadlift" && dayIndex === finalDayIndex);

  return shouldReduce ? Math.max(1, template.backoff.sets - 1) : template.backoff.sets;
}

function createMainLift(
  template: LiftTemplate,
  dayNumber: number,
  dayIndex: number,
  finalDayIndex: number,
  trainingMax: number,
  input: GenerateProgramInput,
): GeneratedMainLift {
  const prefix = `d${dayNumber}:${template.lift}`;
  const topWeight = roundedPrescription(
    trainingMax * template.topPercentage,
    input.loadingIncrement,
  );
  const backoffWeight = roundedPrescription(
    trainingMax * template.backoff.percentage,
    input.loadingIncrement,
  );

  const warmups: GeneratedWarmupSet[] = generateWarmupSets({
    lift: template.lift,
    topWeight,
    unit: input.unit,
    loadingIncrement: input.loadingIncrement,
  }).map((set, index) => ({
    ...set,
    id: `${prefix}:warmup:${STAGE_IDS[set.stage]}`,
    kind: "warmup",
    setNumber: index + 1,
    isTopSingle: false,
  }));

  const backoffSetCount = adjustedBackoffSets(
    template,
    dayIndex,
    finalDayIndex,
    input.lowerBodySport,
  );

  return {
    lift: template.lift,
    name: LIFT_NAMES[template.lift],
    warmups,
    topSingle: {
      id: `${prefix}:top`,
      kind: "top",
      setNumber: 1,
      weight: topWeight,
      reps: 1,
      percentage: template.topPercentage,
    },
    backoff: {
      percentage: template.backoff.percentage,
      weight: backoffWeight,
      reps: template.backoff.reps,
      sets: Array.from({ length: backoffSetCount }, (_, index) => ({
        id: `${prefix}:backoff:${index + 1}`,
        kind: "backoff" as const,
        setNumber: index + 1,
        weight: backoffWeight,
        reps: template.backoff.reps,
      })),
    },
  };
}

function createAccessory(
  template: AccessoryTemplate,
  dayNumber: number,
  accessoryIndex: number,
): GeneratedAccessory {
  const slug = template.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return {
    name: template.name,
    optional: template.optional ?? false,
    sets: Array.from({ length: template.sets }, (_, index) => ({
      id: `d${dayNumber}:accessory:${accessoryIndex + 1}:${slug}:${index + 1}`,
      kind: "accessory" as const,
      setNumber: index + 1,
      reps: template.reps,
    })),
  };
}

export function generateProgram(input: GenerateProgramInput): WeeklyProgram {
  validateProgramInput(input);

  const bestSets = cloneBestSets(input.bestSets);
  const estimates = calculateStrengthEstimates(bestSets);
  const template = getProgramTemplate(input.trainingDays);
  const weekdays = scheduleWeekdays(input.preferredFirstDay, input.trainingDays);
  const finalDayIndex = template.length - 1;

  const days: GeneratedTrainingDay[] = template.map((dayTemplate, dayIndex) => {
    const dayNumber = dayIndex + 1;
    return {
      id: `day-${dayNumber}`,
      dayNumber,
      weekday: weekdays[dayIndex],
      title: dayTemplate.title,
      lifts: dayTemplate.lifts.map((liftTemplate) =>
        createMainLift(
          liftTemplate,
          dayNumber,
          dayIndex,
          finalDayIndex,
          estimates[liftTemplate.lift].trainingMax,
          input,
        ),
      ),
      accessories: dayTemplate.accessories.map((accessory, accessoryIndex) =>
        createAccessory(accessory, dayNumber, accessoryIndex),
      ),
      coachingNote: COACHING_NOTE,
    };
  });

  return {
    version: 1,
    unit: input.unit,
    trainingDays: input.trainingDays,
    preferredFirstDay: input.preferredFirstDay,
    loadingIncrement: input.loadingIncrement,
    lowerBodySport: input.lowerBodySport,
    ...(input.bodyWeight === undefined ? {} : { bodyWeight: input.bodyWeight }),
    bestSets,
    estimates,
    days,
    guidance: TRAINING_GUIDANCE,
    ...(input.lowerBodySport ? { sportNote: SPORT_NOTE } : {}),
  };
}

export function getAllProgramSetIds(program: WeeklyProgram): string[] {
  return program.days.flatMap((day) => [
    ...day.lifts.flatMap((lift) => [
      ...lift.warmups.map((set) => set.id),
      lift.topSingle.id,
      ...lift.backoff.sets.map((set) => set.id),
    ]),
    ...day.accessories.flatMap((accessory) => accessory.sets.map((set) => set.id)),
  ]);
}
