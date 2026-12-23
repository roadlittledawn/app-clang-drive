import type { MercuriusContext } from "mercurius";
import type { ObjectId } from "mongodb";
import { accessScope, visiblePath } from "../access/resolve.js";
import { repos } from "../graphql/context.js";
import { gqlError } from "../graphql/errors.js";
import { itemFor } from "./organize.js";
import type { ItemDoc } from "./repository.js";

type Ctx = MercuriusContext;

/** "Don't read contents" (R56): no text read, nothing sent to AI, for an item and all inside it. */
export const privacySchema = /* GraphQL */ `
  extend type Mutation {
    """
    Turns "Don't read contents" on or off for a file or folder (editors; R56). On: what was read from
    it (and, for a folder, everything inside) is forgotten: its text, and AI descriptions and tags.
    Off: files read again, unless a folder above still has it on. API keys can only turn it on.
    """
    setSkipContents(id: ID!, skip: Boolean!): Item!
  }

  extend type Item {
    """Whether "Don't read contents" is set on this item itself."""
    skipContents: Boolean!
    "Whether this item's contents are kept unread: it, or a folder above it, has the setting on (R56)."
    contentsPrivate: Boolean!
    "The nearest folder above with the setting on, when that's why contentsPrivate is true; null if you can't see it."
    contentsPrivateFrom: FolderRef
  }
`;

/**
 * After an item's setting changed, or it moved or came back from the trash: brings it and all inside
 * it in line (R56). Forgets what was read from files that are private now, and queues files that
 * aren't any more to be read.
 */
export async function syncPrivacy(ctx: Ctx, rootIds: ObjectId[]): Promise<void> {
  const { items } = repos(ctx);
  for (const id of rootIds) {
    const { toClear, toRead } = await items.syncPrivacy(id);
    if (toClear.length) {
      await items.clearContents(toClear.map((f) => f._id));
      const keys = toClear.flatMap((f) => (f.textKey ? [f.textKey] : []));
      if (keys.length && ctx.files) await ctx.files.deleteMany(keys);
    }
    if (toRead.length) {
      await items.markPending(toRead.map((f) => f._id));
      if (ctx.queue) {
        try {
          await ctx.queue.enqueue(toRead.map((f) => f._id.toHexString()));
        } catch (err) {
          // Still pending: the janitor queues them again within the hour.
          ctx.log?.warn({ err }, "processing enqueue failed");
        }
      }
    }
  }
}

export const privacyResolvers = {
  Mutation: {
    setSkipContents: async (_root: unknown, args: { id: string; skip: boolean }, ctx: Ctx): Promise<ItemDoc> => {
      if (!args.skip && ctx.auth.viaApiKey) throw gqlError("FORBIDDEN", "API keys can't turn off \"Don't read contents\". Do it in the web app.");
      const { item } = await itemFor(ctx, args.id, "editMetadata");
      const { items } = repos(ctx);
      await items.setSkipContents(item._id, args.skip, ctx.auth.userId);
      await syncPrivacy(ctx, [item._id]);
      return (await items.findById(item._id))!;
    },
  },

  Item: {
    skipContents: (i: ItemDoc) => !!i.skipContents,
    contentsPrivate: (i: ItemDoc) => !!i.contentsPrivate,
    contentsPrivateFrom: async (i: ItemDoc, _args: unknown, ctx: Ctx) => {
      if (!i.contentsPrivate || i.skipContents || !i.ancestors.length) return null;
      const above = await repos(ctx).items.findByIds(i.ancestors.map((a) => a._id));
      const visible = new Set(visiblePath(await accessScope(ctx), i).ancestors.map((a) => a._id.toHexString()));
      for (const a of [...i.ancestors].reverse()) {
        if (above.get(a._id.toHexString())?.skipContents) return visible.has(a._id.toHexString()) ? { id: a._id.toHexString(), name: a.name } : null;
      }
      return null;
    },
  },
};
