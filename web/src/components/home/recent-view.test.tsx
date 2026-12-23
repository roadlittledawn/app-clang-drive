// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RecentView } from "./recent-view";
import { expectAccessible } from "@/test/axe";

const nav = vi.hoisted(() => ({ replace: vi.fn(), search: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
  usePathname: () => "/",
  useSearchParams: () => new URLSearchParams(nav.search),
}));
const api = vi.hoisted(() => ({ calls: [] as [string, Record<string, unknown>][], pages: [] as unknown[] }));
vi.mock("@/lib/api/graphql", async (orig) => ({
  ...(await orig<object>()),
  gql: vi.fn(async (doc: unknown, vars: Record<string, unknown>) => {
    const name = /(?:query|mutation) (\w+)/.exec(String(doc))![1]!;
    api.calls.push([name, vars]);
    if (name === "Me") return { me: { id: "me", email: "me@example.com", name: "Clinton", isAdmin: false } };
    if (name === "Recent") return { recent: vars.after ? api.pages[1] : api.pages[0] };
    return new Promise(() => {});
  }),
}));

const file = (id: string, name: string, opts: { editor?: string; drive?: "mine" | "family" | "share"; path?: string[] } = {}) => ({
  id,
  kind: "FILE",
  name,
  driveId: "d1",
  size: 2048,
  ext: "pdf",
  category: "pdf",
  modifiedAt: new Date(Date.now() - 3600_000).toISOString(),
  uploaderName: "x",
  path: (opts.path ?? []).map((n, i) => ({ id: `p${i}`, name: n })),
  lastEditor: opts.editor === "mom" ? { id: "mom", name: "Mom", email: "mom@example.com" } : { id: "me", name: "Clinton", email: "me@example.com" },
  drive:
    opts.drive === "family"
      ? { id: "d2", name: "Family", kind: "SHARED", myRole: "EDITOR" }
      : opts.drive === "share"
        ? { id: "d3", name: "Hidden", kind: "SHARED", myRole: "NONE" }
        : { id: "d1", name: "My Files", kind: "PERSONAL", myRole: "OWNER" },
});

function setup(pages: { items: ReturnType<typeof file>[]; nextCursor: string | null }[]) {
  api.calls = [];
  api.pages = pages;
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <RecentView />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  nav.search = "";
  nav.replace.mockReset();
});
afterEach(cleanup);

describe("RecentView (R36, R37)", () => {
  it("lists recent files with where they are and who changed them", async () => {
    setup([
      {
        items: [file("a", "Deed.pdf", { drive: "family", path: ["House"], editor: "mom" }), file("b", "Notes.pdf"), file("c", "Plans.pdf", { drive: "share", path: ["Plans"] })],
        nextCursor: null,
      },
    ]);
    const rows = within(await screen.findByRole("list", { name: "Recent files" })).getAllByRole("listitem");
    expect(rows[0]!.textContent).toMatch(/Family \/ House · .* by Mom/);
    expect(rows[1]!.textContent).toMatch(/My Files · .* by you/);
    expect(rows[2]!.textContent).toContain("Shared with me / Plans");
    expect(api.calls.find(([n]) => n === "Recent")![1]).toMatchObject({ byMe: false });
    await expectAccessible();
  });

  it("filters to By me through the URL", async () => {
    const user = userEvent.setup();
    setup([{ items: [file("a", "Deed.pdf")], nextCursor: null }]);
    await screen.findByText("Deed.pdf");
    expect(screen.getByRole("button", { name: "Everyone" }).getAttribute("aria-pressed")).toBe("true");
    await user.click(screen.getByRole("button", { name: "By me" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/?by=me", { scroll: false });
    cleanup();
    nav.search = "by=me";
    setup([{ items: [], nextCursor: null }]);
    expect(await screen.findByText("Nothing of yours yet")).toBeTruthy();
    expect(api.calls.find(([n]) => n === "Recent")![1]).toMatchObject({ byMe: true });
  });

  it("opens details on click, preview on double-click, and shows more", async () => {
    const user = userEvent.setup();
    setup([
      { items: [file("a", "Deed.pdf")], nextCursor: "c1" },
      { items: [file("b", "Later.pdf")], nextCursor: null },
    ]);
    const row = await screen.findByRole("button", { name: /Deed\.pdf/ });
    await user.click(row);
    expect(nav.replace).toHaveBeenLastCalledWith("/?item=a", { scroll: false });
    await user.dblClick(row);
    expect(nav.replace).toHaveBeenLastCalledWith("/?preview=a", { scroll: false });
    await user.click(screen.getByRole("button", { name: "Show more" }));
    expect(await screen.findByText("Later.pdf")).toBeTruthy();
  });

  it("teaches what Recent is when it's empty", async () => {
    setup([{ items: [], nextCursor: null }]);
    expect(await screen.findByText("Nothing recent yet")).toBeTruthy();
  });
});
