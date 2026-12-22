"use client";

import { logout, redirectToLogin } from "@/lib/auth/client";
import { initials, useMe } from "@/lib/hooks/drives";

/** The signed-in person, with sign-out. Uses the native popover, so Esc and outside clicks close it. */
export function AccountMenu() {
  const { data: me } = useMe();
  if (!me) return <span className="size-9 shrink-0 rounded-full bg-paper-sunken" aria-hidden />;

  async function signOut() {
    await logout();
    redirectToLogin(window.location.origin);
  }

  return (
    <>
      <button
        type="button"
        popoverTarget="account-menu"
        aria-label={`Account: ${me.name ?? me.email}`}
        className="grid size-9 shrink-0 place-items-center rounded-full bg-accent text-sm font-semibold text-on-accent"
      >
        {initials(me.name, me.email)}
      </button>
      <div
        id="account-menu"
        popover="auto"
        className="fixed inset-auto top-14 right-4 m-0 w-64 rounded-md border border-rule bg-paper-raised p-4 text-ink shadow-[0_12px_32px_-16px_oklch(20%_0.02_70/0.35)]"
      >
        <p className="font-display text-lg leading-tight">{me.name ?? me.email}</p>
        <p className="truncate text-sm text-ink-muted">{me.email}</p>
        {me.isAdmin && <p className="label-caps mt-2">Admin</p>}
        <hr className="my-3 border-rule" />
        <button type="button" onClick={signOut} className="text-sm text-accent underline underline-offset-4">
          Sign out
        </button>
        <p className="mt-1 text-xs text-ink-muted">Signs you out of every clintonlangosch.com app.</p>
      </div>
    </>
  );
}
