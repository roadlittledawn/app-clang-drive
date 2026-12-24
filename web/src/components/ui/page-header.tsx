import type { ReactNode } from "react";

/** A page's title in the display serif, with an optional small-caps eyebrow and actions. */
export function PageHeader({ eyebrow, title, actions }: { eyebrow?: string; title: ReactNode; actions?: ReactNode }) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 px-gutter pt-8 pb-5">
      <div className="min-w-0">
        {eyebrow && <p className="label-caps mb-1.5">{eyebrow}</p>}
        <h1 className="font-display text-display leading-[1.05] tracking-tight text-balance">{title}</h1>
      </div>
      {/* Wraps on narrow screens instead of pushing the page sideways. */}
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  );
}
