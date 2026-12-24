// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SEARCH_DEBOUNCE_MS, TopBar } from "./top-bar";
import { expectAccessible } from "@/test/axe";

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

  it("replaces the query while on the search page, and searches at once on Enter", async () => {
    Object.assign(nav, { pathname: "/search", search: "q=gr" });
    const { input } = renderBar();
    expect(input.value).toBe("gr");
    fireEvent.change(input, { target: { value: "grandma" } });
    fireEvent.submit(input.closest("form")!);
    expect(nav.replace).toHaveBeenCalledExactlyOnceWith("/search?q=grandma");
    act(() => vi.advanceTimersByTime(SEARCH_DEBOUNCE_MS));
    expect(nav.replace).toHaveBeenCalledTimes(1);
    expect(nav.push).not.toHaveBeenCalled();
    await expectAccessible();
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
  // jsdom applies no CSS: check the class that hides the field below the md breakpoint.
  const hiddenOnPhones = (input: HTMLInputElement) => /(^| )hidden( |$)/.test(input.closest("form")!.className);

  it("leaves search to the bottom bar's tab outside the search page", () => {
    const { input } = renderBar();
    expect(hiddenOnPhones(input)).toBe(true);
    expect(screen.queryByRole("button", { name: /search/i })).toBeNull();
  });

  it("shows the field on the search page, focused when it's empty", () => {
    Object.assign(nav, { pathname: "/search", search: "" });
    const { input } = renderBar();
    expect(hiddenOnPhones(input)).toBe(false);
    expect(document.activeElement).toBe(input);
  });
});
