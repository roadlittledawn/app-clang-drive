// @vitest-environment jsdom
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Wordmark } from "./wordmark";

describe("Wordmark", () => {
  it("is readable text named Clang Drive", () => {
    render(<Wordmark className="text-2xl" />);
    const mark = screen.getByText("Clang Drive");
    expect(mark.className).toContain("wordmark");
    expect(mark.className).toContain("text-2xl");
  });
});
