import type { S3Client } from "@aws-sdk/client-s3";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import Fastify, { type FastifyInstance } from "fastify";
import type { JWTVerifyGetKey } from "jose";
import mercurius from "mercurius";
import type { Db } from "mongodb";
import { createAuthHook } from "./auth/hook.js";
import { createVerifier } from "./auth/verify.js";
import { loadConfig, type Config } from "./config.js";
import { withIndexes } from "./db/indexes.js";
import { createDbProvider } from "./db/mongo.js";
import { DrivesRepository } from "./drives/repository.js";
import { joinPendingDrives } from "./drives/resolvers.js";
import { createS3Client, FileStore } from "./files/store.js";
import { ItemsRepository } from "./items/repository.js";
import { SharesRepository } from "./shares/repository.js";
import { RateLimiter } from "./limits/rate-limit.js";
import { LinksRepository } from "./links/repository.js";
import { registerPublicRoutes, type PublicLimits } from "./links/routes.js";
import { healthReport } from "./health.js";
import { createSqsQueue, type ProcessingQueue } from "./processor/queue.js";
import { resolvers, schema, type Repos } from "./schema.js";
import { ssmSecret } from "./secrets.js";
import { UsersRepository } from "./users/repository.js";

export interface AppOptions {
  logger?: boolean;
  config?: Config;
  /** Overrides the remote clang-auth JWKS (tests). */
  authKeys?: JWTVerifyGetKey;
  /** Overrides the database (tests). */
  db?: () => Promise<Db>;
  /** Overrides the S3 client (tests: the AWS Emulator). */
  s3?: S3Client;
  /** Overrides the public-link rate limits (tests). */
  publicLimits?: Partial<PublicLimits>;
  /** Overrides the processing queue (tests). */
  queue?: ProcessingQueue;
}

/** Builds the Fastify app. Shared by the Lambda handler, the local dev server and tests. */
export async function buildApp(opts: AppOptions = {}): Promise<FastifyInstance> {
  const config = opts.config ?? loadConfig();
  const app = Fastify({ logger: opts.logger ?? false });

  const mongoUri = config.mongo.uri
    ? () => Promise.resolve(config.mongo.uri!)
    : config.mongo.uriParam
      ? ssmSecret(config.mongo.uriParam, config.awsRegion)
      : undefined;
  const rawDb = opts.db ?? (mongoUri ? createDbProvider(mongoUri, config.mongo.dbName) : undefined);
  const db = rawDb && withIndexes(rawDb);
  const s3 = opts.s3 ?? (config.filesBucket ? createS3Client({ region: config.awsRegion }) : undefined);
  const files = s3 && config.filesBucket ? new FileStore(s3, config.filesBucket) : undefined;
  const queue = opts.queue ?? (config.processingQueueUrl ? createSqsQueue(config.processingQueueUrl, config.awsRegion) : undefined);
  const repos: Repos | undefined = db
    ? { drives: new DrivesRepository(db), items: new ItemsRepository(db), shares: new SharesRepository(db), links: new LinksRepository(db), users: new UsersRepository(db) }
    : undefined;

  // The web app (drive.clintonlangosch.com) calls this API (api.drive.…) with the
  // clang-auth cookie, so CORS must name exact origins and allow credentials.
  const allowed = new Set(config.corsOrigins);
  await app.register(cors, {
    origin: (origin, cb) => cb(null, origin !== undefined && allowed.has(origin)),
    credentials: true,
    methods: ["GET", "POST", "OPTIONS"],
    allowedHeaders: ["content-type", "authorization"],
    maxAge: 7200,
  });
  await app.register(cookie);

  app.get("/health", async (_request, reply) => {
    const report = await healthReport({
      db,
      s3: s3 && config.filesBucket ? { client: s3, bucket: config.filesBucket } : undefined,
    });
    return reply.code(report.ok ? 200 : 503).send(report);
  });

  // Public links: no sign-in, so the routes check the link themselves (R34).
  if (db && repos) {
    registerPublicRoutes(app, { links: repos.links, items: repos.items, drives: repos.drives, files, limiter: new RateLimiter(db), limits: opts.publicLimits });
  }

  const authHook = createAuthHook({
    verify: createVerifier({ jwksUrl: config.auth.jwksUrl, issuer: config.auth.issuer, keys: opts.authKeys }),
    appSlug: config.auth.appSlug,
    allowedOrigins: config.corsOrigins,
    // Best effort: a directory write failing must never block the request. When the user is
    // (re)recorded, which includes their first sign-in, pending drive invites become memberships and pending shares become theirs.
    onAuthenticated: repos
      ? async (auth) => {
          try {
            if (await repos.users.recordSeen(auth)) {
              await joinPendingDrives(repos.drives, auth.userId, auth.email);
              await repos.shares.resolvePending(auth.userId, auth.email.toLowerCase());
            }
          } catch (err) {
            app.log.warn({ err, userId: auth.userId }, "users directory update failed");
          }
        }
      : undefined,
  });
  app.addHook("onRequest", async (request, reply) => {
    if (request.method === "OPTIONS" || request.routeOptions.url !== "/graphql") return;
    return authHook(request, reply);
  });

  await app.register(mercurius, {
    schema,
    resolvers,
    path: "/graphql",
    graphiql: false,
    context: (request) => ({ auth: request.auth!, repos, files, queue, log: request.log }),
  });

  return app;
}
