import { scoreDinnerCandidate } from "./planning/scoreRecipe";
import type { Dinner, LunchOption, WeekPreferences } from "./types";

export function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export type PickDinnersOptions = {
  /** Never pick these unless the catalog would otherwise leave a slot empty. */
  hardAvoidIds?: Set<string>;
  /** Recipe ids previously served — unused candidates get a score bonus. */
  servedIds?: Set<string>;
  /** Prior unlocked slot recipe ids; used with minUnlockedChanges. */
  previousUnlockedIds?: string[];
  /** Require at least this many unlocked slots to change when alternatives exist. */
  minUnlockedChanges?: number;
  /** Skip leftovers/meta placeholder meals when fresher recipes remain. */
  excludeMetaMeals?: boolean;
};

function isMetaDinner(dinner: Dinner): boolean {
  const tags = new Set((dinner.tags ?? []).map((tag) => tag.toLowerCase()));
  if (tags.has("leftovers")) return true;
  if (dinner.id === "leftovers-night") return true;
  if ((dinner.ingredients?.length ?? 0) === 0 && tags.has("no-cook")) return true;
  return false;
}

/**
 * Sort by score (lower better), then shuffle within equal-score ties so
 * regenerate is not deterministic when the catalog is mostly 3/3.
 */
function rankDinners(
  dinners: Dinner[],
  preferences: WeekPreferences,
  avoidIds: Set<string>,
  monthIndex: number | undefined,
  pickedSoFar: Dinner[],
  servedIds?: Set<string>
): Dinner[] {
  const scored = dinners.map((dinner) => ({
    dinner,
    score: scoreDinnerCandidate(
      dinner,
      preferences,
      avoidIds,
      monthIndex,
      pickedSoFar,
      servedIds
    ),
  }));
  scored.sort(
    (a, b) => a.score - b.score || a.dinner.id.localeCompare(b.dinner.id)
  );

  const ranked: Dinner[] = [];
  let i = 0;
  while (i < scored.length) {
    let j = i + 1;
    while (j < scored.length && scored[j].score === scored[i].score) j += 1;
    ranked.push(...shuffle(scored.slice(i, j).map((entry) => entry.dinner)));
    i = j;
  }
  return ranked;
}

function dinnersFromIds(allDinners: Dinner[], ids: string[]): Dinner[] {
  const byId = new Map(allDinners.map((dinner) => [dinner.id, dinner]));
  return ids
    .filter(Boolean)
    .map((id) => byId.get(id))
    .filter((dinner): dinner is Dinner => Boolean(dinner));
}

function chooseDinner(
  ranked: Dinner[],
  usedProteins: Set<string>
): Dinner | undefined {
  return ranked.find((d) => !usedProteins.has(d.protein)) ?? ranked[0];
}

function ensureMinUnlockedChanges(
  result: string[],
  locked: (string | null)[],
  allDinners: Dinner[],
  maxCookMinutes: number,
  avoidIds: Set<string>,
  preferences: WeekPreferences,
  monthIndex: number | undefined,
  opts: PickDinnersOptions
): void {
  const previous = opts.previousUnlockedIds;
  const minChanges = opts.minUnlockedChanges ?? 0;
  if (!previous || minChanges <= 0) return;

  const unlockedIndexes = result
    .map((_, index) => index)
    .filter((index) => !locked[index]);
  if (unlockedIndexes.length === 0) return;

  const hardAvoid = opts.hardAvoidIds ?? new Set<string>();
  const withinTime = allDinners.filter((d) => d.cookMinutes <= maxCookMinutes);

  const changedCount = () =>
    unlockedIndexes.filter((index) => {
      const prev = previous[index];
      return prev && result[index] && result[index] !== prev;
    }).length;

  let needed = Math.min(minChanges, unlockedIndexes.length) - changedCount();
  if (needed <= 0) return;

  for (const index of unlockedIndexes) {
    if (needed <= 0) break;
    const prev = previous[index];
    if (!prev || result[index] !== prev) continue;

    const usedIds = new Set(result.filter(Boolean));
    usedIds.delete(result[index]);
    const usedProteins = new Set(
      dinnersFromIds(allDinners, result.filter((_, i) => i !== index && Boolean(result[i]))).map(
        (d) => d.protein
      )
    );
    const pickedSoFar = dinnersFromIds(
      allDinners,
      result.map((id, i) => (i === index ? "" : id))
    );

    const candidates = rankDinners(
      withinTime.filter(
        (d) => !usedIds.has(d.id) && !hardAvoid.has(d.id) && d.id !== prev
      ),
      preferences,
      avoidIds,
      monthIndex,
      pickedSoFar,
      opts.servedIds
    );
    const lastResort = rankDinners(
      withinTime.filter((d) => !usedIds.has(d.id) && d.id !== prev),
      preferences,
      avoidIds,
      monthIndex,
      pickedSoFar,
      opts.servedIds
    );
    const replacement = chooseDinner(candidates, usedProteins) ?? chooseDinner(lastResort, usedProteins);
    if (!replacement) continue;
    result[index] = replacement.id;
    needed -= 1;
  }
}

export function pickDinners(
  allDinners: Dinner[],
  count: number,
  maxCookMinutes: number,
  avoidIds: Set<string>,
  locked: (string | null)[],
  preferences: WeekPreferences = { cookEffortTarget: 3, noveltyTarget: 3 },
  priorityIds: string[] = [],
  monthIndex?: number,
  opts: PickDinnersOptions = {}
): string[] {
  const result: string[] = locked.slice(0, count).map((id) => id ?? "");
  while (result.length < count) result.push("");

  const hardAvoid = opts.hardAvoidIds ?? new Set<string>();
  const usedProteins = new Set<string>();
  const usedIds = new Set<string>();
  for (const id of result) {
    if (!id) continue;
    const d = allDinners.find((x) => x.id === id);
    if (d) {
      usedProteins.add(d.protein);
      usedIds.add(d.id);
    }
  }

  // Fill empty slots with queued/priority recipes first (still respecting cook time).
  for (const priorityId of priorityIds) {
    const emptyIndex = result.findIndex((id) => !id);
    if (emptyIndex < 0) break;
    if (usedIds.has(priorityId)) continue;
    const dinner = allDinners.find(
      (item) => item.id === priorityId && item.cookMinutes <= maxCookMinutes
    );
    if (!dinner) continue;
    result[emptyIndex] = dinner.id;
    usedIds.add(dinner.id);
    usedProteins.add(dinner.protein);
  }

  const withinTime = allDinners.filter((d) => d.cookMinutes <= maxCookMinutes);
  const pool =
    opts.excludeMetaMeals === true
      ? withinTime.filter((d) => !isMetaDinner(d))
      : withinTime;
  // If meta exclusion empties the catalog, fall back so slots still fill.
  const candidatePool = pool.length > 0 ? pool : withinTime;

  for (let i = 0; i < count; i++) {
    if (result[i]) continue;

    const pickedSoFar = dinnersFromIds(allDinners, result);
    const fresh = rankDinners(
      candidatePool.filter(
        (d) => !avoidIds.has(d.id) && !usedIds.has(d.id) && !hardAvoid.has(d.id)
      ),
      preferences,
      avoidIds,
      monthIndex,
      pickedSoFar,
      opts.servedIds
    );
    // Soft-avoid fallback: allow recent meals, but still skip hard-avoided currents.
    const softFallback = rankDinners(
      candidatePool.filter((d) => !usedIds.has(d.id) && !hardAvoid.has(d.id)),
      preferences,
      avoidIds,
      monthIndex,
      pickedSoFar,
      opts.servedIds
    );
    // Last resort only when hard-avoid would leave the slot empty.
    const lastResort = rankDinners(
      candidatePool.filter((d) => !usedIds.has(d.id)),
      preferences,
      avoidIds,
      monthIndex,
      pickedSoFar,
      opts.servedIds
    );

    const choice =
      chooseDinner(fresh, usedProteins) ??
      chooseDinner(softFallback, usedProteins) ??
      chooseDinner(lastResort, usedProteins);

    if (!choice) continue;

    result[i] = choice.id;
    usedProteins.add(choice.protein);
    usedIds.add(choice.id);
  }

  ensureMinUnlockedChanges(
    result,
    locked,
    candidatePool,
    maxCookMinutes,
    avoidIds,
    preferences,
    monthIndex,
    opts
  );

  return result;
}

export function pickLunch(
  options: LunchOption[],
  avoidIds: Set<string>,
  locked: string | null
): string {
  if (locked) return locked;
  if (options.length === 0) {
    throw new Error("No lunch options available to pick from");
  }
  const fresh = options.filter((o) => !avoidIds.has(o.id));
  const pool = fresh.length > 0 ? fresh : options;
  return pool[Math.floor(Math.random() * pool.length)].id;
}
