import { ObjectId } from "mongodb";
import type { ItemDoc, ItemsRepository } from "../items/repository.js";
import { deliveryFor } from "./disposition.js";
import type { FileStore } from "./store.js";

/** Files per manifest page. */
export const ZIP_PAGE_SIZE = 100;
/**
 * How long a manifest's links last. The browser fetches a page's files one after another, so they
 * need longer than a single download's 15 minutes; an expired one is signed again by asking for
 * the same page.
 */
export const ZIP_URL_TTL_SECONDS = 60 * 60;

export interface ZipEntry {
  id: string;
  /** Inside the zip: the folder's name, the folders below it, then the file's name. */
  path: string;
  size: number;
  url: string;
  modifiedAt: Date;
}

export interface ZipManifestPage {
  folderName: string;
  /** Every file under the folder (not only this page), so the browser can check the caps first. */
  totalFiles: number;
  totalBytes: number;
  entries: ZipEntry[];
  /** Pass as `after` for the next page; null on the last. */
  next: string | null;
}

export class BadZipCursorError extends Error {}

/**
 * One page of a folder zip (R21): every ready, untrashed file below the folder, in a fixed order,
 * with links to fetch each one. The browser builds the zip (docs/architecture.md: "Downloads, previews and zips").
 */
export async function zipManifestPage(
  items: ItemsRepository,
  files: FileStore,
  folder: ItemDoc,
  after: string | undefined,
  opts: { ttlSeconds?: number } = {},
): Promise<ZipManifestPage> {
  if (after !== undefined && !/^[0-9a-f]{24}$/.test(after)) throw new BadZipCursorError();
  const [page, totals] = await Promise.all([
    items.filesUnder(folder._id, after ? new ObjectId(after) : undefined, ZIP_PAGE_SIZE + 1),
    items.totalsUnder(folder._id),
  ]);
  const more = page.length > ZIP_PAGE_SIZE;
  const docs = more ? page.slice(0, ZIP_PAGE_SIZE) : page;
  const ttl = Math.max(60, Math.min(opts.ttlSeconds ?? ZIP_URL_TTL_SECONDS, ZIP_URL_TTL_SECONDS));
  const entries = await Promise.all(
    docs.map(async (d) => ({
      id: d._id.toHexString(),
      path: zipPath(folder, d),
      size: d.size ?? 0,
      url: await files.presignGet(d.s3Key!, deliveryFor(d.name, d.mimeType, false), ttl),
      modifiedAt: d.modifiedAt,
    })),
  );
  return {
    folderName: folder.name,
    totalFiles: totals.files,
    totalBytes: totals.bytes,
    entries,
    next: more ? docs.at(-1)!._id.toHexString() : null,
  };
}

/** "Folder/Sub/file.jpg": the zipped folder's name, the folders between it and the file, the file. */
export function zipPath(folder: ItemDoc, file: ItemDoc): string {
  const from = file.ancestors.findIndex((a) => a._id.equals(folder._id));
  return [folder.name, ...file.ancestors.slice(from + 1).map((a) => a.name), file.name].join("/");
}
