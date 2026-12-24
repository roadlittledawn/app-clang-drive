import type { ReactNode } from "react";

/** Teaches what belongs here and how to get it there; left-aligned, no oversized icon. */
export function EmptyState({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mx-gutter max-w-xl border-t border-rule pt-6">
      <h2 className="font-display text-xl italic">{title}</h2>
      <div className="mt-2 space-y-2 text-ink-muted [&_strong]:font-semibold [&_strong]:text-ink">{children}</div>
    </section>
  );
}
