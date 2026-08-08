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
