import { randomUUID } from "crypto";
import {
  getRecipes,
  getSettings,
  getHistory,
  upsertWeekPlan,
  getWeekPlan,
  listCatalogRecipes,
} from "./dataStore";
import { customDinnerToDinner, dinnerSlotId } from "./dinnerSlot";
import { weekStartISO } from "./week";
import { pickDinners, pickLunch } from "./planSelection";
import { parseCatalogRecipeInput, recipeToPlannerViews, slugify } from "./recipes/recipeValidation";
import { planMonthlyWildcard } from "./planning/wildcard";
import {
  nextRegenerateSeenDinnerIds,
  regenerateHardAvoidIds,
  trimHardAvoidForPool,
  unlockedRecipeIds,
} from "./planning/regenerateSeen";
import {
  listPendingForWeek,
  markQueueConsumed,
} from "./repositories/queueRepository";
import {
  getWildcardState,
  saveWildcardState,
} from "./repositories/wildcardStateRepository";
import { saveCatalogRecipe } from "./repositories/recipeRepository";
import { inventDinnerForWeek } from "./ai/inventDinner";
import { WORKERS_AI_TEXT_MODEL } from "./ai/workersAi";
import type {
  CustomDinner,
  CustomDinnerInput,
  DinnerSlot,
  Locks,
  WeekPlan,
  ResolvedWeekPlan,
  History,
  WeekPreferences,
} from "./types";

export class PlanNotFoundError extends Error {
  constructor(weekOf: string) {
    super(`No plan for week ${weekOf}`);
    this.name = "PlanNotFoundError";
  }
}

export type RegeneratePlanResult = ResolvedWeekPlan & {
  aiDinnerName?: string;
  aiDinnerFailed?: boolean;
  aiDinnerError?: string;
};

export function withConfirmationDefaults(
  plan: WeekPlan
): WeekPlan & { confirmed: boolean } {
  return plan.confirmed ? { ...plan, confirmed: true } : clearConfirmation(plan);
}

export function markPlanConfirmed(plan: WeekPlan, confirmedAt: string): WeekPlan {
  return {
    ...plan,
    confirmed: true,
    confirmedAt,
  };
}

export function clearConfirmation(plan: WeekPlan): WeekPlan & { confirmed: false } {
  const { confirmedAt: _confirmedAt, ...unconfirmedPlan } = plan;
  return {
    ...unconfirmedPlan,
    confirmed: false,
  };
}

function recentWeeks(history: History, beforeWeekOf: string, count: number): WeekPlan[] {
  return history.weeks
    .filter((w) => w.weekOf < beforeWeekOf)
    .sort((a, b) => (a.weekOf < b.weekOf ? 1 : -1))
    .slice(0, count);
}

/** Only recipe slots enter the avoid-set — customs never repeat-block anything. */
export function recentDinnerIds(
  history: History,
  weekOf: string,
  noRepeatWeeks: number
): Set<string> {
  const ids = new Set<string>();
  for (const w of recentWeeks(history, weekOf, noRepeatWeeks)) {
    for (const slot of w.dinners) {
      if (slot.type === "recipe") ids.add(slot.recipeId);
    }
  }
  return ids;
}

/** All recipe dinner ids ever planned — used to prefer never-served meals on regenerate. */
export function servedDinnerIds(history: History): Set<string> {
  const ids = new Set<string>();
  for (const week of history.weeks) {
    for (const slot of week.dinners) {
      if (slot.type === "recipe") ids.add(slot.recipeId);
    }
  }
  return ids;
}

function recentLunchIds(
  history: History,
  weekOf: string,
  noRepeatWeeks: number,
  field: "girlLunch" | "boyLunch"
): Set<string> {
  const ids = new Set<string>();
  for (const w of recentWeeks(history, weekOf, noRepeatWeeks)) {
    ids.add(w[field]);
  }
  return ids;
}

/** Carry last week's lunches forward as locks so new weeks keep stable lunch picks. */
function lunchLocksFromPreviousWeek(
  history: History,
  weekOf: string
): Pick<Locks, "girlLunch" | "boyLunch"> {
  const previous = recentWeeks(history, weekOf, 1)[0];
  if (!previous) {
    return { girlLunch: null, boyLunch: null };
  }
  return {
    girlLunch: previous.girlLunch,
    boyLunch: previous.boyLunch,
  };
}

function firstSlotAfterQueue(
  dinners: { id: string; cookMinutes: number }[],
  count: number,
  maxCookMinutes: number,
  locks: (string | null)[],
  queuedRecipeIds: string[]
): number | null {
  const slotIds = locks.slice(0, count).map((id) => id ?? "");
  while (slotIds.length < count) slotIds.push("");

  const usedIds = new Set(
    slotIds.filter((id) => dinners.some((dinner) => dinner.id === id))
  );
  for (const recipeId of queuedRecipeIds) {
    const emptyIndex = slotIds.findIndex((id) => !id);
    if (emptyIndex < 0 || usedIds.has(recipeId)) continue;
    const queuedDinner = dinners.find(
      (dinner) => dinner.id === recipeId && dinner.cookMinutes <= maxCookMinutes
    );
    if (!queuedDinner) continue;
    slotIds[emptyIndex] = queuedDinner.id;
    usedIds.add(queuedDinner.id);
  }

  const emptyIndex = slotIds.findIndex((id) => !id);
  return emptyIndex >= 0 ? emptyIndex : null;
}

async function buildPlan(
  weekOf: string,
  locks: Locks,
  preferences: WeekPreferences,
  opts?: { avoidCurrentUnlocked?: boolean }
): Promise<WeekPlan> {
  const [recipes, settings, history, catalog, wildcardState] = await Promise.all([
    getRecipes(),
    getSettings(),
    getHistory(),
    listCatalogRecipes(),
    getWildcardState(),
  ]);

  const avoidDinners = recentDinnerIds(history, weekOf, settings.noRepeatWeeks);
  const avoidGirl = recentLunchIds(history, weekOf, settings.noRepeatWeeks, "girlLunch");
  const avoidBoy = recentLunchIds(history, weekOf, settings.noRepeatWeeks, "boyLunch");

  // On regenerate, hard-avoid current unlocked meals AND earlier same-week picks
  // so rapid regenerates cannot oscillate between two complementary sets.
  const existingWeek = history.weeks.find((w) => w.weekOf === weekOf);
  const previousUnlockedIds: string[] = [];
  let hardAvoidDinners = new Set<string>();
  /** When the avoid pool is exhausted we reset seen history to current unlocked only. */
  let regenerateSeenBase = existingWeek?.regenerateSeenDinnerIds;
  if (opts?.avoidCurrentUnlocked && existingWeek) {
    existingWeek.dinners.forEach((slot, index) => {
      previousUnlockedIds[index] = "";
      if (slot.type === "recipe" && !locks.dinners[index]) {
        previousUnlockedIds[index] = slot.recipeId;
      }
    });
    const currentUnlocked = unlockedRecipeIds(existingWeek.dinners, locks);
    const fullAvoid = regenerateHardAvoidIds(existingWeek, locks);
    hardAvoidDinners = trimHardAvoidForPool(
      fullAvoid,
      recipes.dinners.filter((d) => d.cookMinutes <= settings.maxCookMinutes).length,
      settings.dinnersPerWeek,
      currentUnlocked
    );
    if (hardAvoidDinners.size < fullAvoid.size) {
      regenerateSeenBase = [...hardAvoidDinners];
    }
    for (const id of hardAvoidDinners) avoidDinners.add(id);
    if (!locks.girlLunch) avoidGirl.add(existingWeek.girlLunch);
    if (!locks.boyLunch) avoidBoy.add(existingWeek.boyLunch);
  }

  const queued = await listPendingForWeek(weekOf);
  const queuedRecipeIds = queued.map((item) => item.recipeId);
  const wildcard = planMonthlyWildcard({
    month: weekOf.slice(0, 7),
    state: wildcardState,
    candidates: catalog,
    // Queue picks have priority. Only inject the wildcard into a slot left
    // empty by that pass, so a full queue skips it this week and retries later.
    slotIndex: firstSlotAfterQueue(
      recipes.dinners,
      settings.dinnersPerWeek,
      settings.maxCookMinutes,
      locks.dinners,
      queuedRecipeIds
    ),
  });
  const dinnerLocks = [...locks.dinners];
  if (wildcard.recipeId !== undefined && wildcard.slotIndex !== undefined) {
    dinnerLocks[wildcard.slotIndex] = wildcard.recipeId;
  }

  // Week dates are interpreted at local noon, matching the household's local calendar.
  const monthIndex = new Date(`${weekOf}T12:00:00`).getMonth();
  const unlockedDinnerCount = dinnerLocks.filter((id) => id == null).length;
  // Boost novelty for picking only — persisted plan prefs stay as the user set them.
  const pickPreferences =
    opts?.avoidCurrentUnlocked
      ? {
          ...preferences,
          noveltyTarget: Math.min(5, preferences.noveltyTarget + 1),
        }
      : preferences;
  const dinnerIds = pickDinners(
    recipes.dinners,
    settings.dinnersPerWeek,
    settings.maxCookMinutes,
    avoidDinners,
    dinnerLocks,
    pickPreferences,
    queuedRecipeIds,
    monthIndex,
    opts?.avoidCurrentUnlocked
      ? {
          hardAvoidIds: hardAvoidDinners,
          servedIds: servedDinnerIds(history),
          previousUnlockedIds,
          minUnlockedChanges: Math.min(unlockedDinnerCount, 2),
          excludeMetaMeals: true,
        }
      : undefined
  );
  // A locked slot whose id still matches this week's existing custom slot keeps its
  // full custom data (name/ingredients/etc.); everything else resolves as a recipe id.
  const dinners: DinnerSlot[] = dinnerIds.map((id, index) => {
    const existingSlot = existingWeek?.dinners[index];
    if (existingSlot?.type === "custom" && existingSlot.custom.id === id) {
      return existingSlot;
    }
    return { type: "recipe", recipeId: id };
  });
  const girlLunch = pickLunch(recipes.girlLunches, avoidGirl, locks.girlLunch);
  const boyLunch = pickLunch(recipes.boyLunches, avoidBoy, locks.boyLunch);

  // Lunches stay locked after every pick; unlock is only a one-shot regenerate signal.
  const persistedLocks: Locks = {
    ...locks,
    girlLunch,
    boyLunch,
  };

  const regenerateSeenDinnerIds = opts?.avoidCurrentUnlocked
    ? nextRegenerateSeenDinnerIds(
        existingWeek
          ? { ...existingWeek, regenerateSeenDinnerIds: regenerateSeenBase }
          : existingWeek,
        locks,
        dinnerIds
      )
    : existingWeek?.regenerateSeenDinnerIds;

  const plan = clearConfirmation({
    weekOf,
    dinners,
    girlLunch,
    boyLunch,
    locks: persistedLocks,
    preferences,
    // Keep household extras across regenerate / rebuild.
    miscGrocery: existingWeek?.miscGrocery ?? [],
    ...(regenerateSeenDinnerIds
      ? { regenerateSeenDinnerIds }
      : {}),
  });
  await upsertWeekPlan(plan);
  if (wildcardState.lastWildcardMonth !== wildcard.nextState.lastWildcardMonth) {
    await saveWildcardState(wildcard.nextState);
  }
  if (wildcard.recipeId) {
    const recipe = catalog.find((item) => item.id === wildcard.recipeId);
    if (recipe) {
      await saveCatalogRecipe({ ...recipe, wildcard: false });
    }
  }
  const consumed = queued
    .filter((item) => dinnerIds.includes(item.recipeId))
    .map((item) => item.id);
  await markQueueConsumed(consumed);
  return plan;
}

async function resolvePlan(plan: WeekPlan): Promise<ResolvedWeekPlan> {
  const normalizedPlan = withConfirmationDefaults(plan);
  // Include archived recipes so historical plans still resolve after archive.
  const catalog = await listCatalogRecipes();
  const settings = await getSettings();
  const recipes = recipeToPlannerViews(catalog, settings.servings, {
    includeArchived: true,
  });
  const dinnerById = new Map(recipes.dinners.map((d) => [d.id, d]));
  const girlById = new Map(recipes.girlLunches.map((l) => [l.id, l]));
  const boyById = new Map(recipes.boyLunches.map((l) => [l.id, l]));

  const dinners = normalizedPlan.dinners.map((slot) => {
    if (slot.type === "custom") {
      return customDinnerToDinner(slot.custom);
    }
    const dinner = dinnerById.get(slot.recipeId);
    if (!dinner) {
      throw new Error(`Unknown dinner id in plan: ${slot.recipeId}`);
    }
    return dinner;
  });

  const girlLunch = girlById.get(normalizedPlan.girlLunch);
  if (!girlLunch) {
    throw new Error(`Unknown girl lunch id in plan: ${plan.girlLunch}`);
  }
  const boyLunch = boyById.get(normalizedPlan.boyLunch);
  if (!boyLunch) {
    throw new Error(`Unknown boy lunch id in plan: ${plan.boyLunch}`);
  }

  return {
    weekOf: normalizedPlan.weekOf,
    dinners,
    girlLunch,
    boyLunch,
    locks: normalizedPlan.locks,
    preferences: normalizedPlan.preferences ?? {
      cookEffortTarget: settings.cookEffortTarget,
      noveltyTarget: settings.noveltyTarget,
    },
    miscGrocery: normalizedPlan.miscGrocery ?? [],
    confirmed: normalizedPlan.confirmed,
    ...(normalizedPlan.confirmedAt
      ? { confirmedAt: normalizedPlan.confirmedAt }
      : {}),
  };
}

/** Read-only: never creates a plan. */
export async function getCurrentPlan(): Promise<ResolvedWeekPlan> {
  const weekOf = weekStartISO();
  const existing = await getWeekPlan(weekOf);
  if (!existing) {
    throw new PlanNotFoundError(weekOf);
  }
  return resolvePlan(existing);
}

/** Explicit mutation: create this week's plan when missing. */
export async function ensureCurrentPlan(
  preferences?: WeekPreferences
): Promise<ResolvedWeekPlan> {
  const weekOf = weekStartISO();
  const existing = await getWeekPlan(weekOf);
  if (existing) {
    return resolvePlan(existing);
  }
  const [settings, history] = await Promise.all([getSettings(), getHistory()]);
  const prefs = preferences ?? {
    cookEffortTarget: settings.cookEffortTarget,
    noveltyTarget: settings.noveltyTarget,
  };
  const lunchLocks = lunchLocksFromPreviousWeek(history, weekOf);
  const plan = await buildPlan(
    weekOf,
    {
      dinners: Array(settings.dinnersPerWeek).fill(null),
      girlLunch: lunchLocks.girlLunch,
      boyLunch: lunchLocks.boyLunch,
    },
    prefs
  );
  return resolvePlan(plan);
}

async function uniqueAiRecipeId(name: string, existingIds: Set<string>): Promise<string> {
  const base = slugify(name) || "ai-dinner";
  if (!existingIds.has(base)) return base;
  return `${base}-${randomUUID().slice(0, 8)}`;
}

/**
 * Replace one unlocked dinner slot with a Workers AI invention saved to the catalog.
 * On failure, leave the catalog pick in place.
 */
export async function injectAiDinnerIntoPlan(
  plan: WeekPlan,
  locks: Locks,
  preferences: WeekPreferences
): Promise<{
  plan: WeekPlan;
  aiDinnerName?: string;
  aiDinnerFailed?: boolean;
  aiDinnerError?: string;
}> {
  const unlockedIndex = plan.dinners.findIndex((_, index) => locks.dinners[index] == null);
  if (unlockedIndex < 0) {
    return { plan };
  }

  const [settings, catalog, history] = await Promise.all([
    getSettings(),
    listCatalogRecipes(),
    getHistory(),
  ]);
  const dinnerById = new Map(
    catalog.filter((recipe) => recipe.kind === "dinner").map((recipe) => [recipe.id, recipe])
  );

  const avoidNames = new Set<string>();
  for (const slot of plan.dinners) {
    if (slot.type === "custom") {
      avoidNames.add(slot.custom.name);
      continue;
    }
    const recipe = dinnerById.get(slot.recipeId);
    if (recipe) avoidNames.add(recipe.name);
  }
  for (const id of plan.regenerateSeenDinnerIds ?? []) {
    const recipe = dinnerById.get(id);
    if (recipe) avoidNames.add(recipe.name);
  }
  for (const week of recentWeeks(history, plan.weekOf, settings.noRepeatWeeks)) {
    for (const slot of week.dinners) {
      if (slot.type === "custom") {
        avoidNames.add(slot.custom.name);
        continue;
      }
      const recipe = dinnerById.get(slot.recipeId);
      if (recipe) avoidNames.add(recipe.name);
    }
  }

  try {
    const draft = await inventDinnerForWeek({
      avoidNames: [...avoidNames],
      maxCookMinutes: settings.maxCookMinutes,
      preferences,
    });
    const id = await uniqueAiRecipeId(
      draft.name,
      new Set(catalog.map((recipe) => recipe.id))
    );
    const recipe = parseCatalogRecipeInput(
      {
        id,
        kind: "dinner",
        name: draft.name,
        protein: draft.protein,
        cookMinutes: draft.cookMinutes,
        ingredients: draft.ingredients,
        instructions: draft.instructions,
        tags: Array.from(new Set(["ai", "generated", ...draft.tags])),
        status: "active",
        favorite: false,
        effortScore: Math.min(5, Math.max(1, Math.round(preferences.cookEffortTarget))),
        noveltyScore: 5,
        source: { type: "other" },
      },
      { requireId: true }
    );
    await saveCatalogRecipe(recipe);

    const dinners = plan.dinners.map((slot, index) =>
      index === unlockedIndex
        ? ({ type: "recipe", recipeId: recipe.id } as DinnerSlot)
        : slot
    );
    const regenerateSeenDinnerIds = [
      ...new Set([...(plan.regenerateSeenDinnerIds ?? []), recipe.id]),
    ].sort();
    const nextPlan = clearConfirmation({
      ...plan,
      dinners,
      regenerateSeenDinnerIds,
    });
    await upsertWeekPlan(nextPlan);
    return { plan: nextPlan, aiDinnerName: recipe.name };
  } catch (err) {
    const message = err instanceof Error ? err.message : "AI dinner invent failed";
    return {
      plan,
      aiDinnerFailed: true,
      // Include model id so production failures are diagnosable from the UI/API.
      aiDinnerError: `${WORKERS_AI_TEXT_MODEL}: ${message}`,
    };
  }
}

export async function regenerateCurrentPlan(
  locks: Locks,
  preferences?: WeekPreferences
): Promise<RegeneratePlanResult> {
  const weekOf = weekStartISO();
  const settings = await getSettings();
  const prefs = preferences ?? {
    cookEffortTarget: settings.cookEffortTarget,
    noveltyTarget: settings.noveltyTarget,
  };
  const plan = await buildPlan(weekOf, locks, prefs, {
    avoidCurrentUnlocked: true,
  });
  const withAi = await injectAiDinnerIntoPlan(plan, locks, prefs);
  const resolved = await resolvePlan(withAi.plan);
  return {
    ...resolved,
    ...(withAi.aiDinnerName ? { aiDinnerName: withAi.aiDinnerName } : {}),
    ...(withAi.aiDinnerFailed ? { aiDinnerFailed: true } : {}),
    ...(withAi.aiDinnerError ? { aiDinnerError: withAi.aiDinnerError } : {}),
  };
}

/** Explicit mutation: mark this week's plan as reviewed and finalized. */
export async function confirmCurrentPlan(): Promise<ResolvedWeekPlan> {
  const weekOf = weekStartISO();
  const existing = await getWeekPlan(weekOf);
  if (!existing) {
    throw new PlanNotFoundError(weekOf);
  }
  const confirmed = markPlanConfirmed(existing, new Date().toISOString());
  await upsertWeekPlan(confirmed);
  return resolvePlan(confirmed);
}

/**
 * Explicit mutation: put a catalog recipe on this week's menu and lock it in.
 * Dinners take the first unlocked slot; lunches replace the matching lunch pick.
 * Creates this week's plan first when it doesn't exist yet.
 */
export async function addRecipeToCurrentWeek(
  recipeId: string
): Promise<ResolvedWeekPlan> {
  const weekOf = weekStartISO();
  let existing = await getWeekPlan(weekOf);
  if (!existing) {
    await ensureCurrentPlan();
    existing = await getWeekPlan(weekOf);
    if (!existing) {
      throw new PlanNotFoundError(weekOf);
    }
  }

  const catalog = await listCatalogRecipes();
  const recipe = catalog.find((item) => item.id === recipeId);
  if (!recipe || recipe.status === "archived") {
    throw new Error(`Invalid recipeId: no active recipe with id ${recipeId}`);
  }

  if (recipe.kind === "girl_lunch" || recipe.kind === "boy_lunch") {
    const field = recipe.kind === "girl_lunch" ? "girlLunch" : "boyLunch";
    const plan = clearConfirmation({
      ...existing,
      [field]: recipe.id,
      locks: { ...existing.locks, [field]: recipe.id },
    });
    await upsertWeekPlan(plan);
    return resolvePlan(plan);
  }

  // Already on the menu: just lock its slot so regenerate keeps it.
  const existingIndex = existing.dinners.findIndex(
    (slot) => slot.type === "recipe" && slot.recipeId === recipe.id
  );
  const targetIndex =
    existingIndex >= 0
      ? existingIndex
      : existing.locks.dinners.findIndex((lockId) => lockId === null);
  if (targetIndex < 0) {
    throw new Error(
      "All dinner slots are locked — unlock one on the week page to add this recipe"
    );
  }

  const dinners = existing.dinners.map((slot, i) =>
    i === targetIndex ? ({ type: "recipe", recipeId: recipe.id } as DinnerSlot) : slot
  );
  const dinnerLocks = existing.locks.dinners.map((lockId, i) =>
    i === targetIndex ? recipe.id : lockId
  );

  const plan = clearConfirmation({
    ...existing,
    dinners,
    locks: { ...existing.locks, dinners: dinnerLocks },
  });
  await upsertWeekPlan(plan);
  return resolvePlan(plan);
}

/**
 * Explicit mutation: type in an ad hoc dinner for a slot and lock it.
 * Customs are never written to the recipe catalog and never enter the avoid-set.
 */
export async function setCustomDinnerForCurrentWeek(
  input: CustomDinnerInput
): Promise<ResolvedWeekPlan> {
  const weekOf = weekStartISO();
  const existing = await getWeekPlan(weekOf);
  if (!existing) {
    throw new PlanNotFoundError(weekOf);
  }
  if (input.index < 0 || input.index >= existing.dinners.length) {
    throw new Error(`Invalid index: dinner slot ${input.index} does not exist`);
  }

  const custom: CustomDinner = {
    id: `custom:${randomUUID()}`,
    name: input.name,
    ingredients: input.ingredients,
    ...(input.cookMinutes !== undefined ? { cookMinutes: input.cookMinutes } : {}),
    ...(input.protein !== undefined ? { protein: input.protein } : {}),
  };
  const customSlot: DinnerSlot = { type: "custom", custom };

  const dinners = existing.dinners.map((slot, i) => (i === input.index ? customSlot : slot));
  const dinnerLocks = existing.locks.dinners.map((lockId, i) =>
    i === input.index ? dinnerSlotId(customSlot) : lockId
  );

  const plan = clearConfirmation({
    ...existing,
    dinners,
    locks: { ...existing.locks, dinners: dinnerLocks },
  });
  await upsertWeekPlan(plan);
  return resolvePlan(plan);
}
