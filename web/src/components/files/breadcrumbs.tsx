"use client";

import Link from "next/link";
import { useState } from "react";

export interface Crumb {
  label: string;
  href: string;
}

/** Drive › folder › … › current. Long paths collapse their middle behind "…" until clicked. */
export function Breadcrumbs({ crumbs }: { crumbs: Crumb[] }) {
  const [expanded, setExpanded] = useState(false);
  const collapse = !expanded && crumbs.length > 4;
  const shown = collapse ? [crumbs[0]!, null, ...crumbs.slice(-2)] : crumbs;

  return (
    <nav aria-label="Breadcrumb" className="px-gutter pt-6">
      <ol className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-ink-muted">
        {shown.map((c, i) => {
          const last = i === shown.length - 1;
          return (
            <li key={c ? c.href : "more"} className="flex min-w-0 items-center gap-1.5">
              {c === null ? (
                <button type="button" onClick={() => setExpanded(true)} aria-label="Show full path" className="px-1 hover:text-ink">
                  …
                </button>
              ) : last ? (
                <span aria-current="page" className="max-w-[16rem] truncate text-ink">
                  {c.label}
                </span>
              ) : (
                <Link href={c.href} className="max-w-[14rem] truncate underline-offset-4 hover:text-ink hover:underline">
                  {c.label}
                </Link>
              )}
              {!last && <span aria-hidden>/</span>}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
