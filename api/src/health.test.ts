import { MongoMemoryServer } from "mongodb-memory-server";
import { MongoClient } from "mongodb";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { healthReport } from "./health.js";

describe("healthReport", () => {
  let mongod: MongoMemoryServer;
  let client: MongoClient;

  beforeAll(async () => {
    mongod = await MongoMemoryServer.create();
    client = await MongoClient.connect(mongod.getUri());
  });

  afterAll(async () => {
    await client.close();
    await mongod.stop();
  });

  const s3ok = { client: { send: vi.fn(async () => ({})) }, bucket: "b" };

  it("skips unconfigured dependencies", async () => {
    expect(await healthReport({})).toEqual({ ok: true, checks: { db: "skipped", s3: "skipped" } });
  });

  it("is ok when the database and bucket answer", async () => {
    const report = await healthReport({ db: async () => client.db("h"), s3: s3ok });
    expect(report).toEqual({ ok: true, checks: { db: "ok", s3: "ok" } });
    expect(s3ok.client.send).toHaveBeenCalledOnce();
  });

  it("fails when the database can't be reached", async () => {
    const report = await healthReport({ db: () => Promise.reject(new Error("down")), s3: s3ok });
    expect(report).toEqual({ ok: false, checks: { db: "error", s3: "ok" } });
  });

  it("fails when the bucket check errors", async () => {
    const s3 = { client: { send: vi.fn(async () => Promise.reject(new Error("403"))) }, bucket: "b" };
    expect((await healthReport({ s3 })).checks.s3).toBe("error");
  });

  it("times out a hanging dependency", async () => {
    const report = await healthReport({ db: () => new Promise(() => {}), timeoutMs: 50 });
    expect(report.checks.db).toBe("error");
  });
});
