import { describe, expect, it } from "vitest";
import { createS3Client, FileStore } from "./store.js";

const store = new FileStore(
  createS3Client({ region: "us-west-2" }),
  "bucket",
);
process.env.AWS_ACCESS_KEY_ID ??= "test";
process.env.AWS_SECRET_ACCESS_KEY ??= "test";

describe("presigned download URLs", () => {
  it("name the response type and disposition, and expire in 15 minutes", async () => {
    const url = new URL(await store.presignGet("k", { contentType: "image/jpeg", contentDisposition: `inline; filename="a.jpg"` }));
    expect(url.searchParams.get("response-content-type")).toBe("image/jpeg");
    expect(url.searchParams.get("response-content-disposition")).toBe(`inline; filename="a.jpg"`);
    expect(url.searchParams.get("response-cache-control")).toBe("private, max-age=900");
    expect(url.searchParams.get("X-Amz-Expires")).toBe("900");
  });
});

describe("presigned upload URLs", () => {
  it("carry no precomputed checksum, which S3 would check against the browser's bytes", async () => {
    for (const url of [await store.presignPut("k", "text/plain", 11), await store.presignPart("k", "u", 1)]) {
      const keys = [...new URL(url).searchParams.keys()].map((k) => k.toLowerCase());
      expect(keys.filter((k) => k.includes("checksum"))).toEqual([]);
    }
  });

  it("sign the content length, so the browser can only send the declared size", async () => {
    const url = new URL(await store.presignPut("k", "text/plain", 11));
    expect(url.searchParams.get("X-Amz-SignedHeaders")?.split(";")).toContain("content-length");
    expect(url.searchParams.get("X-Amz-Expires")).toBe("900");
  });
});
