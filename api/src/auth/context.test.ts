import { describe, expect, it } from "vitest";
import { toAuthContext } from "./context.js";
import type { Claims } from "./verify.js";

const base: Claims = { sub: "u1", email: "a@b.c", name: null, apps: { drive: ["user"] } };

describe("toAuthContext", () => {
  it("flags API-key tokens", () => {
    expect(toAuthContext({ ...base, amr: ["api_key"] }, ["user"], "bearer").viaApiKey).toBe(true);
    expect(toAuthContext(base, ["user"], "cookie").viaApiKey).toBe(false);
  });

  it("derives isAdmin from the app roles", () => {
    expect(toAuthContext(base, ["admin"], "cookie").isAdmin).toBe(true);
    expect(toAuthContext(base, ["user"], "cookie").isAdmin).toBe(false);
  });
});
