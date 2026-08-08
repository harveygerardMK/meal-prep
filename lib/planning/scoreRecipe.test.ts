import { describe, expect, it } from "vitest";
import { scoreDinnerCandidate, withinWeekDiversityPenalty } from "./scoreRecipe";
import type { Dinner } from "@/lib/types";

const dinner = (overrides: Partial<Dinner> & Pick<Dinner, "id">): Dinner => ({
  id: overrides.id,
  name: overrides.name ?? overrides.id,
  protein: overrides.protein ?? "chicken",
  cookMinutes: overrides.cookMinutes ?? 25,
  tags: overrides.tags ?? [],
  ingredients: [],
  effortScore: overrides.effortScore ?? 3,
  noveltyScore: overrides.noveltyScore ?? 3,
  seasonCategory: overrides.seasonCategory,
});

describe("scoreDinnerCandidate", () => {
  it("prefers dinners closer to the effort and novelty targets", () => {
    const easyFamiliar = dinner({ id: "a", effortScore: 2, noveltyScore: 2 });
    const hardNew = dinner({ id: "b", effortScore: 5, noveltyScore: 5 });
    const prefs = { cookEffortTarget: 2, noveltyTarget: 2 };
    expect(scoreDinnerCandidate(easyFamiliar, prefs, new Set())).toBeLessThan(
      scoreDinnerCandidate(hardNew, prefs, new Set())
    );
  });

  it("penalizes recently used dinners", () => {
    const candidate = dinner({ id: "a", effortScore: 3, noveltyScore: 3 });
    const prefs = { cookEffortTarget: 3, noveltyTarget: 3 };
    expect(scoreDinnerCandidate(candidate, prefs, new Set(["a"]))).toBeGreaterThan(
      scoreDinnerCandidate(candidate, prefs, new Set())
    );
  });

  it("uses cook time and tags when stored scores are flat 3/3", () => {
    const quickFavorite = dinner({
      id: "quick",
      cookMinutes: 15,
      tags: ["quick", "favorite"],
      effortScore: 3,
      noveltyScore: 3,
    });
    const longNew = dinner({
      id: "long",
      cookMinutes: 55,
      tags: ["add-more-variety"],
      effortScore: 3,
      noveltyScore: 3,
    });
    const easyFamiliar = { cookEffortTarget: 2, noveltyTarget: 1 };
    expect(scoreDinnerCandidate(quickFavorite, easyFamiliar, new Set())).toBeLessThan(
      scoreDinnerCandidate(longNew, easyFamiliar, new Set())
    );
  });

  it("softly favors seasonal dinners when their other scores are equal", () => {
    const soup = dinner({ id: "soup", seasonCategory: "soup" });
    const grill = dinner({ id: "grill", seasonCategory: "grill" });
    const prefs = { cookEffortTarget: 3, noveltyTarget: 3 };

    expect(scoreDinnerCandidate(soup, prefs, new Set(), 10)).toBeLessThan(
      scoreDinnerCandidate(grill, prefs, new Set(), 10)
    );
  });

  it("prefers never-served dinners over otherwise identical served ones", () => {
    const prefs = { cookEffortTarget: 3, noveltyTarget: 3 };
    const fresh = dinner({ id: "never", effortScore: 3, noveltyScore: 3 });
    const familiar = dinner({ id: "served", effortScore: 3, noveltyScore: 3 });
    const servedIds = new Set(["served"]);
    expect(
      scoreDinnerCandidate(fresh, prefs, new Set(), undefined, [], servedIds)
    ).toBeLessThan(
      scoreDinnerCandidate(familiar, prefs, new Set(), undefined, [], servedIds)
    );
  });

  it("penalizes candidates that share protein/tags/name tokens with the week so far", () => {
    const prefs = { cookEffortTarget: 3, noveltyTarget: 3 };
    const chickenSoup = dinner({
      id: "chicken-soup",
      name: "Chicken Noodle Soup",
      protein: "chicken",
      tags: ["soup", "favorite"],
      seasonCategory: "soup",
    });
    const chickenTacos = dinner({
      id: "chicken-tacos",
      name: "Chicken Soft Tacos",
      protein: "chicken",
      tags: ["tacos", "favorite"],
      seasonCategory: "tacos",
    });
    const beefStirFry = dinner({
      id: "beef-stir-fry",
      name: "Beef Stir Fry",
      protein: "beef",
      tags: ["weeknight"],
      seasonCategory: "none",
    });
    const picked = [chickenSoup];

    expect(
      scoreDinnerCandidate(beefStirFry, prefs, new Set(), undefined, picked)
    ).toBeLessThan(
      scoreDinnerCandidate(chickenTacos, prefs, new Set(), undefined, picked)
    );
  });
});

describe("withinWeekDiversityPenalty", () => {
  it("returns 0 when nothing is picked yet", () => {
    expect(withinWeekDiversityPenalty(dinner({ id: "a" }), [])).toBe(0);
  });
});
