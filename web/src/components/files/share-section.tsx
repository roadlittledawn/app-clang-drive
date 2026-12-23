"use client";

import Link from "next/link";
import { useState, type Ref } from "react";
import { AddPerson } from "@/components/people/add-person";
import { driveHref } from "@/components/shell/nav";
import type { ShareRole } from "@/gql/graphql";
import { initials, useMe, type Principal } from "@/lib/hooks/drives";
import type { ItemDetails } from "@/lib/hooks/items";
import { useShare } from "@/lib/hooks/shares";
import { PublicLinks } from "./public-links";

export const SHARE_ROLES: ShareRole[] = ["VIEWER", "EDITOR"];
export const SHARE_ROLE_NAME: Record<ShareRole, string> = { VIEWER: "Viewer", EDITOR: "Editor" };
export const SHARE_ROLE_HELP: Record<ShareRole, string> = {
  VIEWER: "Can browse, preview and download.",
  EDITOR: "Can also add, rename, move and describe things.",
};

export const canShareRole = (role: string) => role === "OWNER" || role === "MANAGER";
const messageOf = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong.");

/**
 * Who can see an item (R23), and for its owner or a drive manager, sharing it (R28, R29): people
 * with their roles, invites waiting for a first sign-in, and the people picker. Shares on a folder
 * above show where they come from (R30) and are changed there.
 */
export function ShareSection({ item, inputRef }: { item: ItemDetails; inputRef?: Ref<HTMLInputElement> }) {
  const { data: me } = useMe();
  const share = useShare(item.id);
  const [rowError, setRowError] = useState<{ key: string; message: string }>();
  const canShare = canShareRole(item.myRole);
  const folderWord = item.kind === "FOLDER" ? "this folder and everything in it" : "this";

  async function change(key: string, user: Principal, role: ShareRole | null) {
    setRowError(undefined);
    try {
      await share.mutateAsync({ user, role });
    } catch (err) {
      setRowError({ key, message: messageOf(err) });
    }
  }

  const memberCount = item.drive.members.length;
  const driveLine =
    item.drive.myRole === "NONE"
      ? null
      : item.drive.kind === "PERSONAL"
        ? item.myRole === "OWNER"
          ? "You, in My Files."
          : null
        : `Everyone in ${item.drive.name} (${memberCount} ${memberCount === 1 ? "person" : "people"}).`;
  const exclude = new Set([
    ...(me ? [me.id, me.email] : []),
    ...item.shares.filter((s) => !s.via).flatMap((s) => (s.person ? [s.person.id, s.person.email] : s.email ? [s.email] : [])),
  ]);

  return (
    <section aria-labelledby="share-heading" className="flex flex-col gap-3">
      <h3 id="share-heading" className="label-caps text-ink">
        Who can see it
      </h3>
      {driveLine && <p className="text-sm">{driveLine}</p>}
      {item.shares.length > 0 && (
        <ul aria-label="Shared with" className="flex flex-col">
          {item.shares.map((s) => {
            const key = s.id;
            const label = s.person ? (s.person.name ?? s.person.email) : (s.email ?? "");
            const principal: Principal = s.person ? { userId: s.person.id } : { email: s.email! };
            const editable = canShare && !s.via;
            return (
              <li key={s.id} className="border-b border-rule py-2.5 last:border-b-0">
                <div className="flex items-center gap-3">
                  <span className="grid size-8 shrink-0 place-items-center rounded-full bg-paper-sunken text-xs font-semibold text-ink-muted">
                    {s.person ? initials(s.person.name, s.person.email) : "@"}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium">
                      {label}
                      {s.person?.id === me?.id && <span className="font-normal text-ink-muted"> (you)</span>}
                    </span>
                    <span className="block truncate text-xs text-ink-muted">
                      {s.pending
                        ? "Invited: starts at their first sign-in"
                        : s.via
                          ? (
                            <>
                              Through{" "}
                              <Link href={`${driveHref(item.driveId)}/folder/${s.via.id}`} className="underline underline-offset-2 hover:text-ink">
                                {s.via.name}
                              </Link>
                            </>
                          )
                          : `Shared by ${s.sharedBy.name ?? "someone"}`}
                    </span>
                  </span>
                  {editable ? (
                    <>
                      <label htmlFor={`share-role-${s.id}`} className="sr-only">
                        Role for {label}
                      </label>
                      <select
                        id={`share-role-${s.id}`}
                        value={s.role}
                        disabled={share.isPending}
                        onChange={(e) => change(key, principal, e.target.value as ShareRole)}
                        className="h-8 rounded-sm border border-rule-strong bg-paper px-1.5 text-sm text-ink"
                      >
                        {SHARE_ROLES.map((r) => (
                          <option key={r} value={r}>
                            {SHARE_ROLE_NAME[r]}
                          </option>
                        ))}
                      </select>
                    </>
                  ) : (
                    <span className="text-sm text-ink-muted">{SHARE_ROLE_NAME[s.role]}</span>
                  )}
                </div>
                {editable && (
                  <div className="mt-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => change(key, principal, null)}
                      disabled={share.isPending}
                      aria-label={`${s.pending ? "Cancel invite for" : "Stop sharing with"} ${label}`}
                      className="text-sm text-ink-muted underline underline-offset-4 hover:text-signal"
                    >
                      {s.pending ? "Cancel invite" : "Stop sharing"}
                    </button>
                  </div>
                )}
                {rowError?.key === key && (
                  <p role="alert" className="mt-1 text-sm text-signal">
                    {rowError.message}
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!driveLine && item.shares.length === 0 && <p className="text-sm text-ink-muted">Only people it&apos;s shared with.</p>}
      {canShare && (
        <div className="mt-1">
          <h4 className="mb-2 text-sm font-medium">Share {folderWord}</h4>
          <AddPerson
            exclude={exclude}
            onAdd={(user, role: ShareRole) => share.mutateAsync({ user, role })}
            roles={SHARE_ROLES}
            roleName={SHARE_ROLE_NAME}
            roleHelp={SHARE_ROLE_HELP}
            defaultRole="VIEWER"
            action="Share"
            pendingAction="Sharing…"
            inputRef={inputRef}
          />
        </div>
      )}
      {canShare && <PublicLinks itemId={item.id} links={item.links} isFolder={item.kind === "FOLDER"} />}
    </section>
  );
}
