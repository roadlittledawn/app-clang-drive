/**
 * The search box's filter tokens (`type:pdf`, `owner:me`, `in:"Family"`, `after:2019`,
 * `before:2020-06`), as text. The API reads them (api/src/search/syntax.ts); the filter chips
 * write and remove them here, so the query text is always the whole search and the URL can be
 * shared or bookmarked.
 */
/** The search page for a query (the query text is the whole search). */
export const searchHref = (q: string) => (q.trim() ? `/search?q=${encodeURIComponent(q)}` : "/search");

export type FilterKey = "type" | "owner" | "in" | "before" | "after";

export interface Token {
  key: FilterKey;
  value: string;
  /** The token as written, e.g. `in:"Family Photos"`. */
  raw: string;
}

const TOKEN = /(?<![^\s])(type|owner|in|before|after):(?:"([^"]*)"|(\S+))/gi;

/** The filter tokens in a query, in order. */
export function tokensOf(q: string): Token[] {
  return Array.from(q.matchAll(TOKEN), (m) => ({
    key: m[1]!.toLowerCase() as FilterKey,
    value: (m[2] ?? m[3] ?? "").trim(),
    raw: m[0],
  })).filter((t) => t.value);
}

/** The words left once the tokens are taken out. */
export const textOf = (q: string) => q.replace(TOKEN, " ").replace(/\s+/g, " ").trim();

/** `Family Photos` → `"Family Photos"`; one word stays bare. */
export const quote = (value: string) => (/[\s"]/.test(value) ? `"${value.replace(/"/g, "")}"` : value);

const tidy = (q: string) => q.replace(/\s+/g, " ").trim();

/** The query without this token (matched as written). */
export function removeToken(q: string, raw: string): string {
  if (!tokensOf(q).some((t) => t.raw === raw)) return q;
  const at = q.indexOf(raw);
  return tidy(q.slice(0, at) + " " + q.slice(at + raw.length));
}

/** The query without any token for these keys. */
export function removeKeys(q: string, keys: FilterKey[]): string {
  return tokensOf(q)
    .filter((t) => keys.includes(t.key))
    .reduce((acc, t) => removeToken(acc, t.raw), q);
}

/**
 * Sets filters: replaces every existing token for the given keys, then puts the new ones in front
 * of the words. A null value just removes that key.
 */
export function setFilters(q: string, filters: Partial<Record<FilterKey, string | null>>): string {
  const keys = Object.keys(filters) as FilterKey[];
  const rest = removeKeys(q, keys);
  const added = keys.flatMap((k) => (filters[k] ? [`${k}:${quote(filters[k]!)}`] : []));
  return tidy([...added, rest].join(" "));
}

/** The type choices the chips offer (values the API knows). */
export const TYPE_OPTIONS = [
  { value: "folder", label: "Folders" },
  { value: "image", label: "Photos & images" },
  { value: "pdf", label: "PDFs" },
  { value: "document", label: "Documents" },
  { value: "spreadsheet", label: "Spreadsheets" },
  { value: "presentation", label: "Presentations" },
  { value: "video", label: "Videos" },
  { value: "audio", label: "Audio" },
  { value: "text", label: "Text files" },
  { value: "archive", label: "Archives" },
] as const;

const pad = (n: number) => String(n).padStart(2, "0");
const day = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

/** Date presets, as after:/before: pairs, relative to `now`. */
export function datePresets(now: Date = new Date()) {
  const y = now.getFullYear();
  const monthAgo = new Date(now);
  monthAgo.setDate(monthAgo.getDate() - 30);
  return [
    { label: "Past 30 days", after: day(monthAgo), before: null },
    { label: "This year", after: String(y), before: null },
    { label: "Last year", after: String(y - 1), before: String(y) },
    { label: `Before ${y - 9}`, after: null, before: String(y - 9) },
  ];
}

/** A chip's label for a token: `type:pdf` → "PDFs", `after:2019` → "After 2019". */
export function chipLabel(t: Token, people: Map<string, string> = new Map()): string {
  switch (t.key) {
    case "type":
      return TYPE_OPTIONS.find((o) => o.value === t.value.toLowerCase())?.label ?? `Type: ${t.value}`;
    case "owner":
      return t.value.toLowerCase() === "me" ? "Added by me" : `Added by ${people.get(t.value.toLowerCase()) ?? t.value}`;
    case "in":
      return `In ${t.value}`;
    case "after":
      return `After ${formatDateValue(t.value)}`;
    case "before":
      return `Before ${formatDateValue(t.value)}`;
  }
}

/** `2019` → "2019", `2019-06` → "Jun 2019", `2019-06-15` → "Jun 15, 2019". */
export function formatDateValue(v: string): string {
  const m = /^(\d{4})(?:-(\d{1,2})(?:-(\d{1,2}))?)?$/.exec(v);
  if (!m || !m[2]) return v;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, m[3] ? Number(m[3]) : 1));
  return d.toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC", ...(m[3] && { day: "numeric" }) });
}
