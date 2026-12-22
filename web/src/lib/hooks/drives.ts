"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { DriveDetailsFragment, DriveRole, DrivesQuery as DrivesResult } from "@/gql/graphql";
import { gql } from "@/lib/api/graphql";
import {
  CreateSharedDriveMutation,
  DriveDetailsQuery,
  DrivesQuery,
  MeQuery,
  RenameDriveMutation,
  SetMemberMutation,
  UsersQuery,
} from "@/lib/api/queries";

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

export type DriveDetails = DriveDetailsFragment;

export const driveKey = (id: string) => ["drive", id] as const;

/** One drive with members, roles and (for managers) pending invites. */
export function useDriveDetails(id: string) {
  return useQuery({
    queryKey: driveKey(id),
    queryFn: () => gql(DriveDetailsQuery, { id }).then((d) => d.drive),
  });
}

/** After any change to a drive: store its new details and refresh the rail and listings. */
function useDriveChanged() {
  const client = useQueryClient();
  return (drive: DriveDetails) => {
    client.setQueryData(driveKey(drive.id), drive.myRole === "NONE" ? null : drive);
    void client.invalidateQueries({ queryKey: drivesKey });
    void client.invalidateQueries({ queryKey: ["folder", drive.id] });
  };
}

export function useCreateSharedDrive() {
  const changed = useDriveChanged();
  return useMutation({
    mutationFn: (name: string) => gql(CreateSharedDriveMutation, { name }).then((d) => d.createSharedDrive),
    onSuccess: changed,
  });
}

export function useRenameDrive(id: string) {
  const changed = useDriveChanged();
  return useMutation({
    mutationFn: (name: string) => gql(RenameDriveMutation, { id, name }).then((d) => d.renameDrive),
    onSuccess: changed,
  });
}

export type Principal = { userId: string } | { email: string };

/** Adds, changes (role) or removes (role null) a member or pending invite. */
export function useSetMember(driveId: string) {
  const changed = useDriveChanged();
  return useMutation({
    mutationFn: (v: { user: Principal; role: DriveRole | null }) =>
      gql(SetMemberMutation, { driveId, user: v.user, role: v.role }).then((d) => d.setMember),
    onSuccess: changed,
  });
}

/** People who use Clang Drive, for the member picker. */
export function useUsers(q: string, enabled: boolean) {
  return useQuery({
    queryKey: ["users", q],
    queryFn: () => gql(UsersQuery, { q: q || null }).then((d) => d.users),
    enabled,
    staleTime: 60_000,
  });
}
