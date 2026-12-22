// Creates or updates the Atlas Search index (src/search/index-definition.ts) and waits until it's
// ready. Against production: AWS_PROFILE=admin npm run search-index -w api (reads the URI from SSM).
// Against another cluster: MONGODB_URI=... npm run search-index -w api
import { MongoClient } from "mongodb";
import { loadConfig } from "../src/config.js";
import { applySearchIndex } from "../src/search/apply.js";
import { ssmSecret } from "../src/secrets.js";

const config = loadConfig();
const uri = config.mongo.uri ?? (await ssmSecret(config.mongo.uriParam ?? "/clang-drive/mongodb-uri", config.awsRegion)());
const client = await MongoClient.connect(uri);
try {
  const db = client.db(config.mongo.dbName);
  const action = await applySearchIndex(db, { log: (m) => console.log(m) });
  console.log(`Search index ${action} and ready on database ${config.mongo.dbName}.`);
} finally {
  await client.close();
}
