import { describeError, FileUpload, type EngineDeps, type UploadTarget } from "./engine";

export type UploadStatus = "queued" | "uploading" | "done" | "failed" | "cancelled";

/** Where files go, with the folder's name for the tray. */
export interface Destination extends UploadTarget {
  folderName: string;
}

/** A file from a folder upload, with the folders it sat in ("Trip/Day 1"). */
export interface PathedFile {
  file: File;
  relativePath: string;
}

export interface UploadEntry {
  id: string;
  /** Folder upload: the folders under the destination the file goes into. */
  relativePath?: string;
  /** The file's name, then the name it was stored under (" (1)" when taken). */
  name: string;
  size: number;
  loaded: number;
  status: UploadStatus;
  /** Paused until the browser is back online. */
  waiting?: boolean;
  error?: string;
  destination: Destination;
  /** Uploaded with "Don't read contents" on (R56). */
  unread?: boolean;
}

/** Files uploading at once (each large file also sends 4 parts at once). */
export const FILE_CONCURRENCY = 3;

const ACTIVE: UploadStatus[] = ["queued", "uploading"];
export const isActive = (e: UploadEntry) => ACTIVE.includes(e.status);

/**
 * The uploads in this tab: a queue that runs a few files at a time, with cancel and retry. It's an
 * external store (subscribe/getSnapshot) so React reads it with useSyncExternalStore, and uploads
 * keep going while you browse elsewhere.
 */
export class UploadManager {
  private entries: UploadEntry[] = [];
  private readonly uploads = new Map<string, FileUpload>();
  private readonly listeners = new Set<() => void>();
  private running = 0;
  private seq = 0;

  constructor(
    private readonly deps: EngineDeps,
    private readonly onFileDone: (destination: Destination) => void = () => {},
  ) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): readonly UploadEntry[] => this.entries;

  /** Queues files; with skipContents they're uploaded with "Don't read contents" on (R56). */
  add(files: Iterable<File | PathedFile>, destination: Destination, opts: { skipContents?: boolean } = {}): void {
    const unread = !!opts.skipContents;
    for (const f of files) {
      const { file, relativePath } = f instanceof File || !("file" in f) ? { file: f as File, relativePath: undefined } : f;
      const id = `u${++this.seq}`;
      this.uploads.set(
        id,
        new FileUpload(
          file,
          { driveId: destination.driveId, parentId: destination.parentId, relativePath, ...(unread ? { skipContents: true } : {}) },
          this.deps,
          (loaded) => this.update(id, { loaded }),
          (waiting) => this.update(id, { waiting }),
        ),
      );
      this.entries = [...this.entries, { id, name: file.name, size: file.size, loaded: 0, status: "queued", destination, relativePath, ...(unread ? { unread } : {}) }];
    }
    this.emit();
    this.pump();
  }

  /** Records a file that can't be uploaded at all (shown as failed, without Retry). */
  reject(name: string, error: string, destination: Destination): void {
    this.entries = [...this.entries, { id: `u${++this.seq}`, name, size: 0, loaded: 0, status: "failed", error, destination }];
    this.emit();
  }

  canRetry = (id: string) => this.uploads.has(id) && this.find(id)?.status === "failed";

  retry(id: string): void {
    if (!this.canRetry(id)) return;
    this.update(id, { status: "queued", error: undefined });
    this.pump();
  }

  retryAll(): void {
    for (const e of this.entries) if (this.canRetry(e.id)) this.update(e.id, { status: "queued", error: undefined });
    this.pump();
  }

  async cancel(id: string): Promise<void> {
    const entry = this.find(id);
    const upload = this.uploads.get(id);
    if (!entry || !upload || !(isActive(entry) || entry.status === "failed")) return;
    this.update(id, { status: "cancelled", error: undefined });
    await upload.cancel();
  }

  /** Removes finished, failed and cancelled rows. */
  clearFinished(): void {
    for (const e of this.entries) if (!isActive(e)) this.uploads.delete(e.id);
    this.entries = this.entries.filter(isActive);
    this.emit();
  }

  private pump() {
    while (this.running < FILE_CONCURRENCY) {
      const next = this.entries.find((e) => e.status === "queued");
      if (!next) return;
      this.running++;
      this.update(next.id, { status: "uploading" });
      void this.start(next.id).finally(() => {
        this.running--;
        this.pump();
      });
    }
  }

  private async start(id: string) {
    const upload = this.uploads.get(id)!;
    try {
      const item = await upload.run();
      if (this.find(id)?.status !== "uploading") return;
      this.update(id, { status: "done", name: item.name, loaded: upload.file.size, waiting: false });
      this.onFileDone(this.find(id)!.destination);
    } catch (err) {
      if (this.find(id)?.status !== "uploading") return; // cancelled meanwhile
      this.update(id, { status: "failed", error: describeError(err), waiting: false });
    }
  }

  private find(id: string) {
    return this.entries.find((e) => e.id === id);
  }

  private update(id: string, patch: Partial<UploadEntry>) {
    const i = this.entries.findIndex((e) => e.id === id);
    if (i < 0) return;
    const entry = { ...this.entries[i]!, ...patch };
    this.entries = this.entries.with(i, entry);
    this.emit();
  }

  private emit() {
    for (const l of this.listeners) l();
  }
}
