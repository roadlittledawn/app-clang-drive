import type { MercuriusContext } from "mercurius";
import { accessScope, roleOn, visiblePath } from "../access/resolve.js";
import { can, type Role } from "../access/roles.js";
import { withRole, type DriveParent } from "../drives/resolvers.js";
import type { DriveDoc } from "../drives/repository.js";
import { repos } from "../graphql/context.js";
import { gqlError } from "../graphql/errors.js";
import { cleanItemName } from "../graphql/validate.js";
import { MAX_DEPTH, NameTakenError, type ItemDoc } from "./repository.js";
import { heldByUpload, releaseAbandonedUploads } from "../files/held-names.js";
import { ensureFolderPath } from "./folder-path.js";
import { decodeCursor, encodeCursor, type SortField, type SortSpec } from "./sort.js";

export const itemSchema = /* GraphQL */ `
  extend type Query {
    """
    One page of a folder's contents (id null = the drive's root): folders first, then files, each in
    the requested order. Pass nextCursor back as after for the next page.
    """
    folder(driveId: ID!, id: ID, sort: SortInput, after: String, first: Int): FolderPage!
  }

  extend type Mutation {
    "Creates a folder (editors). parentId null = the drive's root."
    createFolder(driveId: ID!, parentId: ID, name: String!): Item!
    """
    Makes sure the folders along path ("Trip/Day 1") exist under parentId, creating the missing
    ones (editors), and returns the deepest. For a folder upload's empty folders; folders that
    hold files are created by beginUpload's relativePath.
    """
    createFolderPath(driveId: ID!, parentId: ID, path: String!): Item!
  }

  enum ItemKind {
    FILE
    FOLDER
  }

  enum SortField {
    NAME
    MODIFIED
    SIZE
    TYPE
  }

  enum SortDirection {
    ASC
    DESC
  }

  input SortInput {
    field: SortField! = NAME
    direction: SortDirection! = ASC
  }

  "A folder on an item's path."
  type FolderRef {
    id: ID!
    name: String!
  }

  type Item {
    id: ID!
    kind: ItemKind!
    name: String!
    driveId: ID!
    "Null at the drive's root."
    parentId: ID
    "Folders from the drive's root down to the parent, for breadcrumbs."
    path: [FolderRef!]!
    "Files only."
    size: Float
    mimeType: String
    ext: String
    category: String
    "Who created or uploaded it."
    uploaderId: ID!
    uploaderName: String!
    createdAt: DateTime!
    modifiedAt: DateTime!
    """
    Folders only: the files anywhere below it, not counting the trash. Worked out on request, so
    ask for it on one folder (details), not in listings. Null for files.
    """
    contents: FolderContents
  }

  type FolderContents {
    files: Int!
    bytes: Float!
  }

  type FolderPage {
    drive: Drive!
    "Null at the drive's root."
    folder: Item
    "Your role here (drive role, raised by any share on this folder or above it)."
    myRole: Role!
    items: [Item!]!
    "Null on the last page."
    nextCursor: String
  }
`;

type Ctx = MercuriusContext;

const PAGE_SIZE = 100;
const notFound = () => gqlError("NOT_FOUND", "That folder doesn't exist or you don't have access to it.");

/** A live drive plus, optionally, a live folder in it; NOT_FOUND otherwise. */
async function loadPlace(ctx: Ctx, driveId: string, folderId?: string | null): Promise<{ drive: DriveDoc; folder: ItemDoc | null }> {
  const { drives, items } = repos(ctx);
  const drive = await drives.findById(driveId);
  if (!drive || drive.deletedAt) throw notFound();
  if (!folderId) return { drive, folder: null };
  const folder = await items.findById(folderId);
  if (!folder || folder.kind !== "folder" || folder.trashed || !folder.driveId.equals(drive._id)) throw notFound();
  return { drive, folder };
}

function parseSort(input?: { field?: string; direction?: string } | null): SortSpec {
  return {
    field: (input?.field ?? "NAME").toLowerCase() as SortField,
    dir: input?.direction === "DESC" ? -1 : 1,
  };
}

interface FolderPageParent {
  drive: DriveParent;
  folder: ItemDoc | null;
  myRole: Role;
  items: ItemDoc[];
  nextCursor: string | null;
}

export const itemResolvers = {
  Query: {
    folder: async (
      _root: unknown,
      args: { driveId: string; id?: string | null; sort?: { field?: string; direction?: string } | null; after?: string | null; first?: number | null },
      ctx: Ctx,
    ): Promise<FolderPageParent> => {
      const { drive, folder } = await loadPlace(ctx, args.driveId, args.id);
      const role = await roleOn(ctx, drive, folder);
      if (!can(role, "list")) throw notFound();
      const sort = parseSort(args.sort);
      const cursor = args.after ? decodeCursor(args.after, sort) : undefined;
      const first = args.first ?? PAGE_SIZE;
      if (!Number.isInteger(first) || first < 1 || first > PAGE_SIZE) {
        throw gqlError("BAD_USER_INPUT", `first must be between 1 and ${PAGE_SIZE}.`);
      }
      const page = await repos(ctx).items.listFolder({ driveId: drive._id, parentId: folder?._id ?? null, sort, cursor, limit: first });
      return {
        drive: (() => {
          const d = withRole(ctx.auth.userId, drive);
          return d.myRole === "none" ? { ...d, viaShare: true } : d;
        })(),
        folder,
        myRole: role,
        items: page.items,
        nextCursor: page.next ? encodeCursor(page.next) : null,
      };
    },
  },

  Mutation: {
    createFolder: async (
      _root: unknown,
      args: { driveId: string; parentId?: string | null; name: string },
      ctx: Ctx,
    ): Promise<ItemDoc> => {
      const { drive, folder: parent } = await loadPlace(ctx, args.driveId, args.parentId);
      const role = await roleOn(ctx, drive, parent);
      if (role === "none") throw notFound();
      if (!can(role, "createFolder")) throw gqlError("FORBIDDEN", "You can view this folder but not add to it.");
      const name = cleanItemName(args.name, "Folder name");
      if (parent && parent.ancestors.length + 1 >= MAX_DEPTH) {
        throw gqlError("BAD_USER_INPUT", `Folders can be nested at most ${MAX_DEPTH} levels deep.`);
      }
      const held = await releaseAbandonedUploads(ctx, drive._id, parent?._id ?? null, [name]);
      if (held.length) throw heldByUpload(held);
      try {
        return await repos(ctx).items.createFolder({
          driveId: drive._id,
          parent,
          name,
          userId: ctx.auth.userId,
          userName: ctx.auth.name ?? ctx.auth.email,
        });
      } catch (err) {
        if (err instanceof NameTakenError) {
          throw gqlError("CONFLICT", `Something named "${name}" is already in this folder.`, { reason: "NAME_TAKEN" });
        }
        throw err;
      }
    },
    createFolderPath: async (
      _root: unknown,
      args: { driveId: string; parentId?: string | null; path: string },
      ctx: Ctx,
    ): Promise<ItemDoc> => {
      const { drive, folder: parent } = await loadPlace(ctx, args.driveId, args.parentId);
      const role = await roleOn(ctx, drive, parent);
      if (role === "none") throw notFound();
      if (!can(role, "createFolder")) throw gqlError("FORBIDDEN", "You can view this folder but not add to it.");
      const deepest = await ensureFolderPath(ctx, drive, parent, args.path);
      if (!deepest) throw gqlError("BAD_USER_INPUT", "path must name at least one folder.");
      return deepest;
    },
  },

  Item: {
    id: (i: ItemDoc) => i._id.toHexString(),
    kind: (i: ItemDoc) => i.kind.toUpperCase(),
    driveId: (i: ItemDoc) => i.driveId.toHexString(),
    // Someone who only has a share sees the path from the shared folder down (R35).
    parentId: async (i: ItemDoc, _args: unknown, ctx: Ctx) =>
      visiblePath(await accessScope(ctx), i).atTop ? null : (i.parentId?.toHexString() ?? null),
    path: async (i: ItemDoc, _args: unknown, ctx: Ctx) =>
      visiblePath(await accessScope(ctx), i).ancestors.map((a) => ({ id: a._id.toHexString(), name: a.name })),
    contents: async (i: ItemDoc, _args: unknown, ctx: Ctx) => (i.kind === "folder" ? repos(ctx).items.totalsUnder(i._id) : null),
  },

  FolderPage: {
    myRole: (p: FolderPageParent) => p.myRole.toUpperCase(),
  },
};
