/**
 * Offline 10x full-week regenerate harness (catalog picker + invent prompt dump).
 * Does not call Workers AI or mutate production.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { pathToFileURL } from "node:url";

const require = createRequire(import.meta.url);

// Compile-free: duplicate thin wrappers by importing built vitest path via tsx below.
// This file is executed with: npx tsx scripts/regen-eval.mjs

import { pickDinners, pickLunch } from "../lib/planSelection.ts";
import { inventDinnerPrompt } from "../lib/ai/prompts.ts";
import { legacyRecipeDataToCatalog, recipeToPlannerViews } from "../lib/recipes/recipeValidation.ts";

const ROUNDS = 10;
const settings = JSON.parse(readFileSync("data/settings.json", "utf8"));
const raw = JSON.parse(readFileSync("data/recipes.json", "utf8"));
const recipes = recipeToPlannerViews(legacyRecipeDataToCatalog(raw), raw.servings ?? 4);

const prefs = {
  cookEffortTarget: settings.cookEffortTarget ?? 3,
  noveltyTarget: settings.noveltyTarget ?? 3,
};

const servedIds = new Set();
const rounds = [];
let previousDinnerIds = [];
let previousGirl = null;
let previousBoy = null;

for (let round = 1; round <= ROUNDS; round += 1) {
  const avoidDinners = new Set(previousDinnerIds);
  const hardAvoid = new Set(previousDinnerIds);
  const pickPrefs = {
    ...prefs,
    noveltyTarget: Math.min(5, prefs.noveltyTarget + 1),
  };
  const unlocked = settings.dinnersPerWeek;
  const dinnerIds = pickDinners(
    recipes.dinners,
    settings.dinnersPerWeek,
    settings.maxCookMinutes,
    avoidDinners,
    Array.from({ length: unlocked }, () => null),
    pickPrefs,
    [],
    new Date().getMonth(),
    {
      hardAvoidIds: hardAvoid,
      servedIds,
      previousUnlockedIds: previousDinnerIds,
      minUnlockedChanges: Math.min(unlocked, 2),
      excludeMetaMeals: true,
    }
  );
  const girlLunch = pickLunch(
    recipes.girlLunches,
    previousGirl ? new Set([previousGirl]) : new Set(),
    null
  );
  const boyLunch = pickLunch(
    recipes.boyLunches,
    previousBoy ? new Set([previousBoy]) : new Set(),
    null
  );

  const dinners = dinnerIds.map((id) => recipes.dinners.find((d) => d.id === id));
  for (const id of dinnerIds) servedIds.add(id);

  const avoidNames = dinners.map((d) => d.name);
  const inventPrompt = inventDinnerPrompt({
    avoidNames,
    maxCookMinutes: settings.maxCookMinutes,
    preferences: prefs,
  });

  const proteins = dinners.map((d) => d.protein);
  const uniqueProteins = new Set(proteins).size;
  const favoriteHeavy = dinners.filter((d) =>
    (d.tags ?? []).map((t) => t.toLowerCase()).includes("favorite")
  ).length;
  const avgCook =
    dinners.reduce((sum, d) => sum + (d.cookMinutes ?? 0), 0) / dinners.length;

  rounds.push({
    round,
    dinners: dinners.map((d) => ({
      id: d.id,
      name: d.name,
      protein: d.protein,
      cookMinutes: d.cookMinutes,
      tags: d.tags,
    })),
    girlLunch: recipes.girlLunches.find((l) => l.id === girlLunch)?.name ?? girlLunch,
    boyLunch: recipes.boyLunches.find((l) => l.id === boyLunch)?.name ?? boyLunch,
    metrics: {
      uniqueProteins,
      favoriteHeavy,
      avgCookMinutes: Math.round(avgCook),
      overlapWithPrevious: previousDinnerIds.filter((id) => dinnerIds.includes(id)).length,
    },
    inventPrompt,
  });

  previousDinnerIds = dinnerIds;
  previousGirl = girlLunch;
  previousBoy = boyLunch;
}

mkdirSync("/opt/cursor/artifacts", { recursive: true });
const outPath = "/opt/cursor/artifacts/regen-eval-catalog.json";
writeFileSync(outPath, JSON.stringify({ settings, prefs, rounds }, null, 2));

for (const r of rounds) {
  console.log(
    `\n=== Round ${r.round} ===\n` +
      r.dinners.map((d, i) => `  D${i + 1}: ${d.name} (${d.protein}, ${d.cookMinutes}m)`).join("\n") +
      `\n  Girl: ${r.girlLunch}\n  Boy: ${r.boyLunch}` +
      `\n  proteins=${r.metrics.uniqueProteins} favorites=${r.metrics.favoriteHeavy} overlapPrev=${r.metrics.overlapWithPrevious} avgCook=${r.metrics.avgCookMinutes}`
  );
}
console.log(`\nWrote ${outPath}`);
