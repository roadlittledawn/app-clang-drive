// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PublicView } from "./public-view";
import { expectAccessible } from "@/test/axe";
import { docxFile } from "@/test/docx";
import { loadFrame } from "@/test/frame";

const zip = vi.hoisted(() => ({ zipPublicFolder: vi.fn(async () => {}) }));
vi.mock("@/lib/zip/start", () => zip);

const nav = vi.hoisted(() => ({ push: vi.fn(), search: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: vi.fn() }),
  usePathname: () => "/s/tok",
  useParams: () => ({ token: "tok" }),
  useSearchParams: () => new URLSearchParams(nav.search),
}));

const item = (id: string, name: string, kind: "FILE" | "FOLDER" = "FILE") => ({
  id,
  kind,
  name,
  size: kind === "FILE" ? 2048 : null,
  ext: kind === "FILE" ? "jpg" : null,
  category: kind === "FILE" ? "image" : null,
  mimeType: kind === "FILE" ? "image/jpeg" : null,
  modifiedAt: "2026-12-01T00:00:00.000Z",
});
const EXPIRES = "2026-12-29T12:00:00.000Z";

let routes: Record<string, { status: number; body: unknown }>;
let requested: string[];
beforeEach(() => {
  nav.search = "";
  nav.push.mockReset();
  requested = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((url: string) => {
      const path = url.replace("http://localhost:4100/public/tok", "");
      requested.push(path);
      const r = routes[path] ?? { status: 404, body: { error: "not_found" } };
      return Promise.resolve(new Response(JSON.stringify(r.body), { status: r.status }));
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const renderView = () =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <PublicView />
    </QueryClientProvider>,
  );

describe("PublicView (R34)", () => {
  it("browses a linked folder without signing in", async () => {
    const user = userEvent.setup();
    routes = {
      "": { status: 200, body: { item: item("p1", "Photos", "FOLDER"), expiresAt: EXPIRES } },
      "/list": { status: 200, body: { folder: item("p1", "Photos", "FOLDER"), path: [], items: [item("n1", "1990s", "FOLDER"), item("b1", "Beach.jpg")], nextCursor: null } },
    };
    renderView();
    expect(await screen.findByRole("heading", { name: "Photos" })).toBeTruthy();
    expect(screen.getByText(/Shared with a public link · Until/)).toBeTruthy();
    const list = await screen.findByRole("list", { name: "In Photos" });
    expect(within(list).getAllByRole("listitem").map((li) => li.textContent)).toEqual([expect.stringContaining("1990s"), expect.stringContaining("Beach.jpg")]);
    await user.click(within(list).getByRole("button", { name: /1990s/ }));
    expect(nav.push).toHaveBeenLastCalledWith("/s/tok?folder=n1", { scroll: false });
    await user.click(within(list).getByRole("button", { name: /^Beach\.jpg/ }));
    expect(nav.push).toHaveBeenLastCalledWith("/s/tok?preview=b1", { scroll: false });
    await expectAccessible();
  });

  it("shows the path from the linked folder down, inside a subfolder", async () => {
    nav.search = "folder=n1";
    routes = {
      "": { status: 200, body: { item: item("p1", "Photos", "FOLDER"), expiresAt: EXPIRES } },
      "/list?folderId=n1": { status: 200, body: { folder: item("n1", "1990s", "FOLDER"), path: [{ id: "p1", name: "Photos" }], items: [], nextCursor: null } },
    };
    renderView();
    expect(await screen.findByRole("heading", { name: "1990s" })).toBeTruthy();
    expect(within(screen.getByRole("navigation", { name: "Breadcrumb" })).getByRole("button", { name: "Photos" })).toBeTruthy();
    expect(await screen.findByText("This folder is empty.")).toBeTruthy();
  });

  it("downloads the folder it's showing as a zip (R21)", async () => {
    nav.search = "folder=n1";
    routes = {
      "": { status: 200, body: { item: item("p1", "Photos", "FOLDER"), expiresAt: EXPIRES } },
      "/list?folderId=n1": { status: 200, body: { folder: item("n1", "1990s", "FOLDER"), path: [{ id: "p1", name: "Photos" }], items: [item("x1", "Xmas.jpg")], nextCursor: null } },
    };
    renderView();
    await userEvent.click(await screen.findByRole("button", { name: "Download as zip" }));
    expect(zip.zipPublicFolder).toHaveBeenCalledWith(expect.objectContaining({ zipManifest: expect.any(Function) }), expect.objectContaining({ id: "n1", name: "1990s" }), "p1");
  });

  it("shows a linked file with Download", async () => {
    const user = userEvent.setup();
    routes = {
      "": { status: 200, body: { item: item("b1", "Beach.jpg"), expiresAt: EXPIRES } },
      "/url/b1": { status: 200, body: { url: "https://s3.example/beach", expiresAt: EXPIRES, inline: false, contentType: "image/jpeg" } },
    };
    const clicks: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicks.push(this.href);
    });
    renderView();
    expect(await screen.findByRole("heading", { name: "Beach.jpg" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Preview" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Download" }));
    expect(requested).toContain("/url/b1");
    expect(clicks).toEqual(["https://s3.example/beach"]);
  });

  it("previews a linked Word file without signing in (R59)", async () => {
    routes = {
      "": { status: 200, body: { item: { ...item("w1", "Letter.docx"), ext: "docx", category: "document" }, expiresAt: EXPIRES } },
      "/url/w1?inline=1": { status: 200, body: { url: "https://s3.example/letter", expiresAt: EXPIRES, inline: false, contentType: "" } },
    };
    const api = globalThis.fetch;
    const bytes = await docxFile();
    vi.stubGlobal("fetch", vi.fn((url: string) => (url === "https://s3.example/letter" ? Promise.resolve(new Response(bytes)) : api(url))));
    renderView();
    await userEvent.click(await screen.findByRole("button", { name: "Preview" }));
    const frame = await screen.findByTitle<HTMLIFrameElement>("Letter.docx");
    loadFrame(frame);
    await waitFor(() => expect(frame.contentDocument!.querySelector("main")!.textContent).toContain("Dear Grandma"), { timeout: 5000 });
  });

  it("says the link isn't available when it's expired or revoked", async () => {
    routes = { "": { status: 404, body: { error: "unavailable" } } };
    renderView();
    expect(await screen.findByRole("heading", { name: "This link isn't available" })).toBeTruthy();
  });

  it("explains a rate limit without offering to retry", async () => {
    routes = { "": { status: 429, body: { error: "rate_limited", retryAfter: 60 } } };
    renderView();
    expect((await screen.findByRole("alert")).textContent).toContain("Too many requests");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });
});
