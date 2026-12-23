import { describe, expect, it, vi } from "vitest";
import { LinkUnavailableError, NotInLinkError, publicApi, RateLimitedError } from "./public";

const respond = (status: number, body: unknown) => vi.fn<typeof fetch>(() => Promise.resolve(new Response(JSON.stringify(body), { status })));

describe("publicApi", () => {
  it("calls the link's routes without credentials", async () => {
    const f = respond(200, { items: [] });
    await publicApi("tok", f).list("f1", "c1");
    expect(f).toHaveBeenCalledWith("http://localhost:4100/public/tok/list?folderId=f1&after=c1", { credentials: "omit", cache: "no-store" });
    await publicApi("tok", f).url("i1", true);
    expect(f.mock.calls[1]![0]).toBe("http://localhost:4100/public/tok/url/i1?inline=1");
    await publicApi("tok", f).zipManifest(undefined, "c2");
    expect(f.mock.calls[2]![0]).toBe("http://localhost:4100/public/tok/zipManifest?after=c2");
  });

  it("tells unavailable links, missing items and rate limits apart", async () => {
    await expect(publicApi("t", respond(404, { error: "unavailable" })).meta()).rejects.toBeInstanceOf(LinkUnavailableError);
    await expect(publicApi("t", respond(404, { error: "not_found" })).list("x")).rejects.toBeInstanceOf(NotInLinkError);
    const limited = publicApi("t", respond(429, { error: "rate_limited", retryAfter: 30 })).meta();
    await expect(limited).rejects.toBeInstanceOf(RateLimitedError);
    await expect(limited).rejects.toMatchObject({ retryAfter: 30 });
  });
});
