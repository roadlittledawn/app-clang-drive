import type { DriveRole } from "@/gql/graphql";

export const ROLES: DriveRole[] = ["MANAGER", "EDITOR", "VIEWER"];

export const ROLE_NAME: Record<DriveRole, string> = { MANAGER: "Manager", EDITOR: "Editor", VIEWER: "Viewer" };

export const ROLE_HELP: Record<DriveRole, string> = {
  MANAGER: "Can add and remove people, rename the drive, and do everything an editor can.",
  EDITOR: "Can add, rename, move and delete files and folders.",
  VIEWER: "Can browse, preview and download.",
};

export const LAST_MANAGER_HINT =
  "You're the only manager. Make someone else a manager before you leave or change your own role.";
