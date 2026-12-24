import { describe, expect, it } from "vitest";
import { chipLabel, datePresets, formatDateValue, quote, removeKeys, removeToken, searchHref, setFilters, textOf, tokensOf } from "./syntax";

describe("tokensOf / textOf", () => {
  it("finds filter tokens, quoted or bare, and leaves the words", () => {
    const q = 'grandma type:pdf in:"Family Photos" recipes after:2019';
    expect(tokensOf(q)).toEqual([
      { key: "type", value: "pdf", raw: "type:pdf" },
      { key: "in", value: "Family Photos", raw: 'in:"Family Photos"' },
      { key: "after", value: "2019", raw: "after:2019" },
    ]);
    expect(textOf(q)).toBe("grandma recipes");
  });

  it("only reads tokens at the start of a word, and skips empty ones", () => {
    expect(tokensOf("mailto:type:pdf owner: x")).toEqual([]);
  });
});

describe("setFilters / removeToken", () => {
  it("puts a filter in front of the words", () => {
    expect(setFilters("grandma recipes", { type: "pdf" })).toBe("type:pdf grandma recipes");
  });

  it("replaces every token for that key, quoting values with spaces", () => {
    expect(setFilters("type:pdf type:image beach", { type: "video" })).toBe("type:video beach");
    expect(setFilters("beach", { in: "My Files" })).toBe('in:"My Files" beach');
  });

  it("removes a key with null, and sets after/before together", () => {
    expect(setFilters("after:2019 before:2020 cake", { after: null, before: null })).toBe("cake");
    expect(setFilters("after:2019 cake", { after: "2025", before: "2026" })).toBe("after:2025 before:2026 cake");
  });

  it("removes one token as written", () => {
    expect(removeToken('a in:"Family Photos" b', 'in:"Family Photos"')).toBe("a b");
    expect(removeToken("a b", "type:pdf")).toBe("a b");
    expect(removeKeys("type:pdf owner:me a", ["owner"])).toBe("type:pdf a");
  });

  it("quotes only when needed", () => {
    expect(quote("Family")).toBe("Family");
    expect(quote('Mom\'s "box"')).toBe('"Mom\'s box"');
  });
});

describe("labels", () => {
  it("names chips the way people say them", () => {
    const people = new Map([["mom@example.com", "Mom"]]);
    expect(chipLabel({ key: "type", value: "PDF", raw: "type:PDF" })).toBe("PDFs");
    expect(chipLabel({ key: "type", value: "jpg", raw: "type:jpg" })).toBe("Type: jpg");
    expect(chipLabel({ key: "owner", value: "me", raw: "owner:me" })).toBe("Added by me");
    expect(chipLabel({ key: "owner", value: "mom@example.com", raw: "" }, people)).toBe("Added by Mom");
    expect(chipLabel({ key: "after", value: "2019-06", raw: "" })).toBe("After Jun 2019");
    expect(chipLabel({ key: "before", value: "2019-06-15", raw: "" })).toBe("Before Jun 15, 2019");
  });

  it("formats date values", () => {
    expect(formatDateValue("2019")).toBe("2019");
    expect(formatDateValue("soon")).toBe("soon");
  });

  it("offers date presets relative to today", () => {
    const p = datePresets(new Date(2026, 11, 22));
    expect(p.map((x) => [x.label, x.after, x.before])).toEqual([
      ["Past 30 days", "2026-11-22", null],
      ["This year", "2026", null],
      ["Last year", "2025", "2026"],
      ["Before 2017", null, "2017"],
    ]);
  });

  it("links to the search page", () => {
    expect(searchHref('in:"My Files" x')).toBe("/search?q=in%3A%22My%20Files%22%20x");
    expect(searchHref("  ")).toBe("/search");
  });
});
