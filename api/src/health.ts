import { HeadBucketCommand, type S3Client } from "@aws-sdk/client-s3";
import type { Db } from "mongodb";

export type CheckResult = "ok" | "error" | "skipped";

export interface HealthReport {
  ok: boolean;
  checks: { db: CheckResult; s3: CheckResult };
}

export interface HealthDeps {
  db?: () => Promise<Db>;
  s3?: { client: Pick<S3Client, "send">; bucket: string };
  timeoutMs?: number;
}

async function within<T>(p: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("timeout")), ms);
  });
  try {
    return await Promise.race([p, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

async function check(run: (() => Promise<unknown>) | undefined, ms: number): Promise<CheckResult> {
  if (!run) return "skipped";
  try {
    await within(run(), ms);
    return "ok";
  } catch {
    return "error";
  }
}

/** Pings MongoDB and the files bucket. Unconfigured dependencies are "skipped", not failures. */
export async function healthReport(deps: HealthDeps): Promise<HealthReport> {
  const ms = deps.timeoutMs ?? 3000;
  const db = deps.db;
  const s3 = deps.s3;
  const [dbResult, s3Result] = await Promise.all([
    check(db && (async () => (await db()).command({ ping: 1 })), ms),
    check(s3 && (() => s3.client.send(new HeadBucketCommand({ Bucket: s3.bucket }))), ms),
  ]);
  return { ok: dbResult !== "error" && s3Result !== "error", checks: { db: dbResult, s3: s3Result } };
}
