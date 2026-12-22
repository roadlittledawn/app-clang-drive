"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { useCreateSharedDrive } from "@/lib/hooks/drives";

/**
 * Inline "New shared drive": name it, Enter creates it, then the new drive opens with its members
 * panel so you can add people straight away. Esc or an empty name cancels.
 */
export function NewDriveForm({ onDone, inputId = "new-drive-name" }: { onDone: () => void; inputId?: string }) {
  const router = useRouter();
  const create = useCreateSharedDrive();
  const [name, setName] = useState("");

  async function submit() {
    const trimmed = name.trim();
    if (!trimmed) return onDone();
    const drive = await create.mutateAsync(trimmed).catch(() => undefined);
    if (!drive) return;
    onDone();
    router.push(`/drive/${drive.id}?panel=members`);
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className="flex flex-col gap-1.5"
    >
      <label htmlFor={inputId} className="text-sm font-medium">
        Name the shared drive
      </label>
      <input
        id={inputId}
        autoFocus
        value={name}
        disabled={create.isPending}
        maxLength={100}
        placeholder="e.g. Family"
        onChange={(e) => {
          setName(e.target.value);
          create.reset();
        }}
        onKeyDown={(e) => {
          if (e.key === "Escape") onDone();
        }}
        onBlur={() => {
          if (!name.trim() && !create.isPending) onDone();
        }}
        aria-invalid={create.isError || undefined}
        aria-describedby={create.isError ? `${inputId}-error` : `${inputId}-hint`}
        className="h-9 w-full rounded-sm border border-rule-strong bg-paper px-2 font-display text-[1.05rem] text-ink aria-invalid:border-signal"
      />
      {create.isError ? (
        <p id={`${inputId}-error`} role="alert" className="text-sm text-signal">
          {create.error.message}
        </p>
      ) : (
        <p id={`${inputId}-hint`} className="text-xs text-ink-muted">
          Enter to create. You&apos;ll be its manager.
        </p>
      )}
    </form>
  );
}
