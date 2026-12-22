"use client";

import { Clock, HardDrive, Inbox, Search } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { isActive } from "./nav";

const ITEMS = [
  { href: "/", label: "Home", icon: Clock },
  { href: "/search", label: "Search", icon: Search },
  { href: "/drives", label: "Drives", icon: HardDrive },
  { href: "/shared", label: "Shared", icon: Inbox },
];

/** Phone navigation (N8): the rail's destinations as a bottom bar with 44px+ targets. */
export function BottomNav() {
  const pathname = usePathname();
  const onDrive = pathname.startsWith("/drive/") || pathname === "/trash";
  return (
    <nav aria-label="Main" className="border-t border-rule bg-paper-raised pb-[env(safe-area-inset-bottom)]">
      <ul className="grid grid-cols-4">
        {ITEMS.map(({ href, label, icon: Icon }) => {
          const active = isActive(pathname, href) || (href === "/drives" && onDrive);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`flex min-h-14 flex-col items-center justify-center gap-0.5 text-xs ${
                  active ? "font-semibold text-accent-strong" : "text-ink-muted"
                }`}
              >
                <Icon size={20} aria-hidden />
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
