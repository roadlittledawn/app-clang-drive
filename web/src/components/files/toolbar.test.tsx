// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Toolbar } from "./toolbar";

describe("Toolbar layout", () => {
  afterEach(cleanup);

  it("stacks the sort and view groups in narrow containers and puts them on one line from 24rem", () => {
    render(<Toolbar sort={{ field: "NAME", direction: "ASC" }} onSort={vi.fn()} layout="list" onLayout={vi.fn()} />);
    const sort = screen.getByRole("group", { name: "Sort" });
    const view = screen.getByRole("group", { name: "View" });
    const row = sort.parentElement!;
    expect(view.parentElement).toBe(row);
    // jsdom has no layout engine, so check the classes that produce it: a column by default, a row
    // once the toolbar's container reaches the @sm breakpoint (24rem).
    expect(row.className).toMatch(/(^| )flex-col( |$)/);
    expect(row.className).toContain("@sm:flex-row");
    expect(row.parentElement!.className).toContain("@container");
  });
});
