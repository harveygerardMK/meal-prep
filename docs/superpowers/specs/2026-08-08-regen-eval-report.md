# Regenerate evaluation (10 rounds) + recursive invent-prompt review

## Method

1. Ran offline catalog regenerate harness (`scripts/regen-eval.mjs`) 10 times with the new picker (hard-avoid, novelty boost, underuse, min-change).
2. For each round, invented one AI dinner against the evolving `inventDinnerPrompt`, scored quality/creativity, then edited the prompt (recursive review).
3. Applied the final prompt to [`lib/ai/prompts.ts`](../../lib/ai/prompts.ts) and excluded meta meals (e.g. Leftovers Night) from regenerate catalog picks.

Full invent transcript: `/opt/cursor/artifacts/invent-prompt-eval-report.md`  
Catalog dump: `/opt/cursor/artifacts/regen-eval-catalog.json`

## Catalog regenerate findings

| Round | Dinners | Unique proteins | Favorites | Overlap w/ prev |
|------:|---------|----------------:|----------:|----------------:|
| 1 | Salmon, Turkish Pasta, Leftovers Night, Fajitas | 4 | 2 | 0 |
| 2 | Shrimp Scampi, Burrito Bowls, Lettuce Wraps, Szechuan Noodles | 4 | 3 | 0 |
| 3 | Tilapia, Spaghetti, Mezze Bowl, Chicken Caesar | 4 | 3 | 0 |
| 4 | Salmon, Gnocchi Sausage, Sesame Chicken, Sloppy Joes | 4 | 3 | 0 |
| 5 | Shrimp Scampi, Carne Asada, Pork Tenderloin, Chicken Picatta | 4 | 3 | 0 |
| 6 | Salmon, Cacio e Pepe, Keema, Shoyu Chicken | 4 | 3 | 0 |
| 7 | Shrimp Scampi, Tacos, Enchiladas, Leftovers Night | 4 | 2 | 0 |
| 8 | Salmon, Flank Steak, Thai Meatball Soup, Lemon Butter Chicken | 4 | 3 | 0 |
| 9 | Shrimp Scampi, Steak Potatoes, Chicken Noodle Soup, Leftovers | 4 | 2 | 0 |
| 10 | Salmon, Beef & Broccoli, Corn Chowder, Garlic Ramen | 4 | 3 | 0 |

**What worked:** zero unlocked overlap vs prior regenerate; protein variety within each week.

**What still hurt quality:**
- Slot 1 alternated salmon ↔ shrimp almost every round
- Leftovers Night appeared in 3/10 weeks (meta filler)
- Catalog still favorite-heavy (~2–3 favorites per week)

## Invent rounds (avg Quality 8.4 / Creativity 7.1)

| Round | Invent | Q | C |
|------:|--------|--:|--:|
| 1 | Chickpea Coconut Curry with Rice | 8 | 7 |
| 2 | Maple Dijon Sheet-Pan Chicken | 9 | 6 |
| 3 | One-Pan Pesto Chicken Pasta | 8 | 5 |
| 4 | Skillet Pork Chops with Apples | 8 | 8 |
| 5 | Crispy Tofu Broccoli Stir-Fry | 9 | 8 |
| 6 | Sausage White Bean Skillet | 9 | 7 |
| 7 | Creamy Tomato Tortellini | 8 | 6 |
| 8 | Kimchi Egg Fried Rice | 7 | 9 |
| 9 | Turkey Burgers with Oven Fries | 9 | 7 |
| 10 | Harissa Chicken Couscous | 9 | 8 |

## Recursive prompt changes kept

- Serves 4; honest end-to-end cook time
- Hard-ban meta meals + bare generic names
- Trivial-variation = protein+method / sauce family / cuisine lane
- Diversify protein when avoids cluster
- Complete plate (protein + veg + starch); ≤14 ingredients; ≤1 specialty
- GOOD/BAD examples for small models (llama-3.1-8b)
- Method tags + concrete instruction cues

## Follow-ups not done here

- Rebalance seed catalog effort/novelty / reduce blanket `favorite` tags
- Soften slot-1 fish bias (protein rotation across regenerates)
