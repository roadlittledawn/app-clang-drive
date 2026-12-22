import type { Db } from "mongodb";
import { DrivesRepository } from "../drives/repository.js";

/** Creates every collection's indexes. Idempotent: run once per process before first use. */
export async function ensureIndexes(db: Db): Promise<void> {
  await DrivesRepository.ensureIndexes(db);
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
