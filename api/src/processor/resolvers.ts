import type { MercuriusContext } from "mercurius";
import { enqueue } from "../files/resolvers.js";
import { repos } from "../graphql/context.js";
import { gqlError } from "../graphql/errors.js";
import { itemFor } from "../items/organize.js";
import { STUCK_PROCESSING_MS, type ItemDoc } from "../items/repository.js";

/** What the processor did with a file (R47, R51), and its thumbnails. */
export const processingSchema = /* GraphQL */ `
  extend type Mutation {
    "Processes a file again (editors), after it failed or got stuck (R51)."
    retryProcessing(id: ID!): Item!
  }

  enum ProcessingStatus {
    "Waiting in the queue."
    PENDING
    "Being read now."
    PROCESSING
    DONE
    "Couldn't be processed; error says why. retryProcessing tries again."
    FAILED
    "Not a type that's processed; error says why."
    SKIPPED
  }

  enum AiStatus {
    "Described (and read, for images and scans) by AI."
    DONE
    "The AI step is switched off."
    OFF
    "This month's AI limit was reached."
    LIMIT
    "AI couldn't describe it."
    FAILED
    "Nothing to send to AI (no text, or a type that isn't processed)."
    NONE
    """"Don't read contents" is on (R56): no text was read and nothing went to AI."""
    PRIVATE
  }

  type Processing {
    status: ProcessingStatus!
    "What the AI step did (R48, R49); null before it has run."
    ai: AiStatus
    "Why it failed or was skipped."
    error: String
    updatedAt: DateTime!
    "Whether retryProcessing would do anything now."
    canRetry: Boolean!
  }

  enum ThumbnailSize {
    "320 px on the long edge."
    SMALL
    "1280 px on the long edge."
    LARGE
  }

  extend type Item {
    "Files only; null for files uploaded before processing existed, until the janitor queues them."
    processing: Processing
    "A webp thumbnail (images only): a link that stays the same for 10 minutes, so it caches."
    thumbnailUrl(size: ThumbnailSize = SMALL): String
    "Whether text was found in the file for search."
    hasText: Boolean!
    """
    A link (15 minutes) to all the text found in the file, as UTF-8 plain text: what search reads,
    without the 100 KB cut. Null when no text was found.
    """
    textUrl: String
  }
`;

type Ctx = MercuriusContext;

const canRetry = (i: ItemDoc, now = Date.now()) =>
  !!i.processing &&
  (i.processing.status === "failed" ||
    // Read, but the AI step failed: worth another go (a passing error, or a since-fixed bug).
    (i.processing.status === "done" && i.processing.ai === "failed") ||
    (i.processing.status === "processing" && (i.processing.startedAt?.getTime() ?? 0) < now - STUCK_PROCESSING_MS) ||
    (i.processing.status === "pending" && i.processing.updatedAt.getTime() < now - 60 * 60 * 1000));

export const processingResolvers = {
  Mutation: {
    retryProcessing: async (_root: unknown, args: { id: string }, ctx: Ctx): Promise<ItemDoc> => {
      const { item } = await itemFor(ctx, args.id, "editMetadata");
      if (item.kind !== "file") throw gqlError("BAD_USER_INPUT", "Only files are processed.");
      if (!canRetry(item)) throw gqlError("CONFLICT", "This file is already processed or on its way.", { reason: "NOT_RETRYABLE" });
      if (!(await repos(ctx).items.requeueProcessing(item._id))) throw gqlError("CONFLICT", "This file is being processed right now.", { reason: "NOT_RETRYABLE" });
      const updated = (await repos(ctx).items.findById(item._id))!;
      await enqueue(ctx, updated);
      return updated;
    },
  },

  Item: {
    processing: (i: ItemDoc) =>
      i.kind === "file" && i.processing
        ? { status: i.processing.status.toUpperCase(), ai: i.processing.ai?.toUpperCase() ?? null, error: i.processing.error ?? null, updatedAt: i.processing.updatedAt, canRetry: canRetry(i) }
        : null,
    thumbnailUrl: (i: ItemDoc, args: { size?: "SMALL" | "LARGE" }, ctx: Ctx) => {
      if (!i.thumbs || !ctx.files) return null;
      return ctx.files.presignThumbnail(args.size === "LARGE" ? i.thumbs.large : i.thumbs.small);
    },
    hasText: (i: ItemDoc) => !!i.textKey,
    textUrl: (i: ItemDoc, _args: unknown, ctx: Ctx) => {
      if (!i.textKey || !ctx.files) return null;
      return ctx.files.presignGet(i.textKey, { contentType: "text/plain; charset=utf-8", contentDisposition: "inline" });
    },
  },
};
