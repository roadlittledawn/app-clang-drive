import { describe, expect, it } from "vitest";
import { formatBytes, formatModified } from "./format";

describe("formatBytes", () => {
  it("uses binary units with sensible precision", () => {
    expect(formatBytes(0)).toBe("0 B");
    expect(formatBytes(1023)).toBe("1023 B");
    expect(formatBytes(1536)).toBe("1.5 KB");
    expect(formatBytes(25 * 1024 * 1024)).toBe("25 MB");
    expect(formatBytes(3.25 * 1024 ** 3)).toBe("3.3 GB");
    expect(formatBytes(null)).toBe("—");
  });
});

describe("formatModified", () => {
  const now = new Date(2026, 11, 22, 18, 0);
  it("shows the time today, the day this year, and the year before that", () => {
    expect(formatModified(new Date(2026, 11, 22, 15, 42).toISOString(), now)).toBe("3:42 PM");
    expect(formatModified(new Date(2026, 2, 4, 9).toISOString(), now)).toBe("Mar 4");
    expect(formatModified(new Date(2019, 2, 4, 9).toISOString(), now)).toBe("Mar 4, 2019");
  });
});
