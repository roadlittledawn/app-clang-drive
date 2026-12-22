import { describe, expect, it } from "vitest";
import { DEFAULT_API_URL, DEFAULT_AUTH_BASE_URL } from "./config.js";

describe("mcp-server config", () => {
  it("defaults to production endpoints", () => {
    expect(DEFAULT_API_URL).toBe("https://api.drive.clintonlangosch.com");
    expect(DEFAULT_AUTH_BASE_URL).toBe("https://auth.clintonlangosch.com");
  });
});
