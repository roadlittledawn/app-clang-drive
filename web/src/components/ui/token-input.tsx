"use client";

import { X } from "lucide-react";
import { useState } from "react";

/**
 * A list of short values (tags, people) as removable tokens. Enter or a comma adds what's typed;
 * Backspace in an empty field removes the last one. Duplicates (ignoring case) are skipped.
 */
export function TokenInput({
  id,
  label,
  values,
  onChange,
  placeholder,
  max = 50,
}: {
  id: string;
  label: string;
  values: string[];
  onChange: (values: string[]) => void;
  placeholder?: string;
  max?: number;
}) {
  const [draft, setDraft] = useState("");

  const add = (raw: string) => {
    const parts = raw.split(",").map((p) => p.trim()).filter(Boolean);
    const next = [...values];
    for (const p of parts) if (!next.some((v) => v.toLowerCase() === p.toLowerCase()) && next.length < max) next.push(p);
    if (next.length !== values.length) onChange(next);
    setDraft("");
  };

  return (
    <div>
      <label htmlFor={id} className="label-caps mb-1.5 block">
        {label}
      </label>
      <div className="flex flex-wrap items-center gap-1.5 rounded-sm border border-rule-strong bg-paper p-1.5 focus-within:outline-2 focus-within:outline-accent">
        <ul className="contents" aria-label={`Current ${label.toLowerCase()}`}>
          {values.map((v) => (
            <li key={v} className="inline-flex h-7 items-center gap-1 rounded-full bg-paper-sunken pr-1 pl-2.5 text-sm">
              {v}
              <button
                type="button"
                onClick={() => onChange(values.filter((x) => x !== v))}
                aria-label={`Remove ${v}`}
                className="grid size-5 place-items-center rounded-full text-ink-muted hover:bg-rule hover:text-ink"
              >
                <X size={12} aria-hidden />
              </button>
            </li>
          ))}
        </ul>
        <input
          id={id}
          value={draft}
          onChange={(e) => (e.target.value.includes(",") ? add(e.target.value) : setDraft(e.target.value))}
          onKeyDown={(e) => {
            if (e.key === "Enter" && draft.trim()) {
              e.preventDefault();
              add(draft);
            } else if (e.key === "Backspace" && !draft && values.length) {
              onChange(values.slice(0, -1));
            }
          }}
          onBlur={() => draft.trim() && add(draft)}
          placeholder={values.length ? "" : placeholder}
          className="h-7 min-w-24 flex-1 bg-transparent px-1 text-sm text-ink outline-none placeholder:text-ink-muted"
        />
      </div>
    </div>
  );
}
