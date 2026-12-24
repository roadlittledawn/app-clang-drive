// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/graphql";
import type { ItemDetails } from "@/lib/hooks/items";
import type { ShareEntry } from "@/lib/hooks/shares";
import { ShareSection } from "./share-section";
import { expectAccessible } from "@/test/axe";

const api = vi.hoisted(() => ({ gql: vi.fn() }));
vi.mock("@/lib/api/graphql", async (orig) => ({ ...(await orig<object>()), gql: api.gql }));

const ME = { id: "alice", name: "Alice Smith", email: "alice@example.com", isAdmin: false };
const share = (over: Partial<ShareEntry>): ShareEntry =>
  ({
    id: "s1",
    person: { id: "bob", name: "Bob Jones", email: "bob@example.com" },
    email: null,
    pending: false,
    role: "VIEWER",
    sharedBy: { id: "alice", name: "Alice Smith" },
    sharedAt: "2026-12-20T10:00:00.000Z",
    via: null,
    ...over,
  }) as ShareEntry;

const item = (over: Partial<ItemDetails> = {}): ItemDetails =>
  ({
    id: "f1",
    kind: "FOLDER",
    name: "Photos",
    driveId: "d1",
    myRole: "OWNER",
    drive: { id: "d1", name: "My Files", kind: "PERSONAL", myRole: "OWNER", members: [{ person: { id: "alice" } }] },
    shares: [],
    links: [],
    ...over,
  }) as ItemDetails;

let shareCall: (vars: Record<string, unknown>) => Promise<unknown>;
beforeEach(() => {
  shareCall = () => Promise.resolve({ share: [] });
  api.gql.mockImplementation((doc: unknown, vars: Record<string, unknown>) => {
    const text = String(doc);
    if (text.includes("query Me")) return Promise.resolve({ me: ME });
    if (text.includes("query Users"))
      return Promise.resolve({ users: [{ id: "bob", name: "Bob Jones", email: "bob@example.com" }].filter((u) => u.name.toLowerCase().includes(String(vars.q))) });
    if (text.includes("mutation Share")) return shareCall(vars);
    return Promise.reject(new Error(`unexpected ${text.slice(0, 40)}`));
  });
});
afterEach(() => {
  cleanup();
  api.gql.mockReset();
});

const renderSection = (it: ItemDetails) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <ShareSection item={it} />
    </QueryClientProvider>,
  );

describe("ShareSection", () => {
  it("shares with someone picked by name, as the role chosen (R28)", async () => {
    const user = userEvent.setup();
    const calls: Record<string, unknown>[] = [];
    shareCall = (vars) => {
      calls.push(vars);
      return Promise.resolve({ share: [share({ role: "EDITOR" })] });
    };
    renderSection(item());
    expect(screen.getByText("You, in My Files.")).toBeTruthy();
    await user.type(screen.getByRole("combobox", { name: "Name or email" }), "bob");
    await user.click(await screen.findByRole("option", { name: /Bob Jones/ }));
    await user.selectOptions(screen.getByRole("combobox", { name: "Role" }), "EDITOR");
    expect(screen.getByText(/Can also add, rename, move/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Share" }));
    expect(calls).toEqual([{ itemId: "f1", user: { userId: "bob" }, role: "EDITOR" }]);
    await expectAccessible();
  });

  it("invites an email address nobody has signed in with (R3)", async () => {
    const user = userEvent.setup();
    const calls: Record<string, unknown>[] = [];
    shareCall = (vars) => {
      calls.push(vars);
      return Promise.resolve({ share: [] });
    };
    renderSection(item());
    await user.type(screen.getByRole("combobox", { name: "Name or email" }), "dave@example.com{Enter}");
    expect(calls).toEqual([{ itemId: "f1", user: { email: "dave@example.com" }, role: "VIEWER" }]);
  });

  it("changes a role, stops sharing, and cancels an invite (R29)", async () => {
    const user = userEvent.setup();
    const calls: Record<string, unknown>[] = [];
    shareCall = (vars) => {
      calls.push(vars);
      return Promise.resolve({ share: [] });
    };
    renderSection(item({ shares: [share({}), share({ id: "s2", person: null, email: "dave@example.com", pending: true })] }));
    const list = screen.getByRole("list", { name: "Shared with" });
    expect(within(list).getByText("Invited: starts at their first sign-in")).toBeTruthy();
    await user.selectOptions(screen.getByRole("combobox", { name: "Role for Bob Jones" }), "EDITOR");
    await user.click(screen.getByRole("button", { name: "Stop sharing with Bob Jones" }));
    await user.click(screen.getByRole("button", { name: "Cancel invite for dave@example.com" }));
    expect(calls).toEqual([
      { itemId: "f1", user: { userId: "bob" }, role: "EDITOR" },
      { itemId: "f1", user: { userId: "bob" }, role: null },
      { itemId: "f1", user: { email: "dave@example.com" }, role: null },
    ]);
  });

  it("shows a share from a folder above as coming from there, and doesn't let you change it here (R30)", () => {
    renderSection(item({ kind: "FILE", name: "Beach.jpg", shares: [share({ via: { id: "p1", name: "Photos" } })] }));
    expect(screen.getByRole("link", { name: "Photos" }).getAttribute("href")).toBe("/drive/d1/folder/p1");
    expect(screen.queryByRole("combobox", { name: "Role for Bob Jones" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Stop sharing/ })).toBeNull();
  });

  it("is read-only for someone who can't share", async () => {
    renderSection(item({ myRole: "VIEWER", drive: { id: "d1", name: "My Files", kind: "PERSONAL", myRole: "NONE", members: [] }, shares: [share({})] }));
    expect(await screen.findByText(/\(you\)/, {}, { timeout: 50 }).catch(() => null)).toBeNull();
    expect(screen.queryByRole("combobox", { name: "Name or email" })).toBeNull();
    expect(screen.queryByRole("combobox", { name: "Role for Bob Jones" })).toBeNull();
    expect(screen.getByText("Viewer")).toBeTruthy();
  });

  it("says why a share failed, on that row", async () => {
    const user = userEvent.setup();
    shareCall = () => Promise.reject(new ApiError("Only the owner can share it.", "FORBIDDEN"));
    renderSection(item({ shares: [share({})] }));
    await user.click(screen.getByRole("button", { name: "Stop sharing with Bob Jones" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Only the owner can share it.");
  });
});
