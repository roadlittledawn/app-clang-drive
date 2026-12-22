import Fastify, { type FastifyInstance } from "fastify";
import mercurius from "mercurius";
import { resolvers, schema } from "./schema.js";

export interface AppOptions {
  logger?: boolean;
}

/** Builds the Fastify app. Shared by the Lambda handler, the local dev server and tests. */
export async function buildApp(opts: AppOptions = {}): Promise<FastifyInstance> {
  const app = Fastify({ logger: opts.logger ?? false });

  app.get("/health", async () => ({ ok: true }));

  await app.register(mercurius, {
    schema,
    resolvers,
    path: "/graphql",
    graphiql: false,
  });

  return app;
}
