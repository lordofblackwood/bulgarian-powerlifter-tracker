import { describe, expect, it } from "vitest";

import { generateProgram, getAllProgramSetIds, scheduleWeekdays } from "../domain/program";
import type { GenerateProgramInput, GeneratedMainLift } from "../domain/types";

const baseInput: GenerateProgramInput = {
  bestSets: {
    squat: { weight: 300, reps: 5, date: "2026-06-01", competitionStyle: true },
    bench: { weight: 225, reps: 1, competitionStyle: false },
    deadlift: { weight: 405, reps: 3 },
  },
  unit: "lb",
  trainingDays: 4,
  preferredFirstDay: "monday",
  loadingIncrement: 5,
  lowerBodySport: false,
  bodyWeight: 198,
};

function findLift(programDay: { lifts: GeneratedMainLift[] }, lift: GeneratedMainLift["lift"]) {
  const found = programDay.lifts.find((item) => item.lift === lift);
  if (found === undefined) throw new Error(`Missing ${lift}`);
  return found;
}

describe("weekday scheduling", () => {
  it("uses the specified four-day offsets", () => {
    expect(scheduleWeekdays("monday", 4)).toEqual([
      "monday",
      "tuesday",
      "thursday",
      "saturday",
    ]);
  });

  it("wraps the specified three-day offsets around the week", () => {
    expect(scheduleWeekdays("friday", 3)).toEqual(["friday", "sunday", "tuesday"]);
  });
});

describe("four-day program generation", () => {
  it("generates exact rounded loads from unrounded training maxes", () => {
    const program = generateProgram(baseInput);
    const dayOneSquat = findLift(program.days[0], "squat");

    expect(program.estimates.squat.trainingMax).toBeCloseTo(316.25);
    expect(dayOneSquat.topSingle).toMatchObject({ percentage: 0.85, weight: 270, reps: 1 });
    expect(dayOneSquat.backoff).toMatchObject({ percentage: 0.72, weight: 230, reps: 3 });
    expect(dayOneSquat.backoff.sets).toHaveLength(3);
  });

  it("matches the complete lift order and percentages", () => {
    const program = generateProgram(baseInput);

    expect(
      program.days.map((day) =>
        day.lifts.map((lift) => ({
          lift: lift.lift,
          top: lift.topSingle.percentage,
          backoff: lift.backoff.percentage,
          sets: lift.backoff.sets.length,
          reps: lift.backoff.reps,
        })),
      ),
    ).toEqual([
      [
        { lift: "squat", top: 0.85, backoff: 0.72, sets: 3, reps: 3 },
        { lift: "bench", top: 0.85, backoff: 0.7, sets: 4, reps: 4 },
      ],
      [
        { lift: "bench", top: 0.8, backoff: 0.67, sets: 4, reps: 5 },
        { lift: "deadlift", top: 0.82, backoff: 0.7, sets: 3, reps: 3 },
      ],
      [
        { lift: "squat", top: 0.8, backoff: 0.68, sets: 4, reps: 4 },
        { lift: "bench", top: 0.83, backoff: 0.72, sets: 5, reps: 3 },
      ],
      [
        { lift: "squat", top: 0.88, backoff: 0.78, sets: 2, reps: 2 },
        { lift: "bench", top: 0.88, backoff: 0.78, sets: 3, reps: 2 },
        { lift: "deadlift", top: 0.87, backoff: 0.75, sets: 2, reps: 2 },
      ],
    ]);
  });

  it("stores optional profile fields without using them as math modifiers", () => {
    const withMetadata = generateProgram(baseInput);
    const withoutMetadata = generateProgram({
      ...baseInput,
      bodyWeight: undefined,
      bestSets: {
        squat: { weight: 300, reps: 5 },
        bench: { weight: 225, reps: 1 },
        deadlift: { weight: 405, reps: 3 },
      },
    });

    expect(withMetadata.bodyWeight).toBe(198);
    expect(withMetadata.bestSets.squat).toMatchObject({
      date: "2026-06-01",
      competitionStyle: true,
    });
    expect(withMetadata.estimates).toEqual(withoutMetadata.estimates);
  });

  it("reduces only the specified sport backoff volume", () => {
    const normal = generateProgram(baseInput);
    const adjusted = generateProgram({ ...baseInput, lowerBodySport: true });

    expect(findLift(adjusted.days[0], "squat").backoff.sets).toHaveLength(2);
    expect(findLift(adjusted.days[2], "squat").backoff.sets).toHaveLength(3);
    expect(findLift(adjusted.days[3], "squat").backoff.sets).toHaveLength(1);
    expect(findLift(adjusted.days[1], "deadlift").backoff.sets).toHaveLength(3);
    expect(findLift(adjusted.days[3], "deadlift").backoff.sets).toHaveLength(1);
    expect(findLift(adjusted.days[3], "deadlift").topSingle.weight).toBe(
      findLift(normal.days[3], "deadlift").topSingle.weight,
    );
    expect(adjusted.sportNote).toContain("hardest");
  });
});

describe("three-day program generation", () => {
  it("generates three spaced days, the prescribed lifts, and two accessories per day", () => {
    const program = generateProgram({
      ...baseInput,
      trainingDays: 3,
      preferredFirstDay: "friday",
    });

    expect(program.days.map((day) => day.weekday)).toEqual(["friday", "sunday", "tuesday"]);
    expect(program.days.map((day) => day.lifts.map((lift) => lift.lift))).toEqual([
      ["squat", "bench"],
      ["bench", "deadlift"],
      ["squat", "bench", "deadlift"],
    ]);
    expect(program.days.every((day) => day.accessories.length === 2)).toBe(true);
    expect(findLift(program.days[1], "deadlift").topSingle.percentage).toBe(0.84);
    expect(findLift(program.days[2], "squat").backoff.percentage).toBe(0.77);
  });

  it("applies the sport adjustment to both squat days and only the final deadlift", () => {
    const program = generateProgram({
      ...baseInput,
      trainingDays: 3,
      lowerBodySport: true,
    });

    expect(findLift(program.days[0], "squat").backoff.sets).toHaveLength(2);
    expect(findLift(program.days[2], "squat").backoff.sets).toHaveLength(2);
    expect(findLift(program.days[1], "deadlift").backoff.sets).toHaveLength(3);
    expect(findLift(program.days[2], "deadlift").backoff.sets).toHaveLength(1);
  });
});

describe("program invariants", () => {
  it("is deterministic, does not mutate input, and creates unique stable set IDs", () => {
    const before = JSON.parse(JSON.stringify(baseInput));
    const first = generateProgram(baseInput);
    const second = generateProgram(baseInput);
    const ids = getAllProgramSetIds(first);

    expect(baseInput).toEqual(before);
    expect(first).toEqual(second);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toEqual(getAllProgramSetIds(second));
  });

  it("rejects invalid increments and optional body weight", () => {
    expect(() => generateProgram({ ...baseInput, loadingIncrement: 0 })).toThrow(RangeError);
    expect(() => generateProgram({ ...baseInput, bodyWeight: -1 })).toThrow(RangeError);
  });
});
