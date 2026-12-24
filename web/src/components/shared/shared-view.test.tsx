// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SharedView } from "./shared-view";
import { expectAccessible } from "@/test/axe";

const nav = vi.hoisted(() => ({ replace: vi.fn(), search: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
  usePathname: () => "/shared",
  useSearchParams: () => new URLSearchParams(nav.search),
}));
const api = vi.hoisted(() => ({ gql: vi.fn() }));
vi.mock("@/lib/api/graphql", async (orig) => ({ ...(await orig<object>()), gql: api.gql }));

const entry = (id: string, name: string, kind: "FILE" | "FOLDER", by: string, role = "VIEWER") => ({
  role,
  sharedAt: new Date(Date.now() - 3600_000).toISOString(),
  sharedBy: { id: by.toLowerCase(), name: by, email: `${by.toLowerCase()}@example.com` },
  item: { id, kind, name, driveId: "d1", size: kind === "FILE" ? 2048 : null, ext: null, category: kind === "FILE" ? "image" : null, modifiedAt: "2026-12-01T00:00:00.000Z" },
});

function respond(pages: { entries: ReturnType<typeof entry>[]; nextCursor: string | null }[]) {
  api.gql.mockImplementation((doc: unknown, vars: Record<string, unknown>) => {
    if (String(doc).includes("query SharedWithMe")) return Promise.resolve({ sharedWithMe: vars.after ? pages[1] : pages[0] });
    return new Promise(() => {});
  });
}

const renderView = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <SharedView />
    </QueryClientProvider>,
  );

beforeEach(() => {
  nav.search = "";
  nav.replace.mockReset();
});
afterEach(() => {
  cleanup();
  api.gql.mockReset();
});

describe("SharedView (R31)", () => {
  it("lists what's shared, with who shared it, when and the role", async () => {
    respond([{ entries: [entry("p1", "Photos", "FOLDER", "Mom", "EDITOR"), entry("f1", "Beach.jpg", "FILE", "Dad")], nextCursor: null }]);
    renderView();
    const list = await screen.findByRole("list", { name: "Shared with you" });
    const rows = within(list).getAllByRole("listitem");
    expect(rows[0]!.textContent).toContain("Photos");
    expect(rows[0]!.textContent).toMatch(/Mom shared .* · Editor/);
    expect(within(rows[0]!).getByRole("link").getAttribute("href")).toBe("/drive/d1/folder/p1");
    expect(rows[1]!.textContent).toMatch(/Dad shared .* · Viewer/);
    expect(rows[1]!.textContent).toContain("2.0 KB");
    await expectAccessible();
  });

  it("opens a file's details on click and its preview on double-click", async () => {
    const user = userEvent.setup();
    respond([{ entries: [entry("f1", "Beach.jpg", "FILE", "Dad")], nextCursor: null }]);
    renderView();
    const row = await screen.findByRole("button", { name: /Beach\.jpg/ });
    await user.click(row);
    expect(nav.replace).toHaveBeenLastCalledWith("/shared?item=f1", { scroll: false });
    await user.dblClick(row);
    expect(nav.replace).toHaveBeenLastCalledWith("/shared?preview=f1", { scroll: false });
  });

  it("shows more", async () => {
    const user = userEvent.setup();
    respond([
      { entries: [entry("f1", "Beach.jpg", "FILE", "Dad")], nextCursor: "c1" },
      { entries: [entry("f2", "Lake.jpg", "FILE", "Mom")], nextCursor: null },
    ]);
    renderView();
    await user.click(await screen.findByRole("button", { name: "Show more" }));
    expect(await screen.findByText("Lake.jpg")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Show more" })).toBeNull();
  });

  it("says so when nothing's shared yet", async () => {
    respond([{ entries: [], nextCursor: null }]);
    renderView();
    expect(await screen.findByText("Nothing shared with you yet")).toBeTruthy();
  });
});
