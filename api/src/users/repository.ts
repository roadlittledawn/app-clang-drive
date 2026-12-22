import type { Collection, Db } from "mongodb";
import type { AuthContext } from "../auth/context.js";

/** A person who has signed in to Clang Drive at least once. `_id` is the clang-auth `sub`. */
export interface UserDoc {
  _id: string;
  email: string;
  name: string | null;
  roles: string[];
  firstSeenAt: Date;
  lastSeenAt: Date;
}

const REFRESH_MS = 60 * 60 * 1000; // at most one write per user per hour per container

export class UsersRepository {
  private readonly lastWrite = new Map<string, number>();

  constructor(
    private readonly db: () => Promise<Db>,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private async collection(): Promise<Collection<UserDoc>> {
    return (await this.db()).collection<UserDoc>("users");
  }

  static async ensureIndexes(db: Db): Promise<void> {
    await db.collection<UserDoc>("users").createIndexes([{ key: { email: 1 }, name: "email" }]);
  }

  /**
   * Records that the user was seen, refreshing email, name and roles from the token. Throttled.
   * Resolves true when it wrote (first request in this container, or the hour passed).
   */
  async recordSeen(auth: AuthContext): Promise<boolean> {
    const now = this.now();
    const last = this.lastWrite.get(auth.userId);
    if (last !== undefined && now.getTime() - last < REFRESH_MS) return false;
    const users = await this.collection();
    await users.updateOne(
      { _id: auth.userId },
      {
        $set: { email: auth.email.toLowerCase(), name: auth.name, roles: auth.roles, lastSeenAt: now },
        $setOnInsert: { firstSeenAt: now },
      },
      { upsert: true },
    );
    this.lastWrite.set(auth.userId, now.getTime());
    return true;
  }

  async findById(id: string): Promise<UserDoc | null> {
    return (await this.collection()).findOne({ _id: id });
  }

  async findByEmail(email: string): Promise<UserDoc | null> {
    return (await this.collection()).findOne({ email: email.toLowerCase() });
  }

  async findByIds(ids: string[]): Promise<Map<string, UserDoc>> {
    if (!ids.length) return new Map();
    const docs = await (await this.collection()).find({ _id: { $in: ids } }).toArray();
    return new Map(docs.map((d) => [d._id, d]));
  }
}
