import { ObjectId } from "mongodb";
import { gqlError } from "../graphql/errors.js";

export type SortField = "name" | "modified" | "size" | "type";
export interface SortSpec {
  field: SortField;
  dir: 1 | -1;
}

type KeyField = "name" | "modifiedAt" | "size" | "ext" | "_id";
export interface SortKey {
  field: KeyField;
  dir: 1 | -1;
}

/**
 * The keys a listing sorts by, ending in _id so the order is total. Folders have no size or type,
 * so for those sorts folders go by name (ascending), and files by the chosen field.
 */
export function keysFor(sort: SortSpec, kind: "file" | "folder"): SortKey[] {
  const d = sort.dir;
  switch (sort.field) {
    case "name":
      return [{ field: "name", dir: d }, { field: "_id", dir: d }];
    case "modified":
      return [{ field: "modifiedAt", dir: d }, { field: "_id", dir: d }];
    case "size":
      return kind === "folder"
        ? [{ field: "name", dir: 1 }, { field: "_id", dir: 1 }]
        : [{ field: "size", dir: d }, { field: "_id", dir: d }];
    case "type":
      return kind === "folder"
        ? [{ field: "name", dir: 1 }, { field: "_id", dir: 1 }]
        : [{ field: "ext", dir: d }, { field: "name", dir: d }, { field: "_id", dir: d }];
  }
}

/** Matches documents strictly after `values` in the order `keys` defines. */
export function afterCursor(keys: SortKey[], values: unknown[]): { $or: Record<string, unknown>[] } {
  return {
    $or: keys.map((key, i) => {
      const cond: Record<string, unknown> = {};
      for (let j = 0; j < i; j++) cond[keys[j]!.field] = values[j];
      cond[key.field] = { [key.dir === 1 ? "$gt" : "$lt"]: values[i] };
      return cond;
    }),
  };
}

type Value = string | number | Date | ObjectId;

export function cursorValues(keys: SortKey[], doc: object): Value[] {
  return keys.map((k) => {
    const v = (doc as Record<string, unknown>)[k.field];
    // Missing values sort as empty (files always have them; this is only a guard).
    if (v === undefined || v === null) return k.field === "size" ? 0 : "";
    return v as Value;
  });
}

export interface Cursor {
  sort: SortSpec;
  kind: "file" | "folder";
  values: Value[];
}

type Tagged = { d: string } | { o: string } | { n: number } | { s: string };

const tag = (v: Value): Tagged =>
  v instanceof Date ? { d: v.toISOString() } : v instanceof ObjectId ? { o: v.toHexString() } : typeof v === "number" ? { n: v } : { s: v };

const untag = (t: Tagged): Value =>
  "d" in t ? new Date(t.d) : "o" in t ? new ObjectId(t.o) : "n" in t ? t.n : t.s;

/** Opaque to clients: base64url JSON with typed values. */
export function encodeCursor(c: Cursor): string {
  return Buffer.from(JSON.stringify({ f: c.sort.field, d: c.sort.dir, k: c.kind, v: c.values.map(tag) })).toString("base64url");
}

/** Parses a cursor and checks it was made for the same sort. */
export function decodeCursor(raw: string, sort: SortSpec): Cursor {
  try {
    const j = JSON.parse(Buffer.from(raw, "base64url").toString("utf8")) as { f: SortField; d: 1 | -1; k: "file" | "folder"; v: Tagged[] };
    if (j.f !== sort.field || j.d !== sort.dir) throw new Error("sort mismatch");
    if (j.k !== "file" && j.k !== "folder") throw new Error("bad kind");
    const values = j.v.map(untag);
    if (values.length !== keysFor(sort, j.k).length) throw new Error("bad values");
    return { sort, kind: j.k, values };
  } catch {
    throw gqlError("BAD_USER_INPUT", "That page cursor is invalid or was made for a different sort.");
  }
}
