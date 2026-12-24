import Anthropic from "@anthropic-ai/sdk";
import type { Db } from "mongodb";

/** What Claude is asked to look at: a document's text, an image, or a run of scanned PDF pages. */
export type AiInput =
  | { kind: "text"; name: string; text: string }
  | { kind: "image"; name: string; jpeg: Uint8Array }
  | { kind: "pdf"; name: string; pdf: Uint8Array; firstPage: number; pages: number };

export interface AiResult {
  /** One or two sentences about the file. */
  description: string;
  tags: string[];
  /** Text read from the image or pages (OCR); empty for text input. */
  text: string;
}

/** Claude declined, or its answer couldn't be used: retrying won't help, so the file goes on without AI. */
export class AiUnusableError extends Error {}

export interface AiClient {
  describe(input: AiInput): Promise<AiResult>;
  /** False when the client can't be used at all (no API key stored): the AI step counts as off. */
  ready?(): Promise<boolean>;
}

/** How many characters of a document's text Claude reads to describe it. */
export const DESCRIBE_CHARS = 20_000;
/** Most Claude calls for one file, OCR chunks included. */
export const MAX_CALLS_PER_FILE = 10;
/** Scanned PDFs: pages per call and in all. */
export const PDF_CHUNK_PAGES = 20;
export const MAX_OCR_PAGES = 200;

const SCHEMA = {
  type: "object",
  properties: {
    description: { type: "string", description: "One or two plain sentences saying what this is." },
    tags: { type: "array", items: { type: "string" }, description: "3 to 8 short lowercase tags." },
    text: { type: "string", description: "Every piece of readable text, transcribed in reading order; empty if none or if the input was text." },
  },
  required: ["description", "tags", "text"],
  additionalProperties: false,
} as const;

/**
 * For input that's already text: no text field to fill. Asked for one, Claude sometimes copied the
 * whole document into it and ran out of room (max_tokens).
 */
const TEXT_INPUT_SCHEMA = {
  type: "object",
  properties: { description: SCHEMA.properties.description, tags: SCHEMA.properties.tags },
  required: ["description", "tags"],
  additionalProperties: false,
} as const;

/** Output room for a text input's description and tags, thinking included; scanned pages need far more. */
export const TEXT_MAX_TOKENS = 8000;
export const OCR_MAX_TOKENS = 32_000;

// Stable, so it's cached across calls (and the same for every file).
const SYSTEM = `You catalog files for a private family archive: scanned childhood drawings, report cards, letters, photos, recipes, tax papers, school work, manuals and household documents. For each file you're given, return JSON with the fields asked for.

description: one or two plain sentences saying what the file is and what's notable in it, the way a family member would describe it to another. Mention who or what it's about, the kind of document, and a year or occasion when the file itself shows one. Don't start with "This image shows" or "This document is"; start with the subject ("A crayon drawing of…", "Third-grade report card from…", "Receipt for…"). Don't guess names that aren't written in the file. Never include account numbers, Social Security numbers, passwords or other secrets, even if they're visible.

tags: 3 to 8 short lowercase tags that someone might search for: the kind of document (report card, letter, receipt, drawing, photo), subjects (birthday, school, taxes, garden), and years written in the file. No tags made of sentences, no duplicates, no "image" or "document".

text: for images and scanned pages, transcribe all readable text in reading order, including handwriting where you can read it, with a blank line between separate blocks. Leave out text you can't read rather than guessing; don't describe pictures here. Mask any account numbers or Social Security numbers as "[number]". For input that is already text, return an empty string.`;

/**
 * Claude Haiku 5.5 with structured output. The system prompt is cached; thinking is kept low, since
 * this is reading and summarizing rather than reasoning.
 */
export class ClaudeAi implements AiClient {
  constructor(
    private readonly client: Anthropic,
    private readonly model: string,
  ) {}

  async describe(input: AiInput): Promise<AiResult> {
    const content: Anthropic.ContentBlockParam[] = [];
    let ask: string;
    if (input.kind === "text") {
      ask = `File name: ${input.name}\n\nThe file's text (possibly cut short):\n\n${input.text.slice(0, DESCRIBE_CHARS)}`;
    } else if (input.kind === "image") {
      content.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: Buffer.from(input.jpeg).toString("base64") } });
      ask = `File name: ${input.name}. Describe and transcribe this image.`;
    } else {
      content.push({ type: "document", source: { type: "base64", media_type: "application/pdf", data: Buffer.from(input.pdf).toString("base64") } });
      ask = `File name: ${input.name}. These are scanned pages ${input.firstPage}–${input.firstPage + input.pages - 1}. Transcribe their text, and describe the document as far as these pages show.`;
    }
    content.push({ type: "text", text: ask });

    // OCR of 20 dense pages can run long, so stream (the SDK refuses long non-streaming calls).
    const message = await this.client.messages
      .stream({
        model: this.model,
        max_tokens: input.kind === "text" ? TEXT_MAX_TOKENS : OCR_MAX_TOKENS,
        system: [{ type: "text", text: SYSTEM, cache_control: { type: "ephemeral" } }],
        output_config: { effort: "low", format: { type: "json_schema", schema: input.kind === "text" ? TEXT_INPUT_SCHEMA : SCHEMA } },
        messages: [{ role: "user", content }],
      })
      .finalMessage();

    if (message.stop_reason !== "end_turn") throw new AiUnusableError(`Claude stopped: ${message.stop_reason}`);
    const text = message.content.filter((b) => b.type === "text").at(-1)?.text;
    if (!text) throw new AiUnusableError("Claude returned no answer");
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      throw new AiUnusableError("Claude's answer wasn't JSON");
    }
    return clean(parsed);
  }
}

/** Keeps only well-formed values: a short description, distinct short lowercase tags. */
export function clean(raw: unknown): AiResult {
  const r = (raw ?? {}) as Partial<Record<keyof AiResult, unknown>>;
  const description = typeof r.description === "string" ? r.description.trim().slice(0, 600) : "";
  const tags = Array.isArray(r.tags)
    ? [...new Set(r.tags.filter((t): t is string => typeof t === "string").map((t) => t.trim().toLowerCase().replace(/\s+/g, " ")))]
        .filter((t) => t.length > 0 && t.length <= 40)
        .slice(0, 8)
    : [];
  const text = typeof r.text === "string" ? r.text.trim() : "";
  return { description, tags, text };
}

export const createClaudeAi = (apiKey: string, model: string) => new ClaudeAi(new Anthropic({ apiKey, maxRetries: 2 }), model);

/** Claude errors worth retrying the file for later: rate limits, overload, server and network errors. */
export function isTransientAiError(err: unknown): boolean {
  if (err instanceof Anthropic.APIConnectionError) return true;
  if (err instanceof Anthropic.RateLimitError || err instanceof Anthropic.InternalServerError) return true;
  return err instanceof Anthropic.APIError && (err.status === 529 || err.status === 503);
}

/**
 * An AiClient whose key is read on first use (from SSM, in the Lambda). Until the key exists,
 * ready() is false, and it's looked up again at most every 10 minutes. When Claude rejects the key
 * (it was replaced), the key is read again and the call retried once, so a new key takes effect
 * without waiting for the Lambda's instances to be replaced.
 */
export function keyedAi(
  readKey: () => Promise<string>,
  makeClient: (key: string) => AiClient,
  now: () => number = Date.now,
): AiClient {
  let client: AiClient | undefined;
  let key: string | undefined;
  let missingSince: number | undefined;
  const load = async (): Promise<boolean> => {
    try {
      key = await readKey();
      client = makeClient(key);
      missingSince = undefined;
      return true;
    } catch (err) {
      if ((err as { name?: string }).name !== "ParameterNotFound") throw err;
      missingSince = now();
      return false;
    }
  };
  const ready = async () => {
    if (client) return true;
    if (missingSince !== undefined && now() - missingSince < 10 * 60_000) return false;
    return load();
  };
  return {
    ready,
    async describe(input) {
      if (!(await ready())) throw new Error("Claude API key isn't stored");
      try {
        return await client!.describe(input);
      } catch (err) {
        if (!(err instanceof Anthropic.AuthenticationError)) throw err;
        const rejected = key;
        client = undefined;
        if (!(await load()) || key === rejected) throw err;
        return client!.describe(input);
      }
    },
  };
}

/**
 * The monthly cap on Claude calls (N6), counted in `counters` as `ai-calls-YYYY-MM` (UTC). A call is
 * reserved before it's made, so the cap holds with two processors running at once.
 */
export class AiBudget {
  constructor(
    private readonly db: () => Promise<Db>,
    private readonly monthlyLimit: number,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private key() {
    return `ai-calls-${this.now().toISOString().slice(0, 7)}`;
  }

  /** Reserves one call; false once this month's limit is reached. */
  async reserve(): Promise<boolean> {
    const counters = (await this.db()).collection<{ _id: string; count: number }>("counters");
    try {
      const res = await counters.findOneAndUpdate(
        { _id: this.key(), count: { $lt: this.monthlyLimit } },
        { $inc: { count: 1 } },
        { upsert: true, returnDocument: "after" },
      );
      return !!res;
    } catch (err) {
      // The counter exists, and either it's at the limit (the filter missed it) or another call
      // created it first: count against it without upserting.
      if ((err as { code?: number }).code !== 11000) throw err;
      const res = await counters.updateOne({ _id: this.key(), count: { $lt: this.monthlyLimit } }, { $inc: { count: 1 } });
      return res.modifiedCount === 1;
    }
  }

  async used(): Promise<number> {
    const counters = (await this.db()).collection<{ _id: string; count: number }>("counters");
    return (await counters.findOne({ _id: this.key() }))?.count ?? 0;
  }
}
