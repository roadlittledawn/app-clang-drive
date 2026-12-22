import type { SortDirection, SortField } from "@/gql/graphql";

export interface Sort {
  field: SortField;
  direction: SortDirection;
}

export const DEFAULT_SORT: Sort = { field: "NAME", direction: "ASC" };

const FIELDS: Record<string, SortField> = { name: "NAME", modified: "MODIFIED", size: "SIZE", type: "TYPE" };

/** Reads ?sort=modified&dir=desc; anything unknown falls back to name, ascending. */
export function parseSort(params: URLSearchParams): Sort {
  const field = FIELDS[params.get("sort") ?? ""] ?? DEFAULT_SORT.field;
  const direction: SortDirection = params.get("dir") === "desc" ? "DESC" : "ASC";
  return { field, direction };
}

/** Writes the sort into search params, leaving the defaults out of the URL. */
export function withSort(params: URLSearchParams, sort: Sort): URLSearchParams {
  const next = new URLSearchParams(params);
  next.delete("sort");
  next.delete("dir");
  if (sort.field !== DEFAULT_SORT.field) next.set("sort", sort.field.toLowerCase());
  if (sort.direction !== DEFAULT_SORT.direction) next.set("dir", "desc");
  return next;
}

/** Clicking a column: the same column flips direction; a new one starts in its natural direction. */
export function toggleSort(current: Sort, field: SortField): Sort {
  if (current.field === field) return { field, direction: current.direction === "ASC" ? "DESC" : "ASC" };
  return { field, direction: field === "MODIFIED" || field === "SIZE" ? "DESC" : "ASC" };
}

export const SORT_LABELS: Record<SortField, string> = { NAME: "Name", MODIFIED: "Modified", SIZE: "Size", TYPE: "Type" };
