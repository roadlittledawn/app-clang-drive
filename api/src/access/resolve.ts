import type { MercuriusContext } from "mercurius";
import type { ObjectId } from "mongodb";
import type { DriveDoc } from "../drives/repository.js";
import { repos } from "../graphql/context.js";
import type { FolderRef, ItemDoc } from "../items/repository.js";
import { driveRole, effectiveRole, type Role } from "./roles.js";

/**
 * The caller's role on a drive, or on an item in it. Every resolver that touches an item goes
 * through here: the drive role, raised by the caller's shares on the item or any folder above it
 * (a folder's share covers everything inside, R30).
 */
export async function roleOn(ctx: MercuriusContext, drive: DriveDoc, item?: ItemDoc | null): Promise<Role> {
  const userId = ctx.auth.userId;
  if (!item) return driveRole(userId, drive);
  const shares = await repos(ctx).shares.grantsFor(userId, [item._id, ...item.ancestors.map((a) => a._id)]);
  return effectiveRole({ userId, drive, item, shares: shares.map((s) => ({ itemId: s.itemId, granteeUserId: s.granteeUserId, role: s.role })) });
}

/** What the caller can reach: their drives, and the items shared with them (each covering its subtree). */
export interface AccessScope {
  drives: DriveDoc[];
  driveIds: Set<string>;
  sharedRootIds: ObjectId[];
  sharedRoots: Set<string>;
}

const scopes = new WeakMap<object, Promise<AccessScope>>();

/** The caller's scope, loaded once per request. */
export function accessScope(ctx: MercuriusContext): Promise<AccessScope> {
  let scope = scopes.get(ctx);
  if (!scope) {
    const { drives, shares } = repos(ctx);
    scope = Promise.all([drives.listForUser(ctx.auth.userId), shares.rootIdsFor(ctx.auth.userId)]).then(([ds, roots]) => ({
      drives: ds,
      driveIds: new Set(ds.map((d) => d._id.toHexString())),
      sharedRootIds: roots,
      sharedRoots: new Set(roots.map((r) => r.toHexString())),
    }));
    scopes.set(ctx, scope);
  }
  return scope;
}

/**
 * The part of an item's path the caller may see (R35). Drive members see it all. Someone who only
 * has a share sees from the shared folder down: folder names above it stay hidden, and a shared
 * item itself sits at the top (no parent).
 */
export function visiblePath(scope: AccessScope, item: Pick<ItemDoc, "_id" | "driveId" | "ancestors">): { ancestors: FolderRef[]; atTop: boolean } {
  if (scope.driveIds.has(item.driveId.toHexString())) return { ancestors: item.ancestors, atTop: false };
  if (scope.sharedRoots.has(item._id.toHexString())) {
    // Shared itself; a share on a folder above it would show more, so check those first.
    const above = item.ancestors.findIndex((a) => scope.sharedRoots.has(a._id.toHexString()));
    return above === -1 ? { ancestors: [], atTop: true } : { ancestors: item.ancestors.slice(above), atTop: false };
  }
  const from = item.ancestors.findIndex((a) => scope.sharedRoots.has(a._id.toHexString()));
  return { ancestors: from === -1 ? [] : item.ancestors.slice(from), atTop: from === -1 };
}
