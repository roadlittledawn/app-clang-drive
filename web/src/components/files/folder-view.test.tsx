// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FolderView } from "./folder-view";

const nav = vi.hoisted(() => ({ search: "", replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: nav.replace, push: nav.push }),
  usePathname: () => "/drive/d1",
  useSearchParams: () => new URLSearchParams(nav.search),
}));
const api = vi.hoisted(() => ({ gql: vi.fn() }));
vi.mock("@/lib/api/graphql", async (orig) => ({ ...(await orig<object>()), gql: api.gql }));

const page = (items: { id: string; name: string; kind?: "FILE" | "FOLDER" }[], role = "OWNER") => ({
  folder: {
    myRole: role,
    drive: { id: "d1", name: "Family", kind: "SHARED" },
    folder: null,
    items: items.map((i) => ({
      kind: "FOLDER",
      size: null,
      category: null,
      ext: null,
      modifiedAt: "2026-03-04T10:00:00.000Z",
      uploaderName: "Alice",
      ...i,
    })),
    nextCursor: null,
  },
});

function renderView() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <FolderView driveId="d1" />
    </QueryClientProvider>,
  );
}

describe("FolderView sorting", () => {
  beforeEach(() => {
    nav.search = "";
    nav.replace.mockReset();
    api.gql.mockReset();
  });
  afterEach(cleanup);

  it("asks the API for the sort in the URL", async () => {
    nav.search = "sort=modified&dir=desc";
    api.gql.mockResolvedValue(page([{ id: "a", name: "A" }]));
    renderView();
    await screen.findByLabelText("A");
    expect(api.gql.mock.calls[0]![1]).toMatchObject({ driveId: "d1", id: null, sort: { field: "MODIFIED", direction: "DESC" } });
    expect((screen.getByLabelText("Sort by") as HTMLSelectElement).value).toBe("MODIFIED");
  });

  it("puts a new sort in the URL, leaving defaults out", async () => {
    api.gql.mockResolvedValue(page([{ id: "a", name: "A" }]));
    renderView();
    await screen.findByLabelText("A");
    await userEvent.selectOptions(screen.getByLabelText("Sort by"), "SIZE");
    expect(nav.replace).toHaveBeenLastCalledWith("/drive/d1?sort=size", { scroll: false });
    await userEvent.click(screen.getByRole("button", { name: /switch to descending/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/drive/d1?dir=desc", { scroll: false });
  });

  it("toggles a column header's direction", async () => {
    nav.search = "sort=name";
    api.gql.mockResolvedValue(page([{ id: "a", name: "A" }]));
    renderView();
    await screen.findByLabelText("A");
    await userEvent.click(screen.getByRole("button", { name: "Sort by Name, ascending" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/drive/d1?dir=desc", { scroll: false });
  });
});

describe("FolderView new folder and empty states", () => {
  beforeEach(() => {
    nav.search = "";
    api.gql.mockReset();
  });
  afterEach(cleanup);

  it("teaches an empty drive and offers New folder to editors", async () => {
    api.gql.mockResolvedValue(page([]));
    renderView();
    expect(await screen.findByText("Nothing in Family yet")).toBeTruthy();
    expect(screen.getByRole("button", { name: "New folder" })).toBeTruthy();
  });

  it("hides New folder from viewers", async () => {
    api.gql.mockResolvedValue(page([], "VIEWER"));
    renderView();
    expect(await screen.findByText(/Ask a manager/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "New folder" })).toBeNull();
  });

  it("creates a folder from the inline row and shows a name clash beside it", async () => {
    const { ApiError } = await import("@/lib/api/graphql");
    api.gql.mockImplementation(async (doc: unknown, vars: { name?: string }) => {
      if (String(doc).includes("mutation CreateFolder")) {
        if (vars.name === "Taken") throw new ApiError('Something named "Taken" is already in this folder.', "CONFLICT");
        return { createFolder: { id: "new", name: vars.name } };
      }
      return page([{ id: "a", name: "Taken" }]);
    });
    renderView();
    await screen.findByLabelText("Taken");
    await userEvent.click(screen.getByRole("button", { name: "New folder" }));
    const input = screen.getByLabelText("New folder name");
    expect(document.activeElement).toBe(input);
    await userEvent.type(input, "Taken{Enter}");
    expect((await screen.findByRole("alert")).textContent).toMatch(/already in this folder/);
    await userEvent.clear(input);
    await userEvent.type(input, "Letters{Enter}");
    expect(api.gql).toHaveBeenCalledWith(expect.anything(), { driveId: "d1", parentId: null, name: "Letters" });
    expect(screen.queryByLabelText("New folder name")).toBeNull();
  });

  it("cancels the new folder row with Escape", async () => {
    api.gql.mockResolvedValue(page([{ id: "a", name: "A" }]));
    renderView();
    await screen.findByLabelText("A");
    await userEvent.click(screen.getByRole("button", { name: "New folder" }));
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByLabelText("New folder name")).toBeNull();
  });
});
