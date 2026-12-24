import { ObjectId } from "mongodb";
import { describe, expect, it } from "vitest";
import { isServingLatest } from "./apply.js";
import { buildSearchPipeline, type SearchSpec } from "./query.js";

const id = (n: number) => new ObjectId(n.toString(16).padStart(24, "0"));
const base: SearchSpec = {
  text: "grandma recipes",
  driveIds: [id(1), id(2)],
  sharedRootIds: [],
  filters: {},
  now: new Date("2026-06-01T00:00:00Z"),
  limit: 25,
};

describe("buildSearchPipeline", () => {
  // The query's shape and boosts, as documented in docs/architecture.md ("Search"). A change here is
  // a ranking change: check it against the relevance fixture (src/__tests__/search.test.ts).
  it("weighs every field and filters by access", () => {
    expect(buildSearchPipeline(base)).toMatchSnapshot();
  });

  it("adds user filters and shares, and lists newest first without words", () => {
    expect(
      buildSearchPipeline({
        ...base,
        text: "",
        sharedRootIds: [id(9)],
        filters: {
          categories: ["pdf"],
          kind: "file",
          uploaderIds: ["mom"],
          inDriveIds: [id(2)],
          folderId: id(3),
          modifiedFrom: new Date("2019-01-01T00:00:00Z"),
          modifiedBefore: new Date("2020-01-01T00:00:00Z"),
        },
        after: "token",
      }),
    ).toMatchSnapshot();
  });

  it("keeps recency out of the clauses that decide a match", () => {
    const search = buildSearchPipeline(base)[0]!.$search;
    expect(search.compound.must[0].compound.minimumShouldMatch).toBe(1);
    expect(search.compound.must[0].compound.should.some((c: object) => "near" in c)).toBe(false);
    expect(search.compound.should.map((c: object) => Object.keys(c)[0])).toEqual(["near"]);
  });
});

describe("isServingLatest", () => {
  it("waits for the latest definition on every node", () => {
    expect(isServingLatest(undefined)).toBe(false);
    expect(isServingLatest({ status: "BUILDING", queryable: false })).toBe(false);
    expect(isServingLatest({ status: "READY", queryable: true })).toBe(true);
    const updating = { status: "READY", queryable: true, latestDefinitionVersion: { version: 2 } };
    expect(isServingLatest({ ...updating, statusDetail: [{ mainIndex: { status: "READY", definitionVersion: { version: 1 } } }] })).toBe(false);
    expect(isServingLatest({ ...updating, statusDetail: [{ mainIndex: { status: "READY", definitionVersion: { version: 2 } } }] })).toBe(true);
  });
});
