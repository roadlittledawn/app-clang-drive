"use client";

import { ArrowDown, ArrowUp, LayoutGrid, List } from "lucide-react";
import type { SortField } from "@/gql/graphql";
import type { Layout } from "./item-list";
import { SORT_LABELS, type Sort } from "./sort";

/** Sort (field + direction) and the list/grid switch. Works the same on phones and desktop. */
export function Toolbar({
  sort,
  onSort,
  layout,
  onLayout,
}: {
  sort: Sort;
  onSort: (sort: Sort) => void;
  layout: Layout;
  onLayout: (layout: Layout) => void;
}) {
  const asc = sort.direction === "ASC";
  const toggle = "grid size-9 place-items-center rounded-sm text-ink-muted hover:bg-paper-sunken hover:text-ink";
  return (
    <div className="flex items-center justify-end gap-2 px-gutter pb-3">
      <label htmlFor="sort-field" className="text-sm text-ink-muted">
        Sort by
      </label>
      <select
        id="sort-field"
        value={sort.field}
        onChange={(e) => onSort({ ...sort, field: e.target.value as SortField })}
        className="h-9 rounded-sm border border-rule-strong bg-paper px-2 text-sm text-ink"
      >
        {(Object.keys(SORT_LABELS) as SortField[]).map((f) => (
          <option key={f} value={f}>
            {SORT_LABELS[f]}
          </option>
        ))}
      </select>
      <button
        type="button"
        onClick={() => onSort({ ...sort, direction: asc ? "DESC" : "ASC" })}
        aria-label={asc ? "Ascending; switch to descending" : "Descending; switch to ascending"}
        className={toggle}
      >
        {asc ? <ArrowUp size={17} aria-hidden /> : <ArrowDown size={17} aria-hidden />}
      </button>
      <span className="mx-1 h-5 w-px bg-rule" aria-hidden />
      <div role="group" aria-label="View" className="flex">
        <button type="button" aria-pressed={layout === "list"} onClick={() => onLayout("list")} aria-label="List view" className={`${toggle} aria-pressed:bg-accent-soft aria-pressed:text-accent-strong`}>
          <List size={17} aria-hidden />
        </button>
        <button type="button" aria-pressed={layout === "grid"} onClick={() => onLayout("grid")} aria-label="Grid view" className={`${toggle} aria-pressed:bg-accent-soft aria-pressed:text-accent-strong`}>
          <LayoutGrid size={17} aria-hidden />
        </button>
      </div>
    </div>
  );
}
