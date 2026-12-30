// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { docxFile } from "@/test/docx";
import { loadFrame } from "@/test/frame";
import { FilePreview, type PreviewItem } from "./file-preview";

const api = vi.hoisted(() => ({ gql: vi.fn() }));
vi.mock("@/lib/api/graphql", async (orig) => ({ ...(await orig<object>()), gql: api.gql }));

let n = 0;
beforeEach(() => {
  n = 0;
  api.gql.mockReset();
  api.gql.mockImplementation((_doc: unknown, vars: { id: string; inline: boolean }) =>
    Promise.resolve({ downloadUrl: { url: `https://s3.test/${vars.id}?v=${++n}&inline=${vars.inline}`, expiresAt: "", inline: vars.inline, contentType: "" } }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const file = (id: string, name: string, ext: string, size = 100): PreviewItem => ({ id, name, kind: "FILE", ext, size, category: null });
const FILES = [file("a", "Beach.jpg", "jpg"), file("b", "Wedding.mov", "mov"), file("c", "Budget.xlsx", "xlsx")];

function show(item: PreviewItem, handlers: Partial<{ onNavigate: (id: string) => void; onClose: () => void }> = {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <FilePreview item={item} files={FILES} onNavigate={handlers.onNavigate ?? vi.fn()} onClose={handlers.onClose ?? vi.fn()} onDetails={vi.fn()} />
    </QueryClientProvider>,
  );
}

describe("FilePreview (R20, R22)", () => {
  it("shows an image from a preview link", async () => {
    show(FILES[0]!);
    const img = (await screen.findByRole("img", { name: "Beach.jpg" })) as HTMLImageElement;
    expect(img.src).toContain("https://s3.test/a");
    expect(img.src).toContain("inline=true");
    expect(screen.getByText(/1 of 3/)).toBeTruthy();
  });

  it("steps through the folder's files with the arrow keys", async () => {
    const onNavigate = vi.fn();
    show(FILES[1]!, { onNavigate });
    await screen.findByText("Wedding.mov");
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "ArrowRight" });
    expect(onNavigate).toHaveBeenLastCalledWith("c");
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "ArrowLeft" });
    expect(onNavigate).toHaveBeenLastCalledWith("a");
  });

  it("offers a download for types it can't show, as an attachment link", async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    show(FILES[2]!);
    expect(screen.getByText("No preview for this kind of file")).toBeTruthy();
    const buttons = screen.getAllByRole("button", { name: "Download" });
    await userEvent.click(buttons[buttons.length - 1]!);
    await waitFor(() => expect(click).toHaveBeenCalled());
    expect(api.gql).toHaveBeenLastCalledWith(expect.anything(), { id: "c", inline: false });
    click.mockRestore();
  });

  it("gets a fresh link and resumes when a video's link lapses mid-play", async () => {
    show(FILES[1]!);
    const video = await waitFor(() => {
      const v = document.querySelector("video");
      if (!v) throw new Error("no video yet");
      return v;
    });
    expect(video.src).toContain("v=1");
    Object.defineProperty(video, "currentTime", { value: 42, writable: true });
    fireEvent.error(video);
    await waitFor(() => expect(document.querySelector("video")!.src).toContain("v=2"));
    const fresh = document.querySelector("video")!;
    fireEvent.loadedMetadata(fresh);
    expect(fresh.currentTime).toBe(42);
    // A second failure right away: the file itself won't play here.
    fireEvent.error(fresh);
    expect(await screen.findByText("This browser can't show this file")).toBeTruthy();
  });

  it("shows text as text, and markdown formatted without running HTML in it", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response("# Recipes\n\n<script>alert(1)</script>\n\n- pie"))));
    show(file("m", "notes.md", "md"));
    expect(await screen.findByRole("heading", { name: "Recipes" })).toBeTruthy();
    expect(screen.getByText("pie").tagName).toBe("LI");
    expect(document.querySelector(".markdown script")).toBeNull();
  });

  it("shows a Word file, whatever its extension says, and works by keyboard inside it (R58, N7)", async () => {
    const bytes = await docxFile();
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(bytes))));
    const onNavigate = vi.fn();
    const onClose = vi.fn();
    // A .docx named .doc, second in the folder.
    const letter = file("b", "Letter.doc", "doc");
    show(letter, { onNavigate, onClose });
    const frame = await screen.findByTitle<HTMLIFrameElement>("Letter.doc");
    loadFrame(frame);
    const main = frame.contentDocument!.querySelector("main")!;
    await waitFor(() => expect(main.textContent).toContain("Dear Grandma"));
    fireEvent.keyDown(main, { key: "ArrowRight" });
    expect(onNavigate).toHaveBeenLastCalledWith("c");
    fireEvent.keyDown(main, { key: "Escape" });
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("offers a download when a Word file can't be read or is too big (R60)", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response("not a Word file"))));
    show(file("w", "Broken.doc", "doc"));
    loadFrame(await screen.findByTitle<HTMLIFrameElement>("Broken.doc"));
    expect(await screen.findByText(/may be damaged or password-protected/)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Download" })).toHaveLength(2);
    cleanup();
    show(file("w", "Huge.doc", "doc", 21 * 1024 * 1024));
    expect(screen.getByText("This file is too big to preview")).toBeTruthy();
  });

  it("closes with the close button", async () => {
    const onClose = vi.fn();
    show(FILES[0]!, { onClose });
    await userEvent.click(screen.getByRole("button", { name: "Close preview" }));
    expect(onClose).toHaveBeenCalled();
  });
});
