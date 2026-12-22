import type { MercuriusContext } from "mercurius";
import type { DriveDoc } from "../drives/repository.js";
import type { ItemDoc } from "../items/repository.js";
import { effectiveRole, type Role } from "./roles.js";

/**
 * The caller's role on a drive, or on an item in it. Every resolver that touches an item goes
 * through here. Shares don't exist yet: task 21 loads the caller's share grants for the item and
 * its ancestors here, so a share-only user can reach a shared folder.
 */
export async function roleOn(ctx: MercuriusContext, drive: DriveDoc, item?: ItemDoc | null): Promise<Role> {
  return effectiveRole({ userId: ctx.auth.userId, drive, item: item ?? undefined, shares: [] });
}
