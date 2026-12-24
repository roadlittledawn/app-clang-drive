"use client";

import { useDeferredValue, useId, useState } from "react";
import { initials, useUsers, type Principal } from "@/lib/hooks/drives";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface Person {
  id: string;
  name?: string | null;
  email: string;
}

/**
 * Add someone by name (from people who use Clang Drive) or by any email address, with a role. A
 * combobox: type to filter, arrows to choose, Enter to pick; Enter again adds. Used for drive
 * members and for sharing.
 */
export function AddPerson<R extends string>({
  exclude,
  onAdd,
  roles,
  roleName,
  roleHelp,
  defaultRole,
  action = "Add",
  pendingAction = "Adding…",
  inputRef,
}: {
  /** User ids and emails already there. */
  exclude: Set<string>;
  onAdd: (user: Principal, role: R) => Promise<unknown>;
  roles: R[];
  roleName: Record<R, string>;
  roleHelp: Record<R, string>;
  defaultRole: R;
  /** The button's label, and while it works. */
  action?: string;
  pendingAction?: string;
  inputRef?: React.Ref<HTMLInputElement>;
}) {
  const id = useId();
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<Person>();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [role, setRole] = useState<R>(defaultRole);
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const q = useDeferredValue(text.trim());
  const users = useUsers(q, open && q.length > 0);
  const options = (users.data ?? []).filter((u) => !exclude.has(u.id) && !exclude.has(u.email)).slice(0, 6);
  const showList = open && !picked && options.length > 0;

  const principal = (): Principal | undefined => {
    if (picked) return { userId: picked.id };
    const value = text.trim();
    return EMAIL.test(value) ? { email: value } : undefined;
  };

  function pick(p: Person) {
    setPicked(p);
    setText(p.name ?? p.email);
    setOpen(false);
  }

  async function submit() {
    const user = principal();
    if (!user) {
      setError("Pick someone from the list, or enter an email address.");
      return;
    }
    setPending(true);
    setError(undefined);
    try {
      await onAdd(user, role);
      setText("");
      setPicked(undefined);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't add them.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
      className="flex flex-col gap-2"
    >
      <label htmlFor={`${id}-who`} className="text-sm font-medium">
        Name or email
      </label>
      <div className="relative">
        <input
          ref={inputRef}
          id={`${id}-who`}
          role="combobox"
          aria-expanded={showList}
          aria-controls={`${id}-options`}
          aria-autocomplete="list"
          aria-activedescendant={showList ? `${id}-opt-${active}` : undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : `${id}-hint`}
          autoComplete="off"
          value={text}
          disabled={pending}
          onChange={(e) => {
            setText(e.target.value);
            setPicked(undefined);
            setOpen(true);
            setActive(0);
            setError(undefined);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            if (!showList) return;
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => (a + (e.key === "ArrowDown" ? 1 : options.length - 1)) % options.length);
            } else if (e.key === "Enter") {
              e.preventDefault();
              pick(options[active]!);
            } else if (e.key === "Escape") {
              // Close the list, not the panel.
              e.preventDefault();
              e.stopPropagation();
              setOpen(false);
            }
          }}
          className="h-10 w-full rounded-sm border border-rule-strong bg-paper px-2 text-ink aria-invalid:border-signal"
        />
        {showList && (
          <ul
            id={`${id}-options`}
            role="listbox"
            aria-label="People"
            className="absolute inset-x-0 top-full z-10 mt-1 overflow-hidden rounded-sm border border-rule bg-paper-raised shadow-[0_12px_28px_-16px_oklch(20%_0.02_70/0.4)]"
          >
            {options.map((o, i) => (
              <li
                key={o.id}
                id={`${id}-opt-${i}`}
                role="option"
                aria-selected={i === active}
                // mousedown, so the pick lands before the input's blur closes the list.
                onMouseDown={(e) => {
                  e.preventDefault();
                  pick(o);
                }}
                onMouseEnter={() => setActive(i)}
                className="flex cursor-pointer items-center gap-2 px-3 py-2 aria-selected:bg-accent-soft"
              >
                <span className="grid size-6 place-items-center rounded-full bg-paper-sunken text-[0.65rem] font-semibold text-ink-muted">
                  {initials(o.name, o.email)}
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm">{o.name ?? o.email}</span>
                  {o.name && <span className="block truncate text-xs text-ink-muted">{o.email}</span>}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="flex items-center gap-2">
        <label htmlFor={`${id}-role`} className="sr-only">
          Role
        </label>
        <select
          id={`${id}-role`}
          value={role}
          onChange={(e) => setRole(e.target.value as R)}
          className="h-10 rounded-sm border border-rule-strong bg-paper px-2 text-sm text-ink"
        >
          {roles.map((r) => (
            <option key={r} value={r}>
              {roleName[r]}
            </option>
          ))}
        </select>
        <button
          type="submit"
          disabled={pending}
          className="h-10 rounded-md bg-accent px-4 text-sm font-semibold text-on-accent hover:bg-accent-strong disabled:opacity-60"
        >
          {pending ? pendingAction : action}
        </button>
      </div>
      {error ? (
        <p id={`${id}-error`} role="alert" className="text-sm text-signal">
          {error}
        </p>
      ) : (
        <p id={`${id}-hint`} className="text-xs leading-snug text-ink-muted">
          {roleHelp[role]} Someone who hasn&apos;t signed in yet gets an invite that starts working at their first sign-in.
        </p>
      )}
    </form>
  );
}
