import { formatBytes } from "@/lib/format";

/** One file in a folder zip, as the API's manifest gives it (R21). */
export interface ZipManifestEntry {
  id: string;
  /** Inside the zip: "Folder/Sub/file.jpg". */
  path: string;
  size: number;
  url: string;
  modifiedAt: string;
}

export interface ZipManifestPage {
  folderName: string;
  totalFiles: number;
  totalBytes: number;
  entries: ZipManifestEntry[];
  next: string | null;
}

/** A manifest page: the first one without `after`. Asking for the same page again signs its links again. */
export type ManifestFetcher = (after?: string) => Promise<ZipManifestPage>;

/** Design: Zip downloads. Above these, the browser asks for the folders one at a time. */
export const MAX_ZIP_FILES = 5000;
/** Saving straight to disk (Chrome and Edge). */
export const MAX_STREAM_BYTES = 4 * 1024 ** 3;
/** Building the zip in memory first (Safari, Firefox). */
export const MAX_BUFFER_BYTES = 1024 ** 3;

/** Why a folder is too big to zip here, or null when it isn't. */
export function zipTooBig(totals: { totalFiles: number; totalBytes: number }, streaming: boolean): string | null {
  if (totals.totalFiles > MAX_ZIP_FILES) {
    return `It has ${totals.totalFiles.toLocaleString("en-US")} files, and a zip holds up to ${MAX_ZIP_FILES.toLocaleString("en-US")}. Download the folders inside it one at a time.`;
  }
  const cap = streaming ? MAX_STREAM_BYTES : MAX_BUFFER_BYTES;
  if (totals.totalBytes > cap) {
    const hint = streaming ? "" : " in this browser (Chrome or Edge can save up to 4 GB)";
    return `It's ${formatBytes(totals.totalBytes)}, and a zip holds up to ${formatBytes(cap)}${hint}. Download the folders inside it one at a time.`;
  }
  return null;
}
