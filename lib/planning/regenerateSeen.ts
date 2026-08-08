import type { DinnerSlot, Locks, WeekPlan } from "@/lib/types";

/** Recipe ids from unlocked dinner slots on a plan. */
export function unlockedRecipeIds(
  dinners: DinnerSlot[],
  locks: Locks
): string[] {
  const ids: string[] = [];
  dinners.forEach((slot, index) => {
    if (locks.dinners[index] != null) return;
    if (slot.type === "recipe") ids.push(slot.recipeId);
  });
  return ids;
}

/**
 * Ids to hard-avoid on regenerate: prior same-week regenerate results plus
 * the current unlocked meals. Without this, rapid regenerates oscillate A↔B
 * because upsert overwrites the week and only the latest set is avoided.
 */
export function regenerateHardAvoidIds(
  existingWeek: WeekPlan | undefined,
  locks: Locks
): Set<string> {
  const ids = new Set<string>(existingWeek?.regenerateSeenDinnerIds ?? []);
  if (!existingWeek) return ids;
  for (const id of unlockedRecipeIds(existingWeek.dinners, locks)) {
    ids.add(id);
  }
  return ids;
}

/**
 * When the avoid set has eaten most of the catalog, keep only the current
 * unlocked meals so regenerate can explore again instead of last-resort
 * reshuffling the same high-scoring leftovers.
 */
export function trimHardAvoidForPool(
  hardAvoid: Set<string>,
  catalogSize: number,
  slotsNeeded: number,
  currentUnlocked: string[]
): Set<string> {
  const minFresh = Math.max(slotsNeeded * 2, 8);
  if (catalogSize - hardAvoid.size >= minFresh) return hardAvoid;
  return new Set(currentUnlocked);
}

/** Merge previous seen + outgoing unlocked + newly picked recipe ids. */
export function nextRegenerateSeenDinnerIds(
  existingWeek: WeekPlan | undefined,
  locks: Locks,
  nextDinnerIds: string[]
): string[] {
  const seen = new Set<string>(existingWeek?.regenerateSeenDinnerIds ?? []);
  if (existingWeek) {
    for (const id of unlockedRecipeIds(existingWeek.dinners, locks)) {
      seen.add(id);
    }
  }
  for (const id of nextDinnerIds) {
    if (id) seen.add(id);
  }
  return [...seen].sort();
}
