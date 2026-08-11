export const LIFTS = ["squat", "bench", "deadlift"] as const;

export type Lift = (typeof LIFTS)[number];
export type Unit = "lb" | "kg";
export type TrainingDays = 3 | 4;

export const WEEKDAYS = [
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
  "sunday",
] as const;

export type Weekday = (typeof WEEKDAYS)[number];
export type LiftRecord<T> = { [K in Lift]: T };

export interface BestSet {
  weight: number;
  reps: number;
  date?: string;
  competitionStyle?: boolean;
}

export interface StrengthEstimate {
  epley: number;
  brzycki: number;
  combined: number;
  trainingMax: number;
}

export interface GenerateProgramInput {
  bestSets: LiftRecord<BestSet>;
  unit: Unit;
  trainingDays: TrainingDays;
  preferredFirstDay: Weekday;
  loadingIncrement: number;
  lowerBodySport: boolean;
  bodyWeight?: number;
}

export interface BackoffTemplate {
  readonly sets: number;
  readonly reps: number;
  readonly percentage: number;
}

export interface LiftTemplate {
  readonly lift: Lift;
  readonly topPercentage: number;
  readonly backoff: BackoffTemplate;
}

export interface AccessoryTemplate {
  readonly name: string;
  readonly sets: number;
  readonly reps: string;
  readonly optional?: boolean;
}

export interface TrainingDayTemplate {
  readonly title: string;
  readonly lifts: readonly LiftTemplate[];
  readonly accessories: readonly AccessoryTemplate[];
}

export type WarmupStage = "starter" | "40%" | "55%" | "70%" | "80%" | "top";

export interface WarmupRampSet {
  stage: WarmupStage;
  weight: number;
  reps: number;
  isTopSingle: boolean;
}

export interface GeneratedWarmupSet extends WarmupRampSet {
  id: string;
  kind: "warmup";
  setNumber: number;
  isTopSingle: false;
}

export interface GeneratedTopSingle {
  id: string;
  kind: "top";
  setNumber: 1;
  weight: number;
  reps: 1;
  percentage: number;
}

export interface GeneratedBackoffSet {
  id: string;
  kind: "backoff";
  setNumber: number;
  weight: number;
  reps: number;
}

export interface GeneratedBackoffWork {
  percentage: number;
  weight: number;
  reps: number;
  sets: GeneratedBackoffSet[];
}

export interface GeneratedMainLift {
  lift: Lift;
  name: string;
  warmups: GeneratedWarmupSet[];
  topSingle: GeneratedTopSingle;
  backoff: GeneratedBackoffWork;
}

export interface GeneratedAccessorySet {
  id: string;
  kind: "accessory";
  setNumber: number;
  reps: string;
}

export interface GeneratedAccessory {
  name: string;
  optional: boolean;
  sets: GeneratedAccessorySet[];
}

export interface GeneratedTrainingDay {
  id: string;
  dayNumber: number;
  weekday: Weekday;
  title: string;
  lifts: GeneratedMainLift[];
  accessories: GeneratedAccessory[];
  coachingNote: string;
}

export interface WeeklyProgram {
  version: 1;
  unit: Unit;
  trainingDays: TrainingDays;
  preferredFirstDay: Weekday;
  loadingIncrement: number;
  lowerBodySport: boolean;
  bodyWeight?: number;
  bestSets: LiftRecord<BestSet>;
  estimates: LiftRecord<StrengthEstimate>;
  days: GeneratedTrainingDay[];
  guidance: readonly string[];
  sportNote?: string;
}
