"use client";

import { useEffect, useRef, useState } from "react";
import { nameSelection } from "@/lib/items/labels";

const messageOf = (err: unknown) => (err instanceof Error ? err.message : "Couldn't rename it.");

/**
 * Renames in place (F2). Selects the name without its extension; Enter or leaving the field saves,
 * Esc cancels. An error (a name in use) keeps the field open beside it.
 */
export function RenameField({
  name,
  kind,
  onRename,
  onDone,
  className = "",
}: {
  name: string;
  kind: string;
  onRename: (name: string) => Promise<unknown>;
  /** Called after a save or a cancel. */
  onDone: () => void;
  className?: string;
}) {
  const [value, setValue] = useState(name);
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const done = useRef(false);

  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(...nameSelection(name, kind));
  }, [name, kind]);

  async function save() {
    if (done.current || pending) return;
    const next = value.trim();
    if (!next || next === name) {
      done.current = true;
      return onDone();
    }
    setPending(true);
    try {
      await onRename(next);
      done.current = true;
      onDone();
    } catch (err) {
      setError(messageOf(err));
      setPending(false);
      requestAnimationFrame(() => input.current?.focus());
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      className={`flex min-w-0 flex-col gap-1 ${className}`}
    >
      <label className="sr-only" htmlFor="rename-field">
        New name for {name}
      </label>
      <input
        id="rename-field"
        ref={input}
        value={value}
        disabled={pending}
        maxLength={255}
        onChange={(e) => {
          setValue(e.target.value);
          setError(undefined);
        }}
        onKeyDown={(e) => {
          e.stopPropagation(); // the listing's arrow keys and shortcuts stay out of the field
          if (e.key === "Escape") {
            e.preventDefault();
            done.current = true;
            onDone();
          }
        }}
        onBlur={() => {
          if (!error) void save();
        }}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? "rename-error" : undefined}
        className="h-9 w-full min-w-0 rounded-sm border border-rule-strong bg-paper px-2 text-ink aria-invalid:border-signal"
      />
      {error && (
        <p id="rename-error" role="alert" className="text-sm text-signal">
          {error}
        </p>
      )}
    </form>
  );
}
