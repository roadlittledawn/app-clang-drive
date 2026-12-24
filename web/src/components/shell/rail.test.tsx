// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DriveSummary } from "@/lib/hooks/drives";
import { Rail } from "./rail";
import { expectAccessible } from "@/test/axe";

const nav = vi.hoisted(() => ({ pathname: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.pathname }));
const api = vi.hoisted(() => ({ gql: vi.fn() }));
vi.mock("@/lib/api/graphql", () => ({ gql: api.gql, NoAccessError: class extends Error {} }));

const person = (id: string, name: string | null) => ({ person: { id, name, email: `${id}@example.com` } });
const DRIVES: DriveSummary[] = [
  { id: "p1", kind: "PERSONAL", name: "My Files", myRole: "OWNER", members: [] },
  {
    id: "s1",
    kind: "SHARED",
    name: "Family",
    myRole: "MANAGER",
    members: [person("a", "Clinton Langosch"), person("b", "Mom"), person("c", null), person("d", "Dad"), person("e", "Ed")],
  },
  { id: "s2", kind: "SHARED", name: "Recipes", myRole: "VIEWER", members: [person("a", "Clinton Langosch")] },
];

function renderRail() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <Rail />
    </QueryClientProvider>,
  );
}

describe("Rail", () => {
  beforeEach(() => {
    nav.pathname = "/";
    api.gql.mockReset();
  });
  afterEach(cleanup);

  it("links My Files to the personal drive and lists shared drives by name", async () => {
    api.gql.mockResolvedValue({ drives: DRIVES });
    renderRail();
    expect(await screen.findByRole("link", { name: "My Files" })).toHaveProperty("pathname", "/drive/p1");
    const section = screen.getByRole("region", { name: "Shared drives" });
    const links = within(section).getAllByRole("link");
    expect(links.map((l) => l.textContent?.startsWith("Family") || l.textContent?.startsWith("Recipes"))).toEqual([true, true]);
    expect(links[0]).toHaveProperty("pathname", "/drive/s1");
    expect(links[1]).toHaveProperty("pathname", "/drive/s2");
    await expectAccessible();
  });

  it("shows up to three member initials and a count for the rest", async () => {
    api.gql.mockResolvedValue({ drives: DRIVES });
    renderRail();
    const family = await screen.findByRole("link", { name: /Family/ });
    const members = within(family).getByLabelText("5 members");
    expect(members.textContent).toBe("CLMC+2");
  });

  it("marks the current drive, including inside its folders", async () => {
    nav.pathname = "/drive/s2/folder/f9";
    api.gql.mockResolvedValue({ drives: DRIVES });
    renderRail();
    const recipes = await screen.findByRole("link", { name: /Recipes/ });
    expect(recipes.getAttribute("aria-current")).toBe("page");
    expect(screen.getByRole("link", { name: /Family/ }).getAttribute("aria-current")).toBeNull();
    expect(screen.getByRole("link", { name: "Recent" }).getAttribute("aria-current")).toBeNull();
  });

  it("explains shared drives when there are none", async () => {
    api.gql.mockResolvedValue({ drives: DRIVES.slice(0, 1) });
    renderRail();
    expect(await screen.findByText(/A shared drive is a space a group owns together/)).toBeTruthy();
  });

  it("offers a retry when drives fail to load", async () => {
    let failed = false;
    api.gql.mockImplementation((doc: unknown) => {
      if (String(doc).includes("query Storage")) return new Promise(() => {});
      if (!failed) {
        failed = true;
        return Promise.reject(new Error("offline"));
      }
      return Promise.resolve({ drives: DRIVES });
    });
    renderRail();
    await userEvent.click(await screen.findByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("link", { name: /Family/ })).toBeTruthy();
  });

  it("always offers Recent, Shared with me and Trash", async () => {
    api.gql.mockResolvedValue({ drives: DRIVES });
    renderRail();
    await screen.findByRole("link", { name: "My Files" });
    expect(screen.getByRole("link", { name: "Recent" })).toHaveProperty("pathname", "/");
    expect(screen.getByRole("link", { name: "Shared with me" })).toHaveProperty("pathname", "/shared");
    expect(screen.getByRole("link", { name: "Trash" })).toHaveProperty("pathname", "/trash");
  });
});
