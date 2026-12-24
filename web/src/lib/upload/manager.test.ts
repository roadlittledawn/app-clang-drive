import { describe, expect, it, vi } from "vitest";
import { TransferError, type Transport, type UploadApi } from "./engine";
import { FILE_CONCURRENCY, UploadManager } from "./manager";

const dest = { driveId: "d1", parentId: null, folderName: "My Files" };
const file = (name: string, size = 10) => ({ name, size, type: "text/plain", slice: () => ({ size }) as Blob }) as File;

function setup(opts: { failFirst?: string[] } = {}) {
  const gates: (() => void)[] = [];
  let active = 0;
  let peak = 0;
  const failOnce = new Set(opts.failFirst);
  const api: UploadApi = {
    begin: vi.fn(async (i: Parameters<UploadApi["begin"]>[0]) => ({ item: { id: i.name, name: i.name }, method: "SINGLE", url: `put:${i.name}`, contentType: "text/plain", partSize: null, partCount: null }) as const),
    signParts: async () => [],
    complete: async (id) => ({ id, name: id === "taken.txt" ? "taken (1).txt" : id }),
    abort: vi.fn(async () => true),
  };
  const transport: Transport = {
    put: async (url, body, { signal, onProgress }) => {
      active++;
      peak = Math.max(peak, active);
      try {
        await new Promise<void>((resolve, reject) => {
          gates.push(resolve);
          signal.addEventListener("abort", () => reject(signal.reason));
        });
        const name = url.slice(4);
        if (failOnce.delete(name)) throw new TransferError("Storage answered 400", 400);
        onProgress(body.size);
        return { etag: null };
      } finally {
        active--;
      }
    },
  };
  const done = vi.fn();
  const m = new UploadManager({ api, transport, sleep: async () => {} }, done);
  /** Lets every waiting PUT finish, then the promise chains after it. */
  const release = async () => {
    await vi.waitFor(() => expect(gates.length).toBeGreaterThan(0));
    gates.splice(0).forEach((g) => g());
    await new Promise((r) => setTimeout(r, 5));
  };
  const statuses = () => m.getSnapshot().map((e) => `${e.name}:${e.status}`);
  return { m, api, done, release, statuses, peak: () => peak };
}

describe("UploadManager", () => {
  it("uploads files unread when asked, marking them in the list (R56)", async () => {
    const { m, api, release } = setup();
    m.add([file("1040.pdf")], dest, { skipContents: true });
    m.add([file("photo.jpg")], dest);
    await release();
    const begun = vi.mocked(api.begin).mock.calls.map(([i]) => [i.name, i.skipContents]);
    expect(begun).toEqual([
      ["1040.pdf", true],
      ["photo.jpg", undefined],
    ]);
    expect(m.getSnapshot().map((e) => [e.name, !!e.unread])).toEqual([
      ["1040.pdf", true],
      ["photo.jpg", false],
    ]);
  });

  it(`uploads ${FILE_CONCURRENCY} files at a time and refreshes each destination as files finish`, async () => {
    const { m, done, release, statuses, peak } = setup();
    m.add(["a", "b", "c", "d", "e"].map((n) => file(`${n}.txt`)), dest);
    expect(statuses()).toEqual(["a.txt:uploading", "b.txt:uploading", "c.txt:uploading", "d.txt:queued", "e.txt:queued"]);
    await release();
    await release();
    await vi.waitFor(() => expect(statuses().every((s) => s.endsWith(":done"))).toBe(true));
    expect(peak()).toBe(FILE_CONCURRENCY);
    expect(done).toHaveBeenCalledTimes(5);
    expect(done).toHaveBeenCalledWith(dest);
  });

  it("shows the name the file was stored under", async () => {
    const { m, release, statuses } = setup();
    m.add([file("taken.txt")], dest);
    await release();
    await vi.waitFor(() => expect(statuses()).toEqual(["taken (1).txt:done"]));
  });

  it("marks a failed file with the reason and retries it on request", async () => {
    const { m, release, statuses } = setup({ failFirst: ["a.txt"] });
    m.add([file("a.txt")], dest);
    await release();
    await vi.waitFor(() => expect(statuses()).toEqual(["a.txt:failed"]));
    expect(m.getSnapshot()[0]!.error).toBe("Storage refused the upload (400).");
    expect(m.canRetry(m.getSnapshot()[0]!.id)).toBe(true);
    m.retryAll();
    expect(statuses()).toEqual(["a.txt:uploading"]);
    await release();
    await vi.waitFor(() => expect(statuses()).toEqual(["a.txt:done"]));
  });

  it("cancels a file, discarding it, and starts the next", async () => {
    const { m, api, statuses } = setup();
    m.add(["a", "b", "c", "d"].map((n) => file(`${n}.txt`)), dest);
    await m.cancel(m.getSnapshot()[0]!.id);
    expect(api.abort).toHaveBeenCalledWith("a.txt");
    await vi.waitFor(() => expect(statuses()).toEqual(["a.txt:cancelled", "b.txt:uploading", "c.txt:uploading", "d.txt:uploading"]));
  });

  it("lists files it can't upload without offering a retry, and clears finished rows", async () => {
    const { m, release, statuses } = setup();
    m.reject("Photos", "Folders can't be uploaded yet.", dest);
    expect(m.canRetry(m.getSnapshot()[0]!.id)).toBe(false);
    m.add([file("a.txt"), file("b.txt")], dest);
    await release();
    await vi.waitFor(() => expect(statuses().filter((s) => s.endsWith(":done"))).toHaveLength(2));
    m.clearFinished();
    expect(m.getSnapshot()).toEqual([]);
  });
});
