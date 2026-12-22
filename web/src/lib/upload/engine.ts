import { ApiError } from "@/lib/api/graphql";
import { runPool } from "./pool";

/** What beginUpload returns (the parts the engine needs). */
export interface Ticket {
  item: { id: string; name: string };
  method: "SINGLE" | "MULTIPART";
  url: string | null;
  contentType: string;
  partSize: number | null;
  partCount: number | null;
}

export interface UploadTarget {
  driveId: string;
  parentId: string | null;
}

/** The API calls an upload makes (lib/upload/api.ts has the real ones). */
export interface UploadApi {
  begin(input: UploadTarget & { name: string; size: number; mimeType: string }): Promise<Ticket>;
  signParts(itemId: string, partNumbers: number[]): Promise<{ partNumber: number; url: string }[]>;
  complete(itemId: string, parts: { partNumber: number; etag: string }[] | null): Promise<{ id: string; name: string }>;
  abort(itemId: string): Promise<boolean>;
}

/** Sends bytes to a presigned URL (lib/upload/xhr.ts, for upload progress). */
export interface Transport {
  put(
    url: string,
    body: Blob,
    opts: { contentType?: string; onProgress: (loaded: number) => void; signal: AbortSignal },
  ): Promise<{ etag: string | null }>;
}

/** A PUT to S3 that failed. status 0 = the network failed (offline, reset, timeout). */
export class TransferError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

/** The API's errors carry a code; anything else from the API call is the network. */
export interface CodedError {
  code?: string;
  reason?: string;
}

export interface EngineDeps {
  api: UploadApi;
  transport: Transport;
  /** Waits between retries (tests make it instant). */
  sleep?: (ms: number, signal: AbortSignal) => Promise<void>;
  now?: () => number;
}

/** Parts sent at once for one file. */
export const PART_CONCURRENCY = 4;
/** Retries after the first try, per part (or per single PUT, or API call). */
export const RETRIES = 3;
const RETRY_DELAYS_MS = [1_000, 3_000, 8_000];
/** Part URLs signed per signParts call. */
const SIGN_BATCH = 8;
/** URLs last 15 minutes; re-sign well before that. */
const URL_FRESH_MS = 10 * 60_000;

const defaultSleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => {
      clearTimeout(t);
      reject(signal.reason);
    });
  });

const code = (err: unknown) => (err as CodedError | undefined)?.code;

/**
 * Worth another try: the network, S3 being busy, or an expired URL (re-signed before retrying).
 * An answer from the API (with or without a code) is a decision, not a glitch.
 */
export function isTransient(err: unknown): boolean {
  if (err instanceof TransferError) return err.status === 0 || err.status === 403 || err.status === 408 || err.status === 429 || err.status >= 500;
  if (err instanceof ApiError || code(err) !== undefined) return false;
  if (err instanceof DOMException && err.name === "AbortError") return false;
  // fetch rejects with a TypeError when the request didn't get through; gql() throws
  // "API request failed (502)" and the like when the API itself was unreachable.
  return err instanceof TypeError || (err instanceof Error && /^API request failed \((?:5\d\d|408|429)\)$/.test(err.message));
}

/** The message to show for a failed upload. */
export function describeError(err: unknown): string {
  if (err instanceof TransferError) {
    return err.status === 0 ? "The connection dropped." : `Storage refused the upload (${err.status}).`;
  }
  if (err instanceof TypeError) return "The connection dropped.";
  if (err instanceof Error && err.message) return err.message;
  return "Something went wrong.";
}

/**
 * One file's upload. run() can be called again after it fails: a multipart upload picks up where
 * it left off (only missing parts are sent); a single PUT starts over. cancel() discards it.
 */
export class FileUpload {
  private ticket?: Ticket;
  private readonly etags = new Map<number, string>();
  private readonly inFlight = new Map<number, number>();
  private readonly urls = new Map<number, { url: string; at: number }>();
  private signing?: Promise<void>;
  private controller?: AbortController;
  private readonly sleep: NonNullable<EngineDeps["sleep"]>;
  private readonly now: () => number;

  constructor(
    readonly file: File,
    private readonly target: UploadTarget,
    private readonly deps: EngineDeps,
    private readonly onProgress: (loaded: number) => void = () => {},
  ) {
    this.sleep = deps.sleep ?? defaultSleep;
    this.now = deps.now ?? Date.now;
  }

  /** The item id once the API has accepted the upload. */
  get itemId(): string | undefined {
    return this.ticket?.item.id;
  }

  /** Uploads (or resumes) and completes. Resolves with the file's final name. */
  async run(): Promise<{ id: string; name: string }> {
    const controller = new AbortController();
    this.controller = controller;
    const { signal } = controller;

    if (this.ticket?.method === "SINGLE") await this.discardTicket();
    if (!this.ticket) {
      this.ticket = await this.retry(
        () =>
          // Exactly the API's input fields: callers' targets carry extras (the folder's name).
          this.deps.api.begin({
            driveId: this.target.driveId,
            parentId: this.target.parentId,
            name: this.file.name,
            size: this.file.size,
            mimeType: this.file.type,
          }),
        signal,
      );
      // Cancelled while the API was starting it: discard what it just created.
      if (signal.aborted) {
        await this.discardTicket();
        throw signal.reason;
      }
    }
    const ticket = this.ticket;

    if (ticket.method === "SINGLE") {
      await this.retry(
        () => this.deps.transport.put(ticket.url!, this.file, { contentType: ticket.contentType, onProgress: (n) => this.onProgress(n), signal }),
        signal,
      );
      this.onProgress(this.file.size);
      return this.retry(() => this.deps.api.complete(ticket.item.id, null), signal);
    }

    const parts = Array.from({ length: ticket.partCount! }, (_, i) => i + 1).filter((n) => !this.etags.has(n));
    try {
      await runPool(parts, PART_CONCURRENCY, (n, s) => this.sendPart(ticket, n, s), signal);
    } catch (err) {
      // The API no longer knows this upload (cancelled elsewhere, cleaned up): start over next time.
      if (code(err) === "NOT_FOUND") this.forgetTicket();
      throw err;
    }
    const all = [...this.etags].map(([partNumber, etag]) => ({ partNumber, etag })).sort((a, b) => a.partNumber - b.partNumber);
    try {
      return await this.retry(() => this.deps.api.complete(ticket.item.id, all), signal);
    } catch (err) {
      // The API discarded it (size mismatch) or lost it: next run begins again.
      if (code(err) === "NOT_FOUND" || (err as CodedError).reason === "SIZE_MISMATCH") this.forgetTicket();
      throw err;
    }
  }

  /** Stops sending and discards what was sent (best effort). */
  async cancel(): Promise<void> {
    this.controller?.abort(new DOMException("Upload cancelled", "AbortError"));
    await this.discardTicket();
  }

  private async sendPart(ticket: Ticket, partNumber: number, signal: AbortSignal): Promise<void> {
    const partSize = ticket.partSize!;
    const start = (partNumber - 1) * partSize;
    const blob = this.file.slice(start, Math.min(start + partSize, this.file.size));
    const { etag } = await this.retry(
      async () => {
        const url = await this.urlFor(ticket, partNumber);
        try {
          return await this.deps.transport.put(url, blob, {
            signal,
            onProgress: (loaded) => {
              this.inFlight.set(partNumber, loaded);
              this.report();
            },
          });
        } catch (err) {
          this.inFlight.delete(partNumber);
          this.report();
          // 403: the URL expired (say, after a long pause). Sign a fresh one for the retry.
          if (err instanceof TransferError && err.status === 403) this.urls.delete(partNumber);
          throw err;
        }
      },
      signal,
    );
    if (!etag) throw new TransferError("Storage didn't return the part's ETag.", 200);
    this.inFlight.delete(partNumber);
    this.etags.set(partNumber, etag);
    this.report();
  }

  /** A fresh URL for the part, signing it and the next few missing parts together. */
  private async urlFor(ticket: Ticket, partNumber: number): Promise<string> {
    for (;;) {
      const cached = this.urls.get(partNumber);
      if (cached && this.now() - cached.at < URL_FRESH_MS) return cached.url;
      if (this.signing) {
        await this.signing.catch(() => {});
        continue;
      }
      const batch: number[] = [];
      for (let n = partNumber; n <= ticket.partCount! && batch.length < SIGN_BATCH; n++) {
        const c = this.urls.get(n);
        if (!this.etags.has(n) && !(c && this.now() - c.at < URL_FRESH_MS)) batch.push(n);
      }
      this.signing = this.deps.api.signParts(ticket.item.id, batch).then((signed) => {
        const at = this.now();
        for (const s of signed) this.urls.set(s.partNumber, { url: s.url, at });
      });
      try {
        await this.signing;
      } finally {
        this.signing = undefined;
      }
    }
  }

  private report() {
    const partSize = this.ticket?.partSize ?? 0;
    let done = 0;
    for (const n of this.etags.keys()) done += Math.min(partSize, this.file.size - (n - 1) * partSize);
    for (const loaded of this.inFlight.values()) done += loaded;
    this.onProgress(done);
  }

  private async retry<T>(fn: () => Promise<T>, signal: AbortSignal): Promise<T> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await fn();
      } catch (err) {
        if (signal.aborted || attempt >= RETRIES || !isTransient(err)) throw err;
        await this.sleep(RETRY_DELAYS_MS[attempt]!, signal);
      }
    }
  }

  private async discardTicket() {
    const id = this.ticket?.item.id;
    this.forgetTicket();
    if (id) await this.deps.api.abort(id).catch(() => false);
  }

  private forgetTicket() {
    this.ticket = undefined;
    this.etags.clear();
    this.inFlight.clear();
    this.urls.clear();
  }
}
