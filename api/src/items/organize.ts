import { syncPrivacy } from "./privacy.js";
import type { MercuriusContext } from "mercurius";
import { roleOn } from "../access/resolve.js";
import { can, type Action } from "../access/roles.js";
import type { DriveDoc } from "../drives/repository.js";
import { withRole } from "../drives/resolvers.js";
import { categoryOf, extensionOf } from "../files/naming.js";
import { repos } from "../graphql/context.js";
import { gqlError } from "../graphql/errors.js";
import { cleanItemName, cleanName } from "../graphql/validate.js";
import { parseDate } from "../search/syntax.js";
import { heldByUpload, releaseAbandonedUploads } from "../files/held-names.js";
import { MAX_DEPTH, NameTakenError, type ItemDoc, type MetadataChange } from "./repository.js";

/** Renaming, moving and describing items (R18, R19, N9). */
export const organizeSchema = /* GraphQL */ `
  extend type Query {
    "One file or folder, for its details (R23). NOT_FOUND when it's missing, in the trash or not yours to see."
    item(id: ID!): Item!
  }

  extend type Mutation {
    """
    Renames a file or folder (editors). A file's type follows its new extension. A name held by an
    upload still in progress is refused (CONFLICT, NAME_HELD_BY_UPLOAD); one held by an upload idle
    for over an hour is freed (the upload is discarded). The same goes for moves and new folders.
    """
    renameItem(id: ID!, name: String!): Item!
    """
    Moves items into a folder (parentId) or the root of driveId (editors, on the items and the
    destination). Moves stay within a drive for now. Nothing moves if any name is already taken
    there (CONFLICT, NAME_TAKEN, or NAME_HELD_BY_UPLOAD) or a folder would go inside itself (MOVE_CYCLE).
    """
    moveItems(ids: [ID!]!, driveId: ID!, parentId: ID): [Item!]!
    "Edits a file or folder's description, tags, people, place and date (editors). Fields left out don't change."
    updateMetadata(id: ID!, input: MetadataInput!): Item!
  }

  "Who set a piece of metadata: a person, or the AI processor (which never overwrites a person)."
  enum MetadataSource {
    USER
    AI
  }

  type Tag {
    name: String!
    source: MetadataSource!
  }

  type Description {
    value: String!
    source: MetadataSource!
  }

  "Null or an empty list clears a field."
  input MetadataInput {
    description: String
    tags: [String!]
    people: [String!]
    place: String
    "When it's from: YYYY, YYYY-MM or YYYY-MM-DD."
    date: String
  }

  extend type Item {
    description: Description
    tags: [Tag!]!
    people: [String!]!
    place: String
    "When it's from (YYYY, YYYY-MM or YYYY-MM-DD), as opposed to when it was uploaded."
    date: String
    "Who last renamed, moved, edited or uploaded it."
    lastEditor: Person!
    "The drive it's in."
    drive: Drive!
    "Your role on it (drive role, raised by any share on it or above it)."
    myRole: Role!
  }
`;

type Ctx = MercuriusContext;

/** An item's drive. Items only reach clients from drives the caller can see, so it exists. */
async function driveOf(ctx: Ctx, item: ItemDoc): Promise<DriveDoc> {
  const drive = await repos(ctx).drives.findById(item.driveId);
  if (!drive) throw itemNotFound();
  return drive;
}

export const MAX_MOVE = 500;
const LIMITS = { description: 5000, tags: 50, tag: 50, people: 50, person: 100, place: 200 };

const itemNotFound = () => gqlError("NOT_FOUND", "That item doesn't exist or you don't have access to it.");

/** A live, finished item the caller may act on, with its drive. NOT_FOUND hides what they can't see; FORBIDDEN when they can see it but not do this. */
export async function itemFor(ctx: Ctx, id: string, action: Action): Promise<{ item: ItemDoc; drive: DriveDoc }> {
  const { items, drives } = repos(ctx);
  const item = await items.findById(id);
  if (!item || item.trashed || item.uploadStatus === "uploading") throw itemNotFound();
  const drive = await drives.findById(item.driveId);
  if (!drive || drive.deletedAt) throw itemNotFound();
  const role = await roleOn(ctx, drive, item);
  if (role === "none") throw itemNotFound();
  if (!can(role, action)) throw gqlError("FORBIDDEN", "You can view this but not change it.");
  return { item, drive };
}

const nameTaken = (names: string[]) =>
  gqlError(
    "CONFLICT",
    names.length === 1
      ? `Something named "${names[0]}" is already there.`
      : `These names are already there: ${names.map((n) => `"${n}"`).join(", ")}.`,
    { reason: "NAME_TAKEN" },
  );

/** A list of short strings: trimmed, blanks dropped, duplicates (ignoring case) removed. */
function cleanList(raw: string[] | null, what: string, maxItems: number, maxLength: number): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const value of raw ?? []) {
    const v = value.normalize("NFC").trim();
    if (!v) continue;
    const name = cleanName(v, what, maxLength);
    if (seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push(name);
  }
  if (out.length > maxItems) throw gqlError("BAD_USER_INPUT", `At most ${maxItems} ${what.toLowerCase()} entries.`);
  return out;
}

interface MetadataInput {
  description?: string | null;
  tags?: string[] | null;
  people?: string[] | null;
  place?: string | null;
  date?: string | null;
}

/** Validates an edit. Undefined = leave alone; null or blank = clear. */
export function cleanMetadata(input: MetadataInput): MetadataChange {
  const change: MetadataChange = {};
  if (input.description !== undefined) {
    const d = input.description?.normalize("NFC").trim() ?? "";
    if (d.length > LIMITS.description) throw gqlError("BAD_USER_INPUT", `Descriptions can be at most ${LIMITS.description} characters.`);
    change.description = d || null;
  }
  if (input.tags !== undefined) change.tags = cleanList(input.tags, "Tag", LIMITS.tags, LIMITS.tag);
  if (input.people !== undefined) change.people = cleanList(input.people, "Person", LIMITS.people, LIMITS.person);
  if (input.place !== undefined) {
    const p = input.place?.trim() ?? "";
    change.place = p ? cleanName(p, "Place", LIMITS.place) : null;
  }
  if (input.date !== undefined) {
    const d = input.date?.trim() ?? "";
    if (d && !parseDate(d)) throw gqlError("BAD_USER_INPUT", "Dates are a year, year and month, or full date: 1985, 1985-06 or 1985-06-15.");
    change.date = d ? normalizeDate(d) : null;
  }
  return change;
}

/** 1985-6-1 → 1985-06-01. */
const normalizeDate = (d: string) =>
  d
    .split("-")
    .map((part, i) => (i === 0 ? part : part.padStart(2, "0")))
    .join("-");

export const organizeResolvers = {
  Query: {
    item: async (_root: unknown, args: { id: string }, ctx: Ctx): Promise<ItemDoc> => (await itemFor(ctx, args.id, "list")).item,
  },

  Mutation: {
    renameItem: async (_root: unknown, args: { id: string; name: string }, ctx: Ctx): Promise<ItemDoc> => {
      const { item } = await itemFor(ctx, args.id, "rename");
      const name = cleanItemName(args.name, item.kind === "folder" ? "Folder name" : "File name");
      if (name === item.name) return item;
      const fileFields =
        item.kind === "file" ? { ext: extensionOf(name), category: categoryOf(name, item.mimeType ?? "application/octet-stream") } : {};
      const held = await releaseAbandonedUploads(ctx, item.driveId, item.parentId, [name]);
      if (held.length) throw heldByUpload(held);
      try {
        return await repos(ctx).items.rename(item, name, ctx.auth.userId, fileFields);
      } catch (err) {
        if (err instanceof NameTakenError) throw nameTaken([name]);
        throw err;
      }
    },

    moveItems: async (_root: unknown, args: { ids: string[]; driveId: string; parentId?: string | null }, ctx: Ctx): Promise<ItemDoc[]> => {
      const ids = [...new Set(args.ids)];
      if (ids.length === 0) return [];
      if (ids.length > MAX_MOVE) throw gqlError("BAD_USER_INPUT", `Move at most ${MAX_MOVE} items at a time.`);
      const { items, drives } = repos(ctx);

      // The destination: a live folder, or the drive's root, where the caller can add things.
      const drive = await drives.findById(args.driveId);
      if (!drive || drive.deletedAt) throw gqlError("NOT_FOUND", "That folder doesn't exist or you don't have access to it.");
      let parent: ItemDoc | null = null;
      if (args.parentId) {
        parent = await items.findById(args.parentId);
        if (!parent || parent.kind !== "folder" || parent.trashed || !parent.driveId.equals(drive._id)) {
          throw gqlError("NOT_FOUND", "That folder doesn't exist or you don't have access to it.");
        }
      }
      const destRole = await roleOn(ctx, drive, parent);
      if (destRole === "none") throw gqlError("NOT_FOUND", "That folder doesn't exist or you don't have access to it.");
      if (!can(destRole, "move")) throw gqlError("FORBIDDEN", "You can view that folder but not add to it.");

      const moving: ItemDoc[] = [];
      for (const id of ids) {
        const { item } = await itemFor(ctx, id, "move");
        if (!item.driveId.equals(drive._id)) {
          throw gqlError("BAD_USER_INPUT", "Items can only be moved within their drive for now.", { reason: "CROSS_DRIVE" });
        }
        moving.push(item);
      }

      // A folder can't go into itself or anything inside it.
      const movingIds = new Set(ids);
      if (parent && [parent._id, ...parent.ancestors.map((a) => a._id)].some((a) => movingIds.has(a.toHexString()))) {
        throw gqlError("BAD_USER_INPUT", "A folder can't be moved inside itself.", { reason: "MOVE_CYCLE" });
      }

      const destParentId = parent?._id ?? null;
      const alreadyThere = (i: ItemDoc) => (i.parentId && destParentId ? i.parentId.equals(destParentId) : i.parentId === destParentId);
      const toMove = moving.filter((i) => !alreadyThere(i));
      const depth = parent ? parent.ancestors.length + 1 : 0;
      for (const item of toMove) {
        const below = item.kind === "folder" ? await items.depthBelow(item) : 0;
        if (depth + below >= MAX_DEPTH) throw gqlError("BAD_USER_INPUT", `Folders can be nested at most ${MAX_DEPTH} levels deep.`);
      }

      // Every name must be free there (and not used twice among the items moving), or nothing moves.
      const seen = new Map<string, string>();
      const twice: string[] = [];
      for (const i of toMove) {
        const key = i.name.toLowerCase();
        if (seen.has(key)) twice.push(i.name);
        else seen.set(key, i.name);
      }
      if (twice.length) throw nameTaken(twice);
      const held = await releaseAbandonedUploads(ctx, drive._id, destParentId, toMove.map((i) => i.name));
      if (held.length) throw heldByUpload(held);
      const taken = await items.namesTaken(drive._id, destParentId, toMove.map((i) => i.name), toMove.map((i) => i._id));
      if (taken.length) throw nameTaken(taken);

      const moved = new Map<string, ItemDoc>();
      for (const item of toMove) {
        try {
          moved.set(item._id.toHexString(), await items.move(item, parent, ctx.auth.userId));
          // In or out of a "Don't read contents" folder (R56).
          await syncPrivacy(ctx, [item._id]);
        } catch (err) {
          if (err instanceof NameTakenError) throw nameTaken([item.name]);
          throw err;
        }
      }
      return moving.map((i) => moved.get(i._id.toHexString()) ?? i);
    },

    updateMetadata: async (_root: unknown, args: { id: string; input: MetadataInput }, ctx: Ctx): Promise<ItemDoc> => {
      const { item } = await itemFor(ctx, args.id, "editMetadata");
      const change = cleanMetadata(args.input);
      if (Object.keys(change).length === 0) return item;
      return repos(ctx).items.updateMetadata(item, change, ctx.auth.userId);
    },
  },

  Item: {
    description: (i: ItemDoc) => (i.description ? { value: i.description.value, source: i.description.source.toUpperCase() } : null),
    tags: (i: ItemDoc) => (i.tags ?? []).map((t) => ({ name: t.name, source: t.source.toUpperCase() })),
    people: (i: ItemDoc) => i.people ?? [],
    drive: async (i: ItemDoc, _args: unknown, ctx: Ctx) => {
      const d = withRole(ctx.auth.userId, await driveOf(ctx, i));
      return d.myRole === "none" ? { ...d, viaShare: true } : d;
    },
    myRole: async (i: ItemDoc, _args: unknown, ctx: Ctx) => (await roleOn(ctx, await driveOf(ctx, i), i)).toUpperCase(),
    lastEditor: async (i: ItemDoc, _args: unknown, ctx: Ctx) => {
      const p = (await repos(ctx).users.findByIds([i.lastEditorId])).get(i.lastEditorId);
      return { id: i.lastEditorId, email: p?.email ?? "", name: p?.name ?? (i.lastEditorId === i.uploaderId ? i.uploaderName : null) };
    },
  },
};
