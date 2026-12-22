import { describe, expect, it } from "vitest";
import { apiUrl } from "./config";

describe("apiUrl", () => {
  it("defaults to the local api", () => {
    expect(apiUrl(undefined)).toBe("http://localhost:4100");
  });

  it("strips trailing slashes", () => {
    expect(apiUrl("https://api.drive.clintonlangosch.com/")).toBe("https://api.drive.clintonlangosch.com");
  });
});
