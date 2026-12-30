// The API on this computer, signed in and with file storage, and no way to reach production
// (docs/development.md: "Run the whole app locally"). Run: npm run dev:api:local
//
// Uses clang-auth's local mode, Atlas Local and the AWS Emulator. Browsers don't trust the
// emulator's certificate, which changes at every start, so files go through a loopback-only HTTP
// forwarder that checks it for them. Presigned URLs are signed for the forwarder's address.
import { CreateBucketCommand, PutBucketCorsCommand } from "@aws-sdk/client-s3";
import { existsSync, readFileSync } from "node:fs";
import { createServer } from "node:http";
import { request as httpsRequest } from "node:https";
import { homedir } from "node:os";
import { MongoClient } from "mongodb";
import { buildApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { ensureIndexes } from "../src/db/indexes.js";
import { createS3Client } from "../src/files/store.js";
import { applySearchIndex } from "../src/search/apply.js";

const WEB_ORIGIN = "http://drive.localtest.me:3000";
const EMULATOR_PORT = 9297;
const FORWARDER_PORT = 9298;
const API_PORT = 4100;
const BUCKET = "clang-drive-local";
const MONGODB_URI = "mongodb://127.0.0.1:27018/?directConnection=true";
const MONGODB_DB = "clang-drive-local";

const emulatorFiles = `${homedir()}/.aws/emulator/${EMULATOR_PORT}`;
if (!existsSync(`${emulatorFiles}/ca.pem`)) {
  console.error(`The AWS Emulator isn't running on port ${EMULATOR_PORT} (docs/development.md: "S3 tests").`);
  process.exit(1);
}

// Fixed values, not the shell's: only this run's emulator credentials, and only local addresses.
for (const name of Object.keys(process.env)) if (name.startsWith("AWS_")) delete process.env[name];
process.env.AWS_SHARED_CREDENTIALS_FILE = `${emulatorFiles}/emulator_credentials`;
process.env.AWS_CONFIG_FILE = "/dev/null";
process.env.AWS_EC2_METADATA_DISABLED = "true";
process.env.AWS_ENDPOINT_URL = `http://127.0.0.1:${FORWARDER_PORT}`;
const config = loadConfig({
  AWS_REGION: "us-east-1",
  AUTH_BASE_URL: "http://auth.localtest.me:4000",
  CORS_ORIGINS: WEB_ORIGIN,
  FILES_BUCKET: BUCKET,
  MONGODB_URI,
  MONGODB_DB,
});

const ca = readFileSync(`${emulatorFiles}/ca.pem`);
// The emulator also refuses signed requests with the headers browsers add (aws/aws-emulator#51), where
// S3 ignores them. So they're left out here, only the web app's origin is let through, and the CORS
// headers S3 would send are added. Preflights go to the emulator as they are: it answers those.
const BROWSER_HEADERS = /^(origin|sec-fetch-.*)$/;
const forwarder = createServer((req, res) => {
  const { origin } = req.headers;
  if (origin !== undefined && origin !== WEB_ORIGIN) return void res.writeHead(403).end("Origin not allowed.");
  const preflight = req.method === "OPTIONS";
  const headers = preflight ? req.headers : Object.fromEntries(Object.entries(req.headers).filter(([name]) => !BROWSER_HEADERS.test(name)));
  const cors = origin && !preflight ? { "access-control-allow-origin": WEB_ORIGIN, "access-control-expose-headers": "ETag", vary: "Origin" } : {};
  const upstream = httpsRequest(
    { host: "127.0.0.1", port: EMULATOR_PORT, ca, method: req.method, path: req.url, headers },
    (answer) => {
      res.writeHead(answer.statusCode ?? 502, { ...answer.headers, ...cors });
      answer.pipe(res);
    },
  );
  upstream.on("error", (err) => (res.headersSent ? res.destroy() : res.writeHead(502).end(err.message)));
  res.on("close", () => upstream.destroy());
  req.pipe(upstream);
});
await new Promise<void>((resolve, reject) => forwarder.once("error", reject).listen(FORWARDER_PORT, "127.0.0.1", resolve));

const s3 = createS3Client({ region: config.awsRegion, forcePathStyle: true });
await s3.send(new CreateBucketCommand({ Bucket: BUCKET })).catch((err: Error) => {
  if (err.name !== "BucketAlreadyOwnedByYou" && err.name !== "BucketAlreadyExists") throw err;
});
// The same rules as the real bucket (infra/template.yaml).
await s3.send(
  new PutBucketCorsCommand({
    Bucket: BUCKET,
    CORSConfiguration: {
      CORSRules: [{ AllowedOrigins: [WEB_ORIGIN], AllowedMethods: ["GET", "PUT", "HEAD"], AllowedHeaders: ["*"], ExposeHeaders: ["ETag"], MaxAgeSeconds: 3600 }],
    },
  }),
);

const mongo = await MongoClient.connect(MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
await ensureIndexes(mongo.db(MONGODB_DB));
await applySearchIndex(mongo.db(MONGODB_DB), { log: (m) => console.log(m) });
await mongo.close();

const app = await buildApp({ config, s3, logger: true });
await app.listen({ port: API_PORT, host: "localhost" });
console.log(`Ready. Start the web app with "npm run dev:local" and open ${WEB_ORIGIN}`);
