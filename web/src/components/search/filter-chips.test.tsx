// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FilterChips } from "./filter-chips";

afterEach(cleanup);

const people = [{ email: "mom@example.com", name: "Mom" }];
const setup = (q: string, ignored: string[] = []) => {
  const onChange = vi.fn();
  render(<FilterChips q={q} onChange={onChange} drives={["My Files", "Family"]} people={people} ignored={ignored} />);
  return { onChange, user: userEvent.setup() };
};

describe("FilterChips (chips ↔ mini-syntax)", () => {
  it("writes a type token when a type is picked", async () => {
    const { onChange, user } = setup("grandma");
    await user.click(screen.getByRole("button", { name: "Type" }));
    await user.click(screen.getByRole("menuitemradio", { name: "PDFs" }));
    expect(onChange).toHaveBeenCalledWith("type:pdf grandma");
  });

  it("reads typed tokens back as chosen filters", async () => {
    const { user } = setup('type:pdf owner:mom@example.com in:family after:2019 cake');
    const type = screen.getByRole("button", { name: "PDFs" });
    expect(type.getAttribute("aria-haspopup")).toBe("menu");
    expect(screen.getByRole("button", { name: "Added by Mom" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "In family" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "After 2019" })).toBeTruthy();
    await user.click(type);
    expect(screen.getByRole("menuitemradio", { name: "PDFs" }).getAttribute("aria-checked")).toBe("true");
    expect(screen.getByRole("menuitemradio", { name: "Any type" }).getAttribute("aria-checked")).toBe("false");
  });

  it("quotes a drive with spaces and picks people by email", async () => {
    const { onChange, user } = setup("cake");
    await user.click(screen.getByRole("button", { name: "Location" }));
    await user.click(screen.getByRole("menuitemradio", { name: "My Files" }));
    expect(onChange).toHaveBeenLastCalledWith('in:"My Files" cake');
    await user.click(screen.getByRole("button", { name: "Added by" }));
    await user.click(screen.getByRole("menuitemradio", { name: "Mom" }));
    expect(onChange).toHaveBeenLastCalledWith("owner:mom@example.com cake");
  });

  it("clears a filter from its menu or its chip", async () => {
    const { onChange, user } = setup("type:video owner:me party");
    await user.click(screen.getByRole("button", { name: "Videos" }));
    await user.click(screen.getByRole("menuitemradio", { name: "Any type" }));
    expect(onChange).toHaveBeenLastCalledWith("owner:me party");
    await user.click(screen.getByRole("button", { name: "Remove filter: Added by me" }));
    expect(onChange).toHaveBeenLastCalledWith("type:video party");
  });

  it("sets a date range as after and before together", async () => {
    const { onChange, user } = setup("holiday");
    await user.click(screen.getByRole("button", { name: "Modified" }));
    await user.click(screen.getByRole("menuitemradio", { name: "Last year" }));
    const y = new Date().getFullYear();
    expect(onChange).toHaveBeenLastCalledWith(`after:${y - 1} before:${y} holiday`);
  });

  it("shows tokens the API couldn't use, and lets you remove them", async () => {
    const { onChange, user } = setup("type:banana cake", ["type:banana"]);
    expect(screen.queryByRole("button", { name: /Remove filter/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: /Remove type:banana/ }));
    expect(onChange).toHaveBeenCalledWith("cake");
  });

  it("closes the menu with Escape and returns focus", async () => {
    const { user } = setup("");
    const toggle = screen.getByRole("button", { name: "Type" });
    await user.click(toggle);
    expect(document.activeElement?.getAttribute("role")).toBe("menuitemradio");
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement?.textContent).toBe("Folders");
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(toggle);
  });
});
