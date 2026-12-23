import type { MercuriusContext } from "mercurius";
import { ObjectId } from "mongodb";
import { roleOn } from "../access/resolve.js";
import { can } from "../access/roles.js";
import { repos } from "../graphql/context.js";
import { gqlError } from "../graphql/errors.js";
import { itemFor } from "../items/organize.js";
import type { ItemDoc } from "../items/repository.js";
import { person } from "../shares/resolvers.js";
import type { LinkDoc } from "./repository.js";

/** Public links (R32–R34). */
export const linkSchema = /* GraphQL */ `
  extend type Mutation {
    """
    Makes a view-only public link to a file or folder: anyone with it can view and download,
    without signing in, until it expires or is revoked (R32). For the same people who can share.
    expiresAt is required, at most a year away. The token is in the answer only: it isn't stored,
    so it can't be shown again.
    """
    createLink(itemId: ID!, expiresAt: DateTime!): CreatedLink!
    "Stops a public link working (R33). Returns the item's links that still work."
    revokeLink(id: ID!): [Link!]!
  }

  type Link {
    id: ID!
    expiresAt: DateTime!
    createdAt: DateTime!
    createdBy: Person!
  }

  type CreatedLink {
    link: Link!
    "Goes in the address: /s/<token>. Shown once."
    token: String!
  }

  extend type Item {
    "Public links to it that still work. Empty for people who can't share it."
    links: [Link!]!
  }
`;

type Ctx = MercuriusContext;

export const MAX_LINK_DAYS = 366;

async function canShare(ctx: Ctx, item: ItemDoc): Promise<boolean> {
  const drive = await repos(ctx).drives.findById(item.driveId);
  return !!drive && can(await roleOn(ctx, drive, item), "createLink");
}

export const linkResolvers = {
  Mutation: {
    createLink: async (_root: unknown, args: { itemId: string; expiresAt: Date | string }, ctx: Ctx) => {
      if (ctx.auth.viaApiKey) throw gqlError("FORBIDDEN", "API keys can't make public links.");
      const { item } = await itemFor(ctx, args.itemId, "list");
      if (!(await canShare(ctx, item))) throw gqlError("FORBIDDEN", "Only the owner, or a manager of this shared drive, can make a public link.");
      const expiresAt = new Date(args.expiresAt);
      const now = Date.now();
      if (Number.isNaN(expiresAt.getTime()) || expiresAt.getTime() <= now + 60_000) {
        throw gqlError("BAD_USER_INPUT", "Pick an expiry in the future.");
      }
      if (expiresAt.getTime() > now + MAX_LINK_DAYS * 86_400_000) throw gqlError("BAD_USER_INPUT", "A link can last at most a year.");
      return repos(ctx).links.create({ itemId: item._id, driveId: item.driveId, expiresAt, createdBy: ctx.auth.userId });
    },

    revokeLink: async (_root: unknown, args: { id: string }, ctx: Ctx) => {
      if (ctx.auth.viaApiKey) throw gqlError("FORBIDDEN", "API keys can't change public links.");
      const { links, items } = repos(ctx);
      const link = await links.findById(args.id);
      const item = link && (await items.findById(link.itemId));
      // Someone who can't see the item learns nothing about the link.
      if (!link || !item) throw gqlError("NOT_FOUND", "That link doesn't exist.");
      await itemFor(ctx, item._id.toHexString(), "list");
      if (!(await canShare(ctx, item))) throw gqlError("FORBIDDEN", "Only the owner, or a manager of this shared drive, can revoke a public link.");
      await links.revoke(link._id, ctx.auth.userId);
      return links.activeFor(item._id);
    },
  },

  Link: {
    id: (l: LinkDoc) => l._id.toHexString(),
    createdBy: (l: LinkDoc, _args: unknown, ctx: Ctx) => person(ctx, l.createdBy),
  },

  Item: {
    links: async (i: ItemDoc, _args: unknown, ctx: Ctx) => ((await canShare(ctx, i)) ? repos(ctx).links.activeFor(i._id as ObjectId) : []),
  },
};
