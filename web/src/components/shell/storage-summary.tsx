"use client";

import { formatBytes } from "@/lib/format";
import { useStorage } from "@/lib/hooks/home";

/**
 * Storage used (R39): the total across the user's drives, then each drive. App admins also see
 * every drive's total and the database's size (the Atlas free tier holds 512 MB).
 */
export function StorageSummary({ className = "" }: { className?: string }) {
  const { data } = useStorage();
  if (!data) return null;
  const line = "flex items-baseline justify-between gap-3 text-xs";
  return (
    <section aria-labelledby="storage-heading" className={className}>
      <h2 id="storage-heading" className="label-caps">
        Storage
      </h2>
      <p className="mt-1 text-sm text-ink">
        <span className="tabular font-medium">{formatBytes(data.total)}</span> <span className="text-ink-muted">used</span>
      </p>
      {data.drives.length > 1 && (
        <dl className="mt-1.5 flex flex-col gap-0.5">
          {data.drives.map((d) => (
            <div key={d.id} className={line}>
              <dt className="min-w-0 truncate text-ink-muted">{d.kind === "PERSONAL" ? "My Files" : d.name}</dt>
              <dd className="tabular shrink-0 text-ink-muted">{formatBytes(d.bytesUsed)}</dd>
            </div>
          ))}
        </dl>
      )}
      {data.allDrives != null && (
        <dl aria-label="Everyone (admin)" className="mt-2 flex flex-col gap-0.5 border-t border-rule pt-2">
          <div className={line}>
            <dt className="text-ink-muted">All drives</dt>
            <dd className="tabular text-ink-muted">{formatBytes(data.allDrives)}</dd>
          </div>
          {data.database != null && (
            <div className={line}>
              <dt className="text-ink-muted">Database</dt>
              <dd className="tabular text-ink-muted">{formatBytes(data.database)} of 512 MB</dd>
            </div>
          )}
        </dl>
      )}
    </section>
  );
}
