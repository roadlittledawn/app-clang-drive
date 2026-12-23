import { syncPrivacy } from "../items/privacy.js";
import type { MercuriusContext } from "mercurius";
import { ObjectId } from "mongodb";
import { roleOn } from "../access/resolve.js";
import { can, driveRole, type Action, type Role } from "../access/roles.js";
import type { DriveDoc } from "../drives/repository.js";
import { withRole, type DriveParent } from "../drives/resolvers.js";
import { repos } from "../graphql/context.js";
import { gqlError } from "../graphql/errors.js";
import { itemFor } from "../items/organize.js";
import { NameTakenError, type ItemDoc } from "../items/repository.js";
import { person } from "../shares/resolvers.js";
import { purgeItem, purgesAt } from "./purge.js";

/** Trash, restore and permanent delete (R24, R25, R27). */
export const trashSchema = /* GraphQL */ `
  extend type Query {
    """
    A drive's trash (R24): what people put in the trash (not each thing inside a trashed folder),
    most recent first. Members of the drive only.
    """
    trash(driveId: ID!, after: String, first: Int): TrashPage!
  }

  extend type Mutation {
    """
    Moves files and folders to their drive's trash (editors), with everything inside them (R24).
    Returns how many went. Not available to API keys.
    """
    trashItems(ids: [ID!]!): Int!
    """
    Restores items from the trash (editors), with what was trashed along with them (R25). Each goes
    back to its folder, or to the drive's top level when that folder is gone or in the trash. A name
    that's taken there gets " (restored)". Returns how many came back.
    """
    restoreItems(ids: [ID!]!): Int!
    """
    Deletes items in the trash for good, with their stored bytes (R27): the owner of My Files or a
    manager of a shared drive. Returns how many were deleted. Not available to API keys.
    """
    deleteForever(ids: [ID!]!): Int!
  }

  type TrashPage {
    drive: Drive!
    "Your role on the drive: editors can restore, owners and managers can also delete forever."
    myRole: Role!
    items: [Item!]!
    "Null on the last page."
    nextCursor: String
  }

  extend type Item {
    "When it went to the trash; null when it isn't there."
    trashedAt: DateTime
    trashedBy: Person
    "When the trash deletes it for good."
    purgesAt: DateTime
  }
`;

type Ctx = MercuriusContext;

const PAGE_SIZE = 100;
export const MAX_TRASH_BATCH = 500;

const notInTrash = () => gqlError("NOT_FOUND", "That item isn't in the trash or you don't have access to it.");

/** An item someone put in the trash (a Trash entry), in a live drive, that the caller may act on. */
async function trashEntryFor(ctx: Ctx, id: string, action: Action): Promise<{ item: ItemDoc; drive: DriveDoc }> {
  const { items, drives } = repos(ctx);
  const item = await items.findById(id);
  if (!item?.trashRoot) throw notInTrash();
  const drive = await drives.findById(item.driveId);
  if (!drive || drive.deletedAt) throw notInTrash();
  const role = await roleOn(ctx, drive, item);
  if (role === "none") throw notInTrash();
  if (!can(role, action)) {
    throw gqlError("FORBIDDEN", action === "deleteForever" ? "Only the owner or a manager can delete things for good." : "You can view this but not restore it.");
  }
  return { item, drive };
}

/** Distinct ids, within the batch limit. */
function batchIds(ids: string[]): string[] {
  const unique = [...new Set(ids)];
  if (unique.length > MAX_TRASH_BATCH) throw gqlError("BAD_USER_INPUT", `At most ${MAX_TRASH_BATCH} items at a time.`);
  return unique;
}

/** Drops items inside another item of the list: acting on the folder covers them. */
function outermost(list: ItemDoc[]): ItemDoc[] {
  const ids = new Set(list.map((i) => i._id.toHexString()));
  return list.filter((i) => !i.ancestors.some((a) => ids.has(a._id.toHexString())));
}

/** Where a restored item goes: its folder if that's still there and live, else the drive's top level. */
async function restoreTarget(ctx: Ctx, item: ItemDoc): Promise<ItemDoc | null> {
  if (!item.parentId) return null;
  const parent = await repos(ctx).items.findById(item.parentId);
  return parent && parent.kind === "folder" && !parent.trashed && parent.driveId.equals(item.driveId) ? parent : null;
}

const encodeCursor = (i: ItemDoc) => Buffer.from(JSON.stringify({ t: i.trashedAt!.toISOString(), id: i._id.toHexString() })).toString("base64url");
function decodeCursor(raw: string): { trashedAt: Date; id: ObjectId } {
  try {
    const { t, id } = JSON.parse(Buffer.from(raw, "base64url").toString()) as { t: string; id: string };
    const trashedAt = new Date(t);
    if (Number.isNaN(trashedAt.getTime()) || !ObjectId.isValid(id)) throw new Error();
    return { trashedAt, id: new ObjectId(id) };
  } catch {
    throw gqlError("BAD_USER_INPUT", "That page cursor isn't valid.");
  }
}

interface TrashPageParent {
  drive: DriveParent;
  myRole: Role;
  items: ItemDoc[];
  nextCursor: string | null;
}

export const trashResolvers = {
  Query: {
    trash: async (_root: unknown, args: { driveId: string; after?: string | null; first?: number | null }, ctx: Ctx): Promise<TrashPageParent> => {
      const drive = await repos(ctx).drives.findById(args.driveId);
      const role = drive && !drive.deletedAt ? driveRole(ctx.auth.userId, drive) : "none";
      if (!drive || role === "none") throw gqlError("NOT_FOUND", "That drive doesn't exist or you don't have access to it.");
      const first = args.first ?? PAGE_SIZE;
      if (!Number.isInteger(first) || first < 1 || first > PAGE_SIZE) throw gqlError("BAD_USER_INPUT", `first must be between 1 and ${PAGE_SIZE}.`);
      const page = await repos(ctx).items.listTrash(drive._id, first + 1, args.after ? decodeCursor(args.after) : undefined);
      const items = page.slice(0, first);
      return {
        drive: withRole(ctx.auth.userId, drive),
        myRole: role,
        items,
        nextCursor: page.length > first ? encodeCursor(items.at(-1)!) : null,
      };
    },
  },

  Mutation: {
    trashItems: async (_root: unknown, args: { ids: string[] }, ctx: Ctx): Promise<number> => {
      if (ctx.auth.viaApiKey) throw gqlError("FORBIDDEN", "API keys can't move things to the trash.");
      const loaded: ItemDoc[] = [];
      for (const id of batchIds(args.ids)) loaded.push((await itemFor(ctx, id, "trash")).item);
      let trashed = 0;
      for (const item of outermost(loaded)) if (await repos(ctx).items.trash(item, ctx.auth.userId)) trashed++;
      return trashed;
    },

    restoreItems: async (_root: unknown, args: { ids: string[] }, ctx: Ctx): Promise<number> => {
      const loaded: { item: ItemDoc; drive: DriveDoc }[] = [];
      for (const id of batchIds(args.ids)) loaded.push(await trashEntryFor(ctx, id, "restore"));
      // Check every destination before changing anything: an item whose folder is gone lands at the
      // drive's top level, so the caller must be able to add things there.
      for (const { item, drive } of loaded) {
        if (item.parentId && !(await restoreTarget(ctx, item)) && !can(driveRole(ctx.auth.userId, drive), "restore")) {
          // A folder restored earlier in this batch may bring the parent back; check for that.
          if (!loaded.some((l) => l.item._id.equals(item.parentId!))) {
            throw gqlError("FORBIDDEN", `The folder "${item.name}" was in is gone, and you can't add to this drive's top level.`);
          }
        }
      }
      // Outer folders first, so something trashed on its own inside a folder that's also coming
      // back returns to that folder.
      loaded.sort((a, b) => a.item.ancestors.length - b.item.ancestors.length);
      let restored = 0;
      for (const { item } of loaded) {
        try {
          if (await repos(ctx).items.restore(item, await restoreTarget(ctx, item))) {
            restored++;
            // It may come back somewhere else (R56).
            await syncPrivacy(ctx, [item._id]);
          }
        } catch (err) {
          if (err instanceof NameTakenError) throw gqlError("CONFLICT", `Too many things named "${item.name}" there.`, { reason: "NAME_TAKEN" });
          throw err;
        }
      }
      return restored;
    },

    deleteForever: async (_root: unknown, args: { ids: string[] }, ctx: Ctx): Promise<number> => {
      if (ctx.auth.viaApiKey) throw gqlError("FORBIDDEN", "API keys can't delete things for good.");
      const loaded: ItemDoc[] = [];
      for (const id of batchIds(args.ids)) loaded.push((await trashEntryFor(ctx, id, "deleteForever")).item);
      const deps = { ...repos(ctx), files: ctx.files };
      let deleted = 0;
      for (const item of outermost(loaded)) {
        await purgeItem(deps, item._id);
        deleted++;
      }
      return deleted;
    },
  },

  TrashPage: {
    myRole: (p: TrashPageParent) => p.myRole.toUpperCase(),
  },

  Item: {
    trashedAt: (i: ItemDoc) => (i.trashed ? (i.trashedAt ?? null) : null),
    trashedBy: (i: ItemDoc, _args: unknown, ctx: Ctx) => (i.trashed && i.trashedBy ? person(ctx, i.trashedBy) : null),
    purgesAt: (i: ItemDoc) => (i.trashed && i.trashedAt ? purgesAt(i.trashedAt) : null),
  },
};
