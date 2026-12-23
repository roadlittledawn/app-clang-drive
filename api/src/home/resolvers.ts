import type { MercuriusContext } from "mercurius";
import { ObjectId } from "mongodb";
import { accessScope } from "../access/resolve.js";
import { withRole, type DriveParent } from "../drives/resolvers.js";
import { repos } from "../graphql/context.js";
import { gqlError } from "../graphql/errors.js";
import type { ItemDoc } from "../items/repository.js";

/** The home page: Recent (R36, R37) and storage used (R39). */
export const homeSchema = /* GraphQL */ `
  extend type Query {
    """
    Files most recently uploaded or changed anywhere you can reach (your drives and what's shared
    with you), newest first (R36). byMe keeps the ones you last uploaded or changed (R37).
    """
    recent(byMe: Boolean = false, after: String, first: Int): RecentPage!
    "Storage used per drive you're in and in total; app admins also see every drive's total (R39)."
    storage: StorageSummary!
  }

  type RecentPage {
    items: [Item!]!
    "Null on the last page."
    nextCursor: String
  }

  type StorageSummary {
    "Your drives (My Files first), each with bytesUsed."
    drives: [Drive!]!
    "Bytes across your drives."
    total: Float!
    "Admins only: bytes across every drive in Clang Drive, deleted drives awaiting purge included."
    allDrives: Float
    "Admins only: the database's data and index size."
    database: Float
  }
`;

type Ctx = MercuriusContext;

const PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 100;

const encodeCursor = (i: ItemDoc) => Buffer.from(JSON.stringify({ t: i.modifiedAt.toISOString(), id: i._id.toHexString() })).toString("base64url");
function decodeCursor(raw: string): { modifiedAt: Date; id: ObjectId } {
  try {
    const { t, id } = JSON.parse(Buffer.from(raw, "base64url").toString()) as { t: string; id: string };
    const modifiedAt = new Date(t);
    if (!Number.isNaN(modifiedAt.getTime()) && ObjectId.isValid(id)) return { modifiedAt, id: new ObjectId(id) };
  } catch {
    // fall through
  }
  throw gqlError("BAD_USER_INPUT", "That cursor isn't valid.");
}

interface StorageParent {
  drives: DriveParent[];
  admin: boolean;
}

export const homeResolvers = {
  Query: {
    recent: async (_root: unknown, args: { byMe?: boolean | null; after?: string | null; first?: number | null }, ctx: Ctx) => {
      const first = args.first ?? PAGE_SIZE;
      if (!Number.isInteger(first) || first < 1 || first > MAX_PAGE_SIZE) throw gqlError("BAD_USER_INPUT", `first must be between 1 and ${MAX_PAGE_SIZE}.`);
      const { drives, items } = repos(ctx);
      await drives.ensurePersonal(ctx.auth.userId);
      const scope = await accessScope(ctx);
      const page = await items.listRecent({
        driveIds: scope.drives.map((d) => d._id),
        sharedRootIds: scope.sharedRootIds,
        // Shares can point into a deleted drive; its files aren't reachable until it's restored.
        excludeDriveIds: scope.sharedRootIds.length ? await drives.deletedIds() : [],
        byUserId: args.byMe ? ctx.auth.userId : undefined,
        limit: first + 1,
        after: args.after ? decodeCursor(args.after) : undefined,
      });
      const shown = page.slice(0, first);
      return { items: shown, nextCursor: page.length > first ? encodeCursor(shown.at(-1)!) : null };
    },

    storage: async (_root: unknown, _args: unknown, ctx: Ctx): Promise<StorageParent> => {
      const { drives } = repos(ctx);
      await drives.ensurePersonal(ctx.auth.userId);
      const mine = (await drives.listForUser(ctx.auth.userId)).map((d) => withRole(ctx.auth.userId, d));
      return { drives: mine, admin: ctx.auth.isAdmin };
    },
  },

  StorageSummary: {
    total: (s: StorageParent) => s.drives.reduce((n, d) => n + d.bytesUsed, 0),
    allDrives: (s: StorageParent, _args: unknown, ctx: Ctx) => (s.admin ? repos(ctx).drives.totalBytes() : null),
    database: (s: StorageParent, _args: unknown, ctx: Ctx) => (s.admin ? repos(ctx).drives.databaseBytes() : null),
  },
};
