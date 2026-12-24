import type { ManifestFetcher, ZipManifestEntry, ZipManifestPage } from "./manifest";

/** What client-zip takes for one file. */
export interface ZipInput {
  name: string;
  input: ReadableStream<Uint8Array>;
  size: number;
  lastModified: Date;
}

export interface EntryOptions {
  fetch?: typeof fetch;
  signal?: AbortSignal;
  /** Bytes as they arrive, for progress. */
  onBytes?: (n: number) => void;
  /** A file has been handed to the zip (its bytes follow). */
  onFile?: (entry: ZipManifestEntry) => void;
  /** A file that couldn't be fetched (deleted since, or storage refused it): left out. */
  onSkip?: (entry: ZipManifestEntry) => void;
}

/**
 * The zip's files, fetched one at a time as the zip asks for them, page after page. A link that has
 * expired (403) is signed again by asking for its page again. Names that would collide in the zip
 * get " (2)", " (3)"…
 */
export async function* zipEntries(first: ZipManifestPage, fetchPage: ManifestFetcher, opts: EntryOptions = {}): AsyncGenerator<ZipInput> {
  const doFetch = opts.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const names = new UniqueNames();
  let page = first;
  let after: string | undefined;
  for (;;) {
    for (const entry of page.entries) {
      opts.signal?.throwIfAborted();
      let res = await doFetch(entry.url, { signal: opts.signal, credentials: "omit" });
      if (res.status === 403) {
        const fresh = (await fetchPage(after)).entries.find((e) => e.id === entry.id);
        if (fresh) res = await doFetch(fresh.url, { signal: opts.signal, credentials: "omit" });
      }
      if (!res.ok || !res.body) {
        opts.onSkip?.(entry);
        continue;
      }
      opts.onFile?.(entry);
      yield {
        name: names.claim(entry.path),
        input: res.body.pipeThrough(counter(opts.onBytes)),
        size: entry.size,
        lastModified: new Date(entry.modifiedAt),
      };
    }
    if (!page.next) return;
    after = page.next;
    page = await fetchPage(after);
  }
}

function counter(onBytes?: (n: number) => void) {
  return new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      onBytes?.(chunk.byteLength);
      controller.enqueue(chunk);
    },
  });
}

/** "a/b.jpg", then "a/b (2).jpg", "a/b (3).jpg"… Compared without case, as most file systems do. */
export class UniqueNames {
  private taken = new Set<string>();

  claim(path: string): string {
    let candidate = path;
    for (let n = 2; this.taken.has(candidate.toLowerCase()); n++) candidate = numbered(path, n);
    this.taken.add(candidate.toLowerCase());
    return candidate;
  }
}

function numbered(path: string, n: number): string {
  const slash = path.lastIndexOf("/");
  const dot = path.lastIndexOf(".");
  // A dot that starts the name (".env") or sits in a folder isn't an extension.
  if (dot <= slash + 1) return `${path} (${n})`;
  return `${path.slice(0, dot)} (${n})${path.slice(dot)}`;
}
