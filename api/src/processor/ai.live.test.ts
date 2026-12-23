import Anthropic from "@anthropic-ai/sdk";
import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { ClaudeAi } from "./ai.js";
import { imageForClaude } from "./thumbnails.js";

/**
 * Calls the real Claude API (a few cents' worth of Haiku). Opt in with CLAUDE_LIVE_TEST=1, signed in
 * with `ant auth login` or with ANTHROPIC_API_KEY set. CI never runs it.
 */
describe.skipIf(process.env.CLAUDE_LIVE_TEST !== "1")("Claude, live", () => {
  const ai = new ClaudeAi(new Anthropic(), process.env.AI_MODEL ?? "claude-haiku-5-5");

  it("reads the words in an image and describes it", { timeout: 60_000 }, async () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="500"><rect width="100%" height="100%" fill="#fffbe8"/>
      <text x="60" y="140" font-family="Helvetica" font-size="64">Happy Birthday Grandma!</text>
      <text x="60" y="260" font-family="Helvetica" font-size="48">Love, Sam — age 7</text>
      <circle cx="720" cy="380" r="70" fill="#f5c400"/></svg>`;
    const png = await sharp(Buffer.from(svg)).png().toBuffer();
    const result = await ai.describe({ kind: "image", name: "card.png", jpeg: await imageForClaude(new Uint8Array(png)) });
    expect(result.text.toLowerCase()).toContain("happy birthday grandma");
    expect(result.description.length).toBeGreaterThan(10);
    expect(result.tags.length).toBeGreaterThan(0);
  });

  it("describes a document from its text", { timeout: 60_000 }, async () => {
    const result = await ai.describe({ kind: "text", name: "recipe.txt", text: "Grandma's lemon bars. Crust: 1 cup butter, 2 cups flour. Filling: 4 eggs, 2 cups sugar, juice of 2 lemons. Bake 20 minutes at 350." });
    expect(result.text).toBe("");
    expect(result.tags.join(" ")).toMatch(/recipe|lemon|baking|dessert/);
  });
});
