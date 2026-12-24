import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/graphql";
import { describeError, FileUpload, isTransient, PART_CONCURRENCY, TransferError, type Ticket, type Transport, type UploadApi } from "./engine";

const MB = 1024 * 1024;
const PART = 16 * MB;
const target = { driveId: "d1", parentId: null };
const instant: (ms: number, signal: AbortSignal) => Promise<void> = () => Promise.resolve();


/** A sized File without allocating its bytes. */
function fakeFile(name: string, size: number, type = "application/octet-stream"): File {
  return { name, size, type, slice: (a: number, b: number) => ({ size: b - a }) as Blob } as File;
}

/** The API and S3, in memory, with knobs to make them fail. */
function fakes(size: number) {
  const multipart = size > 64 * MB;
  const partCount = multipart ? Math.ceil(size / PART) : null;
  let tickets = 0;
  const signed: number[][] = [];
  const puts: string[] = [];
  const completed: unknown[] = [];
  const aborted: string[] = [];
  /** Per URL: errors to throw before succeeding. */
  const failures = new Map<string, TransferError[]>();
  let active = 0;
  let peak = 0;
  const speed = { ms: 1 };

  const api: UploadApi = {
    begin: vi.fn(async (input) => {
      const id = `item${++tickets}`;
      return {
        item: { id, name: input.name },
        method: multipart ? "MULTIPART" : "SINGLE",
        url: multipart ? null : `put:${id}`,
        contentType: input.mimeType || "application/octet-stream",
        partSize: multipart ? PART : null,
        partCount,
      } satisfies Ticket;
    }),
    signParts: vi.fn(async (itemId: string, numbers: number[]) => {
      if (aborted.includes(itemId)) throw new ApiError("gone", "NOT_FOUND");
      signed.push(numbers);
      return numbers.map((n) => ({ partNumber: n, url: `part:${itemId}:${n}:${signed.length}` }));
    }),
    complete: vi.fn(async (itemId, parts) => {
      if (aborted.includes(itemId)) throw new ApiError("gone", "NOT_FOUND");
      completed.push({ itemId, parts });
      return { id: itemId, name: "final.bin" };
    }),
    abort: vi.fn(async (itemId) => {
      aborted.push(itemId);
      return true;
    }),
  };

  const transport: Transport = {
    put: vi.fn(async (url, body, { onProgress, signal }) => {
      active++;
      peak = Math.max(peak, active);
      try {
        await new Promise<void>((resolve, reject) => {
          const t = setTimeout(resolve, speed.ms);
          signal.addEventListener("abort", () => {
            clearTimeout(t);
            reject(signal.reason);
          });
        });
        const key = url.split(":").slice(0, 3).join(":");
        const queued = failures.get(key);
        if (queued?.length) throw queued.shift()!;
        onProgress(body.size);
        puts.push(key);
        return { etag: `"etag-${key}"` };
      } finally {
        active--;
      }
    }),
  };

  return { api, transport, speed, signed, puts, completed, aborted, failures, peak: () => peak, partCount };
}

describe("FileUpload", () => {
  it("sends a small file in one PUT with its content type, then completes it", async () => {
    const f = fakes(5 * MB);
    const progress: number[] = [];
    const up = new FileUpload(fakeFile("a.pdf", 5 * MB, "application/pdf"), target, { ...f, sleep: instant }, (n) => progress.push(n));
    expect(await up.run()).toEqual({ id: "item1", name: "final.bin" });
    expect(f.transport.put).toHaveBeenCalledWith("put:item1", expect.anything(), expect.objectContaining({ contentType: "application/pdf" }));
    expect(f.completed).toEqual([{ itemId: "item1", parts: null }]);
    expect(progress.at(-1)).toBe(5 * MB);
  });

  it("sends a large file's parts 4 at a time, signing them in batches, and completes with every ETag in order", async () => {
    const size = 200 * MB + 7; // 13 parts
    const f = fakes(size);
    const progress: number[] = [];
    await new FileUpload(fakeFile("big.mov", size), target, { ...f, sleep: instant }, (n) => progress.push(n)).run();
    expect(f.peak()).toBe(PART_CONCURRENCY);
    expect(f.puts).toHaveLength(13);
    expect(f.signed.flat().sort((a, b) => a - b)).toEqual(Array.from({ length: 13 }, (_, i) => i + 1));
    expect(f.signed.every((b) => b.length <= 8)).toBe(true);
    const { parts } = f.completed[0] as { parts: { partNumber: number; etag: string }[] };
    expect(parts.map((p) => p.partNumber)).toEqual(Array.from({ length: 13 }, (_, i) => i + 1));
    expect(parts[0]!.etag).toBe('"etag-part:item1:1"');
    expect(progress.at(-1)).toBe(size);
    expect(Math.max(...progress)).toBe(size);
  });

  it("retries a failing part up to 3 times", async () => {
    const f = fakes(100 * MB);
    f.failures.set("part:item1:3", [new TransferError("net", 0), new TransferError("busy", 503), new TransferError("net", 0)]);
    const sleep = vi.fn(instant);
    await new FileUpload(fakeFile("big.bin", 100 * MB), target, { ...f, sleep }).run();
    expect(sleep.mock.calls.map((c) => c[0])).toEqual([1000, 3000, 8000]);
    expect(f.completed).toHaveLength(1);
  });

  it("fails the file after a fourth failure, without completing it", async () => {
    const f = fakes(100 * MB);
    f.failures.set("part:item1:2", Array.from({ length: 4 }, () => new TransferError("net", 0)));
    await expect(new FileUpload(fakeFile("big.bin", 100 * MB), target, { ...f, sleep: instant }).run()).rejects.toThrow("net");
    expect(f.completed).toEqual([]);
  });

  it("doesn't retry what S3 refuses for good", async () => {
    const f = fakes(5 * MB);
    f.failures.set("put:item1", [new TransferError("bad", 400)]);
    const sleep = vi.fn(instant);
    await expect(new FileUpload(fakeFile("a.bin", 5 * MB), target, { ...f, sleep }).run()).rejects.toThrow("bad");
    expect(sleep).not.toHaveBeenCalled();
  });

  it("signs a fresh URL when one has expired (403)", async () => {
    const f = fakes(100 * MB);
    f.failures.set("part:item1:1", [new TransferError("expired", 403)]);
    await new FileUpload(fakeFile("big.bin", 100 * MB), target, { ...f, sleep: instant }).run();
    expect(f.signed.flat().filter((n) => n === 1)).toHaveLength(2);
  });

  it("re-signs URLs that have aged past 10 minutes before using them", async () => {
    const f = fakes(100 * MB);
    let now = 0;
    f.transport.put = vi.fn(async (url, body, { onProgress }) => {
      now += 4 * 60_000; // every part takes 4 minutes
      onProgress(body.size);
      return { etag: `"${url}"` };
    });
    await new FileUpload(fakeFile("big.bin", 100 * MB), target, { ...f, sleep: instant, now: () => now }).run();
    expect(f.signed.length).toBeGreaterThan(1);
  });

  it("resumes a failed multipart upload, sending only the parts that didn't make it", async () => {
    const f = fakes(100 * MB); // 7 parts
    f.failures.set("part:item1:5", Array.from({ length: 4 }, () => new TransferError("net", 0)));
    const up = new FileUpload(fakeFile("big.bin", 100 * MB), target, { ...f, sleep: instant });
    await expect(up.run()).rejects.toThrow();
    const sentBefore = f.puts.length;
    expect(sentBefore).toBeLessThan(7);
    await up.run();
    expect(f.api.begin).toHaveBeenCalledTimes(1);
    expect(f.puts.length).toBe(7);
    expect(new Set(f.puts).size).toBe(7);
    expect((f.completed[0] as { parts: unknown[] }).parts).toHaveLength(7);
  });

  it("starts over when the API has forgotten the upload", async () => {
    const f = fakes(100 * MB);
    f.failures.set("part:item1:1", Array.from({ length: 4 }, () => new TransferError("net", 0)));
    const up = new FileUpload(fakeFile("big.bin", 100 * MB), target, { ...f, sleep: instant });
    await expect(up.run()).rejects.toThrow();
    f.aborted.push("item1"); // cleaned up meanwhile
    await expect(up.run()).rejects.toMatchObject({ code: "NOT_FOUND" });
    await up.run();
    expect(f.api.begin).toHaveBeenCalledTimes(2);
    expect((f.completed[0] as { itemId: string }).itemId).toBe("item2");
  });

  it("starts a failed single upload over, discarding the first attempt", async () => {
    const f = fakes(5 * MB);
    f.failures.set("put:item1", Array.from({ length: 4 }, () => new TransferError("net", 0)));
    const up = new FileUpload(fakeFile("a.bin", 5 * MB), target, { ...f, sleep: instant });
    await expect(up.run()).rejects.toThrow();
    await up.run();
    expect(f.aborted).toEqual(["item1"]);
    expect(f.completed).toEqual([{ itemId: "item2", parts: null }]);
  });

  it("retries an API call that didn't get through, but not one the API refused", async () => {
    const f = fakes(5 * MB);
    f.api.complete = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockResolvedValueOnce({ id: "item1", name: "a.bin" });
    await new FileUpload(fakeFile("a.bin", 5 * MB), target, { ...f, sleep: instant }).run();
    expect(f.api.complete).toHaveBeenCalledTimes(2);

    const g = fakes(5 * MB);
    g.api.begin = vi.fn().mockRejectedValue(new ApiError("You can view this folder but not upload to it.", "FORBIDDEN"));
    await expect(new FileUpload(fakeFile("a.bin", 5 * MB), target, { ...g, sleep: instant }).run()).rejects.toThrow("not upload");
    expect(g.api.begin).toHaveBeenCalledTimes(1);
  });

  it("cancelling while the API is still starting the upload discards it once it exists", async () => {
    const f = fakes(5 * MB);
    let started!: () => void;
    const begin = f.api.begin;
    f.api.begin = vi.fn(async (input) => {
      await new Promise<void>((r) => (started = r));
      return begin(input);
    });
    const up = new FileUpload(fakeFile("a.bin", 5 * MB), target, { ...f, sleep: instant });
    const run = up.run();
    await vi.waitFor(() => expect(f.api.begin).toHaveBeenCalled());
    await up.cancel();
    started();
    await expect(run).rejects.toMatchObject({ name: "AbortError" });
    expect(f.aborted).toEqual(["item1"]);
    expect(f.transport.put).not.toHaveBeenCalled();
  });

  it("cancel stops the transfers and discards the upload", async () => {
    const f = fakes(100 * MB);
    f.speed.ms = 10_000;
    const up = new FileUpload(fakeFile("big.bin", 100 * MB), target, { ...f, sleep: instant });
    const run = up.run();
    await vi.waitFor(() => expect(f.transport.put).toHaveBeenCalled());
    await up.cancel();
    await expect(run).rejects.toMatchObject({ name: "AbortError" });
    expect(f.aborted).toEqual(["item1"]);
    expect(f.completed).toEqual([]);
  });

  it("sends the API only its input fields, whatever else the target carries", async () => {
    const f = fakes(5 * MB);
    const withExtras = { driveId: "d1", parentId: "f1", folderName: "Letters" };
    await new FileUpload(fakeFile("a.pdf", 5 * MB, "application/pdf"), withExtras, { ...f, sleep: instant }).run();
    expect(f.api.begin).toHaveBeenCalledWith({ driveId: "d1", parentId: "f1", relativePath: null, name: "a.pdf", size: 5 * MB, mimeType: "application/pdf" });
    await new FileUpload(fakeFile("b.pdf", 5 * MB), { ...withExtras, relativePath: "Trip/Day 1" }, { ...f, sleep: instant }).run();
    expect(f.api.begin).toHaveBeenLastCalledWith(expect.objectContaining({ relativePath: "Trip/Day 1", name: "b.pdf" }));
  });

  it("fails at once with the API's message when it rejects a request, even without a code", async () => {
    const f = fakes(5 * MB);
    f.api.begin = vi.fn().mockRejectedValue(new ApiError("Graphql validation error"));
    const sleep = vi.fn(instant);
    const err = await new FileUpload(fakeFile("a.bin", 5 * MB), target, { ...f, sleep }).run().catch((e: unknown) => e);
    expect(f.api.begin).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
    expect(describeError(err)).toBe("Graphql validation error");
  });
});


/** A switchable network: going offline fires the listeners, back online resolves the waiters. */
function network() {
  let up = true;
  const offline = new Set<() => void>();
  const waiters: (() => void)[] = [];
  return {
    connectivity: {
      online: () => up,
      onOffline: (cb: () => void) => {
        offline.add(cb);
        return () => {
          offline.delete(cb);
        };
      },
      untilOnline: () => (up ? Promise.resolve() : new Promise<void>((r) => waiters.push(r))),
    },
    goOffline() {
      up = false;
      offline.forEach((cb) => cb());
    },
    goOnline() {
      up = true;
      waiters.splice(0).forEach((r) => r());
    },
  };
}

describe("FileUpload on a dropped connection", () => {
  it("pauses while offline, without using up retries, and carries on from the parts already sent", async () => {
    const f = fakes(100 * MB); // 7 parts
    f.speed.ms = 30;
    const net = network();
    const waiting: boolean[] = [];
    const sleep = vi.fn(instant);
    const up = new FileUpload(fakeFile("big.mov", 100 * MB), target, { ...f, sleep, connectivity: net.connectivity }, undefined, (w) =>
      waiting.push(w),
    );
    const run = up.run();
    await vi.waitFor(() => expect(f.puts.length).toBeGreaterThanOrEqual(4));
    net.goOffline();
    await vi.waitFor(() => expect(waiting).toContain(true));
    const sentWhileUp = f.puts.length;
    await new Promise((r) => setTimeout(r, 100));
    expect(f.puts.length).toBe(sentWhileUp); // nothing moves while offline
    net.goOnline();
    await run;
    expect(waiting.at(-1)).toBe(false);
    expect(sleep).not.toHaveBeenCalled();
    expect(new Set(f.puts).size).toBe(7);
    expect(f.puts).toHaveLength(7); // no part sent twice
    expect(f.api.begin).toHaveBeenCalledTimes(1);
  });

  it("stops a transfer that stalls and retries it", async () => {
    const f = fakes(5 * MB);
    let calls = 0;
    f.transport.put = vi.fn(async (_url, body, { signal, onProgress }) => {
      if (++calls === 1) {
        // Hangs without progress, like an upload over a dead connection.
        await new Promise((_r, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
      }
      onProgress(body.size);
      return { etag: null };
    });
    const sleep = vi.fn(instant);
    await new FileUpload(fakeFile("a.bin", 5 * MB), target, { ...f, sleep, stallMs: 20 }).run();
    expect(calls).toBe(2);
    expect(sleep).toHaveBeenCalledTimes(1);
    expect(f.completed).toHaveLength(1);
  });

  it("keeps a slow transfer going as long as it makes progress", async () => {
    const f = fakes(5 * MB);
    f.transport.put = vi.fn(async (_url, body, { onProgress }) => {
      for (let i = 1; i <= 5; i++) {
        await new Promise((r) => setTimeout(r, 10));
        onProgress((body.size * i) / 5);
      }
      return { etag: null };
    });
    await new FileUpload(fakeFile("a.bin", 5 * MB), target, { ...f, sleep: instant, stallMs: 25 }).run();
    expect(f.transport.put).toHaveBeenCalledTimes(1);
  });
});

describe("isTransient", () => {
  it("retries the network and an unreachable API, nothing the API decided", () => {
    expect(isTransient(new TypeError("Failed to fetch"))).toBe(true);
    expect(isTransient(new Error("API request failed (502)"))).toBe(true);
    expect(isTransient(new Error("API request failed (400)"))).toBe(false);
    expect(isTransient(new ApiError("nope"))).toBe(false);
    expect(isTransient(new ApiError("nope", "FORBIDDEN"))).toBe(false);
    expect(isTransient(new Error("Signed out"))).toBe(false);
    expect(isTransient(new TransferError("net", 0))).toBe(true);
    expect(isTransient(new TransferError("bad", 400))).toBe(false);
  });
});
