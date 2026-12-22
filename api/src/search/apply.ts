import type { Db } from "mongodb";
import { SEARCH_INDEX, searchIndexDefinition } from "./index-definition.js";

/**
 * Creates the search index on `items`, or updates it to the definition in the repo, then waits
 * until it can be queried. Atlas builds it in the background; the wait covers that.
 */
export async function applySearchIndex(db: Db, opts: { timeoutMs?: number; log?: (msg: string) => void } = {}): Promise<"created" | "updated"> {
  const items = db.collection("items");
  // listSearchIndexes needs the collection to exist.
  if (!(await db.listCollections({ name: "items" }).hasNext())) await db.createCollection("items");
  const existing = await items.listSearchIndexes(SEARCH_INDEX).toArray();
  let action: "created" | "updated";
  if (existing.length) {
    await items.updateSearchIndex(SEARCH_INDEX, searchIndexDefinition);
    action = "updated";
  } else {
    await items.createSearchIndex({ name: SEARCH_INDEX, definition: searchIndexDefinition });
    action = "created";
  }
  opts.log?.(`${action} ${SEARCH_INDEX}; waiting for it to be ready…`);
  await waitUntilQueryable(db, opts.timeoutMs ?? 10 * 60_000);
  return action;
}

/** What listSearchIndexes reports (the parts used here). */
interface SearchIndexStatus {
  status?: string;
  queryable?: boolean;
  latestDefinitionVersion?: { version?: number };
  statusDetail?: { mainIndex?: { status?: string; definitionVersion?: { version?: number } } }[];
}

/** READY, queryable, and (right after an update) serving the latest definition on every node. */
export function isServingLatest(ix: SearchIndexStatus | undefined): boolean {
  if (!ix || ix.status !== "READY" || !ix.queryable) return false;
  const latest = ix.latestDefinitionVersion?.version;
  if (latest === undefined || !ix.statusDetail?.length) return true;
  return ix.statusDetail.every((d) => d.mainIndex?.status === "READY" && d.mainIndex.definitionVersion?.version === latest);
}

export async function waitUntilQueryable(db: Db, timeoutMs: number): Promise<void> {
  const items = db.collection("items");
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const [ix] = (await items.listSearchIndexes(SEARCH_INDEX).toArray()) as SearchIndexStatus[];
    if (ix?.status === "FAILED") throw new Error(`Search index ${SEARCH_INDEX} failed to build.`);
    if (isServingLatest(ix)) return;
    if (Date.now() > deadline) throw new Error(`Search index ${SEARCH_INDEX} wasn't ready after ${Math.round(timeoutMs / 1000)} s (status ${ix?.status ?? "missing"}).`);
    await new Promise((r) => setTimeout(r, 1000));
  }
}
