import { MongoServerError, ObjectId, type Collection, type Db } from "mongodb";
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

  async findById(id: string): Promise<DriveDoc | null> {
    if (!ObjectId.isValid(id)) return null;
    return (await this.collection()).findOne({ _id: new ObjectId(id) });
  }
}
