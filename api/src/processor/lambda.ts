import type { SQSEvent, SQSBatchResponse } from "aws-lambda";
import { loadConfig } from "../config.js";
import { createDbProvider } from "../db/mongo.js";
import { createS3Client, FileStore } from "../files/store.js";
import { ItemsRepository } from "../items/repository.js";
import { ssmSecret } from "../secrets.js";
import { processItem } from "./process.js";

const config = loadConfig();
if (!config.mongo.uriParam && !config.mongo.uri) throw new Error("MONGODB_URI_PARAM is not set");
if (!config.filesBucket) throw new Error("FILES_BUCKET is not set");
const uri = config.mongo.uri ? () => Promise.resolve(config.mongo.uri!) : ssmSecret(config.mongo.uriParam!, config.awsRegion);
// The api Lambda creates the indexes; this one only reads and updates items.
const db = createDbProvider(uri, config.mongo.dbName);
const deps = { items: new ItemsRepository(db), files: new FileStore(createS3Client({ region: config.awsRegion }), config.filesBucket) };

/**
 * The processor (SQS, one message at a time). A message that throws is reported as failed, so SQS
 * redelivers it, and after three deliveries moves it to the dead-letter queue.
 */
export async function handler(event: SQSEvent): Promise<SQSBatchResponse> {
  const batchItemFailures: SQSBatchResponse["batchItemFailures"] = [];
  for (const record of event.Records) {
    let itemId = "";
    try {
      itemId = String((JSON.parse(record.body) as { itemId?: unknown }).itemId ?? "");
      const started = Date.now();
      const outcome = await processItem(deps, itemId, { receiveCount: Number(record.attributes.ApproximateReceiveCount) });
      console.log(JSON.stringify({ msg: "processed", itemId, outcome, ms: Date.now() - started }));
    } catch (err) {
      console.error(JSON.stringify({ msg: "processing failed", itemId, error: err instanceof Error ? err.message : String(err) }));
      batchItemFailures.push({ itemIdentifier: record.messageId });
    }
  }
  return { batchItemFailures };
}
