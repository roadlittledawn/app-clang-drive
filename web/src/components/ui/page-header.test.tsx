// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { PageHeader } from "./page-header";

afterEach(cleanup);

it("lets its actions wrap on narrow screens", () => {
  render(<PageHeader title="Family" actions={<button type="button">Upload</button>} />);
  // jsdom has no layout: check the class that lets the row wrap.
  expect(screen.getByRole("button", { name: "Upload" }).parentElement!.className.split(" ")).toContain("flex-wrap");
});
