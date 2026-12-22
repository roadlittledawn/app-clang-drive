"use client";

import { Clock, FolderClosed, Inbox, Trash2 } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { initials, useDrives, type DriveSummary } from "@/lib/hooks/drives";
import { driveHref, isActive, splitDrives } from "./nav";

function NavLink({ href, icon, children }: { href: string; icon?: ReactNode; children: ReactNode }) {
  const pathname = usePathname();
  const active = isActive(pathname, href);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`flex min-h-10 items-center gap-3 rounded-sm px-3 text-sm transition-colors duration-150 ${
        active ? "bg-accent-soft font-semibold text-accent-strong" : "text-ink hover:bg-paper-sunken"
      }`}
    >
      {icon && <span className="shrink-0 text-ink-muted [[aria-current]_&]:text-accent-strong">{icon}</span>}
      <span className="min-w-0 truncate">{children}</span>
    </Link>
  );
}

/** Up to three member initials, then "+n". */
function Members({ drive }: { drive: DriveSummary }) {
  const shown = drive.members.slice(0, 3);
  const extra = drive.members.length - shown.length;
  return (
    <span className="ml-auto flex shrink-0 -space-x-1.5" aria-label={`${drive.members.length} members`}>
      {shown.map((m) => (
        <span
          key={m.person.id}
          title={m.person.name ?? m.person.email}
          className="grid size-5 place-items-center rounded-full border border-paper-raised bg-paper-sunken text-[0.6rem] font-semibold text-ink-muted"
        >
          {initials(m.person.name, m.person.email)}
        </span>
      ))}
      {extra > 0 && <span className="pl-2.5 text-xs text-ink-muted tabular">+{extra}</span>}
    </span>
  );
}

function SharedDriveLink({ drive }: { drive: DriveSummary }) {
  const pathname = usePathname();
  const href = driveHref(drive.id);
  const active = isActive(pathname, href);
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`flex min-h-10 items-center gap-2 rounded-sm px-3 transition-colors duration-150 ${
        active ? "bg-accent-soft text-accent-strong" : "text-ink hover:bg-paper-sunken"
      }`}
    >
      <span className="min-w-0 truncate font-display text-[1.05rem] leading-tight">{drive.name}</span>
      <Members drive={drive} />
    </Link>
  );
}

/** Desktop navigation (R38): My Files, shared drives, Shared with me, Recent, Trash. */
export function Rail() {
  const { data, isPending, isError, refetch } = useDrives();
  const { personal, shared } = splitDrives(data);

  return (
    <nav aria-label="Main" className="flex h-full flex-col gap-6 px-3 py-5">
      <Link href="/" className="px-3 font-display text-2xl italic leading-none tracking-tight text-ink">
        Clang Drive
      </Link>

      <div className="flex flex-col gap-0.5">
        <NavLink href="/" icon={<Clock size={17} aria-hidden />}>
          Recent
        </NavLink>
        {personal ? (
          <NavLink href={driveHref(personal.id)} icon={<FolderClosed size={17} aria-hidden />}>
            My Files
          </NavLink>
        ) : (
          <span className="flex min-h-10 items-center gap-3 px-3 text-sm text-ink-muted">
            <FolderClosed size={17} aria-hidden /> My Files
          </span>
        )}
        <NavLink href="/shared" icon={<Inbox size={17} aria-hidden />}>
          Shared with me
        </NavLink>
      </div>

      <section aria-labelledby="rail-shared-drives" className="flex min-h-0 flex-col gap-1">
        <h2 id="rail-shared-drives" className="label-caps px-3">
          Shared drives
        </h2>
        {isPending && <p className="px-3 py-2 text-sm text-ink-muted">Loading…</p>}
        {isError && (
          <p className="px-3 py-2 text-sm text-ink-muted">
            Couldn&apos;t load drives.{" "}
            <button type="button" onClick={() => refetch()} className="text-accent underline underline-offset-2">
              Retry
            </button>
          </p>
        )}
        {data && shared.length === 0 && (
          <p className="px-3 py-2 text-sm leading-snug text-ink-muted">
            None yet. A shared drive is a space a group owns together, like one for the whole family.
          </p>
        )}
        <ul className="flex flex-col gap-0.5 overflow-y-auto">
          {shared.map((d) => (
            <li key={d.id}>
              <SharedDriveLink drive={d} />
            </li>
          ))}
        </ul>
      </section>

      <div className="mt-auto flex flex-col gap-0.5">
        <NavLink href="/trash" icon={<Trash2 size={17} aria-hidden />}>
          Trash
        </NavLink>
      </div>
    </nav>
  );
}
