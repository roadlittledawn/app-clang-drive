import type { Document, ObjectId } from "mongodb";
import { SEARCH_INDEX } from "./index-definition.js";

/** Everything a search needs, already resolved to ids. */
export interface SearchSpec {
  /** The scored words; empty = filters only, newest first. */
  text: string;
  /** Access: drives the caller belongs to (R45). */
  driveIds: ObjectId[];
  /** Access: items shared with the caller, which cover their descendants (task 21). */
  sharedRootIds: ObjectId[];
  filters: {
    categories?: string[];
    kind?: "file" | "folder";
    uploaderIds?: string[];
    /** Within these drives (already limited to the caller's). */
    inDriveIds?: ObjectId[];
    /** Within this folder, at any depth. */
    folderId?: ObjectId;
    modifiedFrom?: Date;
    modifiedBefore?: Date;
  };
  /** The recency nudge's origin. Fixed for a search's pages: searchAfter needs the same query. */
  now: Date;
  /** searchSequenceToken of the previous page's last hit. */
  after?: string;
  limit: number;
}

const FUZZY = { maxEdits: 1, prefixLength: 1, maxExpansions: 50 };
const DAY_MS = 86_400_000;

/**
 * Scored clauses (docs/architecture.md: "Search"). Boosts set the tiers from R41: the name, then curated metadata
 * (tags, description, people, place), then who uploaded it and where it is, then the text inside.
 * Matching several fields adds up, so a strong all-round match beats one weak name match.
 */
export function scoredClauses(text: string): Document[] {
  const boost = (value: number) => ({ score: { boost: { value } } });
  return [
    { phrase: { query: text, path: "name", slop: 0, ...boost(12) } },
    { autocomplete: { query: text, path: "name", tokenOrder: "any", fuzzy: { maxEdits: 1, prefixLength: 1 }, ...boost(8) } },
    { text: { query: text, path: "name", fuzzy: FUZZY, ...boost(6) } },
    { text: { query: text, path: ["tags.name", "description.value", "people", "place"], fuzzy: FUZZY, ...boost(4) } },
    { text: { query: text, path: "uploaderName", ...boost(3) } },
    { text: { query: text, path: "pathText", ...boost(2) } },
    { phrase: { query: text, path: "extractedText", slop: 2, ...boost(2) } },
    { text: { query: text, path: "extractedText", fuzzy: FUZZY, ...boost(1) } },
  ];
}

/** The access and user filters: they narrow the results without changing scores. */
function filterClauses(spec: SearchSpec): Document[] {
  const { filters: f } = spec;
  const access: Document[] = [{ in: { path: "driveId", value: spec.driveIds } }];
  if (spec.sharedRootIds.length) {
    access.push({ in: { path: "_id", value: spec.sharedRootIds } }, { in: { path: "ancestors._id", value: spec.sharedRootIds } });
  }
  const out: Document[] = [
    { equals: { path: "trashed", value: false } },
    { compound: { should: access, minimumShouldMatch: 1 } },
  ];
  if (f.categories?.length) out.push({ in: { path: "category", value: f.categories } });
  if (f.kind) out.push({ equals: { path: "kind", value: f.kind } });
  if (f.uploaderIds) out.push({ in: { path: "uploaderId", value: f.uploaderIds } });
  if (f.inDriveIds) out.push({ in: { path: "driveId", value: f.inDriveIds } });
  if (f.folderId) out.push({ equals: { path: "ancestors._id", value: f.folderId } });
  if (f.modifiedFrom || f.modifiedBefore) {
    out.push({ range: { path: "modifiedAt", ...(f.modifiedFrom && { gte: f.modifiedFrom }), ...(f.modifiedBefore && { lt: f.modifiedBefore }) } });
  }
  return out;
}

/** The aggregation pipeline for one page of results. Callers check access is non-empty first. */
export function buildSearchPipeline(spec: SearchSpec): Document[] {
  const text = spec.text.trim();
  const compound: Document = {
    filter: filterClauses(spec),
    // Files still uploading aren't there yet (R45).
    mustNot: [{ equals: { path: "uploadStatus", value: "uploading" } }],
  };
  if (text) {
    // An item must match the words somewhere (at least one scored clause)…
    compound.must = [{ compound: { should: scoredClauses(text), minimumShouldMatch: 1 } }];
    // …and recency only nudges the order. (Every item is "near" now, so it can't sit with the
    // clauses above: it would satisfy minimumShouldMatch on its own and match everything.)
    compound.should = [{ near: { path: "modifiedAt", origin: spec.now, pivot: 180 * DAY_MS, score: { boost: { value: 1 } } } }];
  }
  const search: Document = {
    index: SEARCH_INDEX,
    compound,
    // Ties broken by _id, so pages never repeat or skip a result.
    sort: text ? { score: { $meta: "searchScore", order: -1 }, _id: 1 } : { modifiedAt: -1, _id: 1 },
  };
  if (text) search.highlight = { path: ["extractedText", "description.value"], maxNumPassages: 2 };
  if (spec.after) search.searchAfter = spec.after;
  return [
    { $search: search },
    { $limit: spec.limit },
    {
      $addFields: {
        _score: { $meta: "searchScore" },
        _token: { $meta: "searchSequenceToken" },
        ...(text && { _highlights: { $meta: "searchHighlights" } }),
      },
    },
    // The extracted text can be 100 KB; results show a highlight instead.
    { $project: { extractedText: 0 } },
  ];
}
