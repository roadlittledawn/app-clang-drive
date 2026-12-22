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

  /**
   * People who use Clang Drive (signed in at least once with a drive grant), whose name or email
   * contains `q` (case-insensitive), by name. Without `q`, everyone. At most `limit`.
   */
  async search(q: string | undefined, limit = 20): Promise<UserDoc[]> {
    const term = q?.trim();
    const filter = term
      ? { $or: [{ name: { $regex: escapeRegex(term), $options: "i" } }, { email: { $regex: escapeRegex(term.toLowerCase()) } }] }
      : {};
    return (await this.collection())
      .find(filter)
      .collation({ locale: "en", strength: 2 })
      .sort({ name: 1, email: 1 })
      .limit(limit)
      .toArray();
  }

  async findByIds(ids: string[]): Promise<Map<string, UserDoc>> {
    if (!ids.length) return new Map();
    const docs = await (await this.collection()).find({ _id: { $in: ids } }).toArray();
    return new Map(docs.map((d) => [d._id, d]));
  }
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
