import { MongoServerError, ObjectId, type Collection, type Db, type UpdateFilter } from "mongodb";
import type { DriveRole } from "../access/roles.js";

export interface DriveMember {
  userId: string;
  role: DriveRole;
  addedAt: Date;
  addedBy: string;
}

export interface PendingMember {
  email: string;
  role: DriveRole;
  addedAt: Date;
  addedBy: string;
}

export interface DriveDoc {
  _id: ObjectId;
  kind: "personal" | "shared";
  name: string;
  /** Personal drives only. */
  ownerId?: string;
  /** Shared drives only. */
  members?: DriveMember[];
  pendingMembers?: PendingMember[];
  bytesUsed: number;
  createdBy: string;
  createdAt: Date;
  deletedAt?: Date;
  deletedBy?: string;
}

export const PERSONAL_DRIVE_NAME = "My Files";

export class DrivesRepository {
  /** Users whose personal drive this container has already confirmed (saves a write per request). */
  private readonly personalIds = new Map<string, ObjectId>();

  constructor(
    private readonly db: () => Promise<Db>,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private async collection(): Promise<Collection<DriveDoc>> {
    return (await this.db()).collection<DriveDoc>("drives");
  }

  static async ensureIndexes(db: Db): Promise<void> {
    await db.collection<DriveDoc>("drives").createIndexes([
      // Exactly one personal drive per user, even under concurrent first requests.
      {
        key: { ownerId: 1, kind: 1 },
        name: "personal_drive_per_owner",
        unique: true,
        partialFilterExpression: { kind: "personal" },
      },
      { key: { "members.userId": 1 }, name: "members_userId" },
      { key: { "pendingMembers.email": 1 }, name: "pendingMembers_email" },
    ]);
  }

  /** Creates the user's personal drive if it doesn't exist yet (R4). Safe to call concurrently. */
  async ensurePersonal(userId: string): Promise<ObjectId> {
    const cached = this.personalIds.get(userId);
    if (cached) return cached;
    const drives = await this.collection();
    const filter = { ownerId: userId, kind: "personal" as const };
    let id: ObjectId | undefined;
    try {
      const doc = await drives.findOneAndUpdate(
        filter,
        {
          $setOnInsert: {
            name: PERSONAL_DRIVE_NAME,
            bytesUsed: 0,
            createdBy: userId,
            createdAt: this.now(),
          },
        },
        { upsert: true, returnDocument: "after", projection: { _id: 1 } },
      );
      id = doc?._id;
    } catch (err) {
      // A concurrent request inserted it first: the unique index rejected our insert.
      if (!(err instanceof MongoServerError && err.code === 11000)) throw err;
    }
    id ??= (await drives.findOne(filter, { projection: { _id: 1 } }))?._id;
    if (!id) throw new Error(`personal drive for ${userId} could not be created`);
    this.personalIds.set(userId, id);
    return id;
  }

  /** The user's personal drive and the shared drives they're a member of, not deleted (R38). */
  async listForUser(userId: string): Promise<DriveDoc[]> {
    const drives = await (
      await this.collection()
    )
      .find({
        deletedAt: { $exists: false },
        $or: [{ kind: "personal", ownerId: userId }, { kind: "shared", "members.userId": userId }],
      })
      .toArray();
    return drives.sort(
      (a, b) => Number(b.kind === "personal") - Number(a.kind === "personal") || a.name.localeCompare(b.name),
    );
  }

  /** Adds (or, negative, subtracts) stored bytes. The janitor recomputes the total weekly to fix drift. */
  async addBytes(id: ObjectId, bytes: number): Promise<void> {
    await (await this.collection()).updateOne({ _id: id }, { $inc: { bytesUsed: bytes } });
  }

  async findById(id: string | ObjectId): Promise<DriveDoc | null> {
    if (typeof id === "string" && !ObjectId.isValid(id)) return null;
    return (await this.collection()).findOne({ _id: new ObjectId(id) });
  }

  /** A new shared drive with its creator as the first manager (R5, R6). */
  async createShared(name: string, userId: string): Promise<DriveDoc> {
    const now = this.now();
    const doc: Omit<DriveDoc, "_id"> = {
      kind: "shared",
      name,
      members: [{ userId, role: "manager", addedAt: now, addedBy: userId }],
      pendingMembers: [],
      bytesUsed: 0,
      createdBy: userId,
      createdAt: now,
    };
    const { insertedId } = await (await this.collection()).insertOne(doc as DriveDoc);
    return { ...doc, _id: insertedId };
  }

  /** Renames a live shared drive. False when there's no such drive. */
  async rename(id: ObjectId, name: string): Promise<boolean> {
    const res = await (await this.collection()).updateOne({ ...liveShared(id) }, { $set: { name } });
    return res.matchedCount === 1;
  }

  /** Deletes a live shared drive (R9): it leaves navigation and waits in its managers' Trash. */
  async markDeleted(id: ObjectId, by: string): Promise<boolean> {
    const res = await (await this.collection()).updateOne(liveShared(id), { $set: { deletedAt: this.now(), deletedBy: by } });
    return res.matchedCount === 1;
  }

  /** Brings a deleted shared drive back. False when it isn't deleted (or doesn't exist). */
  async restore(id: ObjectId): Promise<boolean> {
    const res = await (await this.collection()).updateOne(
      { _id: id, kind: "shared", deletedAt: { $exists: true } },
      { $unset: { deletedAt: "", deletedBy: "" } },
    );
    return res.matchedCount === 1;
  }

  /** Shared drives deleted before `before`, oldest first (the janitor purges them, R9). */
  async deletedBefore(before: Date): Promise<DriveDoc[]> {
    return (await this.collection()).find({ kind: "shared", deletedAt: { $lt: before } }).sort({ deletedAt: 1 }).toArray();
  }

  /** Ids of deleted drives (few): what someone's shares must not reach into. */
  async deletedIds(): Promise<ObjectId[]> {
    return (await (await this.collection()).find({ deletedAt: { $exists: true } }, { projection: { _id: 1 } }).toArray()).map((d) => d._id);
  }

  /** bytesUsed across every drive, deleted ones included (they still hold files until purged). */
  async totalBytes(): Promise<number> {
    const [row] = await (await this.collection()).aggregate<{ bytes: number }>([{ $group: { _id: null, bytes: { $sum: "$bytesUsed" } } }]).toArray();
    return row?.bytes ?? 0;
  }

  /** The database's data size, for admins watching the Atlas free tier's 512 MB. */
  async databaseBytes(): Promise<number> {
    const stats = await (await this.db()).stats();
    return Number(stats.dataSize ?? 0) + Number(stats.indexSize ?? 0);
  }

  /** Every drive's id and recorded bytesUsed, for the weekly reconcile. */
  async allBytesUsed(): Promise<{ _id: ObjectId; bytesUsed: number }[]> {
    return (await this.collection()).find({}, { projection: { bytesUsed: 1 } }).toArray();
  }

  async setBytes(id: ObjectId, bytes: number): Promise<void> {
    await (await this.collection()).updateOne({ _id: id }, { $set: { bytesUsed: bytes } });
  }

  /** Removes a deleted drive's document, once everything in it is gone. */
  async deletePurged(id: ObjectId): Promise<void> {
    await (await this.collection()).deleteOne({ _id: id, deletedAt: { $exists: true } });
  }

  /** Deleted shared drives the user manages, most recently deleted first (their Trash entries). */
  async listDeletedManagedBy(userId: string): Promise<DriveDoc[]> {
    return (await this.collection())
      .find({ kind: "shared", deletedAt: { $exists: true }, members: { $elemMatch: { userId, role: "manager" } } })
      .sort({ deletedAt: -1, _id: -1 })
      .toArray();
  }

  /** Adds a user as a member and drops any pending invite for their email. */
  async addMember(id: ObjectId, member: DriveMember, email?: string): Promise<MemberChange> {
    const update: UpdateFilter<DriveDoc> = { $push: { members: member } };
    if (email) update.$pull = { pendingMembers: { email } };
    const res = await (
      await this.collection()
    ).updateOne({ ...liveShared(id), "members.userId": { $ne: member.userId } }, update);
    return res.matchedCount ? "ok" : this.diagnose(id, member.userId, "add");
  }

  /**
   * Changes a member's role. Demoting refuses, in the same atomic update, to leave the drive without
   * a manager (R10): the filter requires another manager to exist at the moment of the write.
   */
  async setMemberRole(id: ObjectId, userId: string, role: DriveRole): Promise<MemberChange> {
    const res = await (
      await this.collection()
    ).updateOne(
      { ...liveShared(id), "members.userId": userId, ...(role === "manager" ? {} : anotherManager(userId)) },
      { $set: { "members.$[m].role": role } },
      { arrayFilters: [{ "m.userId": userId }] },
    );
    return res.matchedCount ? "ok" : this.diagnose(id, userId, "change");
  }

  /** Removes a member, with the same last-manager guard as demotion. */
  async removeMember(id: ObjectId, userId: string): Promise<MemberChange> {
    const res = await (
      await this.collection()
    ).updateOne(
      { ...liveShared(id), "members.userId": userId, ...anotherManager(userId) },
      { $pull: { members: { userId } } },
    );
    return res.matchedCount ? "ok" : this.diagnose(id, userId, "change");
  }

  /** Invites someone who hasn't signed in yet, or changes the role of their pending invite. */
  async upsertPending(id: ObjectId, pending: PendingMember): Promise<boolean> {
    const drives = await this.collection();
    const changeRole = () =>
      drives.updateOne(
        { ...liveShared(id), "pendingMembers.email": pending.email },
        { $set: { "pendingMembers.$.role": pending.role } },
      );
    if ((await changeRole()).matchedCount) return true;
    const added = await drives.updateOne(
      { ...liveShared(id), "pendingMembers.email": { $ne: pending.email } },
      { $push: { pendingMembers: pending } },
    );
    if (added.matchedCount) return true;
    // Neither matched: a concurrent request added the invite (change its role) or the drive is gone.
    return (await changeRole()).matchedCount === 1;
  }

  async removePending(id: ObjectId, email: string): Promise<boolean> {
    const res = await (await this.collection()).updateOne(liveShared(id), { $pull: { pendingMembers: { email } } });
    return res.matchedCount === 1;
  }

  /**
   * Turns pending invites for this email into memberships (run when the user signs in). Returns how
   * many drives the user joined.
   */
  async resolvePending(userId: string, email: string): Promise<number> {
    const drives = await this.collection();
    const invited = await drives
      .find({ "pendingMembers.email": email, deletedAt: { $exists: false } }, { projection: { pendingMembers: 1 } })
      .toArray();
    let joined = 0;
    for (const drive of invited) {
      const pending = drive.pendingMembers?.find((p) => p.email === email);
      if (!pending) continue;
      const member: DriveMember = { userId, role: pending.role, addedAt: this.now(), addedBy: pending.addedBy };
      const res = await drives.updateOne(
        { _id: drive._id, "members.userId": { $ne: userId } },
        { $push: { members: member }, $pull: { pendingMembers: { email } } },
      );
      if (res.matchedCount) joined++;
      else await drives.updateOne({ _id: drive._id }, { $pull: { pendingMembers: { email } } });
    }
    return joined;
  }

  /** Why a conditional membership update matched nothing. */
  private async diagnose(id: ObjectId, userId: string, op: "add" | "change"): Promise<MemberChange> {
    const drive = await this.findById(id);
    if (!drive || drive.deletedAt || drive.kind !== "shared") return "gone";
    const isMember = drive.members?.some((m) => m.userId === userId) ?? false;
    if (op === "add") return isMember ? "already_member" : "gone";
    return isMember ? "last_manager" : "not_member";
  }
}

export type MemberChange = "ok" | "gone" | "not_member" | "already_member" | "last_manager";

const liveShared = (id: ObjectId) => ({ _id: id, kind: "shared" as const, deletedAt: { $exists: false } });

const anotherManager = (userId: string) => ({
  members: { $elemMatch: { role: "manager" as const, userId: { $ne: userId } } },
});
