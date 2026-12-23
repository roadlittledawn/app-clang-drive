"use client";

import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import type { DriveRole } from "@/gql/graphql";
import { ApiError } from "@/lib/api/graphql";
import {
  initials,
  useDriveDetails,
  useDrives,
  useMe,
  useRenameDrive,
  useSetMember,
  type Principal,
} from "@/lib/hooks/drives";
import { AddPerson } from "@/components/people/add-person";
import { useDeleteDrive } from "@/lib/hooks/trash";
import { LAST_MANAGER_HINT, ROLE_HELP, ROLE_NAME, ROLES } from "./roles";

const messageOf = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong.");

/**
 * A shared drive's people, in a side panel beside the listing (a full-height sheet on phones):
 * members and roles, invites waiting for a first sign-in, adding people, renaming, leaving.
 * Managers change things; everyone else sees who's here. A drive always keeps one manager (R10).
 */
export function MembersPanel({ driveId, onClose }: { driveId: string; onClose: () => void }) {
  const router = useRouter();
  const { data: drive, isPending, isError, error } = useDriveDetails(driveId);
  const { data: me } = useMe();
  const { data: drives } = useDrives();
  const setMember = useSetMember(driveId);
  const heading = useRef<HTMLHeadingElement>(null);
  const [rowError, setRowError] = useState<{ key: string; message: string }>();
  const [confirmLeave, setConfirmLeave] = useState(false);

  useEffect(() => heading.current?.focus(), []);

  async function change(key: string, user: Principal, role: DriveRole | null) {
    setRowError(undefined);
    try {
      const result = await setMember.mutateAsync({ user, role });
      if (result.myRole === "NONE") {
        const personal = drives?.find((d) => d.kind === "PERSONAL");
        router.push(personal ? `/drive/${personal.id}` : "/");
      }
    } catch (err) {
      setRowError({ key, message: messageOf(err) });
    }
  }

  const shell = (children: ReactNode) => (
    <aside
      aria-labelledby="members-heading"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) onClose();
      }}
      className="fixed inset-0 z-30 flex flex-col overflow-y-auto bg-paper md:sticky md:top-0 md:z-auto md:h-[calc(100dvh-4rem)] md:w-[24rem] md:shrink-0 md:border-l md:border-rule md:bg-paper-raised"
    >
      <div className="flex items-start justify-between gap-3 px-6 pt-6">
        <div className="min-w-0">
          <p className="label-caps">Members</p>
          <h2 id="members-heading" ref={heading} tabIndex={-1} className="font-display text-2xl leading-tight break-words outline-none">
            {drive?.name ?? "Shared drive"}
          </h2>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close members"
          className="grid size-9 shrink-0 place-items-center rounded-sm text-ink-muted hover:bg-paper-sunken hover:text-ink"
        >
          <X size={18} aria-hidden />
        </button>
      </div>
      <div className="flex flex-col gap-8 px-6 pt-4 pb-10">{children}</div>
    </aside>
  );

  if (isPending) return shell(<p className="text-ink-muted">Loading…</p>);
  if (isError || !drive) {
    return shell(
      <p className="text-ink-muted">
        {error instanceof ApiError || !drive ? "This drive isn't available to you." : messageOf(error)}
      </p>,
    );
  }

  const isManager = drive.myRole === "MANAGER";
  const managers = drive.members.filter((m) => m.role === "MANAGER").length;
  const soleManager = isManager && managers === 1;
  const exclude = new Set([...drive.members.flatMap((m) => [m.person.id, m.person.email]), ...drive.pendingMembers.map((p) => p.email)]);
  const alert = (key: string) =>
    rowError?.key === key && (
      <p role="alert" className="mt-1.5 text-sm text-signal">
        {rowError.message}
      </p>
    );

  return shell(
    <>
      {isManager && <RenameDrive driveId={driveId} name={drive.name} />}

      <section aria-labelledby="members-list">
        <h3 id="members-list" className="label-caps mb-2">
          {drive.members.length} {drive.members.length === 1 ? "member" : "members"}
        </h3>
        {soleManager && <p className="mb-3 text-sm leading-snug text-ink-muted">{LAST_MANAGER_HINT}</p>}
        <ul className="flex flex-col">
          {drive.members.map((m) => {
            const self = m.person.id === me?.id;
            const key = `user:${m.person.id}`;
            const lockSelf = self && soleManager;
            return (
              <li key={m.person.id} className="border-b border-rule py-3 last:border-b-0">
                <div className="flex items-center gap-3">
                  <span className="grid size-8 shrink-0 place-items-center rounded-full bg-paper-sunken text-xs font-semibold text-ink-muted">
                    {initials(m.person.name, m.person.email)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">
                      {m.person.name ?? m.person.email}
                      {self && <span className="font-normal text-ink-muted"> (you)</span>}
                    </span>
                    {m.person.name && <span className="block truncate text-xs text-ink-muted">{m.person.email}</span>}
                  </span>
                  {isManager ? (
                    <>
                      <label htmlFor={`role-${m.person.id}`} className="sr-only">
                        Role for {m.person.name ?? m.person.email}
                      </label>
                      <select
                        id={`role-${m.person.id}`}
                        value={m.role}
                        disabled={lockSelf || setMember.isPending}
                        title={lockSelf ? LAST_MANAGER_HINT : undefined}
                        onChange={(e) => change(key, { userId: m.person.id }, e.target.value as DriveRole)}
                        className="h-8 rounded-sm border border-rule-strong bg-paper px-1.5 text-sm text-ink"
                      >
                        {ROLES.map((r) => (
                          <option key={r} value={r}>
                            {ROLE_NAME[r]}
                          </option>
                        ))}
                      </select>
                    </>
                  ) : (
                    <span className="text-sm text-ink-muted">{ROLE_NAME[m.role]}</span>
                  )}
                </div>
                {(isManager || self) && (
                  <div className="mt-1.5 flex justify-end pl-11">
                    {self ? (
                      confirmLeave ? (
                        <span className="flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-sm">
                          <span>Leave {drive.name}? You&apos;ll lose access to its files.</span>
                          <button type="button" onClick={() => change(key, { userId: m.person.id }, null)} className="font-semibold text-signal underline underline-offset-4">
                            Leave drive
                          </button>
                          <button type="button" onClick={() => setConfirmLeave(false)} className="text-ink-muted underline underline-offset-4">
                            Stay
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={lockSelf}
                          title={lockSelf ? LAST_MANAGER_HINT : undefined}
                          onClick={() => setConfirmLeave(true)}
                          className="text-sm text-ink-muted underline underline-offset-4 hover:text-signal disabled:no-underline disabled:opacity-60"
                        >
                          Leave drive
                        </button>
                      )
                    ) : (
                      <button
                        type="button"
                        onClick={() => change(key, { userId: m.person.id }, null)}
                        className="text-sm text-ink-muted underline underline-offset-4 hover:text-signal"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                )}
                {alert(key)}
              </li>
            );
          })}
        </ul>
      </section>

      {isManager && (
        <section aria-labelledby="add-people">
          <h3 id="add-people" className="label-caps mb-2">
            Add people
          </h3>
          <AddPerson
            exclude={exclude}
            onAdd={(user, role: DriveRole) => setMember.mutateAsync({ user, role })}
            roles={ROLES}
            roleName={ROLE_NAME}
            roleHelp={ROLE_HELP}
            defaultRole="EDITOR"
          />
        </section>
      )}

      {isManager && drive.pendingMembers.length > 0 && (
        <section aria-labelledby="invited">
          <h3 id="invited" className="label-caps mb-1">
            Invited
          </h3>
          <p className="mb-2 text-xs text-ink-muted">These people join when they first sign in to Clang Drive.</p>
          <ul>
            {drive.pendingMembers.map((p) => {
              const key = `email:${p.email}`;
              return (
                <li key={p.email} className="border-b border-rule py-2.5 last:border-b-0">
                  <div className="flex items-center gap-3">
                    <span className="min-w-0 flex-1 truncate text-sm">{p.email}</span>
                    <label htmlFor={`pending-${p.email}`} className="sr-only">
                      Role for {p.email}
                    </label>
                    <select
                      id={`pending-${p.email}`}
                      value={p.role}
                      onChange={(e) => change(key, { email: p.email }, e.target.value as DriveRole)}
                      className="h-8 rounded-sm border border-rule-strong bg-paper px-1.5 text-sm text-ink"
                    >
                      {ROLES.map((r) => (
                        <option key={r} value={r}>
                          {ROLE_NAME[r]}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => change(key, { email: p.email }, null)}
                      className="text-sm text-ink-muted underline underline-offset-4 hover:text-signal"
                    >
                      Cancel invite
                    </button>
                  </div>
                  {alert(key)}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {isManager && <DeleteDrive driveId={driveId} name={drive.name} />}
    </>,
  );
}

/** Deletes the drive for everyone (R9). It waits in its managers' Trash for 30 days. */
function DeleteDrive({ driveId, name }: { driveId: string; name: string }) {
  const router = useRouter();
  const remove = useDeleteDrive();
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <div>
        <button type="button" onClick={() => setConfirming(true)} className="text-sm text-ink-muted underline underline-offset-4 hover:text-signal">
          Delete drive
        </button>
      </div>
    );
  }
  return (
    <div role="group" aria-label={`Delete ${name}`} className="flex flex-col gap-2 rounded-md border border-signal/40 bg-signal-soft p-3 text-sm">
      <p>
        Delete <strong>{name}</strong> for everyone? Members lose access right away. It waits in the Trash for 30 days, where
        you or another manager can restore it.
      </p>
      <div className="flex gap-2">
        <button
          type="button"
          disabled={remove.isPending}
          onClick={() => remove.mutateAsync(driveId).then(() => router.push("/trash"), () => undefined)}
          className="inline-flex h-8 items-center rounded-md bg-signal px-3 font-semibold text-paper hover:opacity-90 disabled:opacity-60"
        >
          {remove.isPending ? "Deleting…" : "Delete drive"}
        </button>
        <button type="button" onClick={() => setConfirming(false)} className="h-8 px-2 text-ink-muted underline underline-offset-4">
          Cancel
        </button>
      </div>
      {remove.isError && (
        <p role="alert" className="text-signal">
          {remove.error.message}
        </p>
      )}
    </div>
  );
}

function RenameDrive({ driveId, name }: { driveId: string; name: string }) {
  const rename = useRenameDrive(driveId);
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(name);

  if (!editing) {
    return (
      <div>
        <button
          type="button"
          onClick={() => {
            setValue(name);
            setEditing(true);
          }}
          className="text-sm text-accent underline underline-offset-4"
        >
          Rename drive
        </button>
      </div>
    );
  }
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        if (value.trim() === name) return setEditing(false);
        await rename.mutateAsync(value).then(() => setEditing(false), () => undefined);
      }}
      className="flex flex-col gap-1.5"
    >
      <label htmlFor="rename-drive" className="text-sm font-medium">
        Drive name
      </label>
      <div className="flex gap-2">
        <input
          id="rename-drive"
          autoFocus
          value={value}
          maxLength={100}
          disabled={rename.isPending}
          onChange={(e) => {
            setValue(e.target.value);
            rename.reset();
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              setEditing(false);
            }
          }}
          aria-invalid={rename.isError || undefined}
          className="h-10 min-w-0 flex-1 rounded-sm border border-rule-strong bg-paper px-2 font-display text-lg text-ink aria-invalid:border-signal"
        />
        <button type="submit" disabled={rename.isPending} className="h-10 rounded-md bg-accent px-4 text-sm font-semibold text-on-accent hover:bg-accent-strong disabled:opacity-60">
          Save
        </button>
      </div>
      {rename.isError && (
        <p role="alert" className="text-sm text-signal">
          {rename.error.message}
        </p>
      )}
    </form>
  );
}
