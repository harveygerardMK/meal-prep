# Useful Regenerate Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Make Regenerate produce different unlocked dinners and honestly report AI invent outcomes.

**Architecture:** Extend dinner scoring/picking with regenerate-only options (hard avoid, novelty boost, underuse, min changes); keep AI inject; update week-page status/copy.

**Tech Stack:** TypeScript, Vitest, Next.js app router API.

## File map

- `lib/planning/scoreRecipe.ts` — underuse score bonus
- `lib/planSelection.ts` — hard avoid + min-change enforcement
- `lib/planGenerator.ts` — wire regenerate options + served IDs + novelty boost
- `app/page.tsx` — UX copy + `aiDinnerFailed` status
- Matching `*.test.ts` files

## Tasks

### Task 1: Underuse scoring

- [ ] Failing test: never-served dinner scores better than served twin
- [ ] Implement `servedIds` bonus in `scoreDinnerCandidate`
- [ ] Pass

### Task 2: Hard avoid + min changes in `pickDinners`

- [ ] Failing tests for hard avoid and min unlocked changes
- [ ] Implement options bag; keep existing call sites working
- [ ] Pass

### Task 3: Wire `buildPlan` / regenerate

- [ ] Novelty boost + served IDs + hard avoid current unlocked
- [ ] Tests via existing planSelection / score tests; regenerate path smoke if needed

### Task 4: UI

- [ ] Update regenerate status/copy for AI failure and non-reshuffle language

### Task 5: Verify

- [ ] Run targeted vitest suites and fix regressions
