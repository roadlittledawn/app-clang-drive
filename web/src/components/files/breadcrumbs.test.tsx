// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it } from "vitest";
import { Breadcrumbs } from "./breadcrumbs";

const crumbs = ["Family", "Photos", "1990s", "Christmas", "Tree"].map((label, i) => ({ label, href: `/c/${i}` }));

describe("Breadcrumbs", () => {
  afterEach(cleanup);

  it("links ancestors and marks the current folder", () => {
    render(<Breadcrumbs crumbs={crumbs.slice(0, 3)} />);
    const nav = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(within(nav).getAllByRole("link").map((a) => a.textContent)).toEqual(["Family", "Photos"]);
    expect(within(nav).getByText("1990s").getAttribute("aria-current")).toBe("page");
  });

  it("collapses the middle of a long path until asked", async () => {
    render(<Breadcrumbs crumbs={crumbs} />);
    expect(screen.queryByText("Photos")).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Show full path" }));
    expect(screen.getByText("Photos")).toBeTruthy();
    expect(screen.getByText("1990s")).toBeTruthy();
  });
});
