import { randomUUID } from "node:crypto";
import { open, readdir, stat } from "node:fs/promises";
import os from "node:os";
import nodePath from "node:path";
import { ApiError, type Gql } from "./api.js";

/** Files in one plan (a folder upload counts every file inside it). */
export const MAX_FILES = 1000;
/** The API's per-file limit (R17). */
export const MAX_FILE_SIZE = 5 * 1024 ** 3;
/** How long a plan can wait for the user's go-ahead. */
export const PLAN_TTL_MS = 10 * 60_000;
/** Part URLs per signParts call: signed as they're needed, so none expire (they last 15 minutes). */
const SIGN_BATCH = 8;
const PART_CONCURRENCY = 4;
const RETRY_DELAYS_MS = [1_000, 3_000, 8_000];
/** Never picked up from inside a folder: system clutter and anything hidden (.git, .env, .ssh…). */
const SKIP = new Set(["Thumbs.db", "desktop.ini", "Icon\r"]);

export interface PlannedFile {
  /** Absolute path on this computer. */
  path: string;
  name: string;
  size: number;
  /** When it last changed, so a file edited after the user confirmed is refused. */
  mtimeMs: number;
  /** For files from a folder: the folders between the destination and the file ("Trip/Day 1"). */
  relativePath: string | null;
  /** "Don't read contents" (R56): set on the file as it starts uploading, so nothing is read from it or sent to AI. */
  skipContents: boolean;
}

export interface UploadPlan {
  id: string;
  driveId: string;
  parentId: string | null;
  files: PlannedFile[];
  totalBytes: number;
  /** Left out of folders: hidden files and system clutter. */
  skipped: string[];
  expiresAt: number;
}

export interface UploadResult {
  path: string;
  /** Where it went in Clang Drive, or why it didn't. */
  uploaded?: { id: string; name: string; folder: string | null };
  error?: string;
}

const expand = (p: string) => (p === "~" ? os.homedir() : p.startsWith("~/") ? nodePath.join(os.homedir(), p.slice(2)) : p);
const hidden = (name: string) => name.startsWith(".") || SKIP.has(name);

/** One thing to upload: a file or folder on this computer, and optionally the folder it goes into. */
export interface PlanItem {
  path: string;
  /**
   * Under the destination, the folder to put it in, such as "2019" or "2019/W2s". Folders that
   * don't exist yet are created when the files upload, never before. Omit for the destination itself.
   */
  folder?: string | null;
  /** Upload it (every file, for a folder) with "Don't read contents" on (R56). */
  skipContents?: boolean;
}

/** "2019 / W2s/" → "2019/W2s"; null for none. Throws on "..", "." or backslashes. */
export function cleanFolder(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const parts = raw.split("/").map((p) => p.trim()).filter(Boolean);
  if (!parts.length) return null;
  for (const p of parts) {
    if (p === "." || p === ".." || p.includes("\\")) throw new Error(`"${raw}" isn't a folder name Clang Drive takes: use names separated by /, without . or ..`);
  }
  if (parts.length > 20) throw new Error(`"${raw}" is nested too deep.`);
  return parts.join("/");
}

/**
 * Works out what uploading `items` would send, without sending anything: every file, folders
 * walked with their subfolders, and the folder each file lands in. Throws when a path is missing, unreadable, too big or too many.
 */
export async function planUpload(items: PlanItem[], dest: { driveId: string; parentId?: string | null }): Promise<UploadPlan> {
  const files: PlannedFile[] = [];
  const skipped: string[] = [];
  const add = (f: PlannedFile) => {
    if (f.size > MAX_FILE_SIZE) throw new Error(`${f.path} is over 5 GB, the most Clang Drive takes per file.`);
    files.push(f);
    if (files.length > MAX_FILES) throw new Error(`That's more than ${MAX_FILES} files. Upload fewer at a time (for example, one folder inside it at a time).`);
  };

  async function walk(dir: string, rel: string, skipContents: boolean) {
    const entries = await readdir(dir, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const e of entries) {
      const full = nodePath.join(dir, e.name);
      if (hidden(e.name)) {
        skipped.push(full);
      } else if (e.isDirectory()) {
        await walk(full, `${rel}/${e.name}`, skipContents);
      } else if (e.isFile()) {
        const s = await stat(full);
        add({ path: full, name: e.name, size: s.size, mtimeMs: s.mtimeMs, relativePath: rel, skipContents });
      } else {
        // Links and devices are left out: a link could point anywhere.
        skipped.push(full);
      }
    }
  }

  for (const { path: raw, folder: rawFolder, skipContents: skipRaw } of items) {
    const skipContents = !!skipRaw;
    const path = nodePath.resolve(expand(raw.trim()));
    const folder = cleanFolder(rawFolder);
    let s;
    try {
      s = await stat(path);
    } catch {
      throw new Error(`Couldn't find ${path}.`);
    }
    // A folder keeps its name and goes inside `folder`; so does a file.
    if (s.isDirectory()) await walk(path, folder ? `${folder}/${nodePath.basename(path)}` : nodePath.basename(path), skipContents);
    else if (s.isFile()) add({ path, name: nodePath.basename(path), size: s.size, mtimeMs: s.mtimeMs, relativePath: folder, skipContents });
    else throw new Error(`${path} isn't a file or a folder.`);
  }
  if (!files.length) throw new Error("There's nothing to upload there (folders are walked for files; hidden files are left out).");
  return {
    id: randomUUID(),
    driveId: dest.driveId,
    parentId: dest.parentId ?? null,
    files,
    totalBytes: files.reduce((n, f) => n + f.size, 0),
    skipped,
    expiresAt: Date.now() + PLAN_TTL_MS,
  };
}

/** Plans waiting for the user's go-ahead, by id. Each can be used once. */
export class PlanStore {
  private plans = new Map<string, UploadPlan>();

  constructor(private readonly now: () => number = Date.now) {}

  /** Keeps a plan for PLAN_TTL_MS from now. */
  put(plan: UploadPlan) {
    for (const [id, p] of this.plans) if (p.expiresAt < this.now()) this.plans.delete(id);
    plan.expiresAt = this.now() + PLAN_TTL_MS;
    this.plans.set(plan.id, plan);
  }

  /** The plan, removed so it can't run twice; throws when it's unknown or expired. */
  take(id: string): UploadPlan {
    const plan = this.plans.get(id);
    this.plans.delete(id);
    if (!plan) throw new Error("That upload plan doesn't exist or was already used. Make a new plan and confirm it with the user.");
    if (plan.expiresAt < this.now()) throw new Error("That upload plan expired (plans last 10 minutes). Make a new one and confirm it with the user.");
    return plan;
  }
}

interface Ticket {
  item: { id: string; name: string; path: { name: string }[] };
  method: "SINGLE" | "MULTIPART";
  url: string | null;
  contentType: string;
  partSize: number | null;
  partCount: number | null;
}

export interface UploadDeps {
  gql: Gql;
  /** For the PUTs to storage (presigned URLs: no API token). */
  fetch?: typeof fetch;
  sleep?: (ms: number) => Promise<void>;
}

/** Sends a confirmed plan's files one after another. A file that fails is cleaned up and reported; the rest carry on. */
export async function runUpload(plan: UploadPlan, deps: UploadDeps): Promise<UploadResult[]> {
  const results: UploadResult[] = [];
  for (const file of plan.files) {
    try {
      const now = await stat(file.path);
      if (now.size !== file.size || now.mtimeMs !== file.mtimeMs) throw new Error("It changed after the plan was made, so it wasn't uploaded. Make a new plan.");
      const item = await uploadOne(plan, file, deps);
      results.push({ path: file.path, uploaded: item });
    } catch (err) {
      results.push({ path: file.path, error: err instanceof ApiError ? `${err.code}: ${err.message}` : err instanceof Error ? err.message : String(err) });
    }
  }
  return results;
}

async function uploadOne(plan: UploadPlan, file: PlannedFile, deps: UploadDeps) {
  const doFetch = deps.fetch ?? ((i, init) => globalThis.fetch(i, init));
  const sleep = deps.sleep ?? ((ms) => new Promise<void>((r) => setTimeout(r, ms)));
  const { beginUpload: ticket } = await deps.gql<{ beginUpload: Ticket }>(
    `mutation ($i: BeginUploadInput!) { beginUpload(input: $i) { item { id name path { name } } method url contentType partSize partCount } }`,
    { i: { driveId: plan.driveId, parentId: plan.parentId, relativePath: file.relativePath, name: file.name, size: file.size, mimeType: mimeOf(file.name), ...(file.skipContents ? { skipContents: true } : {}) } },
  );
  const itemId = ticket.item.id;

  /** A PUT to storage, tried again on network errors, throttling and server errors. */
  async function put(url: () => Promise<string>, body: Uint8Array, contentType?: string): Promise<string | null> {
    for (let attempt = 0; ; attempt++) {
      try {
        const res = await doFetch(await url(), { method: "PUT", body, headers: contentType ? { "content-type": contentType } : {} });
        if (res.ok) return res.headers.get("etag");
        if (!(res.status === 403 || res.status === 408 || res.status === 429 || res.status >= 500) || attempt >= RETRY_DELAYS_MS.length) {
          throw new Error(`Storage refused the upload (${res.status}).`);
        }
      } catch (err) {
        if (!(err instanceof TypeError) || attempt >= RETRY_DELAYS_MS.length) throw err;
      }
      await sleep(RETRY_DELAYS_MS[attempt]!);
    }
  }

  const fh = await open(file.path, "r");
  try {
    let parts: { partNumber: number; etag: string }[] | null = null;
    if (ticket.method === "SINGLE") {
      const body = new Uint8Array(file.size);
      await fh.read(body, 0, file.size, 0);
      await put(async () => ticket.url!, body, ticket.contentType);
    } else {
      const partSize = ticket.partSize!;
      const count = ticket.partCount!;
      const urls = new Map<number, string>();
      // Signs the next batch of parts when a part's URL isn't there yet; a retry signs again.
      const urlFor = async (n: number, fresh = false) => {
        if (fresh || !urls.has(n)) {
          const batch = Array.from({ length: Math.min(SIGN_BATCH, count - n + 1) }, (_, i) => n + i);
          const { signParts } = await deps.gql<{ signParts: { partNumber: number; url: string }[] }>(
            `mutation ($id: ID!, $n: [Int!]!) { signParts(itemId: $id, partNumbers: $n) { partNumber url } }`,
            { id: itemId, n: batch },
          );
          for (const p of signParts) urls.set(p.partNumber, p.url);
        }
        return urls.get(n)!;
      };
      parts = [];
      let next = 1;
      const worker = async () => {
        while (next <= count) {
          const n = next++;
          const start = (n - 1) * partSize;
          const length = Math.min(partSize, file.size - start);
          const body = new Uint8Array(length);
          await fh.read(body, 0, length, start);
          let tries = 0;
          const etag = await put(() => urlFor(n, tries++ > 0), body);
          if (!etag) throw new Error("Storage didn't confirm a part of the file.");
          parts!.push({ partNumber: n, etag });
        }
      };
      await Promise.all(Array.from({ length: Math.min(PART_CONCURRENCY, count) }, worker));
      parts.sort((a, b) => a.partNumber - b.partNumber);
    }
    const { completeUpload } = await deps.gql<{ completeUpload: { id: string; name: string; path: { name: string }[] } }>(
      `mutation ($id: ID!, $p: [PartInput!]) { completeUpload(itemId: $id, parts: $p) { id name path { name } } }`,
      { id: itemId, p: parts },
    );
    return { id: completeUpload.id, name: completeUpload.name, folder: completeUpload.path.map((p) => p.name).join(" / ") || null };
  } catch (err) {
    // Leave nothing half-uploaded behind (it would hold the name until the janitor removes it).
    await deps.gql(`mutation ($id: ID!) { abortUpload(itemId: $id) }`, { id: itemId }).catch(() => {});
    throw err;
  } finally {
    await fh.close();
  }
}

const MIME: Record<string, string> = {
  jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", gif: "image/gif", webp: "image/webp", heic: "image/heic", heif: "image/heif",
  tif: "image/tiff", tiff: "image/tiff", bmp: "image/bmp", svg: "image/svg+xml",
  pdf: "application/pdf", txt: "text/plain", md: "text/markdown", csv: "text/csv", json: "application/json",
  doc: "application/msword", docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xls: "application/vnd.ms-excel", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  ppt: "application/vnd.ms-powerpoint", pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  odt: "application/vnd.oasis.opendocument.text", rtf: "application/rtf",
  mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", avi: "video/x-msvideo", mp3: "audio/mpeg", m4a: "audio/mp4", wav: "audio/wav",
  zip: "application/zip",
};

/** The MIME type the browser would send, from the extension; the API checks it again. */
export function mimeOf(name: string): string {
  const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
  return MIME[ext] ?? "application/octet-stream";
}
