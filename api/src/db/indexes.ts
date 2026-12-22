import type { Db } from "mongodb";
import { DrivesRepository } from "../drives/repository.js";
import { ItemsRepository } from "../items/repository.js";
import { RateLimiter } from "../limits/rate-limit.js";
import { LinksRepository } from "../links/repository.js";
import { SharesRepository } from "../shares/repository.js";
import { UsersRepository } from "../users/repository.js";

/** Creates every collection's indexes. Idempotent: run once per process before first use. */
export async function ensureIndexes(db: Db): Promise<void> {
  await Promise.all([DrivesRepository.ensureIndexes(db), ItemsRepository.ensureIndexes(db), UsersRepository.ensureIndexes(db), SharesRepository.ensureIndexes(db), LinksRepository.ensureIndexes(db), RateLimiter.ensureIndexes(db)]);
}

/** Wraps a database provider so indexes are ensured once, on the first successful connection. */
export function withIndexes(provider: () => Promise<Db>): () => Promise<Db> {
  let ready: Promise<Db> | undefined;
  return () => {
    ready ??= provider()
      .then(async (db) => {
        await ensureIndexes(db);
        return db;
      })
      .catch((err: unknown) => {
        ready = undefined;
        throw err;
      });
    return ready;
  };
}
