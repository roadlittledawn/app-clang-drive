"use client";

import { Folder } from "lucide-react";
import { useState } from "react";
import { ApiError } from "@/lib/api/graphql";

/**
 * Inline "New folder": type a name, Enter creates, Esc (or leaving it empty) cancels. Errors, such as
 * a name already in use, show beside the field.
 */
export function NewFolderRow({
  onCreate,
  onDone,
}: {
  onCreate: (name: string) => Promise<{ id: string }>;
  onDone: (createdId?: string) => void;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);

  async function submit() {
    const trimmed = name.trim();
    if (!trimmed) return onDone();
    setPending(true);
    setError(undefined);
    try {
      const created = await onCreate(trimmed);
      onDone(created.id);
    } catch (err) {
      setError(err instanceof ApiError || err instanceof Error ? err.message : "Couldn't create the folder.");
      setPending(false);
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 border-b border-rule bg-paper-raised px-gutter py-2"
    >
      <Folder size={18} aria-hidden className="shrink-0 fill-accent-soft text-accent" />
      <label htmlFor="new-folder-name" className="sr-only">
        New folder name
      </label>
      <input
        id="new-folder-name"
        autoFocus
        value={name}
        disabled={pending}
        onChange={(e) => {
          setName(e.target.value);
          setError(undefined);
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") onDone();
        }}
        onBlur={() => {
          if (!name.trim() && !pending) onDone();
        }}
        placeholder="Folder name"
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? "new-folder-error" : "new-folder-hint"}
        maxLength={255}
        className="h-9 min-w-0 flex-1 rounded-sm border border-rule-strong bg-paper px-2 text-ink aria-invalid:border-signal"
      />
      <span id="new-folder-hint" className="hidden text-xs text-ink-muted sm:inline">
        Enter to create · Esc to cancel
      </span>
      {error && (
        <p id="new-folder-error" role="alert" className="w-full pl-8 text-sm text-signal">
          {error}
        </p>
      )}
    </form>
  );
}
