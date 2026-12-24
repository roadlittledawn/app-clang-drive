import type { Context } from "aws-lambda";
import { loadConfig } from "../config.js";
import { withIndexes } from "../db/indexes.js";
import { createDbProvider } from "../db/mongo.js";
import { DrivesRepository } from "../drives/repository.js";
import { createS3Client, FileStore } from "../files/store.js";
import { ItemsRepository } from "../items/repository.js";
import { LinksRepository } from "../links/repository.js";
import { ssmSecret } from "../secrets.js";
import { SharesRepository } from "../shares/repository.js";
import { createSqsQueue } from "../processor/queue.js";
import { runJanitor } from "./run.js";

const config = loadConfig();
if (!config.mongo.uriParam && !config.mongo.uri) throw new Error("MONGODB_URI_PARAM is not set");
if (!config.filesBucket) throw new Error("FILES_BUCKET is not set");
const uri = config.mongo.uri ? () => Promise.resolve(config.mongo.uri!) : ssmSecret(config.mongo.uriParam!, config.awsRegion);
const db = withIndexes(createDbProvider(uri, config.mongo.dbName));
const deps = {
  items: new ItemsRepository(db),
  drives: new DrivesRepository(db),
  shares: new SharesRepository(db),
  links: new LinksRepository(db),
  files: new FileStore(createS3Client({ region: config.awsRegion }), config.filesBucket),
  queue: config.processingQueueUrl ? createSqsQueue(config.processingQueueUrl, config.awsRegion) : undefined,
};

/** What a manual invocation may ask for; the daily schedule sends {}. */
export interface JanitorEvent {
  dryRun?: boolean;
  reconcile?: boolean;
}

/**
 * The daily janitor (EventBridge Scheduler). Logs one line of counts. Fails the invocation when any
 * piece of work failed, so errors show up in Lambda's metrics (and, later, an alarm).
 */
export async function handler(event: JanitorEvent | null, context: Context) {
  const report = await runJanitor(deps, {
    dryRun: event?.dryRun === true,
    reconcile: typeof event?.reconcile === "boolean" ? event.reconcile : undefined,
    timeLeft: () => context.getRemainingTimeInMillis(),
  });
  console.log(JSON.stringify({ msg: "janitor finished", ...report }));
  if (report.errors.length) throw new Error(`janitor: ${report.errors.length} failed; see the log line above`);
  return report;
}
