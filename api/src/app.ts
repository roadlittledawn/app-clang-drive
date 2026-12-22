import cors from "@fastify/cors";
import Fastify, { type FastifyInstance } from "fastify";
import mercurius from "mercurius";
import { loadConfig, type Config } from "./config.js";
import { resolvers, schema } from "./schema.js";

export interface AppOptions {
  logger?: boolean;
  config?: Config;
}

/** Builds the Fastify app. Shared by the Lambda handler, the local dev server and tests. */
export async function buildApp(opts: AppOptions = {}): Promise<FastifyInstance> {
  const config = opts.config ?? loadConfig();
  const app = Fastify({ logger: opts.logger ?? false });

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

  app.get("/health", async () => ({ ok: true }));

  await app.register(mercurius, {
    schema,
    resolvers,
    path: "/graphql",
    graphiql: false,
  });

  return app;
}
