import { downloadZip } from "client-zip";
import { describe, expect, it, vi } from "vitest";
import { detailOf, titleOf } from "@/components/zip/zip-progress";
import { UniqueNames, zipEntries, type ZipInput } from "./entries";
import { ZipJobs, type ZipDeps, type ZipJob } from "./jobs";
import { MAX_BUFFER_BYTES, MAX_STREAM_BYTES, zipTooBig, type ZipManifestEntry, type ZipManifestPage } from "./manifest";

const entry = (id: string, path: string, body = `bytes of ${id}`): ZipManifestEntry => ({
  id,
  path,
  size: new TextEncoder().encode(body).byteLength,
  url: `https://s3.test/${id}?sig=1`,
  modifiedAt: "2026-12-01T00:00:00.000Z",
});

/** A folder's manifest in pages, plus a fetch that serves each entry's body from its URL. */
function folder(pages: ZipManifestEntry[][], opts: { expired?: Set<string>; missing?: Set<string> } = {}) {
  const all = pages.flat();
  const totals = { folderName: "Family", totalFiles: all.length, totalBytes: all.reduce((n, e) => n + e.size, 0) };
  const cursors = pages.map((_, i) => (i === 0 ? undefined : `c${i}`));
  const calls: (string | undefined)[] = [];
  const fetchPage = vi.fn(async (after?: string): Promise<ZipManifestPage> => {
    calls.push(after);
    const i = cursors.indexOf(after);
    // Asking for a page again signs its links again.
    const entries = pages[i]!.map((e) => ({ ...e, url: calls.filter((c) => c === after).length > 1 ? `${e.url}&fresh=1` : e.url }));
    return { ...totals, entries, next: cursors[i + 1] ?? null };
  });
  const fetch = vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    const id = url.split("/").pop()!.split("?")[0]!;
    if (opts.missing?.has(id)) return new Response("gone", { status: 404 });
    if (opts.expired?.has(id) && !url.includes("fresh=1")) return new Response("expired", { status: 403 });
    return new Response(`bytes of ${id}`);
  }) as unknown as typeof globalThis.fetch;
  return { first: () => fetchPage(), fetchPage, fetch, calls };
}

async function drain(files: AsyncIterable<ZipInput>) {
  const out: { name: string; text: string }[] = [];
  for await (const f of files) out.push({ name: f.name, text: await new Response(f.input).text() });
  return out;
}

describe("zipTooBig", () => {
  it("allows up to 5,000 files, and 4 GB on disk or 1 GB in memory", () => {
    expect(zipTooBig({ totalFiles: 5000, totalBytes: MAX_STREAM_BYTES }, true)).toBeNull();
    expect(zipTooBig({ totalFiles: 5001, totalBytes: 1 }, true)).toMatch(/5,001 files.*up to 5,000/);
    expect(zipTooBig({ totalFiles: 1, totalBytes: MAX_STREAM_BYTES + 1 }, true)).toMatch(/up to 4\.0 GB\. Download the folders/);
    expect(zipTooBig({ totalFiles: 1, totalBytes: MAX_BUFFER_BYTES }, false)).toBeNull();
    expect(zipTooBig({ totalFiles: 1, totalBytes: MAX_BUFFER_BYTES + 1 }, false)).toMatch(/up to 1\.0 GB in this browser \(Chrome or Edge/);
  });
});

describe("UniqueNames", () => {
  it("numbers names that collide, ignoring case, before the extension", () => {
    const n = new UniqueNames();
    expect(["a/b.jpg", "a/B.JPG", "a/b.jpg", "a/.env", "a/.env", "a.b/c", "a.b/c"].map((p) => n.claim(p))).toEqual([
      "a/b.jpg",
      "a/B (2).JPG",
      "a/b (3).jpg",
      "a/.env",
      "a/.env (2)",
      "a.b/c",
      "a.b/c (2)",
    ]);
  });
});

describe("zipEntries", () => {
  it("fetches every file, page after page, and counts the bytes", async () => {
    const f = folder([[entry("1", "Family/a.jpg"), entry("2", "Family/Sub/b.jpg")], [entry("3", "Family/c.jpg")]]);
    let bytes = 0;
    const files = await drain(zipEntries(await f.first(), f.fetchPage, { fetch: f.fetch, onBytes: (n) => (bytes += n) }));
    expect(files).toEqual([
      { name: "Family/a.jpg", text: "bytes of 1" },
      { name: "Family/Sub/b.jpg", text: "bytes of 2" },
      { name: "Family/c.jpg", text: "bytes of 3" },
    ]);
    expect(f.calls).toEqual([undefined, "c1"]);
    expect(bytes).toBe(30);
  });

  it("signs an expired link again by asking for its page again, and leaves out files that are gone", async () => {
    const f = folder([[entry("1", "Family/a.jpg")], [entry("2", "Family/b.jpg"), entry("3", "Family/c.jpg")]], {
      expired: new Set(["3"]),
      missing: new Set(["1"]),
    });
    const skipped: string[] = [];
    const files = await drain(zipEntries(await f.first(), f.fetchPage, { fetch: f.fetch, onSkip: (e) => skipped.push(e.id) }));
    expect(files.map((x) => x.name)).toEqual(["Family/b.jpg", "Family/c.jpg"]);
    expect(files[1]!.text).toBe("bytes of 3");
    expect(f.calls).toEqual([undefined, "c1", "c1"]);
    expect(skipped).toEqual(["1"]);
  });
});

describe("ZipJobs", () => {
  const deps = (f: ReturnType<typeof folder>, over: Partial<ZipDeps> = {}) => {
    const saved: { blob: Blob; filename: string }[] = [];
    const d: ZipDeps = {
      picker: null,
      save: (blob, filename) => saved.push({ blob, filename }),
      makeZip: async (files) => downloadZip(files),
      fetch: f.fetch,
      ...over,
    };
    return { d, saved };
  };
  const last = (jobs: ZipJobs): ZipJob => jobs.getSnapshot().at(-1)!;

  it("builds the zip in memory and saves it when the browser has no save dialog", async () => {
    const f = folder([[entry("1", "Family/a.jpg"), entry("2", "Family/Sub/b.jpg")]]);
    const { d, saved } = deps(f);
    const jobs = new ZipJobs(() => d);
    await jobs.start("Family", f.fetchPage);
    expect(last(jobs)).toMatchObject({ status: "done", streaming: false, filesDone: 2, totalFiles: 2, bytesDone: 20, skipped: 0 });
    expect(saved[0]!.filename).toBe("Family.zip");
    const bytes = new Uint8Array(await saved[0]!.blob.arrayBuffer());
    expect(Array.from(bytes.slice(0, 4))).toEqual([0x50, 0x4b, 0x03, 0x04]); // a zip's local file header
    const text = new TextDecoder().decode(bytes);
    expect(text).toContain("Family/Sub/b.jpg");
    expect(text).toContain("bytes of 2");
  });

  it("streams to the file picked in the save dialog", async () => {
    const f = folder([[entry("1", "Family/a.jpg")]]);
    const chunks: Uint8Array[] = [];
    const picker = vi.fn(async () => ({ createWritable: async () => new WritableStream<Uint8Array>({ write: (c) => void chunks.push(c) }) }));
    const { d, saved } = deps(f, { picker });
    const jobs = new ZipJobs(() => d);
    await jobs.start("Family", f.fetchPage);
    expect(picker).toHaveBeenCalledWith(expect.objectContaining({ suggestedName: "Family.zip" }));
    expect(last(jobs)).toMatchObject({ status: "done", streaming: true });
    expect(saved).toEqual([]);
    expect(new TextDecoder().decode(new Uint8Array(await new Blob(chunks as BlobPart[]).arrayBuffer()))).toContain("bytes of 1");
  });

  it("refuses a folder over the cap before fetching any file, and removes the picked file", async () => {
    const f = folder([[entry("1", "Family/a.jpg")]]);
    f.fetchPage.mockImplementationOnce(async () => ({ folderName: "Family", totalFiles: 6000, totalBytes: 10, entries: [], next: null }));
    const remove = vi.fn(async () => {});
    const { d } = deps(f, { picker: async () => ({ createWritable: vi.fn(), remove }) });
    const jobs = new ZipJobs(() => d);
    await jobs.start("Family", f.fetchPage);
    expect(last(jobs)).toMatchObject({ status: "failed", message: expect.stringMatching(/6,000 files/) });
    expect(f.fetch).not.toHaveBeenCalled();
    expect(remove).toHaveBeenCalled();
  });

  it("goes away quietly when the save dialog is closed", async () => {
    const f = folder([[entry("1", "Family/a.jpg")]]);
    const { d } = deps(f, { picker: async () => Promise.reject(new DOMException("closed", "AbortError")) });
    const jobs = new ZipJobs(() => d);
    await jobs.start("Family", f.fetchPage);
    expect(jobs.getSnapshot()).toEqual([]);
    expect(f.fetchPage).not.toHaveBeenCalled();
  });

  it("stops when cancelled", async () => {
    const f = folder([[entry("1", "Family/a.jpg"), entry("2", "Family/b.jpg")]]);
    const { d, saved } = deps(f);
    const jobs = new ZipJobs(() => d);
    const run = jobs.start("Family", f.fetchPage);
    jobs.cancel(last(jobs).id);
    await run;
    expect(last(jobs).status).toBe("cancelled");
    expect(saved).toEqual([]);
  });
});

describe("zip progress text", () => {
  const job = (over: Partial<ZipJob>): ZipJob => ({
    id: 1, name: "Family", status: "zipping", streaming: true, filesDone: 3, totalFiles: 10, bytesDone: 1536, totalBytes: 10240, skipped: 0, ...over,
  });
  it("says what's happening, and warns when the zip only saves at the end", () => {
    expect(titleOf(job({}))).toBe("Zipping Family");
    expect(detailOf(job({}))).toBe("3 of 10 files · 1.5 KB of 10 KB");
    expect(detailOf(job({ streaming: false, skipped: 2 }))).toBe("3 of 10 files · 1.5 KB of 10 KB · saves when it's done · 2 files couldn't be added");
    expect(titleOf(job({ status: "done" }))).toBe("Saved Family.zip");
    expect(detailOf(job({ status: "done", skipped: 1 }))).toBe("1 file couldn't be added");
    expect(detailOf(job({ status: "done" }))).toBeUndefined();
    expect(titleOf(job({ status: "failed" }))).toBe("Couldn't zip Family");
  });
});
