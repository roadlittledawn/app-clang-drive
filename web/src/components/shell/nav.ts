import type { DriveSummary } from "@/lib/hooks/drives";

export const driveHref = (id: string) => `/drive/${id}`;

/** True when `pathname` is `href` or a page under it (a drive's folders count as the drive). */
export function isActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function splitDrives(drives: DriveSummary[] | undefined) {
  return {
    personal: drives?.find((d) => d.kind === "PERSONAL"),
    shared: drives?.filter((d) => d.kind === "SHARED") ?? [],
  };
}
