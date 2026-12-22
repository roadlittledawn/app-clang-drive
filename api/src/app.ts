import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import Fastify, { type FastifyInstance } from "fastify";
import type { JWTVerifyGetKey } from "jose";
import mercurius from "mercurius";
import type { Db } from "mongodb";
import { createAuthHook } from "./auth/hook.js";
import { createVerifier } from "./auth/verify.js";
import { loadConfig, type Config } from "./config.js";
import { createDbProvider } from "./db/mongo.js";
import { resolvers, schema } from "./schema.js";
import { UsersRepository } from "./users/repository.js";

export interface AppOptions {
  logger?: boolean;
  config?: Config;
  /** Overrides the remote clang-auth JWKS (tests). */
  authKeys?: JWTVerifyGetKey;
  /** Overrides the database (tests). */
  db?: () => Promise<Db>;
}

/** Builds the Fastify app. Shared by the Lambda handler, the local dev server and tests. */
export async function buildApp(opts: AppOptions = {}): Promise<FastifyInstance> {
  const config = opts.config ?? loadConfig();
  const app = Fastify({ logger: opts.logger ?? false });

  const db = opts.db ?? (config.mongo.uri ? createDbProvider(config.mongo.uri, config.mongo.dbName) : undefined);
  const users = db ? new UsersRepository(db) : undefined;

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

  app.get("/health", async () => ({ ok: true }));

  const authHook = createAuthHook({
    verify: createVerifier({ jwksUrl: config.auth.jwksUrl, issuer: config.auth.issuer, keys: opts.authKeys }),
    appSlug: config.auth.appSlug,
    allowedOrigins: config.corsOrigins,
    // Best effort: a directory write failing must never block the request.
    onAuthenticated: users
      ? async (auth) => {
          try {
            await users.recordSeen(auth);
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
    context: (request) => ({ auth: request.auth! }),
  });

  return app;
}
