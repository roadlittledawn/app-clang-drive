// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { daysLeftLabel } from "@/lib/hooks/trash";
import { ToastProvider } from "@/components/toast/toast-provider";
import { ToastStack } from "@/components/toast/toast-stack";
import { TrashView } from "./trash-view";
import { expectAccessible } from "@/test/axe";

const nav = vi.hoisted(() => ({ replace: vi.fn(), search: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace, push: vi.fn() }),
  usePathname: () => "/trash",
  useSearchParams: () => new URLSearchParams(nav.search),
}));
const api = vi.hoisted(() => ({ handlers: {} as Record<string, (vars: Record<string, unknown>) => unknown>, calls: [] as [string, Record<string, unknown>][] }));
vi.mock("@/lib/api/graphql", async (orig) => ({
  ...(await orig<object>()),
  gql: vi.fn(async (doc: unknown, vars: Record<string, unknown>) => {
    const name = /(?:query|mutation) (\w+)/.exec(String(doc))![1]!;
    api.calls.push([name, vars]);
    const handler = api.handlers[name];
    if (!handler) throw new Error(`no handler for ${name}`);
    return handler(vars);
  }),
}));

const DAY = 86_400_000;
const entry = (id: string, name: string, opts: { kind?: "FILE" | "FOLDER"; daysLeft?: number; by?: string; path?: string[] } = {}) => ({
  id,
  kind: opts.kind ?? "FILE",
  name,
  driveId: "p1",
  size: 2048,
  category: "pdf",
  path: (opts.path ?? []).map((n, i) => ({ id: `f${i}`, name: n })),
  trashedAt: new Date(Date.now() - DAY).toISOString(),
  purgesAt: new Date(Date.now() + (opts.daysLeft ?? 29) * DAY - 60_000).toISOString(),
  trashedBy: { id: opts.by ?? "me", name: opts.by === "mom" ? "Mom" : "Clinton", email: "x@example.com" },
});

function setup(opts: { role?: string; items?: ReturnType<typeof entry>[]; deleted?: unknown[] } = {}) {
  api.calls = [];
  api.handlers = {
    Me: () => ({ me: { id: "me", email: "me@example.com", name: "Clinton", isAdmin: false } }),
    Drives: () => ({
      drives: [
        { id: "p1", kind: "PERSONAL", name: "My Files", myRole: "OWNER", members: [] },
        { id: "d1", kind: "SHARED", name: "Family", myRole: "EDITOR", members: [] },
      ],
    }),
    DeletedDrives: () => ({ deletedDrives: opts.deleted ?? [] }),
    Trash: (v) => ({
      trash: {
        myRole: opts.role ?? "OWNER",
        drive: v.driveId === "d1" ? { id: "d1", name: "Family", kind: "SHARED" } : { id: "p1", name: "My Files", kind: "PERSONAL" },
        items: opts.items ?? [],
        nextCursor: null,
      },
    }),
    RestoreItems: () => ({ restoreItems: 1 }),
    DeleteForever: () => ({ deleteForever: 1 }),
    RestoreDrive: () => ({ restoreDrive: { id: "d9" } }),
  };
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ToastProvider>
        <TrashView />
        <ToastStack />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  nav.search = "";
  nav.replace.mockReset();
});
afterEach(cleanup);

describe("TrashView (R9, R24–R27)", () => {
  it("lists My Files' trash by default, with where it was, who deleted it and the days left", async () => {
    setup({ items: [entry("a", "Trip", { kind: "FOLDER", path: ["Photos"], by: "mom" }), entry("b", "old.pdf", { daysLeft: 2 })] });
    const list = await screen.findByRole("list", { name: "Trash of My Files" });
    const [trip, old] = within(list).getAllByRole("listitem");
    expect(trip!.textContent).toContain("From My Files / Photos · Deleted by Mom");
    expect(trip!.textContent).toContain("29 days left");
    expect(old!.textContent).toContain("Deleted by you");
    expect(within(old!).getByText("2 days left").className).toContain("text-signal");
    expect(api.calls.find(([n]) => n === "Trash")![1]).toMatchObject({ driveId: "p1" });
    await expectAccessible();
  });

  it("switches drives through the URL", async () => {
    const user = userEvent.setup();
    setup();
    await user.click(await screen.findByRole("button", { name: "Family" }));
    expect(nav.replace).toHaveBeenCalledWith("/trash?drive=d1", { scroll: false });
    expect(screen.getByRole("button", { name: "My Files" }).getAttribute("aria-current")).toBe("page");
  });

  it("restores, and deletes forever only after confirming", async () => {
    const user = userEvent.setup();
    setup({ items: [entry("a", "Trip", { kind: "FOLDER" })] });
    await user.click(await screen.findByRole("button", { name: "Restore Trip" }));
    expect(api.calls).toContainEqual(["RestoreItems", { ids: ["a"] }]);
    expect(await screen.findByText("Restored “Trip”.", { selector: "li p" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open My Files" }).getAttribute("href")).toBe("/drive/p1");

    await user.click(screen.getByRole("button", { name: "Delete Trip forever" }));
    const confirm = screen.getByRole("group", { name: "Delete Trip for good" });
    expect(confirm.textContent).toContain("everything in it");
    expect(api.calls.some(([n]) => n === "DeleteForever")).toBe(false);
    await user.click(within(confirm).getByRole("button", { name: "Delete forever" }));
    expect(api.calls).toContainEqual(["DeleteForever", { ids: ["a"] }]);
    expect(await screen.findByText("Deleted “Trip” for good.", { selector: "li p" })).toBeTruthy();
  });

  it("offers editors restore but not delete forever, and viewers neither", async () => {
    setup({ role: "EDITOR", items: [entry("a", "a.pdf")] });
    expect(await screen.findByRole("button", { name: "Restore a.pdf" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Delete a.pdf forever" })).toBeNull();
    cleanup();
    setup({ role: "VIEWER", items: [entry("a", "a.pdf")] });
    expect(await screen.findByText(/see its trash but not restore/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Restore a.pdf" })).toBeNull();
  });

  it("shows deleted drives as Drive: entries that can be restored", async () => {
    const user = userEvent.setup();
    setup({
      deleted: [{ id: "d9", name: "Old club", deletedAt: new Date(Date.now() - DAY).toISOString(), purgesAt: new Date(Date.now() + 29 * DAY - 60_000).toISOString() }],
    });
    const section = await screen.findByRole("region", { name: "Deleted drives" });
    expect(section.textContent).toContain("Drive: Old club");
    expect(section.textContent).toContain("29 days left");
    await user.click(within(section).getByRole("button", { name: "Restore drive Old club" }));
    expect(api.calls).toContainEqual(["RestoreDrive", { id: "d9" }]);
    expect((await screen.findByRole("link", { name: "Open it" })).getAttribute("href")).toBe("/drive/d9");
  });

  it("says when a trash is empty", async () => {
    setup();
    expect(await screen.findByText("Nothing in the trash for My Files")).toBeTruthy();
  });
});

describe("daysLeftLabel", () => {
  const now = new Date("2026-12-22T12:00:00Z");
  it("counts whole days, rounding up", () => {
    expect(daysLeftLabel("2027-01-21T11:00:00Z", now)).toBe("30 days left");
    expect(daysLeftLabel("2026-12-23T11:00:00Z", now)).toBe("1 day left");
    expect(daysLeftLabel("2026-12-22T11:00:00Z", now)).toBe("Deleted for good today");
  });
});
