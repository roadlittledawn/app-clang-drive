import { zipEntries, type ZipInput } from "./entries";
import { zipTooBig, type ManifestFetcher } from "./manifest";

export type ZipStatus = "preparing" | "zipping" | "done" | "failed" | "cancelled";

export interface ZipJob {
  id: number;
  /** The folder's name; the zip is saved as "<name>.zip". */
  name: string;
  status: ZipStatus;
  /** Saving straight to disk (true) or building in memory first (false). */
  streaming: boolean;
  filesDone: number;
  totalFiles: number;
  bytesDone: number;
  totalBytes: number;
  /** Files left out because they couldn't be fetched. */
  skipped: number;
  /** Why it failed. */
  message?: string;
}

/** The File System Access API's save dialog (Chrome and Edge), not in TypeScript's DOM types yet. */
interface SaveHandle {
  createWritable(): Promise<WritableStream<Uint8Array>>;
  remove?: () => Promise<void>;
}
type SavePicker = (opts: { suggestedName: string; types: { description: string; accept: Record<string, string[]> }[] }) => Promise<SaveHandle>;

export interface ZipDeps {
  /** Null: no save dialog in this browser, so the zip is built in memory. */
  picker: SavePicker | null;
  /** Saves a finished in-memory zip. */
  save: (blob: Blob, filename: string) => void;
  makeZip: (files: AsyncIterable<ZipInput>) => Promise<Response>;
  fetch?: typeof fetch;
}

/** How long a finished zip stays in the dock. */
export const DONE_MS = 8000;

/**
 * Folder zips in progress (R21), built in the browser: on its own, outside any component, so a
 * zip carries on when the details panel closes or the page changes. A plain external store, read
 * with useSyncExternalStore.
 */
export class ZipJobs {
  private jobs: readonly ZipJob[] = [];
  private listeners = new Set<() => void>();
  private aborts = new Map<number, AbortController>();
  private nextId = 1;

  constructor(private readonly deps: () => ZipDeps = browserDeps) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = () => this.jobs;

  /**
   * Zips a folder. Call it straight from a click: Chrome and Edge open their save dialog first,
   * and only allow that during the click.
   */
  start(name: string, fetchPage: ManifestFetcher): Promise<void> {
    const deps = this.deps();
    const id = this.nextId++;
    const abort = new AbortController();
    this.aborts.set(id, abort);
    this.put({ id, name, status: "preparing", streaming: !!deps.picker, filesDone: 0, totalFiles: 0, bytesDone: 0, totalBytes: 0, skipped: 0 });
    return this.run(id, name, fetchPage, deps, abort.signal).finally(() => this.aborts.delete(id));
  }

  cancel(id: number): void {
    this.aborts.get(id)?.abort();
  }

  dismiss(id: number): void {
    this.cancel(id);
    this.set(this.jobs.filter((j) => j.id !== id));
  }

  private async run(id: number, name: string, fetchPage: ManifestFetcher, deps: ZipDeps, signal: AbortSignal): Promise<void> {
    let handle: SaveHandle | undefined;
    // Bytes arrive in many small chunks: the count shows four times a second, not on every one.
    let bytes = 0;
    const flush = () => {
      if (bytes) this.bump(id, { bytesDone: bytes });
      bytes = 0;
    };
    const ticker = setInterval(flush, 250);
    try {
      if (deps.picker) {
        try {
          handle = await deps.picker({ suggestedName: `${name}.zip`, types: [{ description: "Zip archive", accept: { "application/zip": [".zip"] } }] });
        } catch (err) {
          // Closing the dialog cancels quietly; any other refusal falls back to building in memory.
          if (isAbort(err)) return this.dismiss(id);
        }
      }
      const streaming = !!handle;
      const first = await fetchPage();
      this.patch(id, { streaming, totalFiles: first.totalFiles, totalBytes: first.totalBytes });
      const tooBig = zipTooBig(first, streaming);
      if (tooBig) throw new ZipRefused(tooBig);
      if (first.totalFiles === 0) throw new ZipRefused("There are no files in this folder to download.");
      this.patch(id, { status: "zipping" });

      const files = zipEntries(first, fetchPage, {
        fetch: deps.fetch,
        signal,
        onBytes: (n) => {
          bytes += n;
        },
        onFile: () => this.bump(id, { filesDone: 1 }),
        onSkip: () => this.bump(id, { skipped: 1 }),
      });
      const zip = await deps.makeZip(files);
      if (handle) {
        await zip.body!.pipeTo(await handle.createWritable(), { signal });
      } else {
        const blob = await zip.blob();
        signal.throwIfAborted();
        deps.save(blob, `${name}.zip`);
      }
      flush();
      this.patch(id, { status: "done" });
      setTimeout(() => {
        if (this.jobs.find((j) => j.id === id)?.status === "done") this.dismiss(id);
      }, DONE_MS);
    } catch (err) {
      await handle?.remove?.().catch(() => {});
      if (signal.aborted) return this.patch(id, { status: "cancelled" });
      this.patch(id, { status: "failed", message: err instanceof ZipRefused ? err.message : `Couldn't make the zip: ${messageOf(err)}` });
    } finally {
      clearInterval(ticker);
    }
  }

  private put(job: ZipJob) {
    this.set([...this.jobs, job]);
  }

  private patch(id: number, change: Partial<ZipJob>) {
    this.set(this.jobs.map((j) => (j.id === id ? { ...j, ...change } : j)));
  }

  /** Adds to counters. */
  private bump(id: number, add: Partial<Record<"filesDone" | "bytesDone" | "skipped", number>>) {
    this.set(
      this.jobs.map((j) =>
        j.id === id
          ? { ...j, filesDone: j.filesDone + (add.filesDone ?? 0), bytesDone: j.bytesDone + (add.bytesDone ?? 0), skipped: j.skipped + (add.skipped ?? 0) }
          : j,
      ),
    );
  }

  private set(next: readonly ZipJob[]) {
    this.jobs = next;
    for (const l of this.listeners) l();
  }
}

class ZipRefused extends Error {}

const isAbort = (err: unknown) => err instanceof DOMException && err.name === "AbortError";
const messageOf = (err: unknown) => (err instanceof Error ? err.message : "something went wrong.");

function browserDeps(): ZipDeps {
  const w = window as Window & { showSaveFilePicker?: SavePicker };
  return {
    picker: w.showSaveFilePicker ? w.showSaveFilePicker.bind(window) : null,
    save: (blob, filename) => {
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    },
    // client-zip runs only in the browser, so it loads on first use.
    makeZip: async (files) => (await import("client-zip")).downloadZip(files),
  };
}

/** The app's zips: one store for the whole tab. */
export const zipJobs = new ZipJobs();
