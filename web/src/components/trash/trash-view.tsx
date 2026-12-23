"use client";

import { HardDrive } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useToasts } from "@/components/toast/toast-provider";
import { ItemIcon } from "@/components/files/item-icon";
import { driveHref } from "@/components/shell/nav";
import { EmptyState } from "@/components/ui/empty-state";
import { LoadMore } from "@/components/ui/load-more";
import { PageHeader } from "@/components/ui/page-header";
import { formatBytes, formatModified } from "@/lib/format";
import { useDrives, useMe } from "@/lib/hooks/drives";
import {
  daysLeft,
  daysLeftLabel,
  useDeletedDrives,
  useDeleteForever,
  useRestoreDrive,
  useRestoreItems,
  useTrash,
  type TrashEntry,
} from "@/lib/hooks/trash";

const messageOf = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong.");
const driveLabel = (d: { kind: string; name: string }) => (d.kind === "PERSONAL" ? "My Files" : d.name);
/** Under this many days left, the label turns the signal color. */
const SOON = 3;

/** Errors stay on the page; successes go to toasts. */
type OnError = (message: string | undefined) => void;

const button = "inline-flex h-8 items-center rounded-md border border-rule-strong px-3 text-sm font-medium text-ink hover:bg-paper-sunken disabled:opacity-60";
const dangerButton = "inline-flex h-8 items-center rounded-md bg-signal px-3 text-sm font-semibold text-paper hover:opacity-90 disabled:opacity-60";

/**
 * The Trash (R24–R27, R9): one drive's trash at a time (?drive=, My Files by default), what each
 * person trashed with when it's deleted for good, restore for editors, delete forever for owners and
 * managers, and deleted shared drives the user manages.
 */
export function TrashView() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const drives = useDrives();
  const list = drives.data ?? [];
  const driveId = params.get("drive") ?? list[0]?.id;
  const [error, setError] = useState<string>();

  const pick = (id: string) => {
    setError(undefined);
    router.replace(`${pathname}?drive=${id}`, { scroll: false });
  };

  return (
    <div className="min-w-0">
      <title>Trash · Clang Drive</title>
      <PageHeader title="Trash" />
      <p className="-mt-2 max-w-xl px-gutter pb-5 text-ink-muted">
        Things you delete stay here for 30 days, so you can restore them. After that they&apos;re gone for good.
      </p>

      {list.length > 1 && (
        <nav aria-label="Drive" className="flex flex-wrap gap-1.5 px-gutter pb-5">
          {list.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => pick(d.id)}
              aria-current={d.id === driveId ? "page" : undefined}
              className="inline-flex h-8 items-center rounded-full border border-rule-strong px-3.5 text-sm text-ink hover:bg-paper-sunken aria-[current=page]:border-accent aria-[current=page]:bg-accent-soft aria-[current=page]:text-accent-strong"
            >
              {driveLabel(d)}
            </button>
          ))}
        </nav>
      )}

      {error && (
        <p role="alert" className="px-gutter pb-4 text-sm text-signal">
          {error}
        </p>
      )}

      <DeletedDrives onError={setError} />
      {drives.isError ? (
        <EmptyState title="Couldn't load your drives">
          <p>{drives.error.message}</p>
        </EmptyState>
      ) : driveId ? (
        <DriveTrash key={driveId} driveId={driveId} onError={setError} />
      ) : (
        <p className="px-gutter text-ink-muted">Loading…</p>
      )}
    </div>
  );
}

/** Deleted shared drives, as "Drive: <name>" entries with Restore (R9). Hidden when there are none. */
function DeletedDrives({ onError }: { onError: OnError }) {
  const { data } = useDeletedDrives();
  const toasts = useToasts();
  const restore = useRestoreDrive();
  if (!data?.length) return null;
  return (
    <section aria-labelledby="deleted-drives" className="px-gutter pb-8">
      <h2 id="deleted-drives" className="label-caps mb-1">
        Deleted drives
      </h2>
      <ul>
        {data.map((d) => (
          <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-rule py-3">
            <HardDrive size={20} aria-hidden className="shrink-0 text-ink-muted" />
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">Drive: {d.name}</span>
              <span className="block truncate text-xs text-ink-muted">
                Deleted {formatModified(d.deletedAt!)} · Everything in it goes with it
              </span>
            </span>
            <DaysLeft purgesAt={d.purgesAt!} />
            <button
              type="button"
              disabled={restore.isPending}
              aria-label={`Restore drive ${d.name}`}
              onClick={() => {
                onError(undefined);
                restore.mutateAsync(d.id).then(
                  () => toasts.show({ text: `Restored ${d.name}.`, action: { label: "Open it", href: driveHref(d.id) } }),
                  (err) => onError(messageOf(err)),
                );
              }}
              className={button}
            >
              Restore
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function DaysLeft({ purgesAt }: { purgesAt: string }) {
  const soon = daysLeft(purgesAt) <= SOON;
  return (
    <span className={`tabular shrink-0 text-sm ${soon ? "font-medium text-signal" : "text-ink-muted"}`} title={`Deleted for good on ${new Date(purgesAt).toLocaleDateString()}`}>
      {daysLeftLabel(purgesAt)}
    </span>
  );
}

function DriveTrash({ driveId, onError }: { driveId: string; onError: OnError }) {
  const toasts = useToasts();
  const query = useTrash(driveId);
  const restore = useRestoreItems(driveId);
  const purge = useDeleteForever(driveId);
  const { data: me } = useMe();
  const [confirming, setConfirming] = useState<string>();

  if (query.isPending) return <p className="px-gutter text-ink-muted">Loading…</p>;
  if (query.isError) {
    return (
      <EmptyState title="Couldn't load this trash">
        <p>
          {query.error.message}{" "}
          <button type="button" onClick={() => query.refetch()} className="text-accent underline underline-offset-2">
            Try again
          </button>
        </p>
      </EmptyState>
    );
  }

  const first = query.data.pages[0]!;
  const name = driveLabel(first.drive);
  const items = query.data.pages.flatMap((p) => p.items);
  const canRestore = ["OWNER", "MANAGER", "EDITOR"].includes(first.myRole);
  const canPurge = first.myRole === "OWNER" || first.myRole === "MANAGER";

  if (!items.length) {
    return (
      <EmptyState title={`Nothing in the trash for ${name}`}>
        <p>When you delete a file or folder, it waits here for 30 days in case you change your mind.</p>
      </EmptyState>
    );
  }

  const doRestore = (item: TrashEntry) => {
    onError(undefined);
    return restore.mutateAsync([item.id]).then(
      () => toasts.show({ text: `Restored “${item.name}”.`, action: { label: `Open ${name}`, href: driveHref(driveId) } }),
      (err) => onError(messageOf(err)),
    );
  };
  const doPurge = (item: TrashEntry) => {
    onError(undefined);
    return purge.mutateAsync([item.id]).then(
      () => {
        setConfirming(undefined);
        toasts.show({ text: `Deleted “${item.name}” for good.` });
      },
      (err) => onError(messageOf(err)),
    );
  };

  return (
    <div>
      {!canRestore && <p className="px-gutter pb-3 text-sm text-ink-muted">You can view this drive, so you can see its trash but not restore things. Ask an editor.</p>}
      <ul aria-label={`Trash of ${name}`} className="px-gutter">
        {items.map((item) => {
          const by = item.trashedBy ? (item.trashedBy.id === me?.id ? "you" : (item.trashedBy.name ?? item.trashedBy.email)) : undefined;
          const from = [name, ...item.path.map((p) => p.name)].join(" / ");
          return (
            <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-rule py-3">
              <ItemIcon kind={item.kind} category={item.category} size={20} />
              <span className="min-w-0 flex-1 basis-48">
                <span className={`block truncate ${item.kind === "FOLDER" ? "font-medium" : ""}`}>{item.name}</span>
                <span className="block truncate text-xs text-ink-muted">
                  From {from}
                  {item.trashedAt && ` · Deleted ${by ? `by ${by} ` : ""}${formatModified(item.trashedAt)}`}
                  {item.kind === "FILE" && ` · ${formatBytes(item.size)}`}
                </span>
              </span>
              {confirming === item.id ? (
                <span role="group" aria-label={`Delete ${item.name} for good`} className="flex flex-wrap items-center gap-2 text-sm">
                  <span>{item.kind === "FOLDER" ? "Delete it and everything in it for good?" : "Delete it for good?"} This can&apos;t be undone.</span>
                  <button type="button" disabled={purge.isPending} onClick={() => void doPurge(item)} className={dangerButton}>
                    {purge.isPending ? "Deleting…" : "Delete forever"}
                  </button>
                  <button type="button" onClick={() => setConfirming(undefined)} className="h-8 px-2 text-ink-muted underline underline-offset-4">
                    Cancel
                  </button>
                </span>
              ) : (
                <>
                  {item.purgesAt && <DaysLeft purgesAt={item.purgesAt} />}
                  {canRestore && (
                    <button type="button" disabled={restore.isPending} onClick={() => void doRestore(item)} aria-label={`Restore ${item.name}`} className={button}>
                      Restore
                    </button>
                  )}
                  {canPurge && (
                    <button
                      type="button"
                      onClick={() => setConfirming(item.id)}
                      aria-label={`Delete ${item.name} forever`}
                      className="h-8 px-1 text-sm text-ink-muted underline underline-offset-4 hover:text-signal"
                    >
                      Delete forever
                    </button>
                  )}
                </>
              )}
            </li>
          );
        })}
      </ul>
      {query.hasNextPage && <LoadMore onMore={() => query.fetchNextPage()} loading={query.isFetchingNextPage} />}
    </div>
  );
}
