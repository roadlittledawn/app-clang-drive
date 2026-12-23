import type { MercuriusContext } from "mercurius";
import { ObjectId } from "mongodb";
import { accessScope, roleOn, visiblePath } from "../access/resolve.js";
import { can, type ShareRole } from "../access/roles.js";
import { repos } from "../graphql/context.js";
import { gqlError } from "../graphql/errors.js";
import { cleanEmail } from "../graphql/validate.js";
import { itemFor } from "../items/organize.js";
import type { ItemDoc } from "../items/repository.js";
import type { Grantee, ShareDoc } from "./repository.js";

/** Sharing files and folders with people (R28–R31). */
export const shareSchema = /* GraphQL */ `
  extend type Query {
    "Files and folders shared with you, newest first, with who shared them and when (R31)."
    sharedWithMe(after: String, first: Int): SharedWithMePage!
  }

  extend type Mutation {
    """
    Shares a file or folder with someone as viewer or editor, changes their role, or (role null)
    stops sharing (R28, R29). For the owner of a My Files item or a manager of a shared drive. A
    folder's share covers everything in it, including what's added later (R30). An email for
    someone who hasn't signed in yet waits until their first sign-in. Returns the item's shares.
    """
    share(itemId: ID!, user: PrincipalInput!, role: ShareRole): [Share!]!
  }

  enum ShareRole {
    VIEWER
    EDITOR
  }

  type Share {
    id: ID!
    "Null until the person first signs in."
    person: Person
    "The invited address, while pending (shown only to people who can share)."
    email: String
    pending: Boolean!
    role: ShareRole!
    sharedBy: Person!
    sharedAt: DateTime!
    "The folder the share is on, when it's a folder above this item."
    via: FolderRef
  }

  type SharedEntry {
    item: Item!
    role: ShareRole!
    sharedBy: Person!
    sharedAt: DateTime!
  }

  type SharedWithMePage {
    entries: [SharedEntry!]!
    "Null on the last page."
    nextCursor: String
  }

  extend type Item {
    "Who it's shared with, on it or on a folder above it (R23)."
    shares: [Share!]!
  }
`;

type Ctx = MercuriusContext;

const PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 100;

interface ShareParent {
  doc: ShareDoc;
  via: { id: string; name: string } | null;
}

function toShareRole(raw: string | null | undefined): ShareRole | null {
  if (raw === null || raw === undefined) return null;
  return raw.toLowerCase() as ShareRole;
}

/** The shares on an item and the folders above it that the caller may see. */
async function sharesOf(ctx: Ctx, item: ItemDoc): Promise<ShareParent[]> {
  const scope = await accessScope(ctx);
  const visible = visiblePath(scope, item).ancestors;
  const names = new Map(visible.map((a) => [a._id.toHexString(), a.name]));
  const drive = await repos(ctx).drives.findById(item.driveId);
  const canShare = !!drive && can(await roleOn(ctx, drive, item), "share");
  const docs = await repos(ctx).shares.forItems([item._id, ...visible.map((a) => a._id)]);
  return docs
    .filter((d) => canShare || d.granteeUserId) // pending invites name an address: only for sharers
    .map((doc) => {
      const on = doc.itemId.toHexString();
      return { doc, via: doc.itemId.equals(item._id) ? null : { id: on, name: names.get(on) ?? "" } };
    });
}

export async function person(ctx: Ctx, id: string) {
  const p = (await repos(ctx).users.findByIds([id])).get(id);
  return { id, email: p?.email ?? "", name: p?.name ?? null };
}

interface SharedCursor {
  t: string;
  id: string;
}
const encodeCursor = (s: ShareDoc) => Buffer.from(JSON.stringify({ t: s.createdAt.toISOString(), id: s._id.toHexString() })).toString("base64url");
function decodeCursor(raw: string): { createdAt: Date; id: ObjectId } {
  try {
    const c = JSON.parse(Buffer.from(raw, "base64url").toString()) as SharedCursor;
    const createdAt = new Date(c.t);
    if (!Number.isNaN(createdAt.getTime()) && ObjectId.isValid(c.id)) return { createdAt, id: new ObjectId(c.id) };
  } catch {
    // fall through
  }
  throw gqlError("BAD_USER_INPUT", "That cursor isn't valid.");
}

export const shareResolvers = {
  Query: {
    sharedWithMe: async (_root: unknown, args: { after?: string | null; first?: number | null }, ctx: Ctx) => {
      const limit = args.first ?? PAGE_SIZE;
      if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
        throw gqlError("BAD_USER_INPUT", `first must be between 1 and ${MAX_PAGE_SIZE}.`);
      }
      const { shares, items, drives } = repos(ctx);
      const page = await shares.listForUser(ctx.auth.userId, limit, args.after ? decodeCursor(args.after) : undefined);
      const found = await items.findByIds(page.map((s) => s.itemId));
      const driveIds = [...new Set([...found.values()].map((i) => i.driveId.toHexString()))];
      const liveDrives = new Set(
        (await Promise.all(driveIds.map((id) => drives.findById(id)))).filter((d) => d && !d.deletedAt).map((d) => d!._id.toHexString()),
      );
      const entries = page.flatMap((s) => {
        const item = found.get(s.itemId.toHexString());
        if (!item || item.trashed || item.uploadStatus === "uploading" || !liveDrives.has(item.driveId.toHexString())) return [];
        return [{ item, role: s.role.toUpperCase(), sharedBy: s.createdBy, sharedAt: s.createdAt }];
      });
      return { entries, nextCursor: page.length === limit ? encodeCursor(page.at(-1)!) : null };
    },
  },

  Mutation: {
    share: async (
      _root: unknown,
      args: { itemId: string; user: { userId?: string | null; email?: string | null }; role?: string | null },
      ctx: Ctx,
    ): Promise<ShareParent[]> => {
      if (ctx.auth.viaApiKey) throw gqlError("FORBIDDEN", "API keys can't share.");
      const { item, drive } = await itemFor(ctx, args.itemId, "list");
      if (!can(await roleOn(ctx, drive, item), "share")) {
        throw gqlError("FORBIDDEN", "Only the owner, or a manager of this shared drive, can share it.");
      }
      const role = toShareRole(args.role);

      // Who: a known user (by id, or an email that matches one), or an email waiting for a first sign-in (R3).
      const { userId, email: rawEmail } = args.user;
      if (Boolean(userId) === Boolean(rawEmail)) throw gqlError("BAD_USER_INPUT", "Give exactly one of userId or email.");
      const { users, shares } = repos(ctx);
      let grantee: Grantee;
      if (userId) {
        if (!(await users.findById(userId))) throw gqlError("BAD_USER_INPUT", "No Clang Drive user has that id.");
        grantee = { userId };
      } else {
        const email = cleanEmail(rawEmail!);
        const known = await users.findByEmail(email);
        grantee = known ? { userId: known._id } : { email };
      }
      if ("userId" in grantee && grantee.userId === ctx.auth.userId) throw gqlError("BAD_USER_INPUT", "You already have access to this.");

      await shares.set(item, grantee, role, ctx.auth.userId);
      // Changing a user's share also clears any invite still pending under their address.
      if ("userId" in grantee && role === null) {
        const p = await users.findById(grantee.userId);
        if (p) await shares.set(item, { email: p.email.toLowerCase() }, null, ctx.auth.userId);
      }
      return sharesOf(ctx, item);
    },
  },

  Share: {
    id: (s: ShareParent) => s.doc._id.toHexString(),
    person: (s: ShareParent, _args: unknown, ctx: Ctx) => (s.doc.granteeUserId ? person(ctx, s.doc.granteeUserId) : null),
    email: (s: ShareParent) => s.doc.granteeEmail ?? null,
    pending: (s: ShareParent) => !s.doc.granteeUserId,
    role: (s: ShareParent) => s.doc.role.toUpperCase(),
    sharedBy: (s: ShareParent, _args: unknown, ctx: Ctx) => person(ctx, s.doc.createdBy),
    sharedAt: (s: ShareParent) => s.doc.createdAt,
    via: (s: ShareParent) => s.via,
  },

  SharedEntry: {
    sharedBy: (e: { sharedBy: string }, _args: unknown, ctx: Ctx) => person(ctx, e.sharedBy),
  },

  Item: {
    shares: (i: ItemDoc, _args: unknown, ctx: Ctx) => sharesOf(ctx, i),
  },
};
