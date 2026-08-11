import type { TrainingDayTemplate, TrainingDays } from "./types";

export const THREE_DAY_TEMPLATE = [
  {
    title: "Squat and bench",
    lifts: [
      { lift: "squat", topPercentage: 0.85, backoff: { sets: 3, reps: 3, percentage: 0.72 } },
      { lift: "bench", topPercentage: 0.82, backoff: { sets: 4, reps: 4, percentage: 0.7 } },
    ],
    accessories: [
      { name: "Row", sets: 3, reps: "8–12" },
      { name: "Hamstring curl", sets: 2, reps: "10–15" },
    ],
  },
  {
    title: "Bench and deadlift",
    lifts: [
      { lift: "bench", topPercentage: 0.85, backoff: { sets: 5, reps: 3, percentage: 0.72 } },
      { lift: "deadlift", topPercentage: 0.84, backoff: { sets: 3, reps: 3, percentage: 0.7 } },
    ],
    accessories: [
      { name: "Pulldown", sets: 3, reps: "8–12" },
      { name: "Triceps exercise", sets: 3, reps: "10–15" },
    ],
  },
  {
    title: "Realization day",
    lifts: [
      { lift: "squat", topPercentage: 0.88, backoff: { sets: 3, reps: 2, percentage: 0.77 } },
      { lift: "bench", topPercentage: 0.88, backoff: { sets: 3, reps: 2, percentage: 0.78 } },
      { lift: "deadlift", topPercentage: 0.87, backoff: { sets: 2, reps: 2, percentage: 0.75 } },
    ],
    accessories: [
      { name: "Chest-supported row", sets: 3, reps: "8–12" },
      { name: "Triceps exercise", sets: 2, reps: "10–15", optional: true },
    ],
  },
] as const satisfies readonly TrainingDayTemplate[];

export const FOUR_DAY_TEMPLATE = [
  {
    title: "Heavy squat and bench",
    lifts: [
      { lift: "squat", topPercentage: 0.85, backoff: { sets: 3, reps: 3, percentage: 0.72 } },
      { lift: "bench", topPercentage: 0.85, backoff: { sets: 4, reps: 4, percentage: 0.7 } },
    ],
    accessories: [
      { name: "Row", sets: 3, reps: "8–12" },
      { name: "Hamstring curl", sets: 3, reps: "10–15" },
    ],
  },
  {
    title: "Bench and deadlift",
    lifts: [
      { lift: "bench", topPercentage: 0.8, backoff: { sets: 4, reps: 5, percentage: 0.67 } },
      { lift: "deadlift", topPercentage: 0.82, backoff: { sets: 3, reps: 3, percentage: 0.7 } },
    ],
    accessories: [
      { name: "Pulldown", sets: 3, reps: "8–12" },
      { name: "Triceps exercise", sets: 3, reps: "10–15" },
    ],
  },
  {
    title: "Moderate squat and bench",
    lifts: [
      { lift: "squat", topPercentage: 0.8, backoff: { sets: 4, reps: 4, percentage: 0.68 } },
      { lift: "bench", topPercentage: 0.83, backoff: { sets: 5, reps: 3, percentage: 0.72 } },
    ],
    accessories: [
      { name: "Leg extension", sets: 2, reps: "10–15" },
      { name: "Chest-supported row", sets: 3, reps: "8–12" },
    ],
  },
  {
    title: "Realization day",
    lifts: [
      { lift: "squat", topPercentage: 0.88, backoff: { sets: 2, reps: 2, percentage: 0.78 } },
      { lift: "bench", topPercentage: 0.88, backoff: { sets: 3, reps: 2, percentage: 0.78 } },
      { lift: "deadlift", topPercentage: 0.87, backoff: { sets: 2, reps: 2, percentage: 0.75 } },
    ],
    accessories: [
      { name: "Pulldown", sets: 2, reps: "10–15", optional: true },
      { name: "Triceps exercise", sets: 2, reps: "10–15", optional: true },
    ],
  },
] as const satisfies readonly TrainingDayTemplate[];

export function getProgramTemplate(days: TrainingDays): readonly TrainingDayTemplate[] {
  return days === 3 ? THREE_DAY_TEMPLATE : FOUR_DAY_TEMPLATE;
}
