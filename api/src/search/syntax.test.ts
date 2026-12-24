import { describe, expect, it } from "vitest";
import { parseDate, parseQuery } from "./syntax.js";

describe("parseQuery", () => {
  it("takes filters out of the text", () => {
    expect(parseQuery('tax return type:pdf owner:mom in:"Family Photos" after:2019 before:2020-06')).toEqual({
      text: "tax return",
      categories: ["pdf"],
      owner: "mom",
      drive: "Family Photos",
      modifiedFrom: new Date("2019-01-01T00:00:00Z"),
      modifiedBefore: new Date("2020-06-01T00:00:00Z"),
      ignored: [],
    });
  });

  it("knows the names people use for types, and folders", () => {
    expect(parseQuery("type:photos type:Excel").categories).toEqual(["image", "spreadsheet"]);
    expect(parseQuery("type:image type:jpg").categories).toEqual(["image"]);
    expect(parseQuery("type:folder").kind).toBe("folder");
  });

  it("sets aside invalid filters instead of searching for them", () => {
    const p = parseQuery("type:banana after:soon owner: report");
    expect(p.text).toBe("owner: report");
    expect(p.ignored).toEqual(["type:banana", "after:soon"]);
  });

  it("only reads filters at the start of a word", () => {
    expect(parseQuery("mailto:type:pdf").text).toBe("mailto:type:pdf");
    expect(parseQuery("TYPE:PDF").categories).toEqual(["pdf"]);
  });
});

describe("parseDate", () => {
  it("reads a year, month or day as its start", () => {
    expect(parseDate("2019")).toEqual(new Date("2019-01-01T00:00:00Z"));
    expect(parseDate("2019-6")).toEqual(new Date("2019-06-01T00:00:00Z"));
    expect(parseDate("2019-06-15")).toEqual(new Date("2019-06-15T00:00:00Z"));
  });

  it("rejects dates that don't exist", () => {
    expect(parseDate("2019-02-30")).toBeUndefined();
    expect(parseDate("2019-13")).toBeUndefined();
    expect(parseDate("June")).toBeUndefined();
  });
});
