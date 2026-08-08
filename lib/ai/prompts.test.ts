import { describe, expect, it } from "vitest";
import { inventDinnerPrompt } from "./prompts";

describe("inventDinnerPrompt", () => {
  it("includes hard bans and completeness rules from recursive prompt review", () => {
    const prompt = inventDinnerPrompt({
      avoidNames: ["Shrimp Scampi", "Leftovers Night"],
      maxCookMinutes: 40,
      preferences: { cookEffortTarget: 3, noveltyTarget: 3 },
    });

    expect(prompt).toContain("serves 4");
    expect(prompt).toContain("No meta meals");
    expect(prompt).toContain("trivial variation");
    expect(prompt).toContain("protein + vegetable + starch");
    expect(prompt).toContain("Harissa Chicken Couscous");
    expect(prompt).toContain("Shrimp Scampi");
    expect(prompt).toContain("cookMinutes");
    expect(prompt).toContain("40");
  });
});
