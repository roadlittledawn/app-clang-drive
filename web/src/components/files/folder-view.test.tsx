// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/toast/toast-provider";
import { UploadProvider } from "@/components/upload/upload-provider";
import { UploadManager } from "@/lib/upload/manager";
import { FolderView } from "./folder-view";
import { expectAccessible } from "@/test/axe";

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
      <ToastProvider>
        <UploadProvider manager={manager}>
          <FolderView driveId="d1" />
        </UploadProvider>
      </ToastProvider>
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
    await expectAccessible();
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
    api.gql.mockImplementation((doc: unknown, vars: { after?: string | null }) => {
      if (String(doc).includes("query Item")) return new Promise(() => {}); // the details panel: not under test here
      return Promise.resolve(vars.after === "c1" ? page([{ id: "f2", name: "Two", kind: "FILE" }]) : first);
    });
    renderView();
    const row = await screen.findByLabelText("Two");
    expect(api.gql.mock.calls.some(([, v]) => (v as { after?: string }).after === "c1")).toBe(true);
    expect(screen.getByRole("complementary", { name: "Loading…" })).toBeTruthy();
    expect(row.hasAttribute("data-highlighted")).toBe(true);
    expect(screen.getByLabelText("One").hasAttribute("data-highlighted")).toBe(false);
    await vi.waitFor(() => expect(document.activeElement).toBe(row));
  });
});

describe("FolderView details and rename", () => {
  beforeEach(() => {
    nav.search = "";
    nav.replace.mockReset();
    api.gql.mockReset();
  });
  afterEach(cleanup);

  it("opens a file's details in the URL, closing the members panel", async () => {
    nav.search = "panel=members";
    api.gql.mockImplementation((doc: unknown) =>
      String(doc).includes("query Folder") ? Promise.resolve(page([{ id: "f1", name: "Deed.pdf", kind: "FILE" }])) : new Promise(() => {}),
    );
    renderView();
    await userEvent.click(await screen.findByLabelText("Deed.pdf"));
    expect(nav.replace).toHaveBeenLastCalledWith("/drive/d1?item=f1", { scroll: false });
  });

  it("previews a file on double-click, in the URL", async () => {
    nav.search = "sort=size";
    api.gql.mockResolvedValue(page([{ id: "f1", name: "Beach.jpg", kind: "FILE" }]));
    renderView();
    await userEvent.dblClick(await screen.findByLabelText("Beach.jpg"));
    expect(nav.replace).toHaveBeenLastCalledWith("/drive/d1?sort=size&preview=f1", { scroll: false });
  });

  it("renames in the row with F2", async () => {
    api.gql.mockImplementation((doc: unknown, vars: { name?: string }) => {
      if (String(doc).includes("mutation RenameItem")) return Promise.resolve({ renameItem: { id: "f1", driveId: "d1", name: vars.name } });
      return Promise.resolve(page([{ id: "f1", name: "Deed.pdf", kind: "FILE" }]));
    });
    renderView();
    (await screen.findByLabelText("Deed.pdf")).focus();
    await userEvent.keyboard("{F2}");
    const input = screen.getByLabelText("New name for Deed.pdf");
    expect(document.activeElement).toBe(input);
    await userEvent.keyboard("House deed{Enter}");
    const call = api.gql.mock.calls.find(([d]) => String(d).includes("RenameItem"))!;
    expect(call[1]).toEqual({ id: "f1", name: "House deed.pdf" });
  });

  it("doesn't offer rename to viewers", async () => {
    api.gql.mockResolvedValue(page([{ id: "f1", name: "Deed.pdf", kind: "FILE" }], "VIEWER"));
    renderView();
    (await screen.findByLabelText("Deed.pdf")).focus();
    await userEvent.keyboard("{F2}");
    expect(screen.queryByLabelText("New name for Deed.pdf")).toBeNull();
  });
});

describe("FolderView trash (R24)", () => {
  beforeEach(() => {
    nav.search = "";
    nav.replace.mockReset();
    api.gql.mockReset();
  });
  afterEach(cleanup);

  function respond(role = "OWNER") {
    api.gql.mockImplementation((doc: unknown) => {
      const d = String(doc);
      if (d.includes("mutation TrashItems")) return Promise.resolve({ trashItems: 1 });
      if (d.includes("mutation RestoreItems")) return Promise.resolve({ restoreItems: 1 });
      return Promise.resolve(
        page(
          [
            { id: "f1", name: "Deed.pdf", kind: "FILE" },
            { id: "f2", name: "Will.pdf", kind: "FILE" },
          ],
          role,
        ),
      );
    });
  }
  const calls = (name: string) => api.gql.mock.calls.filter(([d]) => String(d).includes(`mutation ${name}`)).map(([, v]) => v);

  it("moves the focused item to the trash with Delete, keeps focus in the list, and offers Undo", async () => {
    respond();
    renderView();
    (await screen.findByLabelText("Deed.pdf")).focus();
    await userEvent.keyboard("{Delete}");
    expect(calls("TrashItems")).toEqual([{ ids: ["f1"] }]);
    const toast = (await screen.findByText("Moved “Deed.pdf” to the trash.", { selector: "li p" })).closest("li")!;
    expect(screen.getByRole("list", { name: "Notifications" }).contains(toast)).toBe(true);
    await vi.waitFor(() => expect(document.activeElement).toBe(screen.getByLabelText("Will.pdf")));

    await userEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(calls("RestoreItems")).toEqual([{ ids: ["f1"] }]);
    // The same toast now says it's back.
    expect(await screen.findByText("Restored “Deed.pdf”.", { selector: "li p" })).toBeTruthy();
    expect(within(screen.getByRole("list", { name: "Notifications" })).getAllByRole("listitem")).toHaveLength(1);
  });

  it("doesn't let viewers trash things", async () => {
    respond("VIEWER");
    renderView();
    (await screen.findByLabelText("Deed.pdf")).focus();
    await userEvent.keyboard("{Delete}");
    expect(calls("TrashItems")).toEqual([]);
  });
});
