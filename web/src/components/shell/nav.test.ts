import { describe, expect, it } from "vitest";
import { initials } from "@/lib/hooks/drives";
import { isActive } from "./nav";

describe("isActive", () => {
  it("matches the page and pages under it", () => {
    expect(isActive("/drive/abc", "/drive/abc")).toBe(true);
    expect(isActive("/drive/abc/folder/x", "/drive/abc")).toBe(true);
    expect(isActive("/drive/abcdef", "/drive/abc")).toBe(false);
  });

  it("treats / as Recent only", () => {
    expect(isActive("/", "/")).toBe(true);
    expect(isActive("/trash", "/")).toBe(false);
  });
});

describe("initials", () => {
  it("uses first and last names, a single name, or the email", () => {
    expect(initials("Clinton Langosch", "c@x.com")).toBe("CL");
    expect(initials("Mary Ann Smith", "m@x.com")).toBe("MS");
    expect(initials("cher", "c@x.com")).toBe("C");
    expect(initials(null, "dave@example.com")).toBe("D");
    expect(initials("  ", "e@x.com")).toBe("E");
  });
});
