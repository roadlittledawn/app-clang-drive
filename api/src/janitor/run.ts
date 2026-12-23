import { purgeDrive, purgeItem, deleteBatch, PURGE_BATCH, TRASH_DAYS, type PurgeDeps } from "../trash/purge.js";

const DAY = 24 * 60 * 60 * 1000;
/** Uploads still unfinished after this long are abandoned: their presigned URLs expired long ago. */
export const STALE_UPLOAD_HOURS = 24;
/** Most files queued for processing per run. */
export const REQUEUE_PER_RUN = 2000;
/** Stop starting new work when less than this is left before the Lambda's timeout. */
const SAFETY_MS = 60_000;

export interface JanitorOptions {
  now?: Date;
  /** Recompute every drive's bytesUsed. Defaults to Sundays (UTC). */
  reconcile?: boolean;
  /** Count what would be done without changing anything. */
  dryRun?: boolean;
  /** Milliseconds left before the run must stop (the Lambda's remaining time). */
  timeLeft?: () => number;
}

export interface JanitorReport {
  dryRun: boolean;
  /** Trash entries older than 30 days, and the items deleted with them (R26). */
  trashEntries: number;
  trashItems: number;
  /** Shared drives deleted more than 30 days ago, and the items in them (R9). */
  drives: number;
  driveItems: number;
  /** Uploads abandoned for more than 24 hours. */
  staleUploads: number;
  /** Files queued for processing that weren't (never processed, a lost message, or a stuck run). */
  requeued: number;
  /** Drives whose bytesUsed was wrong, and by how much in total (null when not reconciling). */
  reconciledDrives: number | null;
  bytesDrift: number | null;
  /** Work that failed; the next run retries it. */
  errors: { what: string; message: string }[];
  /** True when the run stopped early to stay inside its time limit. */
  stoppedEarly: boolean;
}

/**
 * The daily clean-up (R26, R9): purges old trash and deleted drives, removes abandoned uploads, and
 * on Sundays recomputes each drive's bytesUsed. Each piece is safe to stop at any point and rerun:
 * a failure is recorded and the run goes on with the rest.
 */
export async function runJanitor(deps: PurgeDeps, opts: JanitorOptions = {}): Promise<JanitorReport> {
  const now = opts.now ?? new Date();
  const dryRun = opts.dryRun ?? false;
  const reconcile = opts.reconcile ?? now.getUTCDay() === 0;
  const timeLeft = opts.timeLeft ?? (() => Number.POSITIVE_INFINITY);
  const expired = new Date(now.getTime() - TRASH_DAYS * DAY);
  const report: JanitorReport = {
    dryRun,
    trashEntries: 0,
    trashItems: 0,
    drives: 0,
    driveItems: 0,
    staleUploads: 0,
    requeued: 0,
    reconciledDrives: null,
    bytesDrift: null,
    errors: [],
    stoppedEarly: false,
  };
  const outOfTime = () => {
    if (timeLeft() > SAFETY_MS) return false;
    report.stoppedEarly = true;
    return true;
  };
  /** Runs one piece of work; a failure is recorded (the next run retries it) and false returned. */
  const attempt = async (what: string, work: () => Promise<void>): Promise<boolean> => {
    try {
      await work();
      return true;
    } catch (err) {
      report.errors.push({ what, message: err instanceof Error ? err.message : String(err) });
      return false;
    }
  };

  // 1. Trash older than 30 days, oldest first. Paging moves past each entry, so one that fails (or,
  // in a dry run, isn't deleted) isn't picked up again in this run.
  let last;
  for (;;) {
    if (outOfTime()) return report;
    const page = await deps.items.trashEntriesBefore(expired, PURGE_BATCH, last);
    if (!page.length) break;
    for (const entry of page) {
      if (outOfTime()) return report;
      await attempt(`trash ${entry._id.toHexString()}`, async () => {
        report.trashItems += dryRun ? await deps.items.subtreeSize(entry._id) : await purgeItem(deps, entry._id);
        report.trashEntries++;
      });
    }
    last = page.at(-1);
  }

  // 2. Shared drives deleted more than 30 days ago.
  for (const drive of await deps.drives.deletedBefore(expired)) {
    if (outOfTime()) return report;
    await attempt(`drive ${drive._id.toHexString()}`, async () => {
      report.driveItems += dryRun ? await deps.items.countInDrive(drive._id) : await purgeDrive(deps, drive._id);
      report.drives++;
    });
  }

  // 3. Uploads abandoned for more than a day (nothing was counted in bytesUsed for them).
  const staleBefore = new Date(now.getTime() - STALE_UPLOAD_HOURS * 60 * 60 * 1000);
  if (dryRun) {
    report.staleUploads = (await deps.items.staleUploads(staleBefore, 100_000)).length;
  } else {
    for (;;) {
      if (outOfTime()) return report;
      const batch = await deps.items.staleUploads(staleBefore, PURGE_BATCH);
      if (!batch.length) break;
      const ok = await attempt("stale uploads", async () => {
        await deleteBatch(deps, batch);
        report.staleUploads += batch.length;
      });
      if (!ok) break;
    }
  }

  // 4. Files that should be processed but aren't in the queue: uploaded before processing existed,
  // a lost enqueue, or a run that died. Up to 2000 a day, so a backfill drains over a few days.
  if (deps.queue && !outOfTime()) {
    await attempt("requeue", async () => {
      const ids = (await deps.items.filesToQueue(now, REQUEUE_PER_RUN)).map((i) => i._id);
      if (!dryRun && ids.length) {
        await deps.items.markPending(ids);
        await deps.queue!.enqueue(ids.map((id) => id.toHexString()));
      }
      report.requeued = ids.length;
    });
  }

  // 5. Weekly: set each drive's bytesUsed to what its files add up to, fixing any drift.
  if (reconcile && !outOfTime()) {
    await attempt("reconcile", async () => {
      const actual = await deps.items.bytesByDrive();
      let drives = 0;
      let drift = 0;
      for (const d of await deps.drives.allBytesUsed()) {
        const bytes = actual.get(d._id.toHexString()) ?? 0;
        if (bytes === d.bytesUsed) continue;
        drives++;
        drift += Math.abs(bytes - d.bytesUsed);
        if (!dryRun) await deps.drives.setBytes(d._id, bytes);
      }
      report.reconciledDrives = drives;
      report.bytesDrift = drift;
    });
  }
  return report;
}
