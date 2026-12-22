// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UploadProvider } from "@/components/upload/upload-provider";
import { UploadManager } from "@/lib/upload/manager";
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

/** Records what's queued instead of uploading. */
class RecordingManager extends UploadManager {
  added: { names: string[]; destination: unknown }[] = [];
  paths: (string | undefined)[] = [];
  rejected: string[] = [];
  constructor() {
    super({ api: {} as never, transport: {} as never });
  }
  override add(files: Parameters<UploadManager["add"]>[0], destination: Parameters<UploadManager["add"]>[1]) {
    const list = Array.from(files, (f) => ("file" in f ? f : { file: f, relativePath: undefined }));
    this.added.push({ names: list.map((f) => f.file.name), destination });
    this.paths.push(...list.map((f) => f.relativePath));
  }
  override reject(name: string) {
    this.rejected.push(name);
  }
}

function renderView() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const manager = new RecordingManager();
  render(
    <QueryClientProvider client={client}>
      <UploadProvider manager={manager}>
        <FolderView driveId="d1" />
      </UploadProvider>
    </QueryClientProvider>,
  );
  return manager;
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

describe("FolderView uploads (R15)", () => {
  beforeEach(() => {
    nav.search = "";
    api.gql.mockReset();
  });
  afterEach(cleanup);

  const file = (name: string) => new File(["x"], name, { type: "text/plain" });

  it("uploads picked files into the folder being viewed", async () => {
    api.gql.mockResolvedValue(page([]));
    const manager = renderView();
    await screen.findByRole("button", { name: "Upload" });
    await userEvent.upload(screen.getByLabelText("Choose files to upload"), [file("a.txt"), file("b.txt")]);
    expect(manager.added).toEqual([{ names: ["a.txt", "b.txt"], destination: { driveId: "d1", parentId: null, folderName: "Family" } }]);
  });

  it("turns the page into a drop target and uploads dropped files and whole folders, keeping their structure", async () => {
    api.gql.mockResolvedValue(page([]));
    const manager = renderView();
    await screen.findByRole("button", { name: "Upload" });
    const types = ["Files"];
    fireEvent.dragEnter(window, { dataTransfer: { types } });
    expect(screen.getByTestId("drop-overlay").textContent).toBe("UploadDrop into Family");
    const fileEntry = (name: string) => ({ isFile: true, isDirectory: false, name, file: (ok: (f: File) => void) => ok(file(name)) });
    const dirEntry = (name: string, children: object[]) => {
      let read = false;
      return {
        isFile: false,
        isDirectory: true,
        name,
        createReader: () => ({ readEntries: (ok: (e: object[]) => void) => ok(read ? [] : ((read = true), children)) }),
      };
    };
    const item = (entry: object) => ({ kind: "file", webkitGetAsEntry: () => entry, getAsFile: () => null });
    const trip = dirEntry("Trip", [fileEntry("a.jpg"), fileEntry(".DS_Store"), dirEntry("Day 1", [fileEntry("b.jpg")])]);
    fireEvent.drop(window, { dataTransfer: { types, items: [item(fileEntry("notes.txt")), item(trip)], files: [] } });
    expect(screen.queryByTestId("drop-overlay")).toBeNull();
    await vi.waitFor(() => expect(manager.added).toHaveLength(1));
    const added = manager.added[0]!.names;
    expect(added).toEqual(["notes.txt", "a.jpg", "b.jpg"]);
    expect(manager.paths).toEqual([undefined, "Trip", "Trip/Day 1"]);
  });

  it("offers no upload to viewers", async () => {
    api.gql.mockResolvedValue(page([], "VIEWER"));
    renderView();
    await screen.findByText(/You can view this drive/);
    expect(screen.queryByRole("button", { name: "Upload" })).toBeNull();
    fireEvent.dragEnter(window, { dataTransfer: { types: ["Files"] } });
    expect(screen.queryByTestId("drop-overlay")).toBeNull();
  });
});


describe("FolderView opened from a search result", () => {
  beforeEach(() => {
    nav.search = "";
    api.gql.mockReset();
  });
  afterEach(cleanup);

  it("loads pages until the file is there, then picks it out and focuses it", async () => {
    nav.search = "item=f2";
    const first = page([{ id: "f1", name: "One", kind: "FILE" }]);
    first.folder.nextCursor = "c1" as never;
    api.gql.mockResolvedValueOnce(first).mockResolvedValueOnce(page([{ id: "f2", name: "Two", kind: "FILE" }]));
    renderView();
    const row = await screen.findByLabelText("Two");
    expect(api.gql.mock.calls[1]![1]).toMatchObject({ after: "c1" });
    expect(row.hasAttribute("data-highlighted")).toBe(true);
    expect(screen.getByLabelText("One").hasAttribute("data-highlighted")).toBe(false);
    await vi.waitFor(() => expect(document.activeElement).toBe(row));
  });
});
