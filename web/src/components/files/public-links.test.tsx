// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/graphql";
import type { LinkEntry } from "@/lib/hooks/links";
import { PublicLinks } from "./public-links";
import { expectAccessible } from "@/test/axe";

const api = vi.hoisted(() => ({ gql: vi.fn() }));
vi.mock("@/lib/api/graphql", async (orig) => ({ ...(await orig<object>()), gql: api.gql }));

const NOW = Date.parse("2026-12-22T12:00:00.000Z");
const TOKEN = "a".repeat(43);
const link = (id: string, expiresAt: string): LinkEntry =>
  ({ id, expiresAt, createdAt: "2026-12-20T10:00:00.000Z", createdBy: { id: "alice", name: "Alice", email: "alice@example.com" } }) as LinkEntry;

const renderLinks = (links: LinkEntry[] = []) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PublicLinks itemId="p1" links={links} isFolder now={() => NOW} />
    </QueryClientProvider>,
  );

let calls: { op: string; vars: Record<string, unknown> }[];
beforeEach(() => {
  calls = [];
  api.gql.mockImplementation((doc: unknown, vars: Record<string, unknown>) => {
    const text = String(doc);
    if (text.includes("mutation CreateLink")) {
      calls.push({ op: "create", vars });
      return Promise.resolve({ createLink: { token: TOKEN, link: link("l9", String(vars.expiresAt)) } });
    }
    if (text.includes("mutation RevokeLink")) {
      calls.push({ op: "revoke", vars });
      return Promise.resolve({ revokeLink: [] });
    }
    return Promise.reject(new Error("unexpected"));
  });
});
afterEach(() => {
  cleanup();
  api.gql.mockReset();
});

describe("PublicLinks", () => {
  it("makes a link with the chosen expiry and shows it once to copy (R32)", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderLinks();
    expect(screen.getByText(/this folder and everything in it/)).toBeTruthy();
    await user.selectOptions(screen.getByRole("combobox", { name: "Expires after" }), "30");
    await user.click(screen.getByRole("button", { name: "Make link" }));
    expect(calls).toEqual([{ op: "create", vars: { itemId: "p1", expiresAt: new Date(NOW + 30 * 86_400_000).toISOString() } }]);
    const field = (await screen.findByRole("textbox", { name: /copy it now/i })) as HTMLInputElement;
    expect(field.value).toBe(`${window.location.origin}/s/${TOKEN}`);
    await user.click(screen.getByRole("button", { name: "Copy" }));
    expect(writeText).toHaveBeenCalledWith(field.value);
    expect(screen.getByRole("button", { name: "Copied" })).toBeTruthy();
  });

  it("lists links that work and turns one off (R33)", async () => {
    const user = userEvent.setup();
    renderLinks([link("l1", "2026-12-29T12:00:00.000Z")]);
    const list = screen.getByRole("list", { name: "Public links" });
    expect(within(list).getByText(/Made by Alice/)).toBeTruthy();
    await user.click(within(list).getByRole("button", { name: /Turn off the link/ }));
    expect(calls).toEqual([{ op: "revoke", vars: { id: "l1" } }]);
    await expectAccessible();
  });

  it("says why it couldn't make one", async () => {
    const user = userEvent.setup();
    api.gql.mockRejectedValue(new ApiError("A link can last at most a year.", "BAD_USER_INPUT"));
    renderLinks();
    await user.click(screen.getByRole("button", { name: "Make link" }));
    expect((await screen.findByRole("alert")).textContent).toBe("A link can last at most a year.");
  });
});
