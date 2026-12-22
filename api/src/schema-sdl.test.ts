import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { printSdl } from "./schema-sdl.js";

describe("schema.graphql", () => {
  it("matches the schema the API serves (run `npm run schema -w api` after changing it)", () => {
    const committed = readFileSync(new URL("../schema.graphql", import.meta.url), "utf8");
    expect(committed).toBe(printSdl());
  });
});
