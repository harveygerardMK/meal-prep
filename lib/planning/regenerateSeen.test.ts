import { describe, expect, it } from "vitest";
import {
  nextRegenerateSeenDinnerIds,
  regenerateHardAvoidIds,
  unlockedRecipeIds,
} from "./regenerateSeen";
import type { WeekPlan } from "@/lib/types";

const week = (overrides: Partial<WeekPlan> = {}): WeekPlan => ({
  weekOf: "2026-08-03",
  dinners: [
    { type: "recipe", recipeId: "a" },
    { type: "recipe", recipeId: "b" },
    { type: "recipe", recipeId: "c" },
    { type: "recipe", recipeId: "d" },
  ],
  girlLunch: "g",
  boyLunch: "b",
  locks: { dinners: [null, null, null, null], girlLunch: null, boyLunch: null },
  ...overrides,
});

describe("regenerateHardAvoidIds", () => {
  it("includes current unlocked and previously seen ids so A↔B oscillation stops", () => {
    const existing = week({
      regenerateSeenDinnerIds: ["a", "b", "c", "d"],
      dinners: [
        { type: "recipe", recipeId: "e" },
        { type: "recipe", recipeId: "f" },
        { type: "recipe", recipeId: "g" },
        { type: "recipe", recipeId: "h" },
      ],
    });
    const avoid = regenerateHardAvoidIds(existing, existing.locks);
    expect([...avoid].sort()).toEqual(["a", "b", "c", "d", "e", "f", "g", "h"]);
  });

  it("does not treat locked dinners as current avoid targets", () => {
    const existing = week({
      locks: {
        dinners: ["a", null, null, null],
        girlLunch: null,
        boyLunch: null,
      },
    });
    const avoid = regenerateHardAvoidIds(existing, existing.locks);
    expect(avoid.has("a")).toBe(false);
    expect(avoid.has("b")).toBe(true);
  });
});

describe("nextRegenerateSeenDinnerIds", () => {
  it("accumulates across regenerates", () => {
    const first = week();
    const afterFirst = nextRegenerateSeenDinnerIds(
      first,
      first.locks,
      ["e", "f", "g", "h"]
    );
    expect(afterFirst).toEqual(["a", "b", "c", "d", "e", "f", "g", "h"]);

    const second = week({
      dinners: [
        { type: "recipe", recipeId: "e" },
        { type: "recipe", recipeId: "f" },
        { type: "recipe", recipeId: "g" },
        { type: "recipe", recipeId: "h" },
      ],
      regenerateSeenDinnerIds: afterFirst,
    });
    const afterSecond = nextRegenerateSeenDinnerIds(
      second,
      second.locks,
      ["i", "j", "k", "l"]
    );
    expect(afterSecond).toEqual([
      "a",
      "b",
      "c",
      "d",
      "e",
      "f",
      "g",
      "h",
      "i",
      "j",
      "k",
      "l",
    ]);
  });
});

describe("unlockedRecipeIds", () => {
  it("skips custom slots", () => {
    const ids = unlockedRecipeIds(
      [
        { type: "custom", custom: { id: "custom:1", name: "X", ingredients: [] } },
        { type: "recipe", recipeId: "chicken" },
      ],
      { dinners: [null, null], girlLunch: null, boyLunch: null }
    );
    expect(ids).toEqual(["chicken"]);
  });
});
