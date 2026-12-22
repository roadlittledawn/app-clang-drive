import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// Tailwind 4 gives buttons the default arrow cursor. Every clickable control must show the pointer.
describe("cursor", () => {
  const css = readFileSync(new URL("./globals.css", import.meta.url), "utf8");

  it("gives buttons, selects and other controls the pointer, and disabled ones not-allowed", () => {
    const pointer = /:where\(([^)]*)\):not\(:disabled[^{]*\{\s*cursor: pointer;/.exec(css);
    expect(pointer).not.toBeNull();
    for (const sel of ["button", '[role="button"]', "select", "summary"]) expect(pointer![1]).toContain(sel);
    expect(css).toMatch(/:is\(:disabled, \[aria-disabled="true"\]\) \{\s*cursor: not-allowed;/);
  });
});
