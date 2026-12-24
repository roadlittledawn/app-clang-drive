import Anthropic from "@anthropic-ai/sdk";
import { type Db } from "mongodb";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { startTestMongo } from "../test/mongo.js";
import { scannedPdf } from "../test/fixtures.js";
import { AiBudget, clean, ClaudeAi, isTransientAiError, keyedAi, type AiClient } from "./ai.js";
import { pdfChunks } from "./pdf-chunks.js";
import { claudeSize } from "./thumbnails.js";

describe("clean", () => {
  it("keeps a short description and distinct short lowercase tags", () => {
    expect(clean({ description: "  A drawing. ", tags: ["Birthday", "birthday", " School  Work ", "", 3, "x".repeat(41)], text: " hi " })).toEqual({
      description: "A drawing.",
      tags: ["birthday", "school work"],
      text: "hi",
    });
    expect(clean(null)).toEqual({ description: "", tags: [], text: "" });
  });
});

describe("claudeSize", () => {
  it("fits Claude's long edge and visual-token limits, and never enlarges", () => {
    expect(claudeSize(800, 600)).toEqual({ width: 800, height: 600 });
    const big = claudeSize(6000, 4000);
    expect(Math.ceil(big.width / 28) * Math.ceil(big.height / 28)).toBeLessThanOrEqual(4784);
    expect(big.width).toBeGreaterThan(2000);
    expect(claudeSize(10000, 500).width).toBeLessThanOrEqual(2576);
  });
});

describe("pdfChunks", () => {
  it("splits into runs of 20 pages, up to 200", async () => {
    const { chunks, totalPages } = await pdfChunks(await scannedPdf(45), 20, 200);
    expect(totalPages).toBe(45);
    expect(chunks.map((c) => [c.firstPage, c.pages])).toEqual([[1, 20], [21, 20], [41, 5]]);
    expect((await pdfChunks(await scannedPdf(30), 20, 25)).chunks.map((c) => c.pages)).toEqual([20, 5]);
  });
});

describe("ClaudeAi", () => {
  type Req = Anthropic.MessageCreateParams;
  const fake = (reply: Partial<Anthropic.Message>) => {
    const requests: Req[] = [];
    const client = {
      messages: {
        stream: (req: Req) => {
          requests.push(req);
          return { finalMessage: async () => ({ stop_reason: "end_turn", content: [], ...reply }) };
        },
      },
    } as unknown as Anthropic;
    return { ai: new ClaudeAi(client, "claude-haiku-5-5"), requests };
  };
  const json = (o: object) => ({ content: [{ type: "text", text: JSON.stringify(o) }] as Anthropic.ContentBlock[] });

  it("asks with a cached system prompt and a JSON schema, and reads the answer", async () => {
    const { ai, requests } = fake(json({ description: "A letter.", tags: ["letter"], text: "" }));
    expect(await ai.describe({ kind: "text", name: "a.txt", text: "x".repeat(30_000) })).toEqual({ description: "A letter.", tags: ["letter"], text: "" });
    const req = requests[0]!;
    expect(req.model).toBe("claude-haiku-5-5");
    expect((req.system as Anthropic.TextBlockParam[])[0]!.cache_control).toEqual({ type: "ephemeral" });
    expect(req.output_config).toMatchObject({ effort: "low", format: { type: "json_schema" } });
    // Text input has no text field to fill (it was copying the document), and room to think.
    const schema = (req.output_config as unknown as { format: { schema: { properties: object; required: string[] } } }).format.schema;
    expect(Object.keys(schema.properties)).toEqual(["description", "tags"]);
    expect(schema.required).toEqual(["description", "tags"]);
    expect(req.max_tokens).toBe(8000);
    // Only the first 20k characters are sent.
    const text = ((req.messages[0]!.content as Anthropic.ContentBlockParam[])[0] as Anthropic.TextBlockParam).text;
    expect(text.length).toBeLessThan(20_200);
  });

  it("sends images and PDF pages as blocks before the ask", async () => {
    const { ai, requests } = fake(json({ description: "d", tags: [], text: "Hello" }));
    await ai.describe({ kind: "image", name: "a.png", jpeg: new Uint8Array([1, 2]) });
    const imageSchema = (requests[0]!.output_config as unknown as { format: { schema: { required: string[] } } }).format.schema;
    expect(imageSchema.required).toContain("text");
    await ai.describe({ kind: "pdf", name: "a.pdf", pdf: new Uint8Array([3]), firstPage: 21, pages: 20 });
    const [img, pdf] = requests.map((r) => r.messages[0]!.content as Anthropic.ContentBlockParam[]);
    expect(img![0]).toMatchObject({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: "AQI=" } });
    expect(pdf![0]).toMatchObject({ type: "document", source: { media_type: "application/pdf" } });
    expect((pdf![1] as Anthropic.TextBlockParam).text).toContain("pages 21–40");
  });

  it("treats a refusal, a cut-off or a schema failure as unusable, not worth retrying", async () => {
    for (const stop_reason of ["refusal", "max_tokens", "schema_enforcement_failed"] as const) {
      await expect(fake({ stop_reason }).ai.describe({ kind: "text", name: "a", text: "b" })).rejects.toThrow(`Claude stopped: ${stop_reason}`);
    }
    expect(isTransientAiError(new Anthropic.APIConnectionError({ message: "x" }))).toBe(true);
    expect(isTransientAiError(new Error("x"))).toBe(false);
  });
});

describe("AiBudget (N6)", () => {
  let mongo: Awaited<ReturnType<typeof startTestMongo>>;
  let db: Db;
  beforeAll(async () => {
    mongo = await startTestMongo();
  });
  afterAll(async () => {
    await mongo.stop();
  });
  beforeEach(async () => {
    db = await mongo.freshDb();
  });

  it("allows the monthly limit, even with calls at once, then refuses until next month", async () => {
    let now = new Date("2027-01-31T23:00:00Z");
    const budget = new AiBudget(async () => db, 5, () => now);
    const results = await Promise.all(Array.from({ length: 8 }, () => budget.reserve()));
    expect(results.filter(Boolean)).toHaveLength(5);
    expect(await budget.reserve()).toBe(false);
    expect(await budget.used()).toBe(5);
    now = new Date("2027-02-01T00:30:00Z");
    expect(await budget.reserve()).toBe(true);
  });
});

describe("keyedAi", () => {
  const input = { kind: "text" as const, name: "a.txt", text: "hi" };
  const result = { description: "d", tags: [], text: "" };
  const rejected = () => new Anthropic.AuthenticationError(401, { type: "error" }, "invalid x-api-key", new Headers());
  const notFound = () => Object.assign(new Error("missing"), { name: "ParameterNotFound" });

  it("rereads the key when Claude rejects it, and retries the call once with the new one", async () => {
    const keys = ["old", "new"];
    const calls: string[] = [];
    const ai = keyedAi(
      async () => keys[0]!,
      (key): AiClient => ({ describe: async () => (calls.push(key), key === "old" ? Promise.reject(rejected()) : result) }),
    );
    await expect(ai.describe(input)).rejects.toBeInstanceOf(Anthropic.AuthenticationError); // same key: no retry
    expect(calls).toEqual(["old"]);
    keys.shift();
    await expect(ai.describe(input)).resolves.toEqual(result);
    expect(calls).toEqual(["old", "old", "new"]);
    await ai.describe(input);
    expect(calls).toEqual(["old", "old", "new", "new"]);
  });

  it("looks for a missing key at most every 10 minutes", async () => {
    let t = 0;
    let reads = 0;
    let stored = false;
    const ai = keyedAi(
      async () => (reads++, stored ? "k" : Promise.reject(notFound())),
      () => ({ describe: async () => result }),
      () => t,
    );
    expect(await ai.ready!()).toBe(false);
    stored = true;
    t = 9 * 60_000;
    expect(await ai.ready!()).toBe(false);
    expect(reads).toBe(1);
    t = 10 * 60_000;
    expect(await ai.ready!()).toBe(true);
    await expect(ai.describe(input)).resolves.toEqual(result);
    expect(reads).toBe(2);
  });
});
