// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SEARCH_DEBOUNCE_MS, TopBar } from "./top-bar";

const nav = vi.hoisted(() => ({ pathname: "/", search: "", replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace, push: nav.push }),
  usePathname: () => nav.pathname,
  useSearchParams: () => new URLSearchParams(nav.search),
}));
vi.mock("./account-menu", () => ({ AccountMenu: () => null }));

const renderBar = () => {
  const client = new QueryClient();
  const view = render(
    <QueryClientProvider client={client}>
      <TopBar />
    </QueryClientProvider>,
  );
  return {
    input: screen.getByRole("searchbox") as HTMLInputElement,
    rerender: () =>
      view.rerender(
        <QueryClientProvider client={client}>
          <TopBar />
        </QueryClientProvider>,
      ),
  };
};

beforeEach(() => {
  vi.useFakeTimers();
  Object.assign(nav, { pathname: "/", search: "" });
  nav.replace.mockClear();
  nav.push.mockClear();
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("TopBar search", () => {
  it("opens the search page once typing pauses", () => {
    const { input } = renderBar();
    fireEvent.change(input, { target: { value: "gra" } });
    fireEvent.change(input, { target: { value: "grandma" } });
    expect(nav.push).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS));
    expect(nav.push).toHaveBeenCalledExactlyOnceWith("/search?q=grandma");
  });

  it("replaces the query while on the search page, and searches at once on Enter", () => {
    Object.assign(nav, { pathname: "/search", search: "q=gr" });
    const { input } = renderBar();
    expect(input.value).toBe("gr");
    fireEvent.change(input, { target: { value: "grandma" } });
    fireEvent.submit(input.closest("form")!);
    expect(nav.replace).toHaveBeenCalledExactlyOnceWith("/search?q=grandma");
    act(() => vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS));
    expect(nav.replace).toHaveBeenCalledTimes(1);
    expect(nav.push).not.toHaveBeenCalled();
  });

  it("follows the URL when a filter chip changes it, but not its own navigation", () => {
    Object.assign(nav, { pathname: "/search", search: "q=cake" });
    const { input, rerender } = renderBar();
    nav.search = "q=type%3Apdf%20cake";
    rerender();
    expect(input.value).toBe("type:pdf cake");

    fireEvent.change(input, { target: { value: "type:pdf cakes" } });
    act(() => vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS));
    fireEvent.change(input, { target: { value: "type:pdf cakes and" } });
    nav.search = "q=type%3Apdf%20cakes"; // its own navigation lands while you keep typing
    rerender();
    expect(input.value).toBe("type:pdf cakes and");
  });

  it("clears with Escape, and leaving search empties the box", () => {
    Object.assign(nav, { pathname: "/search", search: "q=cake" });
    const { input, rerender } = renderBar();
    fireEvent.keyDown(input, { key: "Escape" });
    expect(input.value).toBe("");
    act(() => vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS));
    expect(nav.replace).toHaveBeenLastCalledWith("/search");
    nav.search = "";
    rerender();

    Object.assign(nav, { pathname: "/search", search: "q=pie" });
    rerender();
    expect(input.value).toBe("pie");
    Object.assign(nav, { pathname: "/drive/d1", search: "item=f1" });
    rerender();
    expect(input.value).toBe("");
  });

  it("focuses with / unless you're typing somewhere", () => {
    const { input } = renderBar();
    fireEvent.keyDown(window, { key: "/" });
    expect(document.activeElement).toBe(input);
  });
});

describe("TopBar search on phones", () => {
  it("opens under the bar from the search button, focused, and closes with the button or Escape", () => {
    const { input } = renderBar();
    const button = screen.getByRole("button", { name: "Search" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    expect(input.closest("form")!.className).toMatch(/(^| )hidden( |$)/);

    act(() => button.click());
    expect(button.getAttribute("aria-expanded")).toBe("true");
    expect(button.getAttribute("aria-label")).toBe("Close search");
    expect(input.closest("form")!.className).not.toMatch(/(^| )hidden( |$)/);
    expect(document.activeElement).toBe(input);

    act(() => button.click());
    expect(button.getAttribute("aria-expanded")).toBe("false");

    act(() => button.click());
    fireEvent.keyDown(input, { key: "Escape" });
    expect(button.getAttribute("aria-expanded")).toBe("false");
  });

  it("stays open on the search page", () => {
    Object.assign(nav, { pathname: "/search", search: "q=grandma" });
    const { input } = renderBar();
    const button = screen.getByRole("button", { name: "Search" });
    expect(button.getAttribute("aria-expanded")).toBe("true");
    act(() => button.click());
    expect(document.activeElement).toBe(input);
    expect(button.getAttribute("aria-expanded")).toBe("true");
  });
});
