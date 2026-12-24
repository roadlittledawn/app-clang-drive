/**
 * The access model (docs/architecture.md: "Access model", N1). Pure functions, no I/O: resolvers load the drive,
 * the item and the caller's shares, then ask `effectiveRole` and `can` before doing anything.
 */

export type Role = "owner" | "manager" | "editor" | "viewer" | "none";
export type DriveRole = "manager" | "editor" | "viewer";
export type ShareRole = "viewer" | "editor";

const RANK: Record<Role, number> = { none: 0, viewer: 1, editor: 2, manager: 3, owner: 3 };

export interface DriveAccess {
  kind: "personal" | "shared";
  ownerId?: string;
  members?: { userId: string; role: DriveRole }[];
}

/** The ids that place an item in the tree: its own and its ancestors' (root → parent). */
export interface ItemPlacement {
  _id: unknown;
  ancestors: { _id: unknown }[];
}

export interface ShareGrant {
  itemId: unknown;
  granteeUserId?: string;
  role: ShareRole;
}

/** The caller's role from the drive alone: owner of a personal drive, or their membership role. */
export function driveRole(userId: string, drive: DriveAccess): Role {
  if (drive.kind === "personal") return drive.ownerId === userId ? "owner" : "none";
  return drive.members?.find((m) => m.userId === userId)?.role ?? "none";
}

function higher(a: Role, b: Role): Role {
  return RANK[b] > RANK[a] ? b : a;
}

const idKey = (id: unknown) => String(id);

/**
 * The caller's effective role on an item: the higher of their drive role and the best share on the
 * item or any ancestor (a folder share covers everything under it, including later additions).
 * Without an item, the drive role. App admins get nothing extra here: no implicit content access.
 */
export function effectiveRole(input: {
  userId: string;
  drive: DriveAccess;
  item?: ItemPlacement;
  shares?: ShareGrant[];
}): Role {
  let role = driveRole(input.userId, input.drive);
  if (!input.item || !input.shares?.length) return role;
  const path = new Set([idKey(input.item._id), ...input.item.ancestors.map((a) => idKey(a._id))]);
  for (const share of input.shares) {
    if (share.granteeUserId === input.userId && path.has(idKey(share.itemId))) role = higher(role, share.role);
  }
  return role;
}

export const ACTIONS = [
  "list",
  "preview",
  "download",
  "zip",
  "createFolder",
  "upload",
  "rename",
  "move",
  "editMetadata",
  "trash",
  "restore",
  "share",
  "createLink",
  "revokeLink",
  "deleteForever",
  "emptyTrash",
  "manageMembers",
  "renameDrive",
  "deleteDrive",
] as const;
export type Action = (typeof ACTIONS)[number];

/** Minimum role per action (the table in docs/architecture.md). Drive administration needs a shared drive's manager. */
const MIN_ROLE: Record<Action, Role> = {
  list: "viewer",
  preview: "viewer",
  download: "viewer",
  zip: "viewer",
  createFolder: "editor",
  upload: "editor",
  rename: "editor",
  move: "editor",
  editMetadata: "editor",
  trash: "editor",
  restore: "editor",
  share: "manager",
  createLink: "manager",
  revokeLink: "manager",
  deleteForever: "manager",
  emptyTrash: "manager",
  manageMembers: "manager",
  renameDrive: "manager",
  deleteDrive: "manager",
};

/** Personal drives have no members and can't be renamed or deleted, so their owner can't do these. */
const SHARED_DRIVE_ONLY = new Set<Action>(["manageMembers", "renameDrive", "deleteDrive"]);

export function can(role: Role, action: Action): boolean {
  if (SHARED_DRIVE_ONLY.has(action)) return role === "manager";
  return RANK[role] >= RANK[MIN_ROLE[action]] && role !== "none";
}
