import { MongoMemoryServer } from "mongodb-memory-server";
import { MongoClient, type Db } from "mongodb";
import { ensureIndexes } from "../db/indexes.js";

/** An in-memory MongoDB for a test file, with this app's indexes, and a fresh database per call. */
export async function startTestMongo() {
  const server = await MongoMemoryServer.create();
  const client = await MongoClient.connect(server.getUri());
  let n = 0;
  return {
    client,
    async freshDb(): Promise<Db> {
      const db = client.db(`test-${n++}`);
      await ensureIndexes(db);
      return db;
    },
    async stop() {
      await client.close();
      await server.stop();
    },
  };
}
