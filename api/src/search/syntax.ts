/**
 * The search box's mini-syntax: `type:pdf`, `owner:mom`, `in:"Family"`, `after:2019-06`,
 * `before:2020`. Everything else is the scored query. The UI's filter chips write the same tokens.
 */
export interface ParsedQuery {
  /** The words to rank by (tokens removed, spaces collapsed). */
  text: string;
  /** Categories, or the folder/file kinds, from `type:` (several allowed: "type:pdf type:image"). */
  categories: string[];
  kind?: "file" | "folder";
  /** `owner:` — "me", or a name or email to match. */
  owner?: string;
  /** `in:` — a drive's name. */
  drive?: string;
  /** Modified on or after this (start of the day, month or year given). */
  modifiedFrom?: Date;
  /** Modified before this (start of the day, month or year given). */
  modifiedBefore?: Date;
  /** Tokens that looked like filters but weren't valid ("type:banana", "after:soon"). */
  ignored: string[];
}

/** type: values people type, to categories (docs/architecture.md: "Data model"). */
const TYPES: Record<string, string> = {
  image: "image", images: "image", photo: "image", photos: "image", picture: "image", pictures: "image", jpg: "image", png: "image",
  pdf: "pdf", pdfs: "pdf",
  doc: "document", docs: "document", document: "document", documents: "document", word: "document",
  sheet: "spreadsheet", sheets: "spreadsheet", spreadsheet: "spreadsheet", spreadsheets: "spreadsheet", excel: "spreadsheet",
  slides: "presentation", presentation: "presentation", presentations: "presentation", powerpoint: "presentation", keynote: "presentation",
  text: "text", txt: "text",
  video: "video", videos: "video", movie: "video", movies: "video",
  audio: "audio", music: "audio", sound: "audio",
  archive: "archive", archives: "archive", zip: "archive",
  other: "other",
};
const KINDS: Record<string, "file" | "folder"> = { folder: "folder", folders: "folder", file: "file", files: "file" };

const TOKEN = /(?<![^\s])(type|owner|in|before|after):(?:"([^"]*)"|(\S+))/gi;

/** Start of a year, month or day given as YYYY, YYYY-MM or YYYY-MM-DD (UTC). */
export function parseDate(value: string): Date | undefined {
  const m = /^(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?$/.exec(value);
  if (!m) return undefined;
  const [y, mo, d] = [Number(m[1]), m[2] ? Number(m[2]) : 1, m[3] ? Number(m[3]) : 1];
  const date = new Date(Date.UTC(y, mo - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === mo - 1 && date.getUTCDate() === d ? date : undefined;
}

export function parseQuery(input: string): ParsedQuery {
  const out: ParsedQuery = { text: "", categories: [], ignored: [] };
  const text = input.replace(TOKEN, (whole, rawKey: string, quoted?: string, bare?: string) => {
    const key = rawKey.toLowerCase();
    const value = (quoted ?? bare ?? "").trim();
    const ok = (() => {
      if (!value) return false;
      switch (key) {
        case "type": {
          const v = value.toLowerCase();
          if (KINDS[v]) return (out.kind = KINDS[v]), true;
          if (TYPES[v]) return out.categories.includes(TYPES[v]!) || out.categories.push(TYPES[v]!), true;
          return false;
        }
        case "owner":
          return (out.owner = value), true;
        case "in":
          return (out.drive = value), true;
        case "after":
        case "before": {
          const d = parseDate(value);
          if (!d) return false;
          if (key === "after") out.modifiedFrom = d;
          else out.modifiedBefore = d;
          return true;
        }
      }
      return false;
    })();
    if (!ok) out.ignored.push(whole);
    return " ";
  });
  out.text = text.replace(/\s+/g, " ").trim();
  return out;
}
