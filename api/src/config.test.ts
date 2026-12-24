import { describe, expect, it } from "vitest";
import { loadConfig } from "./config.js";

describe("loadConfig", () => {
  it("defaults to production clang-auth and no external resources", () => {
    const c = loadConfig({});
    expect(c.auth).toEqual({
      baseUrl: "https://auth.clintonlangosch.com",
      appSlug: "drive",
      jwksUrl: "https://auth.clintonlangosch.com/.well-known/jwks.json",
      issuer: "https://auth.clintonlangosch.com",
    });
    expect(c.mongo).toEqual({ uri: undefined, uriParam: undefined, dbName: "clang-drive" });
    expect(c.filesBucket).toBeUndefined();
  });

  it("reads the Lambda settings", () => {
    const c = loadConfig({
      MONGODB_URI_PARAM: "/clang-drive/mongodb-uri",
      FILES_BUCKET: "clang-drive-files-1",
      AWS_REGION: "us-west-2",
      AUTH_BASE_URL: "http://auth.localtest.me:4000/",
    });
    expect(c.mongo.uriParam).toBe("/clang-drive/mongodb-uri");
    expect(c.filesBucket).toBe("clang-drive-files-1");
    expect(c.auth.issuer).toBe("http://auth.localtest.me:4000");
  });
});
