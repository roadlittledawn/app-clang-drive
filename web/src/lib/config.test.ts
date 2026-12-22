import { describe, expect, it } from "vitest";
import { apiUrl } from "./config";

describe("apiUrl", () => {
  it("defaults to the local api", () => {
    expect(apiUrl({})).toBe("http://localhost:4100");
  });

  it("strips trailing slashes", () => {
    expect(apiUrl({ NEXT_PUBLIC_API_URL: "https://api.drive.clintonlangosch.com/" })).toBe(
      "https://api.drive.clintonlangosch.com",
    );
  });
});
