import type { Collection, Db } from "mongodb";

interface CounterDoc {
  _id: string;
  n: number;
  expiresAt: Date;
}

export interface Limit {
  /** Requests allowed per window. */
  max: number;
  windowSeconds: number;
}

/**
 * Fixed-window counters in MongoDB, so the count holds across Lambda instances. A TTL index drops
 * old windows. Used for public links, which anyone can call without signing in (R34, N3).
 */
export class RateLimiter {
  constructor(
    private readonly db: () => Promise<Db>,
    private readonly now: () => number = () => Date.now(),
  ) {}

  private async collection(): Promise<Collection<CounterDoc>> {
    return (await this.db()).collection<CounterDoc>("counters");
  }

  static async ensureIndexes(db: Db): Promise<void> {
    await db.collection<CounterDoc>("counters").createIndexes([{ key: { expiresAt: 1 }, name: "ttl", expireAfterSeconds: 0 }]);
  }

  /**
   * Counts one request for `key`. Returns null while under the limit, otherwise the seconds until
   * the window resets.
   */
  async hit(key: string, limit: Limit): Promise<number | null> {
    const windowMs = limit.windowSeconds * 1000;
    const now = this.now();
    const start = Math.floor(now / windowMs) * windowMs;
    const doc = await (await this.collection()).findOneAndUpdate(
      { _id: `${key}:${start}` },
      { $inc: { n: 1 }, $setOnInsert: { expiresAt: new Date(start + windowMs) } },
      { upsert: true, returnDocument: "after" },
    );
    if ((doc?.n ?? 0) <= limit.max) return null;
    return Math.max(1, Math.ceil((start + windowMs - now) / 1000));
  }

  /** Whether `key` is over its limit in the current window, without counting a request. */
  async blocked(key: string, limit: Limit): Promise<number | null> {
    const windowMs = limit.windowSeconds * 1000;
    const now = this.now();
    const start = Math.floor(now / windowMs) * windowMs;
    const doc = await (await this.collection()).findOne({ _id: `${key}:${start}` });
    if ((doc?.n ?? 0) < limit.max) return null;
    return Math.max(1, Math.ceil((start + windowMs - now) / 1000));
  }
}
