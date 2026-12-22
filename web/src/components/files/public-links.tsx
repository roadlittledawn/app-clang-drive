"use client";

import { Check, Copy, Link2 } from "lucide-react";
import { useId, useState } from "react";
import { linkUrl, useCreateLink, useRevokeLink, type LinkEntry } from "@/lib/hooks/links";

const DAY = 86_400_000;
export const EXPIRY_CHOICES = [
  { days: 1, label: "1 day" },
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
  { days: 90, label: "3 months" },
  { days: 365, label: "1 year" },
];

const messageOf = (err: unknown) => (err instanceof Error ? err.message : "Something went wrong.");
const dateText = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

/**
 * View-only public links (R32, R33): make one with an expiry, copy it (once: only its hash is
 * kept), and turn links off. For people who can share.
 */
export function PublicLinks({ itemId, links, isFolder, now = () => Date.now() }: { itemId: string; links: LinkEntry[]; isFolder: boolean; now?: () => number }) {
  const id = useId();
  const create = useCreateLink(itemId);
  const revoke = useRevokeLink(itemId);
  const [days, setDays] = useState(7);
  const [made, setMade] = useState<{ id: string; url: string }>();
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string>();

  async function make() {
    setError(undefined);
    setCopied(false);
    try {
      const r = await create.mutateAsync(new Date(now() + days * DAY));
      setMade({ id: r.link.id, url: linkUrl(r.token) });
    } catch (err) {
      setError(messageOf(err));
    }
  }

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setError("Couldn't copy. Select the link and copy it yourself.");
    }
  }

  async function turnOff(linkId: string) {
    setError(undefined);
    try {
      await revoke.mutateAsync(linkId);
      if (made?.id === linkId) setMade(undefined);
    } catch (err) {
      setError(messageOf(err));
    }
  }

  return (
    <div className="mt-2 border-t border-rule pt-4">
      <h4 className="mb-1 flex items-center gap-1.5 text-sm font-medium">
        <Link2 size={15} aria-hidden /> Public link
      </h4>
      <p className="mb-3 text-xs leading-snug text-ink-muted">
        Anyone with the link can view and download {isFolder ? "this folder and everything in it" : "this file"}, without signing in, until it expires.
      </p>

      {made && (
        <div className="mb-3 rounded-sm bg-accent-soft p-3">
          <label htmlFor={`${id}-url`} className="text-xs font-medium">
            New link: copy it now. It can&apos;t be shown again.
          </label>
          <div className="mt-1.5 flex gap-2">
            <input
              id={`${id}-url`}
              readOnly
              value={made.url}
              onFocus={(e) => e.currentTarget.select()}
              className="h-9 min-w-0 flex-1 rounded-sm border border-rule-strong bg-paper px-2 font-mono text-xs text-ink"
            />
            <button
              type="button"
              onClick={() => void copy(made.url)}
              className="inline-flex h-9 items-center gap-1.5 rounded-md bg-accent px-3 text-sm font-semibold text-on-accent hover:bg-accent-strong"
            >
              {copied ? <Check size={15} aria-hidden /> : <Copy size={15} aria-hidden />} {copied ? "Copied" : "Copy"}
            </button>
          </div>
        </div>
      )}

      {links.length > 0 && (
        <ul aria-label="Public links" className="mb-3">
          {links.map((l) => (
            <li key={l.id} className="flex items-center gap-3 border-b border-rule py-2 text-sm last:border-b-0">
              <span className="min-w-0 flex-1">
                <span className="block">Until {dateText(l.expiresAt)}</span>
                <span className="block truncate text-xs text-ink-muted">
                  Made by {l.createdBy.name ?? l.createdBy.email} on {dateText(l.createdAt)}
                </span>
              </span>
              <button
                type="button"
                onClick={() => void turnOff(l.id)}
                disabled={revoke.isPending}
                aria-label={`Turn off the link until ${dateText(l.expiresAt)}`}
                className="text-sm text-ink-muted underline underline-offset-4 hover:text-signal"
              >
                Turn off
              </button>
            </li>
          ))}
        </ul>
      )}

      <div className="flex items-center gap-2">
        <label htmlFor={`${id}-expiry`} className="text-sm text-ink-muted">
          Expires after
        </label>
        <select
          id={`${id}-expiry`}
          value={days}
          onChange={(e) => setDays(Number(e.target.value))}
          className="h-9 rounded-sm border border-rule-strong bg-paper px-1.5 text-sm text-ink"
        >
          {EXPIRY_CHOICES.map((c) => (
            <option key={c.days} value={c.days}>
              {c.label}
            </option>
          ))}
        </select>
        <button
          type="button"
          onClick={() => void make()}
          disabled={create.isPending}
          className="inline-flex h-9 items-center rounded-md border border-rule-strong px-3 text-sm font-medium hover:bg-paper-sunken disabled:opacity-60"
        >
          {create.isPending ? "Making…" : "Make link"}
        </button>
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-signal">
          {error}
        </p>
      )}
    </div>
  );
}
