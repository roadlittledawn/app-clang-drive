import { createHash, randomBytes } from "node:crypto";
import { ObjectId, type Collection, type Db } from "mongodb";

/**
 * A view-only public link to a file or folder (R32–R34). Only the token's sha256 is stored, so
 * the link can be shown once, when it's made, and a database leak doesn't expose working links.
 */
export interface LinkDoc {
  _id: ObjectId;
  itemId: ObjectId;
  driveId: ObjectId;
  tokenHash: string;
  expiresAt: Date;
  createdBy: string;
  createdAt: Date;
  revokedAt?: Date;
  revokedBy?: string;
}

/** 256 random bits, URL-safe (43 characters) (N3). */
export const newToken = () => randomBytes(32).toString("base64url");
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
/** Tokens are exactly what newToken makes; anything else isn't looked up. */
export const TOKEN_SHAPE = /^[A-Za-z0-9_-]{43}$/;

export class LinksRepository {
  constructor(
    private readonly db: () => Promise<Db>,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private async collection(): Promise<Collection<LinkDoc>> {
    return (await this.db()).collection<LinkDoc>("links");
  }

  static async ensureIndexes(db: Db): Promise<void> {
    await db.collection<LinkDoc>("links").createIndexes([
      { key: { tokenHash: 1 }, name: "token", unique: true },
      { key: { itemId: 1, createdAt: 1 }, name: "item" },
    ]);
  }

  /** Makes a link and returns it with its token, which isn't stored and can't be read again. */
  async create(input: { itemId: ObjectId; driveId: ObjectId; expiresAt: Date; createdBy: string }): Promise<{ link: LinkDoc; token: string }> {
    const token = newToken();
    const link: LinkDoc = { _id: new ObjectId(), ...input, tokenHash: hashToken(token), createdAt: this.now() };
    await (await this.collection()).insertOne(link);
    return { link, token };
  }

  /** The link a token names, whatever its state; the caller checks expiry and revocation. */
  async findByToken(token: string): Promise<LinkDoc | null> {
    if (!TOKEN_SHAPE.test(token)) return null;
    return (await this.collection()).findOne({ tokenHash: hashToken(token) });
  }

  async findById(id: string): Promise<LinkDoc | null> {
    if (!ObjectId.isValid(id)) return null;
    return (await this.collection()).findOne({ _id: new ObjectId(id) });
  }

  /** Links on an item that still work, oldest first. */
  async activeFor(itemId: ObjectId): Promise<LinkDoc[]> {
    return (await this.collection())
      .find({ itemId, revokedAt: { $exists: false }, expiresAt: { $gt: this.now() } })
      .sort({ createdAt: 1 })
      .toArray();
  }

  /** Stops a link working. False when it was already revoked. */
  /** Removes everything for a drive that's being purged. */
  async deleteForDrive(driveId: ObjectId): Promise<void> {
    await (await this.collection()).deleteMany({ driveId });
  }

  /** Removes every link to these items (they're being deleted for good). */
  async deleteForItems(itemIds: ObjectId[]): Promise<void> {
    if (itemIds.length) await (await this.collection()).deleteMany({ itemId: { $in: itemIds } });
  }

  async revoke(id: ObjectId, by: string): Promise<boolean> {
    const r = await (await this.collection()).updateOne({ _id: id, revokedAt: { $exists: false } }, { $set: { revokedAt: this.now(), revokedBy: by } });
    return r.modifiedCount === 1;
  }
}

/** Whether a link works now. */
export const isLive = (link: LinkDoc, now = new Date()) => !link.revokedAt && link.expiresAt > now;
