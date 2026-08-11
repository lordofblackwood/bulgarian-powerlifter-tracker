import { describe, expect, it } from "vitest";

import { generateWarmupRamp, generateWarmupSets } from "../domain/warmups";

describe("warm-up generation", () => {
  it("builds the complete pound squat ramp from the rounded top single", () => {
    const ramp = generateWarmupRamp({
      lift: "squat",
      topWeight: 300,
      unit: "lb",
      loadingIncrement: 5,
    });

    expect(ramp.map(({ weight, reps }) => [weight, reps])).toEqual([
      [45, 10],
      [120, 5],
      [165, 3],
      [210, 2],
      [240, 1],
      [300, 1],
    ]);
    expect(ramp.at(-1)).toMatchObject({ stage: "top", isTopSingle: true });
  });

  it("uses a reasonable starter rather than an empty bar for deadlifts", () => {
    const ramp = generateWarmupRamp({
      lift: "deadlift",
      topWeight: 300,
      unit: "lb",
      loadingIncrement: 5,
    });

    expect(ramp.map((set) => set.weight)).toEqual([95, 120, 165, 210, 240, 300]);
    expect(ramp.some((set) => set.weight === 45)).toBe(false);
  });

  it("supports kilogram bars and loading increments", () => {
    const ramp = generateWarmupRamp({
      lift: "bench",
      topWeight: 200,
      unit: "kg",
      loadingIncrement: 2.5,
    });

    expect(ramp.map((set) => set.weight)).toEqual([20, 80, 110, 140, 160, 200]);
  });

  it("removes duplicate rounded weights in favor of the later lower-rep stage", () => {
    const ramp = generateWarmupRamp({
      lift: "bench",
      topWeight: 100,
      unit: "lb",
      loadingIncrement: 25,
    });

    expect(ramp.map(({ stage, weight, reps }) => ({ stage, weight, reps }))).toEqual([
      { stage: "starter", weight: 45, reps: 10 },
      { stage: "55%", weight: 50, reps: 3 },
      { stage: "80%", weight: 75, reps: 1 },
      { stage: "top", weight: 100, reps: 1 },
    ]);
  });

  it("never creates descending warm-ups when a low top is near the empty bar", () => {
    const ramp = generateWarmupRamp({
      lift: "squat",
      topWeight: 50,
      unit: "lb",
      loadingIncrement: 5,
    });

    expect(ramp.map((set) => set.weight)).toEqual([45, 50]);
    expect(new Set(ramp.map((set) => set.weight)).size).toBe(ramp.length);
    expect(ramp.every((set, index) => index === 0 || set.weight > ramp[index - 1].weight)).toBe(
      true,
    );
  });

  it("returns only pre-top work from generateWarmupSets", () => {
    const warmups = generateWarmupSets({
      lift: "bench",
      topWeight: 225,
      unit: "lb",
      loadingIncrement: 5,
    });
    expect(warmups.every((set) => !set.isTopSingle)).toBe(true);
    expect(warmups.some((set) => set.weight === 225)).toBe(false);
  });

  it("rejects invalid top weights and increments", () => {
    expect(() =>
      generateWarmupRamp({ lift: "squat", topWeight: 0, unit: "kg", loadingIncrement: 2.5 }),
    ).toThrow(RangeError);
    expect(() =>
      generateWarmupRamp({ lift: "squat", topWeight: 100, unit: "kg", loadingIncrement: 0 }),
    ).toThrow(RangeError);
  });
});
