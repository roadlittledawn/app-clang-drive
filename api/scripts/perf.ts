/**
 * The N4 check: 100k items, then p95 for folder listings, Recent and search through the deployed API.
 *
 *   AWS_PROFILE=admin npx tsx scripts/perf.ts seed --dry-run   # what it would write, nothing written
 *   AWS_PROFILE=admin npx tsx scripts/perf.ts seed             # a "Perf test" drive with 100k items
 *   AWS_PROFILE=admin npx tsx scripts/perf.ts measure          # p50/p95 per query
 *   AWS_PROFILE=admin npx tsx scripts/perf.ts remove           # deletes the drive and every seeded item
 *
 * The drive is made through the API as the owner of the MCP server's key (mcp-server/.env), so the
 * measurement sees what that person sees: their real drives plus this one. Items are written straight
 * to Mongo in batches; they have no bytes in S3, are marked processed (so the janitor never queues
 * them), and carry `perfSeed: true`.
 */
import { BSON, MongoClient, ObjectId, type AnyBulkWriteOperation } from "mongodb";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { ssmSecret } from "../src/secrets.js";
import type { ItemDoc } from "../src/items/repository.js";

const DRIVE_NAME = "Perf test";
const TOTAL = Number(process.env.PERF_COUNT ?? 100_000);
const BIG_FOLDER_FILES = 5_000;
const BATCH = 1_000;
const REGION = process.env.AWS_REGION ?? "us-west-2";

// The MCP server's settings (KEY=value lines); what's already in the environment wins.
const envFile = fileURLToPath(new URL("../../mcp-server/.env", import.meta.url));
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, "utf8").split("\n")) {
    const m = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (m && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2]!.replace(/^(["'])(.*)\1$/, "$2");
  }
}
const API = process.env.API_BASE_URL ?? "https://api.drive.clintonlangosch.com";
const AUTH = process.env.AUTH_BASE_URL ?? "https://auth.clintonlangosch.com";

// --- API access with the MCP server's key -------------------------------------------------------

/** An access token from clang-auth for the key (tokens last 15 minutes; refreshed a minute early). */
let cached: { token: string; until: number } | undefined;
async function apiToken(): Promise<string> {
  if (cached && Date.now() < cached.until) return cached.token;
  const key = process.env.CLANG_AUTH_API_KEY;
  if (!key) throw new Error("Set CLANG_AUTH_API_KEY in mcp-server/.env (see its README).");
  const res = await fetch(new URL("/api/token", AUTH), { method: "POST", headers: { authorization: `Bearer ${key}` } });
  if (!res.ok) throw new Error(`clang-auth refused the key (${res.status}).`);
  const body = (await res.json()) as { token: string; expires_in: number };
  cached = { token: body.token, until: Date.now() + (body.expires_in - 60) * 1000 };
  return body.token;
}

async function gql<T>(query: string, variables: Record<string, unknown> = {}): Promise<T> {
  const res = await fetch(`${API}/graphql`, {
    method: "POST",
    headers: { authorization: `Bearer ${await apiToken()}`, "content-type": "application/json" },
    body: JSON.stringify({ query, variables }),
  });
  const body = (await res.json()) as { data?: T; errors?: { message: string }[] };
  if (body.errors?.length || !body.data) throw new Error(`API: ${body.errors?.[0]?.message ?? res.status}`);
  return body.data;
}

async function mongo() {
  const client = new MongoClient(await ssmSecret("/clang-drive/mongodb-uri", REGION)());
  return { client, db: client.db(process.env.MONGODB_DB ?? "clang-drive") };
}

type Drives = { me: { id: string; name: string | null; email: string }; drives: { id: string; name: string; kind: string }[] };
const whoAndDrives = () => gql<Drives>(`{ me { id name email } drives { id name kind } }`);

// --- Seed data ---------------------------------------------------------------------------------

/** A small seeded PRNG, so every run makes the same library. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}
const rand = rng(20261223);
const pick = <T>(xs: readonly T[]) => xs[Math.floor(rand() * xs.length)]!;
const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));

const EVENTS = ["Beach trip", "Birthday party", "Christmas", "Thanksgiving", "School play", "Soccer season", "Camping", "Grandma's visit", "Road trip", "Graduation"];
const STEMS = ["IMG", "DSC", "Scan", "Photo", "Report card", "Recipe", "Letter", "Receipt", "Drawing", "Invoice", "Certificate", "Notes", "Itinerary", "Statement", "Video"];
const KINDS = [
  { ext: "jpg", mime: "image/jpeg", category: "image", weight: 60 },
  { ext: "pdf", mime: "application/pdf", category: "pdf", weight: 20 },
  { ext: "docx", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", category: "document", weight: 10 },
  { ext: "mp4", mime: "video/mp4", category: "video", weight: 5 },
  { ext: "txt", mime: "text/plain", category: "text", weight: 5 },
] as const;
const TAGS = ["family", "school", "holiday", "sports", "travel", "recipes", "taxes", "medical", "art", "pets", "house", "car"];
const PEOPLE = ["Grandma", "Grandpa", "Mom", "Dad", "Aunt Rosa", "Uncle Ben", "Emma", "Liam", "Olivia", "Noah"];
const PLACES = ["Portland", "Seattle", "Cannon Beach", "Bend", "San Diego", "Chicago", "Lake Tahoe", "Boise"];
const UPLOADERS = [
  { id: "perf-user-1", name: "Rosa Perf" },
  { id: "perf-user-2", name: "Ben Perf" },
  { id: "perf-user-3", name: "Emma Perf" },
];
const WORDS = "the a and of to in for on with garden kitchen summer winter school teacher homework lunch dinner river mountain house car trip beach birthday cake soccer piano violin library museum hospital doctor dentist insurance mortgage receipt invoice payment balance account statement report grade reading writing science history math art music friends cousins neighbors weekend morning evening holiday snow rain sunshine picnic park zoo aquarium camping tent fire marshmallow".split(" ");
const KIND_WHEEL = KINDS.flatMap((k) => Array<typeof k>(k.weight).fill(k));

function words(bytes: number) {
  const out: string[] = [];
  let n = 0;
  while (n < bytes) {
    const w = pick(WORDS);
    out.push(w);
    n += w.length + 1;
  }
  return out.join(" ");
}

interface Ctx {
  driveId: ObjectId;
  me: { id: string; name: string };
}

const START = new Date("2014-01-01").getTime();
const SPAN = new Date("2026-12-01").getTime() - START;

function folder(ctx: Ctx, name: string, parent: ItemDoc | null): ItemDoc {
  const at = new Date(START + rand() * SPAN);
  const ancestors = parent ? [...parent.ancestors, { _id: parent._id, name: parent.name }] : [];
  return {
    _id: new ObjectId(),
    driveId: ctx.driveId,
    kind: "folder",
    name,
    parentId: parent?._id ?? null,
    ancestors,
    pathText: ancestors.map((a) => a.name).join(" / "),
    uploaderId: ctx.me.id,
    uploaderName: ctx.me.name,
    lastEditorId: ctx.me.id,
    createdAt: at,
    modifiedAt: at,
    tags: [],
    trashed: false,
    perfSeed: true,
  } as ItemDoc;
}

function file(ctx: Ctx, parent: ItemDoc, n: number): ItemDoc {
  const kind = pick(KIND_WHEEL);
  const who = rand() < 0.5 ? ctx.me : pick(UPLOADERS);
  const created = new Date(START + rand() * SPAN);
  const modified = new Date(Math.min(Date.now(), created.getTime() + rand() * 90 * 86_400_000));
  const id = new ObjectId();
  const name = `${pick(STEMS)} ${String(n).padStart(5, "0")}.${kind.ext}`;
  const withText = kind.category !== "image" && kind.category !== "video" ? rand() < 0.75 : rand() < 0.1;
  const doc: ItemDoc = {
    _id: id,
    driveId: ctx.driveId,
    kind: "file",
    name,
    parentId: parent._id,
    ancestors: [...parent.ancestors, { _id: parent._id, name: parent.name }],
    pathText: [...parent.ancestors.map((a) => a.name), parent.name].join(" / "),
    uploaderId: who.id,
    uploaderName: who.name,
    lastEditorId: who.id,
    createdAt: created,
    modifiedAt: modified,
    mimeType: kind.mime,
    ext: kind.ext,
    category: kind.category,
    size: kind.category === "video" ? int(20e6, 900e6) : int(40e3, 8e6),
    s3Key: `perf/${ctx.driveId.toHexString()}/${id.toHexString()}`,
    uploadStatus: "ready",
    tags: Array.from({ length: int(0, 3) }, () => pick(TAGS))
      .filter((t, i, a) => a.indexOf(t) === i)
      .map((t) => ({ name: t, source: "user" as const })),
    ...(rand() < 0.2 ? { description: { value: `${pick(EVENTS)} with ${pick(PEOPLE)} in ${pick(PLACES)}`, source: "user" as const } } : {}),
    ...(rand() < 0.4 ? { people: [pick(PEOPLE), pick(PEOPLE)].filter((p, i, a) => a.indexOf(p) === i) } : {}),
    ...(rand() < 0.3 ? { place: pick(PLACES) } : {}),
    ...(rand() < 0.5 ? { date: String(created.getUTCFullYear()) } : {}),
    processing: { status: "done", attempts: 1, updatedAt: modified, ai: "none" },
    ...(withText ? { extractedText: words(int(1_000, 3_000)) } : {}),
    trashed: false,
    perfSeed: true,
  } as ItemDoc;
  return doc;
}

/** The whole library: 20 year folders × 10 event folders, a 5,000-file folder, and files spread through them. */
function* library(ctx: Ctx): Generator<ItemDoc> {
  const years: ItemDoc[] = [];
  for (let y = 2007; y <= 2026; y++) years.push(folder(ctx, String(y), null));
  const events = years.flatMap((y) => EVENTS.map((e) => folder(ctx, e, y)));
  const big = folder(ctx, "Big folder", null);
  yield* years;
  yield* events;
  yield big;
  for (let i = 1; i <= BIG_FOLDER_FILES; i++) yield file(ctx, big, i);
  const rest = TOTAL - years.length - events.length - 1 - BIG_FOLDER_FILES;
  for (let i = 0; i < rest; i++) yield file(ctx, events[i % events.length]!, Math.floor(i / events.length) + 1);
}

// --- Commands ----------------------------------------------------------------------------------

async function seed(dryRun: boolean) {
  const { me, drives } = await whoAndDrives();
  const existing = drives.find((d) => d.name === DRIVE_NAME && d.kind === "SHARED");
  if (existing && !dryRun) throw new Error(`There's already a "${DRIVE_NAME}" drive. Run remove first.`);
  const ctx: Ctx = { driveId: existing ? new ObjectId(existing.id) : new ObjectId(), me: { id: me.id, name: me.name ?? me.email } };

  if (dryRun) {
    let count = 0;
    let bytes = 0;
    let text = 0;
    for (const doc of library(ctx)) {
      count++;
      bytes += BSON.calculateObjectSize(doc);
      if (doc.extractedText) text++;
    }
    console.log(`Would create the "${DRIVE_NAME}" shared drive (you as manager) and write ${count.toLocaleString()} items.`);
    console.log(`About ${(bytes / 1e6).toFixed(0)} MB of documents before indexes; ${text.toLocaleString()} files have text. Nothing was written.`);
    return;
  }

  const { createSharedDrive } = await gql<{ createSharedDrive: { id: string } }>(`mutation ($n: String!) { createSharedDrive(name: $n) { id } }`, { n: DRIVE_NAME });
  ctx.driveId = new ObjectId(createSharedDrive.id);
  const { client, db } = await mongo();
  try {
    const items = db.collection<ItemDoc>("items");
    let batch: AnyBulkWriteOperation<ItemDoc>[] = [];
    let written = 0;
    const t0 = Date.now();
    for (const doc of library(ctx)) {
      batch.push({ insertOne: { document: doc } });
      if (batch.length === BATCH) {
        await items.bulkWrite(batch, { ordered: false });
        written += batch.length;
        batch = [];
        if (written % 10_000 === 0) console.log(`${written.toLocaleString()} written (${((Date.now() - t0) / 1000).toFixed(0)} s)`);
      }
    }
    if (batch.length) await items.bulkWrite(batch, { ordered: false });
    written += batch.length;
    const bytes = await items.aggregate<{ b: number }>([{ $match: { driveId: ctx.driveId, kind: "file" } }, { $group: { _id: null, b: { $sum: "$size" } } }]).next();
    await db.collection("drives").updateOne({ _id: ctx.driveId }, { $set: { bytesUsed: bytes?.b ?? 0 } });
    console.log(`Seeded ${written.toLocaleString()} items in "${DRIVE_NAME}" (${ctx.driveId.toHexString()}) in ${((Date.now() - t0) / 1000).toFixed(0)} s.`);
    console.log("Search indexing runs in the background: measure waits for it.");
  } finally {
    await client.close();
  }
}

const pct = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]!;

async function measure() {
  const { drives } = await whoAndDrives();
  const drive = drives.find((d) => d.name === DRIVE_NAME && d.kind === "SHARED");
  if (!drive) throw new Error(`No "${DRIVE_NAME}" drive. Run seed first.`);
  const rounds = Number(process.env.PERF_ROUNDS ?? 30);

  const FOLDER = `query ($d: ID!, $f: ID, $s: SortInput, $a: String) { folder(driveId: $d, id: $f, sort: $s, after: $a) { items { id name } nextCursor } }`;
  const root = await gql<{ folder: { items: { id: string; name: string }[] } }>(FOLDER, { d: drive.id });
  const big = root.folder.items.find((i) => i.name === "Big folder")!.id;
  const y2015 = root.folder.items.find((i) => i.name === "2015")!.id;
  const nested = (await gql<{ folder: { items: { id: string; name: string }[] } }>(FOLDER, { d: drive.id, f: y2015 })).folder.items.find((i) => i.name === "Beach trip")!.id;
  const page2 = (await gql<{ folder: { nextCursor: string } }>(FOLDER, { d: drive.id, f: big })).folder.nextCursor;

  // Search indexing must have caught up: the last file written is findable.
  const { client, db } = await mongo();
  const last = await db.collection<ItemDoc>("items").find({ driveId: new ObjectId(drive.id) }).sort({ _id: -1 }).limit(1).next();
  await client.close();
  const SEARCH = `query ($q: String!, $f: SearchFilters) { search(q: $q, filters: $f) { hits { item { id } } } }`;
  for (let i = 0; ; i++) {
    const r = await gql<{ search: { hits: { item: { id: string } }[] } }>(SEARCH, { q: `"${last!.name}"`, f: { driveId: drive.id } });
    if (r.search.hits.some((x) => x.item.id === last!._id.toHexString())) break;
    if (i === 0) console.log("Waiting for search indexing to catch up…");
    if (i > 120) throw new Error("Search indexing hasn't caught up after 20 minutes.");
    await new Promise((r) => setTimeout(r, 10_000));
  }

  const RECENT = `query ($m: Boolean) { recent(byMe: $m) { items { id } } }`;
  const queries: { group: "folder" | "recent" | "search"; name: string; run: () => Promise<unknown> }[] = [
    { group: "folder", name: "drive top level", run: () => gql(FOLDER, { d: drive.id }) },
    { group: "folder", name: "5,000 files, by name", run: () => gql(FOLDER, { d: drive.id, f: big }) },
    { group: "folder", name: "5,000 files, newest first", run: () => gql(FOLDER, { d: drive.id, f: big, s: { field: "MODIFIED", direction: "DESC" } }) },
    { group: "folder", name: "5,000 files, largest first", run: () => gql(FOLDER, { d: drive.id, f: big, s: { field: "SIZE", direction: "DESC" } }) },
    { group: "folder", name: "5,000 files, page 2", run: () => gql(FOLDER, { d: drive.id, f: big, a: page2 }) },
    { group: "folder", name: "~470 files, nested", run: () => gql(FOLDER, { d: drive.id, f: nested }) },
    { group: "recent", name: "recent", run: () => gql(RECENT, { m: false }) },
    { group: "recent", name: "recent by me", run: () => gql(RECENT, { m: true }) },
    { group: "search", name: '"beach"', run: () => gql(SEARCH, { q: "beach" }) },
    { group: "search", name: '"report card grandma"', run: () => gql(SEARCH, { q: "report card grandma" }) },
    { group: "search", name: '"marshmalow" (typo, in text)', run: () => gql(SEARCH, { q: "marshmalow" }) },
    { group: "search", name: '"type:pdf mortgage"', run: () => gql(SEARCH, { q: "type:pdf mortgage" }) },
    { group: "search", name: '"in:2015 soccer"', run: () => gql(SEARCH, { q: "in:2015 soccer" }) },
    { group: "search", name: '"Scan 0123"', run: () => gql(SEARCH, { q: "Scan 0123" }) },
  ];

  // The first call wakes the Lambda (a cold start); report it apart.
  const cold = performance.now();
  await queries[0]!.run();
  console.log(`First call (may include a cold start): ${(performance.now() - cold).toFixed(0)} ms`);
  for (const q of queries) await q.run(); // warm-up

  const times = new Map<string, number[]>();
  for (let r = 0; r < rounds; r++) {
    for (const q of queries) {
      const t = performance.now();
      await q.run();
      const ms = performance.now() - t;
      times.set(q.name, [...(times.get(q.name) ?? []), ms]);
      times.set(`all ${q.group}`, [...(times.get(`all ${q.group}`) ?? []), ms]);
    }
  }

  const rows = [...times.entries()].map(([name, ms]) => {
    const s = [...ms].sort((a, b) => a - b);
    return { name, p50: pct(s, 50), p95: pct(s, 95), max: s[s.length - 1]! };
  });
  console.log(`\n${rounds} rounds, measured from this computer through ${API} (includes the network).\n`);
  console.log("| Query | p50 ms | p95 ms | max ms |\n|---|---|---|---|");
  for (const r of rows) console.log(`| ${r.name.startsWith("all ") ? `**${r.name}**` : r.name} | ${r.p50.toFixed(0)} | ${r.p95.toFixed(0)} | ${r.max.toFixed(0)} |`);
  const worst = rows.filter((r) => r.name.startsWith("all ")).reduce((a, b) => (a.p95 > b.p95 ? a : b));
  console.log(`\nN4 (p95 under 1,000 ms): ${worst.p95 < 1000 ? "met" : "NOT met"}; slowest group: ${worst.name.slice(4)} at ${worst.p95.toFixed(0)} ms.`);
}

async function remove() {
  const { drives } = await whoAndDrives();
  const drive = drives.find((d) => d.name === DRIVE_NAME && d.kind === "SHARED");
  const { client, db } = await mongo();
  try {
    const items = db.collection("items");
    const filter = drive ? { driveId: new ObjectId(drive.id) } : { perfSeed: true };
    let removed = 0;
    // In batches, to stay under the Free tier's operation limits.
    for (;;) {
      const ids = (await items.find({ ...filter, perfSeed: true }, { projection: { _id: 1 } }).limit(5_000).toArray()).map((d) => d._id);
      if (!ids.length) break;
      removed += (await items.deleteMany({ _id: { $in: ids } })).deletedCount;
    }
    const left = drive ? await items.countDocuments({ driveId: new ObjectId(drive.id) }) : 0;
    if (drive && left === 0) await db.collection("drives").deleteOne({ _id: new ObjectId(drive.id), kind: "shared", name: DRIVE_NAME });
    console.log(`Removed ${removed.toLocaleString()} seeded items${drive ? (left === 0 ? ` and the "${DRIVE_NAME}" drive` : `; the drive still has ${left} items you added, so it was kept`) : ""}.`);
  } finally {
    await client.close();
  }
}

const [cmd, ...flags] = process.argv.slice(2);
if (cmd === "seed") await seed(flags.includes("--dry-run"));
else if (cmd === "measure") await measure();
else if (cmd === "remove") await remove();
else {
  console.error("Usage: perf.ts seed [--dry-run] | measure | remove");
  process.exit(1);
}
