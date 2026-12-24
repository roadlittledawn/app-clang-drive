"use client";

import { Check, X } from "lucide-react";
import { useSyncExternalStore } from "react";
import { formatBytes } from "@/lib/format";
import { zipJobs as defaultJobs, type ZipJob, type ZipJobs } from "@/lib/zip/jobs";

const noJobs: readonly ZipJob[] = [];

/**
 * Folder zips in progress, as slips in the upload tray's style: one per zip, with an ink rule for
 * progress. Screen readers hear each zip start, finish or fail, not every megabyte.
 */
export function ZipProgress({ jobs = defaultJobs }: { jobs?: ZipJobs }) {
  const list = useSyncExternalStore(jobs.subscribe, jobs.getSnapshot, () => noJobs);
  const latest = list.at(-1);
  return (
    <>
      <div aria-live="polite" className="sr-only">
        {latest ? titleOf(latest) : ""}
      </div>
      {list.length > 0 && (
        <ol aria-label="Zip downloads" className="flex flex-col gap-2">
          {list.map((job) => (
            <ZipSlip key={job.id} job={job} jobs={jobs} />
          ))}
        </ol>
      )}
    </>
  );
}

function ZipSlip({ job, jobs }: { job: ZipJob; jobs: ZipJobs }) {
  const running = job.status === "preparing" || job.status === "zipping";
  const fraction = job.totalBytes ? Math.min(1, job.bytesDone / job.totalBytes) : 0;
  const detail = detailOf(job);
  return (
    <li className="relative flex items-center gap-3 border border-rule-strong bg-paper-raised py-2.5 pr-2 pl-4 shadow-[0_1px_0_var(--color-rule),0_18px_40px_-24px_oklch(20%_0.02_65/0.45)] motion-safe:animate-[reveal_240ms_var(--ease-out-quart)]">
      <div className="min-w-0 flex-1">
        <p className="truncate font-display text-lg italic leading-tight text-ink">{titleOf(job)}</p>
        {detail && <p className={`tabular text-xs ${job.status === "failed" ? "text-signal" : "text-ink-muted"}`}>{detail}</p>}
      </div>
      {job.status === "done" && <Check size={18} aria-hidden className="shrink-0 text-accent" />}
      {running ? (
        <button
          type="button"
          onClick={() => jobs.cancel(job.id)}
          className="shrink-0 rounded-sm px-2 py-1 text-sm font-medium text-ink-muted hover:bg-paper-sunken hover:text-ink"
        >
          Cancel
        </button>
      ) : (
        <button
          type="button"
          onClick={() => jobs.dismiss(job.id)}
          aria-label="Dismiss"
          className="grid size-8 shrink-0 place-items-center rounded-sm text-ink-muted hover:bg-paper-sunken hover:text-ink"
        >
          <X size={16} aria-hidden />
        </button>
      )}
      {job.status === "zipping" && (
        <span
          role="progressbar"
          aria-label={`Zipping ${job.name}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.floor(fraction * 100)}
          className="absolute inset-x-0 bottom-[-1px] h-0.5 origin-left bg-accent transition-transform duration-300 ease-linear"
          style={{ transform: `scaleX(${fraction})` }}
        />
      )}
    </li>
  );
}

export function titleOf(job: ZipJob): string {
  switch (job.status) {
    case "preparing":
    case "zipping":
      return `Zipping ${job.name}`;
    case "done":
      return `Saved ${job.name}.zip`;
    case "failed":
      return `Couldn't zip ${job.name}`;
    case "cancelled":
      return `Stopped zipping ${job.name}`;
  }
}

export function detailOf(job: ZipJob): string | undefined {
  const skipped = job.skipped ? ` · ${job.skipped === 1 ? "1 file" : `${job.skipped} files`} couldn't be added` : "";
  switch (job.status) {
    case "preparing":
      return "Getting the list of files…";
    case "zipping": {
      const progress = `${Math.min(job.filesDone, job.totalFiles)} of ${job.totalFiles} files · ${formatBytes(job.bytesDone)} of ${formatBytes(job.totalBytes)}`;
      // In memory, nothing reaches the Downloads folder until the end: say so.
      return `${progress}${job.streaming ? "" : " · saves when it's done"}${skipped}`;
    }
    case "done":
      return skipped ? skipped.slice(3).replace(/^./, (c) => c.toUpperCase()) : undefined;
    case "failed":
      return job.message;
    case "cancelled":
      return undefined;
  }
}
