import { MongoClient, type Db } from "mongodb";

/**
 * One MongoClient per process (per Lambda container), created on first use and reused across
 * invocations. A small pool suits Lambda: each container serves one request at a time.
 * `uri` is async because on Lambda it comes from SSM at cold start.
 */
export function createDbProvider(uri: () => Promise<string>, dbName: string): () => Promise<Db> {
  let pending: Promise<Db> | undefined;
  return () => {
    pending ??= uri()
      .then((u) => new MongoClient(u, { maxPoolSize: 5, serverSelectionTimeoutMS: 5000 }).connect())
      .then((client) => client.db(dbName))
      .catch((err: unknown) => {
        pending = undefined; // retry on the next call
        throw err;
      });
    return pending;
  };
}
