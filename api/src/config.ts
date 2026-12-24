/** Runtime configuration read from the environment. */
export interface Config {
  /** Origins allowed to call the API from a browser with credentials. Also the Origin allowlist for cookie mutations. */
  corsOrigins: string[];
  auth: {
    /** clang-auth base URL, e.g. https://auth.clintonlangosch.com. Also the expected token issuer. */
    baseUrl: string;
    /** This app's slug in clang-auth (`apps[slug]` in the token). */
    appSlug: string;
    jwksUrl: string;
    issuer: string;
  };
  mongo: {
    /** Direct connection string (local dev, tests). */
    uri: string | undefined;
    /** SSM SecureString parameter holding the connection string (Lambda). Used when `uri` is unset. */
    uriParam: string | undefined;
    dbName: string;
  };
  /** Private S3 bucket for file bytes. Unset locally until you point it at a bucket. */
  filesBucket: string | undefined;
  /** SQS queue the processor reads (task 28). Unset locally: uploads then aren't processed. */
  processingQueueUrl: string | undefined;
  /** The processor's AI step (task 29, N6). Off unless AI_ENRICHMENT=on and a key is configured. */
  ai: {
    enabled: boolean;
    /** SSM SecureString holding the Claude API key. */
    apiKeyParam: string | undefined;
    model: string;
    /** Claude calls allowed per calendar month (UTC), across all files. */
    monthlyCallLimit: number;
  };
  awsRegion: string;
}

const DEFAULT_CORS_ORIGINS = "http://localhost:3000";
const DEFAULT_AUTH_BASE_URL = "https://auth.clintonlangosch.com";

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const baseUrl = trimSlash(env.AUTH_BASE_URL ?? DEFAULT_AUTH_BASE_URL);
  return {
    corsOrigins: parseList(env.CORS_ORIGINS ?? DEFAULT_CORS_ORIGINS),
    auth: {
      baseUrl,
      appSlug: env.AUTH_APP_SLUG ?? "drive",
      jwksUrl: env.AUTH_JWKS_URL ?? `${baseUrl}/.well-known/jwks.json`,
      issuer: env.AUTH_ISSUER ?? baseUrl,
    },
    mongo: {
      uri: env.MONGODB_URI || undefined,
      uriParam: env.MONGODB_URI_PARAM || undefined,
      dbName: env.MONGODB_DB ?? "clang-drive",
    },
    filesBucket: env.FILES_BUCKET || undefined,
    processingQueueUrl: env.PROCESSING_QUEUE_URL || undefined,
    ai: {
      enabled: env.AI_ENRICHMENT === "on",
      apiKeyParam: env.ANTHROPIC_API_KEY_PARAM || undefined,
      model: env.AI_MODEL || "claude-haiku-5-5",
      monthlyCallLimit: Number(env.AI_MONTHLY_CALL_LIMIT) > 0 ? Number(env.AI_MONTHLY_CALL_LIMIT) : 3000,
    },
    awsRegion: env.AWS_REGION ?? "us-west-2",
  };
}

function trimSlash(s: string): string {
  return s.replace(/\/+$/, "");
}

function parseList(value: string): string[] {
  return value
    .split(",")
    .map((s) => trimSlash(s.trim()))
    .filter(Boolean);
}
