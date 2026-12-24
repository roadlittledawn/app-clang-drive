"use client";

import { X } from "lucide-react";
import {
  TYPE_OPTIONS,
  chipLabel,
  datePresets,
  removeToken,
  setFilters,
  tokensOf,
  type Token,
} from "@/lib/search/syntax";
import { FilterMenu, type MenuOption } from "./filter-menu";

export interface Person {
  /** What owner: takes: an email. */
  email: string;
  name: string;
}

interface Props {
  q: string;
  onChange: (q: string) => void;
  /** Drive names for "in:", as the API matches them ("My Files" for the personal drive). */
  drives: string[];
  /** Other people in the user's drives, for "owner:". */
  people: Person[];
  /** Tokens the API couldn't use (type:banana), shown so the typo is visible. */
  ignored?: string[];
}

/**
 * The filters as chips. They read and write the query text's tokens, so typing `type:pdf` and
 * picking "PDFs" are the same search (R44).
 */
export function FilterChips({ q, onChange, drives, people, ignored = [] }: Props) {
  const tokens = tokensOf(q);
  const first = (key: Token["key"]) => tokens.find((t) => t.key === key);
  const names = new Map(people.map((p) => [p.email.toLowerCase(), p.name]));
  const type = first("type")?.value.toLowerCase();
  const owner = first("owner")?.value.toLowerCase();
  const drive = first("in")?.value.toLowerCase();
  const after = first("after")?.value;
  const before = first("before")?.value;
  const set = (f: Parameters<typeof setFilters>[1]) => onChange(setFilters(q, f));

  const typeOptions: MenuOption[] = [
    { label: "Any type", selected: !type, onSelect: () => set({ type: null }) },
    ...TYPE_OPTIONS.map((o) => ({ label: o.label, selected: type === o.value, onSelect: () => set({ type: o.value }) })),
  ];
  const ownerOptions: MenuOption[] = [
    { label: "Anyone", selected: !owner, onSelect: () => set({ owner: null }) },
    { label: "Me", selected: owner === "me", onSelect: () => set({ owner: "me" }) },
    ...people.map((p) => ({ label: p.name, selected: owner === p.email.toLowerCase(), onSelect: () => set({ owner: p.email }) })),
  ];
  const driveOptions: MenuOption[] = [
    { label: "Anywhere", selected: !drive, onSelect: () => set({ in: null }) },
    ...drives.map((d) => ({ label: d, selected: drive === d.toLowerCase(), onSelect: () => set({ in: d }) })),
  ];
  const presets = datePresets();
  const dateOptions: MenuOption[] = [
    { label: "Any time", selected: !after && !before, onSelect: () => set({ after: null, before: null }) },
    ...presets.map((p) => ({
      label: p.label,
      selected: (after ?? null) === p.after && (before ?? null) === p.before,
      onSelect: () => set({ after: p.after, before: p.before }),
    })),
  ];
  const dateToken = tokens.find((t) => t.key === "after" || t.key === "before");
  const preset = presets.find((p) => (after ?? null) === p.after && (before ?? null) === p.before);
  const dateLabel = preset?.label ?? (dateToken ? [first("after"), first("before")].filter(Boolean).map((t) => chipLabel(t!)).join(", ") : "Modified");

  return (
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filters">
      <FilterMenu label={first("type") ? chipLabel(first("type")!) : "Type"} active={!!type} options={typeOptions} />
      <FilterMenu label={first("owner") ? chipLabel(first("owner")!, names) : "Added by"} active={!!owner} options={ownerOptions} />
      <FilterMenu label={first("in") ? chipLabel(first("in")!) : "Location"} active={!!drive} options={driveOptions} />
      <FilterMenu label={dateLabel} active={!!dateToken} options={dateOptions} />
      {(tokens.length > 0 || ignored.length > 0) && (
        <span className="mx-1 h-5 border-l border-rule" aria-hidden />
      )}
      {tokens
        .filter((t) => !ignored.includes(t.raw))
        .map((t) => (
          <button
            key={t.raw}
            type="button"
            onClick={() => onChange(removeToken(q, t.raw))}
            aria-label={`Remove filter: ${chipLabel(t, names)}`}
            className="inline-flex h-8 items-center gap-1 rounded-full bg-ink px-3 text-sm text-paper hover:bg-ink-muted"
          >
            {chipLabel(t, names)}
            <X size={14} aria-hidden />
          </button>
        ))}
      {ignored.map((raw) => (
        <button
          key={raw}
          type="button"
          onClick={() => onChange(removeToken(q, raw))}
          aria-label={`Remove ${raw}, which isn't a filter Clang Drive knows`}
          title="Not a filter Clang Drive knows"
          className="inline-flex h-8 items-center gap-1 rounded-full border border-dashed border-signal px-3 text-sm text-signal line-through decoration-1"
        >
          {raw}
          <X size={14} aria-hidden />
        </button>
      ))}
    </div>
  );
}
