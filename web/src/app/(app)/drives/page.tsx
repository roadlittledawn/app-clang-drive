"use client";

import { FolderClosed, Plus, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { NewDriveForm } from "@/components/drives/new-drive-form";
import { driveHref, splitDrives } from "@/components/shell/nav";
import { EmptyState } from "@/components/ui/empty-state";
import { StorageSummary } from "@/components/shell/storage-summary";
import { PageHeader } from "@/components/ui/page-header";
import { useDrives } from "@/lib/hooks/drives";

/** Every drive in one list: the phone's stand-in for the rail. */
export default function DrivesPage() {
  const { data, isPending, isError } = useDrives();
  const { personal, shared } = splitDrives(data);
  const [creating, setCreating] = useState(false);
  const row = "flex min-h-12 items-center gap-3 border-b border-rule px-gutter hover:bg-paper-sunken";

  return (
    <>
      <PageHeader
        title="Drives"
        actions={
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="inline-flex h-10 items-center gap-2 rounded-md bg-accent px-4 text-sm font-semibold text-on-accent hover:bg-accent-strong"
          >
            <Plus size={17} aria-hidden /> New shared drive
          </button>
        }
      />
      {creating && (
        <div className="mx-gutter mb-5 max-w-md">
          <NewDriveForm onDone={() => setCreating(false)} inputId="drives-new-drive" />
        </div>
      )}
      {isPending && <p className="px-gutter text-ink-muted">Loading…</p>}
      {isError && <p className="px-gutter text-ink-muted">Couldn&apos;t load your drives. Pull to refresh or try again.</p>}
      {data && (
        <ul className="border-t border-rule">
          {personal && (
            <li>
              <Link href={driveHref(personal.id)} className={row}>
                <FolderClosed size={18} aria-hidden className="text-ink-muted" /> My Files
              </Link>
            </li>
          )}
          {shared.map((d) => (
            <li key={d.id}>
              <Link href={driveHref(d.id)} className={row}>
                <span className="font-display text-lg">{d.name}</span>
                <span className="ml-auto text-sm text-ink-muted tabular">
                  {d.members.length} {d.members.length === 1 ? "member" : "members"}
                </span>
              </Link>
            </li>
          ))}
          <li>
            <Link href="/trash" className={row}>
              <Trash2 size={18} aria-hidden className="text-ink-muted" /> Trash
            </Link>
          </li>
        </ul>
      )}
      <StorageSummary className="mx-gutter mt-8 max-w-xs" />
      {data && shared.length === 0 && !creating && (
        <div className="mt-6">
          <EmptyState title="No shared drives yet">
            <p>A shared drive is a space a group owns together, like one for the whole family.</p>
          </EmptyState>
        </div>
      )}
    </>
  );
}
