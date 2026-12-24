import { createHash } from "node:crypto";
import type { MercuriusContext } from "mercurius";
import { ObjectId } from "mongodb";
import { PERSONAL_DRIVE_NAME, type DriveDoc } from "../drives/repository.js";
import { accessScope, roleOn } from "../access/resolve.js";
import { can } from "../access/roles.js";
import { repos } from "../graphql/context.js";
import { gqlError } from "../graphql/errors.js";
import type { ItemDoc } from "../items/repository.js";
import { buildSearchPipeline, type SearchSpec } from "./query.js";
import { parseQuery, type ParsedQuery } from "./syntax.js";

export const searchSchema = /* GraphQL */ `
  extend type Query {
    """
    Searches every item you can access by name, folder path, uploader, tags, description and the
    text inside files, ranked by relevance (R40–R45). q also takes filters: type:pdf (or image,
    video, folder…), owner:me or owner:<name>, in:"<drive name>", after:2019 and before:2020-06-01
    (a year, month or day). With only filters, results are newest first. Pass nextCursor back as
    after for the next page.
    """
    search(q: String!, filters: SearchFilters, after: String, first: Int): SearchPage!
  }

  "Filters set outside the query text (they combine with the ones in it)."
  input SearchFilters {
    driveId: ID
    "Within this folder, at any depth."
    folderId: ID
    category: String
    kind: ItemKind
    ownerId: ID
    modifiedFrom: DateTime
    modifiedBefore: DateTime
  }

  type SearchPage {
    hits: [SearchHit!]!
    "Null on the last page."
    nextCursor: String
    "The words ranked by, after taking out the filters."
    text: String!
    "The filters read from the query text, so the UI can show them as chips."
    applied: AppliedSearch!
  }

  type AppliedSearch {
    categories: [String!]!
    kind: ItemKind
    owner: String
    drive: String
    modifiedFrom: DateTime
    modifiedBefore: DateTime
    "Tokens that looked like filters but weren't valid, such as type:banana."
    ignored: [String!]!
  }

  type SearchHit {
    item: Item!
    score: Float!
    "The drive it's in, for showing where the match is."
    driveName: String!
    "Matching passages in the description or the text inside the file."
    highlights: [SearchHighlight!]!
  }

  type SearchHighlight {
    "description.value or extractedText."
    field: String!
    parts: [HighlightPart!]!
  }

  type HighlightPart {
    text: String!
    "True for the words that matched."
    hit: Boolean!
  }
`;

type Ctx = MercuriusContext;

const PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 50;
const MAX_QUERY_LENGTH = 500;

type Hit = ItemDoc & {
  _score: number;
  _token: string;
  _highlights?: { path: string; texts: { value: string; type: "hit" | "text" }[] }[];
};

interface Filters {
  driveId?: string | null;
  folderId?: string | null;
  category?: string | null;
  kind?: string | null;
  ownerId?: string | null;
  modifiedFrom?: Date | null;
  modifiedBefore?: Date | null;
}

interface SearchPageParent {
  hits: { item: ItemDoc; score: number; driveName: string; highlights: { field: string; parts: { text: string; hit: boolean }[] }[] }[];
  nextCursor: string | null;
  text: string;
  applied: ParsedQuery;
}

/** A cursor: the last hit's token, the search's fixed "now", and a key of the query it belongs to. */
interface Cursor {
  t: string;
  n: string;
  k: string;
}
const encodeCursor = (c: Cursor) => Buffer.from(JSON.stringify(c)).toString("base64url");
function decodeCursor(raw: string): Cursor {
  try {
    const c = JSON.parse(Buffer.from(raw, "base64url").toString()) as Cursor;
    if (typeof c.t === "string" && typeof c.k === "string" && !Number.isNaN(Date.parse(c.n))) return c;
  } catch {
    // fall through
  }
  throw gqlError("BAD_USER_INPUT", "That cursor isn't valid. Start the search again.");
}

const oid = (id: string) => (ObjectId.isValid(id) ? new ObjectId(id) : undefined);
const driveLabel = (d: DriveDoc) => (d.kind === "personal" ? PERSONAL_DRIVE_NAME : d.name);
const empty = (text: string, applied: ParsedQuery): SearchPageParent => ({ hits: [], nextCursor: null, text, applied });

export const searchResolvers = {
  Query: {
    search: async (
      _root: unknown,
      args: { q: string; filters?: Filters | null; after?: string | null; first?: number | null },
      ctx: Ctx,
    ): Promise<SearchPageParent> => {
      if (args.q.length > MAX_QUERY_LENGTH) throw gqlError("BAD_USER_INPUT", `Searches can be at most ${MAX_QUERY_LENGTH} characters.`);
      const limit = args.first ?? PAGE_SIZE;
      if (!Number.isInteger(limit) || limit < 1 || limit > MAX_PAGE_SIZE) {
        throw gqlError("BAD_USER_INPUT", `first must be between 1 and ${MAX_PAGE_SIZE}.`);
      }
      const { drives, items, users } = repos(ctx);
      const me = ctx.auth.userId;
      const parsed = parseQuery(args.q);
      const f = args.filters ?? {};

      const scope = await accessScope(ctx);
      const mine = scope.drives;
      const spec: SearchSpec = {
        text: parsed.text,
        driveIds: mine.map((d) => d._id),
        sharedRootIds: scope.sharedRootIds,
        filters: {
          categories: f.category ? [f.category] : parsed.categories.length ? parsed.categories : undefined,
          kind: f.kind ? (f.kind.toLowerCase() as "file" | "folder") : parsed.kind,
          modifiedFrom: f.modifiedFrom ?? parsed.modifiedFrom,
          modifiedBefore: f.modifiedBefore ?? parsed.modifiedBefore,
        },
        now: new Date(),
        limit,
      };
      const hasFilter = Object.values(spec.filters).some((v) => v !== undefined) || f.driveId || f.folderId || f.ownerId || parsed.owner || parsed.drive;
      if (!spec.text && !hasFilter) return empty("", parsed);
      if (spec.driveIds.length === 0 && spec.sharedRootIds.length === 0) return empty(spec.text, parsed);

      // Who: owner:me, owner:<name or email>, or an id.
      if (f.ownerId) spec.filters.uploaderIds = [f.ownerId];
      else if (parsed.owner) {
        spec.filters.uploaderIds = parsed.owner.toLowerCase() === "me" ? [me] : (await users.search(parsed.owner, 50)).map((u) => u._id);
        if (spec.filters.uploaderIds.length === 0) return empty(spec.text, parsed);
      }

      // Where: a drive by id or by name (in:), among the caller's own; a folder within them.
      if (f.driveId) {
        const d = mine.find((x) => x._id.toHexString() === f.driveId);
        if (!d) return empty(spec.text, parsed);
        spec.filters.inDriveIds = [d._id];
      } else if (parsed.drive) {
        const want = parsed.drive.toLowerCase();
        const exact = mine.filter((d) => driveLabel(d).toLowerCase() === want);
        const matches = exact.length ? exact : mine.filter((d) => driveLabel(d).toLowerCase().includes(want));
        if (matches.length === 0) return empty(spec.text, parsed);
        spec.filters.inDriveIds = matches.map((d) => d._id);
      }
      if (f.folderId) {
        const folder = await items.findById(f.folderId);
        const drive = folder && folder.kind === "folder" && !folder.trashed ? await drives.findById(folder.driveId) : null;
        if (!folder || !drive || !can(await roleOn(ctx, drive, folder), "list")) return empty(spec.text, parsed);
        spec.filters.folderId = oid(f.folderId);
      }

      // Pages repeat the first page's query exactly (searchAfter requires it), "now" included.
      const key = createHash("sha256")
        .update(JSON.stringify({ text: spec.text, filters: spec.filters, limit, me }))
        .digest("base64url");
      if (args.after) {
        const cursor = decodeCursor(args.after);
        if (cursor.k !== key) throw gqlError("BAD_USER_INPUT", "That cursor belongs to a different search. Start the search again.");
        spec.after = cursor.t;
        spec.now = new Date(cursor.n);
      }

      const found = await items.aggregate<Hit>(buildSearchPipeline(spec));
      const names = new Map(mine.map((d) => [d._id.toHexString(), driveLabel(d)]));
      const last = found.at(-1);
      return {
        text: spec.text,
        applied: parsed,
        nextCursor: last && found.length === limit ? encodeCursor({ t: last._token, n: spec.now.toISOString(), k: key }) : null,
        hits: found.map((h) => ({
          item: h,
          score: h._score,
          driveName: names.get(h.driveId.toHexString()) ?? "Shared with me",
          highlights: (h._highlights ?? []).map((x) => ({ field: x.path, parts: x.texts.map((t) => ({ text: t.value, hit: t.type === "hit" })) })),
        })),
      };
    },
  },

  AppliedSearch: {
    kind: (a: ParsedQuery) => a.kind?.toUpperCase() ?? null,
  },
};
