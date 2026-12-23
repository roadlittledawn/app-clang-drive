// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/graphql";
import type { ItemDetails } from "@/lib/hooks/items";
import { DetailsPanel } from "./details-panel";
import { expectAccessible } from "@/test/axe";

const zip = vi.hoisted(() => ({ zipFolder: vi.fn(async () => {}) }));
vi.mock("@/lib/zip/start", () => zip);

const api = vi.hoisted(() => ({ gql: vi.fn() }));
vi.mock("@/lib/api/graphql", async (orig) => ({ ...(await orig<object>()), gql: api.gql }));

const ITEM: ItemDetails = {
  id: "f1",
  kind: "FILE",
  name: "Wedding.mov",
  driveId: "d2",
  parentId: "p1",
  path: [{ id: "p1", name: "Videos" }],
  size: 3 * 1024 * 1024,
  mimeType: "video/quicktime",
  ext: "mov",
  category: "video",
  uploaderId: "dad",
  uploaderName: "Dad",
  createdAt: "2026-03-04T10:00:00.000Z",
  modifiedAt: "2026-03-05T10:00:00.000Z",
  lastEditor: { id: "mom", name: "Mom", email: "mom@example.com" },
  description: { value: "The wedding, June 1985", source: "AI" },
  tags: [
    { name: "wedding", source: "USER" },
    { name: "family", source: "AI" },
  ],
  people: ["Mom", "Dad"],
  place: null,
  date: "1985-06",
  myRole: "EDITOR",
  shares: [],
  links: [],
  processing: { status: "SKIPPED", ai: "NONE", error: "Video and audio aren't processed yet.", canRetry: false },
  hasText: false,
  skipContents: false,
  contentsPrivate: false,
  contentsPrivateFrom: null,
  contents: null,
  thumbnailUrl: null,
  drive: { id: "d2", name: "Family", kind: "SHARED", myRole: "EDITOR", members: [{ person: { id: "a" } }, { person: { id: "b" } }, { person: { id: "c" } }] },
} as ItemDetails;

function respond(item: ItemDetails, update?: (vars: Record<string, unknown>) => Promise<unknown>) {
  api.gql.mockImplementation((doc: unknown, vars: Record<string, unknown>) => {
    const text = String(doc);
    if (text.includes("query Item")) return Promise.resolve({ item });
    if (text.includes("mutation UpdateMetadata")) return update ? update(vars) : Promise.resolve({ updateMetadata: item });
    if (text.includes("mutation RetryProcessing")) return Promise.resolve({ retryProcessing: { ...item, processing: { status: "PENDING", error: null, canRetry: false } } });
    if (text.includes("mutation SetSkipContents")) return Promise.resolve({ setSkipContents: { ...item, skipContents: vars.skip, contentsPrivate: vars.skip } });
    if (text.includes("mutation RenameItem")) return Promise.resolve({ renameItem: { ...item, name: vars.name } });
    return Promise.reject(new Error("unexpected"));
  });
}

const onMove = vi.fn();
const onPreview = vi.fn();
const onTrash = vi.fn();
const renderPanel = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <DetailsPanel itemId="f1" onClose={vi.fn()} onMove={onMove} onPreview={onPreview} onTrash={onTrash} />
    </QueryClientProvider>,
  );

beforeEach(() => {
  api.gql.mockReset();
  onMove.mockReset();
});
afterEach(cleanup);

const field = (label: string) => screen.getByText(label, { selector: "dt" }).nextElementSibling as HTMLElement;

describe("DetailsPanel (R23)", () => {
  it("shows every detail, marking AI suggestions and linking tags to search", async () => {
    respond(ITEM);
    renderPanel();
    await screen.findByText("Wedding.mov");
    expect(screen.getByRole("heading", { level: 2 }).textContent).toBe("Wedding.mov");
    expect(field("Type").textContent).toBe("Video (MOV)");
    expect(field("Size").textContent).toBe("3.0 MB");
    expect(field("Location").textContent).toBe("Family / Videos");
    expect(within(field("Location")).getByRole("link", { name: "Videos" }).getAttribute("href")).toBe("/drive/d2/folder/p1");
    expect(field("Added by").textContent).toBe("Dad");
    expect(field("Last edited by").textContent).toBe("Mom");
    expect(field("From").textContent).toBe("Jun 1985");
    expect(field("People").textContent).toBe("Mom, Dad");
    expect(field("Place").textContent).toBe("—");
    expect(screen.getByRole("region", { name: "Who can see it" }).textContent).toContain("Everyone in Family (3 people).");
    expect(field("Description").textContent).toContain("(suggested by AI)");
    expect(screen.getByRole("link", { name: "wedding" }).getAttribute("href")).toBe("/search?q=wedding");
    expect(screen.getByRole("link", { name: /family/ }).textContent).toContain("suggested by AI");
    await expectAccessible();
  });

  it("lets viewers preview and download, but not change anything", async () => {
    respond({ ...ITEM, myRole: "VIEWER" } as ItemDetails);
    renderPanel();
    await screen.findByText("Wedding.mov");
    expect(screen.queryByRole("button", { name: /Rename|Move to|Edit details|trash/ })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Preview" }));
    expect(onPreview).toHaveBeenCalledWith(expect.objectContaining({ id: "f1" }));
    expect(screen.getByRole("button", { name: "Download" })).toBeTruthy();
  });

  it("offers a folder as a zip, to viewers too (R21)", async () => {
    respond({ ...ITEM, kind: "FOLDER", name: "Home movies", myRole: "VIEWER", size: null, contents: { files: 1340, bytes: 1.2 * 1024 ** 3 }, thumbnailUrl: null } as ItemDetails);
    renderPanel();
    await screen.findByRole("button", { name: "Download as zip" });
    expect(screen.queryByRole("button", { name: "Download" })).toBeNull();
    expect(field("Size").textContent).toBe("1.2 GB · 1,340 files");
    await userEvent.click(screen.getByRole("button", { name: "Download as zip" }));
    expect(zip.zipFolder).toHaveBeenCalledWith(expect.objectContaining({ id: "f1", name: "Home movies" }));
  });

  it("saves only the metadata that changed", async () => {
    const update = vi.fn((vars: Record<string, unknown>) => {
      const input = vars.input as { tags: string[]; date: string };
      return Promise.resolve({ updateMetadata: { ...ITEM, date: input.date, tags: input.tags.map((name) => ({ name, source: "USER" })) } });
    });
    respond(ITEM, update);
    renderPanel();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Edit details" }));
    await user.type(screen.getByLabelText("Tags"), "beach{Enter}");
    await user.clear(screen.getByLabelText("From"));
    await user.type(screen.getByLabelText("From"), "1985-06-15");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(update).toHaveBeenCalledWith({ id: "f1", input: { tags: ["wedding", "family", "beach"], date: "1985-06-15" } });
    expect(await screen.findByRole("button", { name: "Edit details" })).toBeTruthy();
    expect(screen.getByText("Jun 15, 1985")).toBeTruthy();
  });

  it("shows the API's message when a save fails", async () => {
    respond(ITEM, () => Promise.reject(new ApiError("Dates are a year, year and month, or full date.", "BAD_USER_INPUT")));
    renderPanel();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Edit details" }));
    await user.type(screen.getByLabelText("Place"), "Portland");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Dates are");
  });

  it("renames from the panel and hands Move to… and Move to trash to the folder", async () => {
    respond(ITEM);
    renderPanel();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Move to trash" }));
    expect(onTrash).toHaveBeenCalledWith(expect.objectContaining({ id: "f1" }));
    await user.click(screen.getByRole("button", { name: "Move to…" }));
    expect(onMove).toHaveBeenCalledWith(expect.objectContaining({ id: "f1" }));
    await user.click(screen.getByRole("button", { name: "Rename" }));
    await user.keyboard("Our wedding{Enter}");
    expect(api.gql.mock.calls.find(([d]) => String(d).includes("RenameItem"))![1]).toEqual({ id: "f1", name: "Our wedding.mov" });
    expect((await screen.findByRole("heading", { level: 2 })).textContent).toBe("Our wedding.mov");
  });

  it("says when the item is gone", async () => {
    api.gql.mockRejectedValue(new ApiError("Not found", "NOT_FOUND"));
    renderPanel();
    expect(await screen.findByText("Not available")).toBeTruthy();
  });

  describe("processing (R47, R51)", () => {
    const field = async () => (await screen.findByText("Search")).nextElementSibling as HTMLElement;

    it("says what processing did, and shows an image's thumbnail", async () => {
      respond(ITEM);
      renderPanel();
      expect((await field()).textContent).toBe("Video and audio aren't processed yet.");
      cleanup();

      const photo = { ...ITEM, name: "Garden.png", category: "image", processing: { status: "DONE", error: null, canRetry: false }, thumbnailUrl: "https://s3.example/thumb.webp" } as ItemDetails;
      respond(photo);
      renderPanel();
      expect((await field()).textContent).toBe("Thumbnail ready");
      await userEvent.click(screen.getByRole("button", { name: "Preview Garden.png" }));
      expect(onPreview).toHaveBeenCalled();
      expect(document.querySelector("img")!.getAttribute("src")).toBe("https://s3.example/thumb.webp");
      cleanup();

      respond({ ...ITEM, category: "pdf", processing: { status: "DONE", error: null, canRetry: false }, hasText: true } as ItemDetails);
      renderPanel();
      expect((await field()).textContent).toBe("Words inside are searchable");
      cleanup();

      respond({ ...ITEM, category: "pdf", processing: { status: "DONE", ai: "LIMIT", error: null, canRetry: false }, hasText: true } as ItemDetails);
      renderPanel();
      expect((await field()).textContent).toBe("Words inside are searchableAI suggestions are paused until next month.");
    });

    it("lets editors try a failed file again", async () => {
      const failed = { ...ITEM, category: "pdf", processing: { status: "FAILED", error: "This PDF couldn't be read.", canRetry: true } } as ItemDetails;
      respond(failed);
      renderPanel();
      expect((await field()).textContent).toContain("This PDF couldn't be read.");
      await userEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect((await field()).textContent).toBe("Reading the file for search…");
      expect(api.gql.mock.calls.some(([d, v]) => String(d).includes("mutation RetryProcessing") && v.id === "f1")).toBe(true);
      cleanup();

      respond({ ...failed, myRole: "VIEWER" } as ItemDetails);
      renderPanel();
      await field();
      expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    });
  });

  describe("Don't read contents (R56)", () => {
    const toggle = () => screen.findByRole("switch", { name: "Don’t read contents" });

    it("lets editors turn it on, and says what it does", async () => {
      let current = ITEM;
      api.gql.mockImplementation((doc: unknown, vars: Record<string, unknown>) => {
        const text = String(doc);
        if (text.includes("query Item")) return Promise.resolve({ item: current });
        if (text.includes("mutation SetSkipContents")) {
          current = { ...ITEM, skipContents: vars.skip as boolean, contentsPrivate: vars.skip as boolean };
          return Promise.resolve({ setSkipContents: current });
        }
        return Promise.reject(new Error("unexpected"));
      });
      renderPanel();
      const sw = await toggle();
      expect(sw.getAttribute("aria-checked")).toBe("false");
      await userEvent.click(sw);
      await waitFor(() => expect(sw.getAttribute("aria-checked")).toBe("true"));
      expect(api.gql.mock.calls.some(([d, v]) => String(d).includes("mutation SetSkipContents") && v.id === "f1" && v.skip === true)).toBe(true);
      expect(screen.getByText(/nothing is sent to AI/)).toBeTruthy();
    });

    it("shows it locked on when a folder above has it, linking to that folder", async () => {
      respond({ ...ITEM, contentsPrivate: true, contentsPrivateFrom: { id: "t1", name: "Taxes" }, processing: { status: "DONE", ai: "PRIVATE", error: null, canRetry: false } } as ItemDetails);
      renderPanel();
      const sw = await toggle();
      expect(sw.getAttribute("aria-checked")).toBe("true");
      expect((sw as HTMLButtonElement).disabled).toBe(true);
      expect(screen.getByRole("link", { name: "Taxes" }).getAttribute("href")).toContain("/folder/t1");
      expect(field("Search").textContent).toBe("Not read: “Don’t read contents” is on");
    });

    it("can't be changed by viewers", async () => {
      respond({ ...ITEM, myRole: "VIEWER" } as ItemDetails);
      renderPanel();
      expect(((await toggle()) as HTMLButtonElement).disabled).toBe(true);
    });
  });
});
