import { describe, expect, it } from "vitest";
import { parseSort, toggleSort, withSort } from "./sort";

describe("sort in the URL", () => {
  it("parses known values and falls back to name ascending", () => {
    expect(parseSort(new URLSearchParams("sort=modified&dir=desc"))).toEqual({ field: "MODIFIED", direction: "DESC" });
    expect(parseSort(new URLSearchParams("sort=bogus&dir=sideways"))).toEqual({ field: "NAME", direction: "ASC" });
    expect(parseSort(new URLSearchParams())).toEqual({ field: "NAME", direction: "ASC" });
  });

  it("writes only non-default values and keeps other params", () => {
    expect(withSort(new URLSearchParams("q=x"), { field: "SIZE", direction: "DESC" }).toString()).toBe("q=x&sort=size&dir=desc");
    expect(withSort(new URLSearchParams("sort=size&dir=desc"), { field: "NAME", direction: "ASC" }).toString()).toBe("");
  });

  it("flips the same column and starts new ones in their natural direction", () => {
    expect(toggleSort({ field: "NAME", direction: "ASC" }, "NAME")).toEqual({ field: "NAME", direction: "DESC" });
    expect(toggleSort({ field: "NAME", direction: "ASC" }, "MODIFIED")).toEqual({ field: "MODIFIED", direction: "DESC" });
    expect(toggleSort({ field: "SIZE", direction: "DESC" }, "TYPE")).toEqual({ field: "TYPE", direction: "ASC" });
  });
});
