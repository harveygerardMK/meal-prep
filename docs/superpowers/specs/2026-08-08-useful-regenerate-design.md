# Useful Regenerate Design

## Problem

Regenerate mostly reshuffles the same catalog dinners. Scores are nearly flat, AI invent often fails silently, and UI copy frames the action as a reshuffle.

## Goal

One Regenerate action that:
1. Produces a meaningfully different catalog week for unlocked dinners
2. Always attempts one AI dinner inject and reports success or failure honestly

## Behavior

### Catalog selection (regenerate only)

- Hard-avoid current unlocked dinner IDs (fallback only if the pool would otherwise be empty)
- Boost effective `noveltyTarget` by +1 (capped at 5) for the regenerate pick
- Prefer never-served dinners via score bonus using full history
- Enforce at least `min(unlockedCount, 2)` unlocked dinner ID changes when alternatives exist

### AI

- Keep one invent into the first unlocked dinner slot
- Surface `aiDinnerFailed` in the week page status

### UX copy

- Confirm: replace unlocked dinners + try one AI suggestion
- Busy: "Updating…"
- Status distinguishes AI success, AI failure with catalog update, and no-change cases

## Out of scope

Per-slot regenerate, diet/cuisine prefs, multi-AI invent, full catalog rescoring.
