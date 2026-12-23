import type { MercuriusContext } from "mercurius";
import type { ObjectId } from "mongodb";
import { can, driveRole, type DriveRole, type Role } from "../access/roles.js";
import { gqlError } from "../graphql/errors.js";
import { cleanEmail, cleanName } from "../graphql/validate.js";
import { purgesAt } from "../trash/purge.js";
import { repos } from "../graphql/context.js";
import type { DriveDoc, DrivesRepository, MemberChange } from "./repository.js";

export const driveSchema = /* GraphQL */ `
  extend type Query {
    "Your personal drive first, then the shared drives you're a member of, by name."
    drives: [Drive!]!
    "A drive you're a member of (or own). Null when it doesn't exist or you have no access."
    drive(id: ID!): Drive
    "Shared drives you manage that were deleted and can still be restored (R9), most recent first."
    deletedDrives: [Drive!]!
  }

  extend type Mutation {
    "Creates a shared drive; you become its first manager."
    createSharedDrive(name: String!): Drive!
    "Renames a shared drive (managers)."
    renameDrive(id: ID!, name: String!): Drive!
    """
    Adds, changes or removes (role: null) a member of a shared drive. An email for someone who hasn't
    signed in yet creates a pending invite that becomes a membership on their first sign-in.
    Managers can change anyone; any member can remove themselves; an app admin can make an existing
    member a manager. A drive always keeps at least one manager (code CONFLICT, reason LAST_MANAGER).
    """
    setMember(driveId: ID!, user: PrincipalInput!, role: DriveRole): Drive!
    """
    Deletes a shared drive (managers, R9). It leaves everyone's drive list and waits in its managers'
    trash for 30 days, then is deleted for good with everything in it. Not available to API keys.
    """
    deleteDrive(id: ID!): Boolean!
    "Brings back a deleted shared drive (its managers)."
    restoreDrive(id: ID!): Drive!
  }

  enum DriveKind {
    PERSONAL
    SHARED
  }

  enum Role {
    OWNER
    MANAGER
    EDITOR
    VIEWER
    NONE
  }

  enum DriveRole {
    MANAGER
    EDITOR
    VIEWER
  }

  "Exactly one of userId (someone from the users list) or email."
  input PrincipalInput {
    userId: ID
    email: String
  }

  "Another person who uses Clang Drive."
  type Person {
    id: ID!
    email: String!
    name: String
  }

  type DriveMember {
    person: Person!
    role: DriveRole!
    addedAt: DateTime!
  }

  type PendingMember {
    email: String!
    role: DriveRole!
    addedAt: DateTime!
  }

  type Drive {
    id: ID!
    kind: DriveKind!
    name: String!
    "Your role on this drive (NONE for an app admin who isn't a member)."
    myRole: Role!
    "Members of a shared drive; empty for a personal drive."
    members: [DriveMember!]!
    "Invites waiting for a first sign-in. Only managers see them."
    pendingMembers: [PendingMember!]!
    "Bytes of all files in the drive, trash included."
    bytesUsed: Float!
    createdAt: DateTime!
    "Deleted drives only (see deletedDrives)."
    deletedAt: DateTime
    "When a deleted drive is deleted for good."
    purgesAt: DateTime
  }
`;

/** viaShare: reached through a shared item by someone who isn't a member. */
export type DriveParent = DriveDoc & { myRole: Role; viaShare?: boolean };
type Ctx = MercuriusContext;

export const withRole = (userId: string, d: DriveDoc): DriveParent => ({ ...d, myRole: driveRole(userId, d) });

/** Loads a live drive the caller can see, or NOT_FOUND (missing and inaccessible look the same). */
async function visibleDrive(ctx: Ctx, id: string, opts: { allowAdmin?: boolean } = {}): Promise<DriveParent> {
  const drive = await repos(ctx).drives.findById(id);
  if (drive && !drive.deletedAt) {
    const d = withRole(ctx.auth.userId, drive);
    if (d.myRole !== "none" || (opts.allowAdmin && ctx.auth.isAdmin)) return d;
  }
  throw gqlError("NOT_FOUND", "That drive doesn't exist or you don't have access to it.");
}

const LAST_MANAGER =
  "A shared drive needs at least one manager. Make someone else a manager first, then try again.";

function check(change: MemberChange): void {
  switch (change) {
    case "ok":
    case "already_member":
      return;
    case "last_manager":
      throw gqlError("CONFLICT", LAST_MANAGER, { reason: "LAST_MANAGER" });
    case "not_member":
      throw gqlError("BAD_USER_INPUT", "That person isn't a member of this drive.");
    case "gone":
      throw gqlError("NOT_FOUND", "That drive doesn't exist or you don't have access to it.");
  }
}

const toRole = (r: string | null | undefined): DriveRole | null => (r ? (r.toLowerCase() as DriveRole) : null);

async function reload(ctx: Ctx, id: ObjectId): Promise<DriveParent> {
  const drive = await repos(ctx).drives.findById(id);
  if (!drive) throw gqlError("NOT_FOUND", "That drive doesn't exist or you don't have access to it.");
  return withRole(ctx.auth.userId, drive);
}

export const driveResolvers = {
  Query: {
    drives: async (_root: unknown, _args: unknown, ctx: Ctx): Promise<DriveParent[]> => {
      const { drives } = repos(ctx);
      await drives.ensurePersonal(ctx.auth.userId);
      return (await drives.listForUser(ctx.auth.userId)).map((d) => withRole(ctx.auth.userId, d));
    },
    drive: async (_root: unknown, args: { id: string }, ctx: Ctx): Promise<DriveParent | null> => {
      await repos(ctx).drives.ensurePersonal(ctx.auth.userId);
      return visibleDrive(ctx, args.id).catch(() => null);
    },
    deletedDrives: async (_root: unknown, _args: unknown, ctx: Ctx): Promise<DriveParent[]> =>
      (await repos(ctx).drives.listDeletedManagedBy(ctx.auth.userId)).map((d) => withRole(ctx.auth.userId, d)),
  },

  Mutation: {
    createSharedDrive: async (_root: unknown, args: { name: string }, ctx: Ctx): Promise<DriveParent> => {
      const drive = await repos(ctx).drives.createShared(cleanName(args.name, "Drive name"), ctx.auth.userId);
      return withRole(ctx.auth.userId, drive);
    },

    renameDrive: async (_root: unknown, args: { id: string; name: string }, ctx: Ctx): Promise<DriveParent> => {
      const drive = await visibleDrive(ctx, args.id);
      if (drive.kind === "personal") throw gqlError("BAD_USER_INPUT", "Your personal drive can't be renamed.");
      if (!can(drive.myRole, "renameDrive")) throw gqlError("FORBIDDEN", "Only a manager can rename this drive.");
      const name = cleanName(args.name, "Drive name");
      if (!(await repos(ctx).drives.rename(drive._id, name))) check("gone");
      return reload(ctx, drive._id);
    },

    deleteDrive: async (_root: unknown, args: { id: string }, ctx: Ctx): Promise<boolean> => {
      if (ctx.auth.viaApiKey) throw gqlError("FORBIDDEN", "API keys can't delete drives.");
      const drive = await visibleDrive(ctx, args.id);
      if (drive.kind === "personal") throw gqlError("BAD_USER_INPUT", "Your personal drive can't be deleted.");
      if (!can(drive.myRole, "deleteDrive")) throw gqlError("FORBIDDEN", "Only a manager can delete this drive.");
      if (!(await repos(ctx).drives.markDeleted(drive._id, ctx.auth.userId))) check("gone");
      return true;
    },

    restoreDrive: async (_root: unknown, args: { id: string }, ctx: Ctx): Promise<DriveParent> => {
      const { drives } = repos(ctx);
      const drive = await drives.findById(args.id);
      // Deleted drives are only visible to their managers.
      if (!drive?.deletedAt || driveRole(ctx.auth.userId, drive) !== "manager") {
        throw gqlError("NOT_FOUND", "That drive isn't in your trash.");
      }
      if (!(await drives.restore(drive._id))) throw gqlError("NOT_FOUND", "That drive isn't in your trash.");
      return reload(ctx, drive._id);
    },

    setMember: async (
      _root: unknown,
      args: { driveId: string; user: { userId?: string | null; email?: string | null }; role?: string | null },
      ctx: Ctx,
    ): Promise<DriveParent> => {
      if (ctx.auth.viaApiKey) throw gqlError("FORBIDDEN", "API keys can't change drive membership.");
      const { drives, users } = repos(ctx);
      const drive = await visibleDrive(ctx, args.driveId, { allowAdmin: true });
      if (drive.kind === "personal") throw gqlError("BAD_USER_INPUT", "Personal drives don't have members.");
      const role = toRole(args.role);

      // Who is this about? A known user (by id, or an email that matches one), or a pending email.
      const { userId, email: rawEmail } = args.user;
      if (Boolean(userId) === Boolean(rawEmail)) {
        throw gqlError("BAD_USER_INPUT", "Give exactly one of userId or email.");
      }
      const email = rawEmail ? cleanEmail(rawEmail) : undefined;
      const person = userId ? await users.findById(userId) : await users.findByEmail(email!);
      const targetId = userId ?? person?._id;
      const member = targetId ? drive.members?.find((m) => m.userId === targetId) : undefined;

      const isManager = can(drive.myRole, "manageMembers");
      const adminPromotion = ctx.auth.isAdmin && role === "manager" && member !== undefined; // R11
      const leaving = targetId === ctx.auth.userId && role === null && drive.myRole !== "none";
      if (!isManager && !adminPromotion && !leaving) {
        throw gqlError("FORBIDDEN", "Only a manager can change this drive's members.");
      }

      if (!targetId) {
        // Not signed in yet: a pending invite, keyed by email.
        if (role === null) await drives.removePending(drive._id, email!);
        else await drives.upsertPending(drive._id, { email: email!, role, addedAt: new Date(), addedBy: ctx.auth.userId });
        return reload(ctx, drive._id);
      }
      if (role === null) {
        if (member) check(await drives.removeMember(drive._id, targetId));
        if (person) await drives.removePending(drive._id, person.email);
      } else if (member) {
        check(await drives.setMemberRole(drive._id, targetId, role));
      } else {
        if (!person) throw gqlError("BAD_USER_INPUT", "No Clang Drive user has that id.");
        const added = await drives.addMember(
          drive._id,
          { userId: targetId, role, addedAt: new Date(), addedBy: ctx.auth.userId },
          person.email,
        );
        // Added concurrently by someone else: apply the requested role instead.
        if (added === "already_member") check(await drives.setMemberRole(drive._id, targetId, role));
        else check(added);
      }
      return reload(ctx, drive._id);
    },
  },

  Drive: {
    id: (d: DriveParent) => d._id.toHexString(),
    kind: (d: DriveParent) => d.kind.toUpperCase(),
    myRole: (d: DriveParent) => d.myRole.toUpperCase(),
    deletedAt: (d: DriveParent) => d.deletedAt ?? null,
    purgesAt: (d: DriveParent) => (d.deletedAt ? purgesAt(d.deletedAt) : null),
    members: async (d: DriveParent, _args: unknown, ctx: Ctx) => {
      // Someone who only has a share in this drive doesn't get its member list.
      if (d.viaShare) return [];
      const members = d.members ?? [];
      const people = await repos(ctx).users.findByIds(members.map((m) => m.userId));
      return members.map((m) => {
        const p = people.get(m.userId);
        return {
          person: { id: m.userId, email: p?.email ?? "", name: p?.name ?? null },
          role: m.role.toUpperCase(),
          addedAt: m.addedAt,
        };
      });
    },
    pendingMembers: (d: DriveParent) =>
      can(d.myRole, "manageMembers")
        ? (d.pendingMembers ?? []).map((p) => ({ email: p.email, role: p.role.toUpperCase(), addedAt: p.addedAt }))
        : [],
  },
};

/** Called after sign-in is recorded: pending invites for the user's email become memberships. */
export async function joinPendingDrives(drives: DrivesRepository, userId: string, email: string): Promise<number> {
  return drives.resolvePending(userId, email.toLowerCase());
}

