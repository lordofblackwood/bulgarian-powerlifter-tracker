import { describe, expect, it } from "vitest";

import {
  calculateBrzycki,
  calculateEpley,
  calculateStrengthEstimate,
  calculateTrainingMax,
  roundToIncrement,
} from "../domain/strength";

describe("strength estimates", () => {
  it("calculates Epley, Brzycki, their average, and the 92% training max", () => {
    const estimate = calculateStrengthEstimate({ weight: 300, reps: 5 });

    expect(estimate.epley).toBeCloseTo(350);
    expect(estimate.brzycki).toBeCloseTo(337.5);
    expect(estimate.combined).toBeCloseTo(343.75);
    expect(estimate.trainingMax).toBeCloseTo(316.25);
  });

  it("uses the entered weight exactly for a one-repetition set", () => {
    expect(calculateEpley(225, 1)).toBe(225);
    expect(calculateBrzycki(225, 1)).toBe(225);
    expect(calculateStrengthEstimate({ weight: 225, reps: 1 })).toEqual({
      epley: 225,
      brzycki: 225,
      combined: 225,
      trainingMax: 207,
    });
  });

  it("supports the upper twelve-repetition boundary", () => {
    const estimate = calculateStrengthEstimate({ weight: 100, reps: 12 });
    expect(estimate.epley).toBeCloseTo(140);
    expect(estimate.brzycki).toBeCloseTo(144);
    expect(estimate.combined).toBeCloseTo(142);
    expect(estimate.trainingMax).toBeCloseTo(130.64);
  });

  it("is unit-agnostic for pounds and kilograms", () => {
    const pounds = calculateStrengthEstimate({ weight: 220, reps: 3 });
    const kilograms = calculateStrengthEstimate({ weight: 100, reps: 3 });
    expect(pounds.combined / kilograms.combined).toBeCloseTo(2.2);
  });

  it("calculates training max without prematurely rounding the estimate", () => {
    expect(calculateTrainingMax(343.75)).toBeCloseTo(316.25);
  });

  it.each([
    [0, 5],
    [-100, 5],
    [Number.NaN, 5],
    [100, 0],
    [100, 13],
    [100, 1.5],
  ])("rejects invalid set input (%s, %s)", (weight, reps) => {
    expect(() => calculateStrengthEstimate({ weight, reps })).toThrow(RangeError);
  });
});

describe("load rounding", () => {
  it("rounds to common pound and kilogram loading increments", () => {
    expect(roundToIncrement(102.4, 2.5)).toBe(102.5);
    expect(roundToIncrement(268.8125, 5)).toBe(270);
    expect(roundToIncrement(84.1, 1)).toBe(84);
  });

  it("rounds a positive half-step upward", () => {
    expect(roundToIncrement(101.25, 2.5)).toBe(102.5);
    expect(roundToIncrement(103.75, 2.5)).toBe(105);
  });

  it("preserves fractional increments without floating-point display artifacts", () => {
    expect(roundToIncrement(20.37, 0.25)).toBe(20.25);
    expect(roundToIncrement(20.38, 0.25)).toBe(20.5);
  });

  it.each([0, -2.5, Number.NaN, Number.POSITIVE_INFINITY])(
    "rejects invalid increment %s",
    (increment) => {
      expect(() => roundToIncrement(100, increment)).toThrow(RangeError);
    },
  );
});
