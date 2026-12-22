"use client";

import { useQuery } from "@tanstack/react-query";
import type { DrivesQuery as DrivesResult } from "@/gql/graphql";
import { gql } from "@/lib/api/graphql";
import { DrivesQuery, MeQuery } from "@/lib/api/queries";

export type DriveSummary = DrivesResult["drives"][number];

export const drivesKey = ["drives"] as const;

/** The user's drives: personal first, then shared by name (the API's order). */
export function useDrives() {
  return useQuery({ queryKey: drivesKey, queryFn: () => gql(DrivesQuery).then((d) => d.drives) });
}

export function useMe() {
  return useQuery({ queryKey: ["me"], queryFn: () => gql(MeQuery).then((d) => d.me), staleTime: 5 * 60_000 });
}

/** "Clinton Langosch" → "CL"; falls back to the email's first letter. */
export function initials(name: string | null | undefined, email: string): string {
  const parts = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0]![0]! + parts[parts.length - 1]![0]!).toUpperCase();
  if (parts.length === 1) return parts[0]![0]!.toUpperCase();
  return (email[0] ?? "?").toUpperCase();
}
