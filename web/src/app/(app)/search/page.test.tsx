// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import SearchPage from "./page";

const nav = vi.hoisted(() => ({ search: "", replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
  usePathname: () => "/search",
  useSearchParams: () => new URLSearchParams(nav.search),
}));
const api = vi.hoisted(() => ({ gql: vi.fn() }));
vi.mock("@/lib/api/graphql", async (orig) => ({ ...(await orig<object>()), gql: api.gql }));

const results = (names: string[], ignored: string[] = []) => ({
  search: {
    text: "",
    applied: { ignored },
    nextCursor: null,
    hits: names.map((name, i) => ({
      driveName: "My Files",
      highlights: [],
      item: { id: `i${i}`, kind: "FILE", name, driveId: "d1", parentId: null, category: "pdf", size: 10, modifiedAt: "2026-01-01T00:00:00Z", uploaderName: "Me", path: [], drive: { myRole: "OWNER" } },
    })),
  },
});

/** Answers each query by its operation name. */
function answer(search: ReturnType<typeof results>) {
  api.gql.mockImplementation((doc: { toString(): string }) => {
    const text = doc.toString();
    if (text.includes("query Search")) return Promise.resolve(search);
    if (text.includes("query Drives")) {
      return Promise.resolve({
        drives: [
          { id: "d1", kind: "PERSONAL", name: "", myRole: "OWNER", members: [] },
          { id: "d2", kind: "SHARED", name: "Family", myRole: "EDITOR", members: [{ person: { id: "mom", name: "Mom", email: "mom@example.com" } }, { person: { id: "me", name: "Me", email: "me@example.com" } }] },
        ],
      });
    }
    if (text.includes("query Me")) return Promise.resolve({ me: { id: "me", email: "me@example.com", name: "Me", isAdmin: false } });
    return Promise.reject(new Error(`unexpected ${text.slice(0, 40)}`));
  });
}

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SearchPage />
    </QueryClientProvider>,
  );

beforeEach(() => {
  nav.search = "";
  nav.replace.mockReset();
  api.gql.mockReset();
});
afterEach(cleanup);

describe("Search page", () => {
  it("teaches the syntax before there's a query, without calling search", async () => {
    answer(results([]));
    renderPage();
    expect(await screen.findByText("Search everything you can open")).toBeTruthy();
    expect(api.gql.mock.calls.some(([d]) => String(d).includes("query Search"))).toBe(false);
  });

  it("shows results for the query in the URL, with the words as the title", async () => {
    nav.search = "q=type%3Apdf%20tax";
    answer(results(["Tax Return 2024.pdf", "W-2 2024.pdf"]));
    renderPage();
    expect(await screen.findByRole("link", { name: /Tax Return 2024\.pdf/ })).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("“tax”");
    expect(screen.getByRole("status").textContent).toBe("2 results");
    const call = api.gql.mock.calls.find(([d]) => String(d).includes("query Search"))!;
    expect(call[1]).toEqual({ q: "type:pdf tax", after: null });
  });

  it("puts a chip's filter into the URL, offering the people in your drives", async () => {
    nav.search = "q=tax";
    answer(results(["Tax Return 2024.pdf"]));
    renderPage();
    await screen.findByRole("link", { name: /Tax Return/ });
    await userEvent.click(screen.getByRole("button", { name: "Added by" }));
    expect(screen.queryByRole("menuitemradio", { name: "Me" })).toBeTruthy();
    await userEvent.click(screen.getByRole("menuitemradio", { name: "Mom" }));
    expect(nav.replace).toHaveBeenCalledWith("/search?q=owner%3Amom%40example.com%20tax");
  });

  it("says when nothing matched, and points at the filters", async () => {
    nav.search = "q=owner%3Ame%20zeppelin";
    answer(results([]));
    renderPage();
    expect(await screen.findByText("Nothing matched")).toBeTruthy();
    expect(screen.getByText(/remove one to see more/)).toBeTruthy();
  });
});
