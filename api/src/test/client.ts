import type { S3Client } from "@aws-sdk/client-s3";
import type { FastifyInstance } from "fastify";
import type { Db } from "mongodb";
import { buildApp } from "../app.js";
import { loadConfig } from "../config.js";
import type { PublicLimits } from "../links/routes.js";
import type { ProcessingQueue } from "../processor/queue.js";
import { createTestAuth, TEST_ISSUER } from "./tokens.js";

const ORIGIN = "https://drive.clintonlangosch.com";

// GraphQL responses are dynamic JSON; tests check their shape.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type GqlResult = { data?: Record<string, any> | null; errors?: { message: string; extensions?: Record<string, string> }[] };

/** The app on a test database, plus `as(user, query, vars)` to call GraphQL as a signed-in user. */
export async function testClient(db: Db, storage?: { s3: S3Client; bucket: string }, opts: { publicLimits?: Partial<PublicLimits>; queue?: ProcessingQueue } = {}) {
  const auth = await createTestAuth();
  const app: FastifyInstance = await buildApp({
    config: loadConfig({ CORS_ORIGINS: ORIGIN, AUTH_ISSUER: TEST_ISSUER, FILES_BUCKET: storage?.bucket }),
    authKeys: auth.keys,
    db: async () => db,
    s3: storage?.s3,
    publicLimits: opts.publicLimits,
    queue: opts.queue,
  });

  async function as(
    user: string,
    query: string,
    variables?: Record<string, unknown>,
    opts: { admin?: boolean; apiKey?: boolean } = {},
  ): Promise<GqlResult> {
    const token = await auth.sign(
      {
        email: `${user}@example.com`,
        name: user[0]!.toUpperCase() + user.slice(1),
        apps: { drive: opts.admin ? ["admin"] : ["user"] },
        ...(opts.apiKey ? { amr: ["api_key"] } : {}),
      },
      { sub: user },
    );
    const res = await app.inject({
      method: "POST",
      url: "/graphql",
      headers: { "content-type": "application/json", cookie: `ca_access=${token}`, origin: ORIGIN },
      payload: JSON.stringify({ query, variables }),
    });
    return res.json() as GqlResult;
  }

  /** The data of a successful call; fails the test with the errors otherwise. */
  async function ok(user: string, query: string, variables?: Record<string, unknown>) {
    const r = await as(user, query, variables);
    if (r.errors) throw new Error(`GraphQL errors: ${JSON.stringify(r.errors)}`);
    return r.data!;
  }

  return { app, as, ok, close: () => app.close() };
}

export const errorCode = (r: GqlResult) => r.errors?.[0]?.extensions?.code;
