import { MongoServerError, ObjectId, type Collection, type Db } from "mongodb";
import type { ShareRole } from "../access/roles.js";

/**
 * One person's access to one file or folder (R28–R31). A folder's share covers everything inside
 * it, including later additions, through `ancestors` (no fan-out writes). Until the person first
 * signs in, the share is keyed by email (pending).
 */
export interface ShareDoc {
  _id: ObjectId;
  itemId: ObjectId;
  driveId: ObjectId;
  granteeUserId?: string;
  granteeEmail?: string;
  role: ShareRole;
  createdBy: string;
  createdAt: Date;
  updatedAt: Date;
}

export type Grantee = { userId: string } | { email: string };

const RANK: Record<ShareRole, number> = { viewer: 1, editor: 2 };
const granteeFilter = (g: Grantee) => ("userId" in g ? { granteeUserId: g.userId } : { granteeEmail: g.email });

export class SharesRepository {
  constructor(
    private readonly db: () => Promise<Db>,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private async collection(): Promise<Collection<ShareDoc>> {
    return (await this.db()).collection<ShareDoc>("shares");
  }

  static async ensureIndexes(db: Db): Promise<void> {
    await db.collection<ShareDoc>("shares").createIndexes([
      // One share per person per item.
      { key: { itemId: 1, granteeUserId: 1 }, name: "item_user", unique: true, partialFilterExpression: { granteeUserId: { $exists: true } } },
      { key: { itemId: 1, granteeEmail: 1 }, name: "item_email", unique: true, partialFilterExpression: { granteeEmail: { $exists: true } } },
      // Shared with me (newest first) and access checks.
      { key: { granteeUserId: 1, createdAt: -1, _id: -1 }, name: "user_recent", partialFilterExpression: { granteeUserId: { $exists: true } } },
      { key: { granteeEmail: 1 }, name: "pending_email", partialFilterExpression: { granteeEmail: { $exists: true } } },
    ]);
  }

  /** The user's shares on any of these items (an item and its ancestors, for a role check). */
  async grantsFor(userId: string, itemIds: ObjectId[]): Promise<ShareDoc[]> {
    if (!itemIds.length) return [];
    return (await this.collection()).find({ granteeUserId: userId, itemId: { $in: itemIds } }).toArray();
  }

  /** Every item shared with the user directly: the roots of what shares give them. */
  async rootIdsFor(userId: string): Promise<ObjectId[]> {
    const docs = await (await this.collection()).find({ granteeUserId: userId }, { projection: { itemId: 1 } }).toArray();
    return docs.map((d) => d.itemId);
  }

  /** Removes everything for a drive that's being purged. */
  async deleteForDrive(driveId: ObjectId): Promise<void> {
    await (await this.collection()).deleteMany({ driveId });
  }

  /** Removes every share on these items (they're being deleted for good). */
  async deleteForItems(itemIds: ObjectId[]): Promise<void> {
    if (itemIds.length) await (await this.collection()).deleteMany({ itemId: { $in: itemIds } });
  }

  /** Shares on these items (an item and its ancestors, for "who has access"), oldest first. */
  async forItems(itemIds: ObjectId[]): Promise<ShareDoc[]> {
    if (!itemIds.length) return [];
    return (await this.collection()).find({ itemId: { $in: itemIds } }).sort({ createdAt: 1, _id: 1 }).toArray();
  }

  /** Creates or changes a share (role), or removes it (null). */
  async set(item: { _id: ObjectId; driveId: ObjectId }, grantee: Grantee, role: ShareRole | null, by: string): Promise<void> {
    const shares = await this.collection();
    const filter = { itemId: item._id, ...granteeFilter(grantee) };
    if (role === null) {
      await shares.deleteOne(filter);
      return;
    }
    const now = this.now();
    const write = () =>
      shares.updateOne(
        filter,
        { $set: { role, updatedAt: now }, $setOnInsert: { _id: new ObjectId(), driveId: item.driveId, createdBy: by, createdAt: now } },
        { upsert: true },
      );
    try {
      await write();
    } catch (err) {
      // Two upserts raced to insert: the second now finds the first's document.
      if (err instanceof MongoServerError && err.code === 11000) await write();
      else throw err;
    }
  }

  /** One page of shares with the user, newest first, after the given (createdAt, _id). */
  async listForUser(userId: string, limit: number, after?: { createdAt: Date; id: ObjectId }): Promise<ShareDoc[]> {
    const filter = after
      ? { granteeUserId: userId, $or: [{ createdAt: { $lt: after.createdAt } }, { createdAt: after.createdAt, _id: { $lt: after.id } }] }
      : { granteeUserId: userId };
    return (await this.collection()).find(filter).sort({ createdAt: -1, _id: -1 }).limit(limit).toArray();
  }

  /**
   * At first sign-in: shares waiting for this email become the user's. Where they already had a
   * share on the item, the higher role wins. Returns how many were claimed.
   */
  async resolvePending(userId: string, email: string): Promise<number> {
    const shares = await this.collection();
    const pending = await shares.find({ granteeEmail: email }).toArray();
    for (const p of pending) {
      const existing = await shares.findOne({ itemId: p.itemId, granteeUserId: userId });
      if (existing) {
        if (RANK[p.role] > RANK[existing.role]) await shares.updateOne({ _id: existing._id }, { $set: { role: p.role, updatedAt: this.now() } });
        await shares.deleteOne({ _id: p._id });
      } else {
        await shares.updateOne({ _id: p._id }, { $set: { granteeUserId: userId, updatedAt: this.now() }, $unset: { granteeEmail: "" } });
      }
    }
    return pending.length;
  }
}
