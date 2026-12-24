import { Client, InMemoryTransport } from "@modelcontextprotocol/client";
import { McpServer } from "@modelcontextprotocol/server";
import { mkdtemp, mkdir, rm, utimes, writeFile } from "node:fs/promises";
import os from "node:os";
import nodePath from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Gql } from "./api.js";
import { registerTools, SERVER_INSTRUCTIONS } from "./tools.js";
import { cleanFolder, mimeOf, PlanStore } from "./upload.js";

let dir: string;
beforeEach(async () => {
  dir = await mkdtemp(nodePath.join(os.tmpdir(), "clang-drive-upload-"));
  await writeFile(nodePath.join(dir, "note.txt"), "hello");
  await mkdir(nodePath.join(dir, "Trip", "Day 1"), { recursive: true });
  await writeFile(nodePath.join(dir, "Trip", "map.pdf"), "0123456789ABC"); // 13 bytes: multipart in the fake API
  await writeFile(nodePath.join(dir, "Trip", "Day 1", "beach.jpg"), "sand");
  await writeFile(nodePath.join(dir, "Trip", ".DS_Store"), "x");
  await mkdir(nodePath.join(dir, "Trip", ".git"));
  await writeFile(nodePath.join(dir, "Trip", ".git", "config"), "x");
});
afterEach(() => rm(dir, { recursive: true, force: true }));

/** A fake API and storage: files over 10 bytes go multipart in 5-byte parts; storage keeps what's PUT. */
function backend(opts: { role?: string; failPuts?: number } = {}) {
  const stored = new Map<string, Uint8Array>();
  const calls: { op: string; vars: Record<string, unknown> }[] = [];
  let n = 0;
  let failPuts = opts.failPuts ?? 0;
  const gql = vi.fn(async (query: string, vars: Record<string, unknown> = {}) => {
    const op = /(beginUpload|signParts|completeUpload|abortUpload|folder)\(/.exec(query)?.[1] ?? "?";
    calls.push({ op, vars });
    if (op === "folder") return { folder: { drive: { name: "Family" }, folder: vars.f ? { name: "Inbox", path: [{ name: "Scans" }] } : null, myRole: opts.role ?? "EDITOR" } };
    if (op === "beginUpload") {
      const i = vars.i as { name: string; size: number };
      const id = `item${++n}`;
      return i.size > 10
        ? { beginUpload: { item: { id, name: i.name, path: [] }, method: "MULTIPART", url: null, contentType: "x", partSize: 5, partCount: Math.ceil(i.size / 5) } }
        : { beginUpload: { item: { id, name: i.name, path: [] }, method: "SINGLE", url: `https://s3.test/${id}`, contentType: "text/plain", partSize: null, partCount: null } };
    }
    if (op === "signParts") return { signParts: (vars.n as number[]).map((p) => ({ partNumber: p, url: `https://s3.test/${vars.id}?part=${p}` })) };
    if (op === "completeUpload") return { completeUpload: { id: vars.id, name: "done", path: [{ name: "Inbox" }] } };
    return { abortUpload: true };
  });
  const fetchImpl = vi.fn(async (url: string | URL, init?: RequestInit) => {
    if (failPuts > 0) {
      failPuts--;
      return new Response("busy", { status: 503 });
    }
    stored.set(String(url), init!.body as Uint8Array);
    return new Response(null, { status: 200, headers: { etag: `"e-${String(url).split("part=")[1] ?? "1"}"` } });
  }) as unknown as typeof fetch;
  const text = (id: string) => {
    const parts = [...stored.entries()].filter(([u]) => u.startsWith(`https://s3.test/${id}`)).sort(([a], [b]) => a.localeCompare(b, "en", { numeric: true }));
    return Buffer.concat(parts.map(([, b]) => b)).toString();
  };
  return { gql: gql as unknown as Gql, calls, fetchImpl, stored, text };
}

async function connect(b: ReturnType<typeof backend>, plans = new PlanStore()) {
  const server = new McpServer({ name: "clang-drive", version: "0.1.0" }, { capabilities: { tools: {} }, instructions: SERVER_INSTRUCTIONS });
  registerTools(server, b.gql, b.fetchImpl, plans, async () => {});
  const [x, y] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: "test", version: "1" });
  await Promise.all([server.connect(x), client.connect(y)]);
  const upload = async (args: Record<string, unknown>) => {
    const r = (await client.callTool({ name: "upload_files", arguments: args })) as { content: { text: string }[]; isError?: boolean };
    return { error: !!r.isError, text: r.content[0]!.text, json: () => JSON.parse(r.content[0]!.text) };
  };
  return { client, upload };
}

describe("upload_files (R55)", () => {
  it("plans first and uploads nothing, then uploads exactly the plan once it's confirmed", async () => {
    const b = backend();
    const { upload } = await connect(b);
    const items = [{ path: nodePath.join(dir, "note.txt") }, { path: nodePath.join(dir, "Trip") }];

    const plan = (await upload({ items, drive_id: "d1", parent_id: "f9" })).json();
    expect(b.calls.map((c) => c.op)).toEqual(["folder"]);
    expect(plan).toMatchObject({ uploads_nothing_yet: true, destination: "Family / Scans / Inbox", file_count: 3, total_bytes: 22, left_out_count: 2 });
    expect(plan.files).toEqual([
      { path: nodePath.join(dir, "note.txt"), size_bytes: 5, goes_to: "Family / Scans / Inbox" },
      { path: nodePath.join(dir, "Trip", "Day 1", "beach.jpg"), size_bytes: 4, goes_to: "Family / Scans / Inbox / Trip / Day 1" },
      { path: nodePath.join(dir, "Trip", "map.pdf"), size_bytes: 13, goes_to: "Family / Scans / Inbox / Trip" },
    ]);

    const done = (await upload({ items, drive_id: "d1", parent_id: "f9", confirm_plan_id: plan.plan_id })).json();
    expect(done).toMatchObject({ uploaded: 3, failed: 0 });
    const begins = b.calls.filter((c) => c.op === "beginUpload").map((c) => c.vars.i);
    expect(begins).toEqual([
      { driveId: "d1", parentId: "f9", relativePath: null, name: "note.txt", size: 5, mimeType: "text/plain" },
      { driveId: "d1", parentId: "f9", relativePath: "Trip/Day 1", name: "beach.jpg", size: 4, mimeType: "image/jpeg" },
      { driveId: "d1", parentId: "f9", relativePath: "Trip", name: "map.pdf", size: 13, mimeType: "application/pdf" },
    ]);
    expect(b.text("item1")).toBe("hello");
    // The multipart file arrives whole, its parts completed in order.
    expect(b.text("item3")).toBe("0123456789ABC");
    const complete = b.calls.find((c) => c.op === "completeUpload" && c.vars.id === "item3")!;
    expect(complete.vars.p).toEqual([1, 2, 3].map((n) => ({ partNumber: n, etag: `"e-${n}"` })));

    // A plan runs once.
    const again = await upload({ items, drive_id: "d1", parent_id: "f9", confirm_plan_id: plan.plan_id });
    expect(again).toMatchObject({ error: true, text: expect.stringContaining("doesn't exist or was already used") });
  });

  it("organizes as it uploads: each file into its own folder, made only once the plan is confirmed", async () => {
    await mkdir(nodePath.join(dir, "Taxes"));
    for (const name of ["W2-2019.pdf", "1099-2019.pdf", "W2-2020.pdf"]) await writeFile(nodePath.join(dir, "Taxes", name), "tax");
    const b = backend();
    const { upload } = await connect(b);
    const t = (name: string) => nodePath.join(dir, "Taxes", name);
    const items = [
      { path: t("W2-2019.pdf"), folder: "Taxes/2019" },
      { path: t("1099-2019.pdf"), folder: " Taxes / 2019 /" },
      { path: t("W2-2020.pdf"), folder: "Taxes/2020" },
    ];

    const plan = (await upload({ items, drive_id: "d1" })).json();
    // Planning reads the drive and changes nothing: no folders made, nothing begun.
    expect(b.calls.map((c) => c.op)).toEqual(["folder"]);
    expect(plan.folders).toEqual([
      { folder: "Family / Taxes / 2019", files: 2, note: "created if it doesn't exist" },
      { folder: "Family / Taxes / 2020", files: 1, note: "created if it doesn't exist" },
    ]);
    expect(plan.files.map((f: { goes_to: string }) => f.goes_to)).toEqual(["Family / Taxes / 2019", "Family / Taxes / 2019", "Family / Taxes / 2020"]);

    // Confirming needs only the plan id; the API makes the folders from each file's relativePath.
    expect((await upload({ drive_id: "d1", confirm_plan_id: plan.plan_id })).json()).toMatchObject({ uploaded: 3 });
    expect(b.calls.filter((c) => c.op === "beginUpload").map((c) => (c.vars.i as { relativePath: string }).relativePath)).toEqual(["Taxes/2019", "Taxes/2019", "Taxes/2020"]);

    // A folder keeps its name inside the folder it's given.
    const nested = (await upload({ items: [{ path: nodePath.join(dir, "Trip"), folder: "Travel" }], drive_id: "d1" })).json();
    expect(nested.files.map((f: { goes_to: string }) => f.goes_to)).toEqual(["Family / Travel / Trip / Day 1", "Family / Travel / Trip"]);
  });

  it("uploads files unread when asked, saying so in the plan (R56)", async () => {
    const b = backend();
    const { upload } = await connect(b);
    const items = [{ path: nodePath.join(dir, "note.txt") }, { path: nodePath.join(dir, "Trip"), dont_read_contents: true }];

    const plan = (await upload({ items, drive_id: "d1" })).json();
    expect(plan).toMatchObject({ searchable_and_ai_described: 1, not_read: 2 });
    expect(plan.files.map((f: { dont_read_contents?: boolean }) => !!f.dont_read_contents)).toEqual([false, true, true]);
    await upload({ drive_id: "d1", confirm_plan_id: plan.plan_id });
    expect(b.calls.filter((c) => c.op === "beginUpload").map((c) => (c.vars.i as { skipContents?: boolean }).skipContents)).toEqual([undefined, true, true]);

    // For the whole plan at once.
    const all = (await upload({ items: [{ path: nodePath.join(dir, "note.txt") }], drive_id: "d1", dont_read_contents: true })).json();
    expect(all).toMatchObject({ searchable_and_ai_described: 0, not_read: 1 });
  });

  it("tells the client files are read and described by AI unless it sets dont_read_contents", async () => {
    const { client } = await connect(backend());
    expect(client.getInstructions()).toContain("set dont_read_contents");
  });

  it("refuses folder names that climb out, and a planning call with nothing to plan", async () => {
    expect(cleanFolder(" 2019 / W2s/ ")).toBe("2019/W2s");
    expect(cleanFolder("")).toBeNull();
    expect(() => cleanFolder("../Secrets")).toThrow(/without \. or \.\./);
    const { upload } = await connect(backend());
    expect(await upload({ drive_id: "d1" })).toMatchObject({ error: true, text: expect.stringContaining("Give items") });
  });

  it("refuses an unknown or expired plan, or one sent somewhere else, without uploading", async () => {
    let now = 0;
    const b = backend();
    const { upload } = await connect(b, new PlanStore(() => now));
    const items = [{ path: nodePath.join(dir, "note.txt") }];
    expect((await upload({ items, drive_id: "d1", confirm_plan_id: "made-up" })).error).toBe(true);

    const plan = (await upload({ items, drive_id: "d1" })).json();
    expect(await upload({ items, drive_id: "d2", confirm_plan_id: plan.plan_id })).toMatchObject({ error: true, text: expect.stringContaining("destination differs") });

    const late = (await upload({ items, drive_id: "d1" })).json();
    now = 11 * 60_000;
    expect(await upload({ items, drive_id: "d1", confirm_plan_id: late.plan_id })).toMatchObject({ error: true, text: expect.stringContaining("expired") });
    expect(b.calls.filter((c) => c.op === "beginUpload")).toEqual([]);
  });

  it("skips a file that changed after the plan, and cleans up a file storage keeps refusing", async () => {
    const b = backend({ failPuts: 4 });
    const { upload } = await connect(b);
    const paths = [nodePath.join(dir, "note.txt"), nodePath.join(dir, "Trip", "Day 1", "beach.jpg")];
    const items = paths.map((path) => ({ path }));
    const plan = (await upload({ items, drive_id: "d1" })).json();
    await writeFile(paths[1]!, "more sand");
    await utimes(paths[1]!, new Date(), new Date(Date.now() + 5000));

    const done = (await upload({ items, drive_id: "d1", confirm_plan_id: plan.plan_id })).json();
    expect(done).toMatchObject({ uploaded: 0, failed: 2 });
    expect(done.results[0].error).toBe("Storage refused the upload (503).");
    expect(done.results[1].error).toContain("changed after the plan");
    // Tried four times, then the half-made upload was discarded.
    expect(b.calls.filter((c) => c.op === "abortUpload").map((c) => c.vars.id)).toEqual(["item1"]);
  });

  it("won't plan an upload into a drive the user can only view, or from a path that isn't there", async () => {
    const { upload } = await connect(backend({ role: "VIEWER" }));
    expect(await upload({ items: [{ path: nodePath.join(dir, "note.txt") }], drive_id: "d1" })).toMatchObject({ error: true, text: expect.stringContaining("FORBIDDEN") });
    const { upload: up2 } = await connect(backend());
    expect(await up2({ items: [{ path: nodePath.join(dir, "nope.txt") }], drive_id: "d1" })).toMatchObject({ error: true, text: expect.stringContaining("Couldn't find") });
  });

  it("tells the client to upload only what the user asked for, after confirming", async () => {
    const { client } = await connect(backend());
    const instructions = client.getInstructions() ?? "";
    expect(instructions).toContain("Upload only files or folders the user asked you to upload");
    expect(instructions).toContain("Always confirm first");
    expect(instructions).toContain("don't create folders, rename or move anything first");
  });

  it("guesses MIME types from extensions", () => {
    expect(mimeOf("Scan.JPG")).toBe("image/jpeg");
    expect(mimeOf("README")).toBe("application/octet-stream");
  });
});
