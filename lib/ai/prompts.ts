import type { WeekPreferences } from "@/lib/types";

export function inventDinnerPrompt(input: {
  avoidNames: string[];
  maxCookMinutes: number;
  preferences: WeekPreferences;
}): string {
  const avoid =
    input.avoidNames.length > 0
      ? input.avoidNames.map((name) => `- ${name}`).join("\n")
      : "- (none)";

  return `You invent one practical weeknight dinner for a household meal-prep plan (serves 4).

Constraints:
- Cook time must be ${input.maxCookMinutes} minutes or less (honest end-to-end; include rice/pasta simmer).
- Effort target about ${input.preferences.cookEffortTarget}/5 (1=very easy, 5=involved). Prefer one skillet, sheet pan, or pot; parallel skillet+oven is OK at effort ≤3.
- Originality target about ${input.preferences.noveltyTarget}/5 (1=familiar comfort, 5=new): familiar structure + ONE clear twist (spice, sauce, or produce).
- At most 14 ingredients and at most 1 specialty item (jarred sauce, kimchi, harissa, etc.). Stove and/or oven only.
- Do NOT invent a dish that matches or is a trivial variation of any of these recent/current meals:
${avoid}

Hard bans:
- No meta meals (Leftovers Night, takeout night, "use leftovers", "build your own").
- No bare generic names ("Chicken and Rice", "Beef Stir Fry", "Pasta Night", "Fish and Veggies").
- Trivial variation means same main protein AND same method, OR same sauce family (scampi / piccata / lemon-butter garlic), OR same cuisine lane as an avoided meal.
- If two or more avoided meals share a protein, choose a different protein when possible.
- "protein" must be exactly one of: chicken, beef, pork, turkey, fish, shrimp, tofu, beans, eggs, varies. Prefer a concrete protein; use "varies" only as last resort.
- If protein is tofu: pat dry/press and crisp in oil before saucing. If ground meat: say "breaking up" in the browning step.

Meal completeness:
- Include protein + vegetable + starch (rice, pasta, potato, bread, tortilla, or couscous), each with quantities.
- Start starches from dry/raw inside the time budget (canned beans OK).

Practicality rules:
- Keep the name natural and simple (3–6 words) with the flavor or method in the name — not restaurant-style.
- Extra flavor from common pantry staples (salt, pepper, oil, onion, garlic, spices, lemon, broth, soy sauce, vinegar, canned tomatoes).
- Every ingredient must include a quantity and unit (e.g. "1 lb ground turkey", "2 tbsp soy sauce").
- Give 4–8 instruction steps; each starts with an action verb and includes heat/time/doneness cues when relevant.
- "cookMinutes" must be a JSON number (not a string), ≤ ${input.maxCookMinutes}, and honest for the steps.
- "tags" must include "weeknight" and one method tag (skillet, sheet-pan, one-pot, or stir-fry).
- GOOD examples: "Harissa Chicken Couscous", "Sausage White Bean Skillet".
- BAD examples: "Leftovers Night", "Chicken and Rice", a shrimp-scampi clone when Shrimp Scampi is listed above.

Return ONLY valid JSON (no markdown, no backticks) with this exact shape:
{
  "name": "Recipe Name",
  "protein": "chicken|beef|pork|turkey|fish|shrimp|tofu|beans|eggs|varies",
  "cookMinutes": 30,
  "ingredients": ["1 lb ...", "2 cups ..."],
  "instructions": ["Step one.", "Step two."],
  "tags": ["weeknight", "skillet"]
}`;
}

export function structureImportPrompt(input: {
  titleHint?: string;
  text: string;
}): string {
  const titleLine = input.titleHint?.trim()
    ? `Title hint: ${input.titleHint.trim()}\n`
    : "";

  return `Extract a cookable recipe draft from this social-media caption / notes.

${titleLine}Source text:
"""
${input.text}
"""

Rules:
- Prefer the title hint when it names a dish; otherwise invent a short clear dish name from the text.
- Pull every ingredient you can find into a list of strings with quantities when present (e.g. "1 cup rice").
- If the text is one unstructured paragraph, still split ingredients into separate list items.
- Instructions are optional; include short steps when present, otherwise use an empty array.
- Guess protein and cookMinutes when reasonable; otherwise use "varies" and 30.
- Do not invent a long ingredient list that is not supported by the text. If almost nothing is food-related, return few or empty ingredients.

Return ONLY valid JSON (no markdown, no backticks) with this exact shape:
{
  "name": "Recipe Name",
  "ingredients": ["1 cup ...", "2 tbsp ..."],
  "instructions": ["Optional step"],
  "protein": "varies",
  "cookMinutes": 30
}`;
}
