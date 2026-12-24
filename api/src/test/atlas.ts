import { MongoClient, type Db } from "mongodb";
import { ensureIndexes } from "../db/indexes.js";
import { SEARCH_INDEX } from "../search/index-definition.js";
import { applySearchIndex } from "../search/apply.js";

/**
 * MongoDB Atlas Local (Docker image mongodb/mongodb-atlas-local), for tests that need Atlas
 * Search. Set ATLAS_LOCAL_URI to run them (see AGENTS.md); only a loopback address counts. CI must
 * run them, so there a missing URI fails instead of skipping.
 */
function atlasLocalUri(): string | undefined {
  const uri = process.env.ATLAS_LOCAL_URI;
  if (uri && /^mongodb:\/\/(127\.0\.0\.1|localhost)(:\d+)?\//.test(uri)) return uri;
  if (process.env.CI) throw new Error("CI must run the search tests: start Atlas Local and set ATLAS_LOCAL_URI");
  return undefined;
}

export const hasAtlasLocal = atlasLocalUri() !== undefined;

/** A fresh database on Atlas Local with the app's indexes and the search index, ready to query. */
export async function startAtlasLocal(): Promise<{ db: Db; stop: () => Promise<void> }> {
  const client = await MongoClient.connect(atlasLocalUri()!);
  const db = client.db(`search-test-${process.pid}-${Date.now()}`);
  await ensureIndexes(db);
  await applySearchIndex(db, { timeoutMs: 180_000 });
  return {
    db,
    stop: async () => {
      await db.dropDatabase();
      await client.close();
    },
  };
}

/** Waits until the search index has caught up with the collection (it syncs asynchronously). */
export async function waitForSync(db: Db, timeoutMs = 60_000): Promise<void> {
  const items = db.collection("items");
  const want = await items.countDocuments();
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const [meta] = await items
      .aggregate<{ count: { total: number } }>([{ $searchMeta: { index: SEARCH_INDEX, exists: { path: "_id" }, count: { type: "total" } } }])
      .toArray();
    if ((meta?.count.total ?? 0) >= want) return;
    if (Date.now() > deadline) throw new Error(`Search index has ${meta?.count.total ?? 0} of ${want} items after ${timeoutMs} ms`);
    await new Promise((r) => setTimeout(r, 250));
  }
}
