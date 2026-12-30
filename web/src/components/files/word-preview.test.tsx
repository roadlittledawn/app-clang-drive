// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import { expectAccessible } from "@/test/axe";
import { docxFile } from "@/test/docx";
import { loadFrame } from "@/test/frame";
import { WordPreview } from "./word-preview";

const fixture = (name: string) => new Uint8Array(readFileSync(`${import.meta.dirname}/../../test/fixtures/${name}`));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function show(bytes: Uint8Array<ArrayBuffer>, status = 200) {
  vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(bytes, { status }))));
  const on = { fail: vi.fn(), close: vi.fn(), key: vi.fn() };
  render(
    <div onKeyDown={(e) => on.key(e.key)}>
      <WordPreview url="https://s3.test/essay" name="Essay.doc" onFail={on.fail} onClose={on.close} />
    </div>,
  );
  const frame = screen.getByTitle<HTMLIFrameElement>("Essay.doc");
  loadFrame(frame);
  return { ...on, frame };
}

async function drawn(frame: HTMLIFrameElement) {
  await waitFor(() => expect(frame.contentDocument?.querySelector("main")?.textContent).toBeTruthy(), { timeout: 5000 });
  return frame.contentDocument!.querySelector("main")!;
}

describe("WordPreview (R58)", () => {
  it("shows a .doc file's text with its formatting", async () => {
    const main = await drawn(show(fixture("essay.doc")).frame);
    const span = (text: string) => [...main.querySelectorAll("span")].find((s) => s.textContent === text)!;
    expect(span("bold words").style.fontWeight).toBe("700");
    expect(span("italic words").style.fontStyle).toBe("italic");
    expect(span("A centered line").closest("p")!.style.textAlign).toBe("center");
    expect(main.textContent).toContain("“quoted” at the café");
    expect([...main.querySelectorAll("td")].map((td) => td.textContent)).toEqual(["Apples", "12", "Pears", "7"]);
  });

  it("keeps list items on their own lines", async () => {
    const main = await drawn(show(fixture("essay.doc")).frame);
    expect(main.textContent).toMatch(/First point\n\s*•\s*Second point/);
    expect(main.textContent).not.toContain("\r");
  });

  it("covers the frame while loading instead of hiding it, so Safari's scroll wheel works", async () => {
    const { frame } = show(fixture("essay.doc"));
    expect(screen.getByText("Loading…")).toBeTruthy();
    expect(frame.className).not.toMatch(/invisible|hidden|opacity-0/);
    await drawn(frame);
    await waitFor(() => expect(screen.queryByText("Loading…")).toBeNull());
  });

  it("draws once its page loads, even after an earlier load of the empty frame", async () => {
    vi.stubGlobal("fetch", vi.fn(() => Promise.resolve(new Response(fixture("essay.doc")))));
    render(<WordPreview url="https://s3.test/essay" name="Essay.doc" onFail={vi.fn()} onClose={vi.fn()} />);
    const frame = screen.getByTitle<HTMLIFrameElement>("Essay.doc");
    fireEvent.load(frame);
    expect(fetch).not.toHaveBeenCalled();
    loadFrame(frame);
    expect((await drawn(frame)).textContent).toContain("The Essay Title");
  });

  it("has no accessibility problems (N7)", async () => {
    await drawn(show(fixture("essay.doc")).frame);
    await waitFor(() => expect(screen.queryByText("Loading…")).toBeNull());
    await expectAccessible();
  });

  it("can't run scripts, load anything or follow links (N10, R61)", async () => {
    const { frame } = show(fixture("essay.doc"));
    const main = await drawn(frame);
    expect(frame.getAttribute("sandbox")).toBe("allow-same-origin");
    const policy = frame.contentDocument!.querySelector("meta[http-equiv='Content-Security-Policy']")!.getAttribute("content");
    expect(policy).toContain("default-src 'none'");
    expect(policy).not.toMatch(/https?:|\*|script-src/);
    expect(main.textContent).toContain("the example site");
    expect(main.querySelector("[href]")).toBeNull();
  });

  it("passes Esc and the arrow keys on from inside the document (N7)", async () => {
    const { frame, close, key } = show(fixture("essay.doc"));
    const main = await drawn(frame);
    fireEvent.keyDown(main, { key: "ArrowRight" });
    expect(key).toHaveBeenLastCalledWith("ArrowRight");
    fireEvent.keyDown(main, { key: "Escape" });
    expect(close).toHaveBeenCalledOnce();
  });

  it("gives up on a damaged file, a password-protected one, and a failed download (R60)", async () => {
    const encrypted = fixture("essay.doc");
    // The fEncrypted bit in the file header (the FIB), at the start of the WordDocument stream.
    const fib = encrypted.findIndex((b, i) => i % 512 === 0 && b === 0xec && encrypted[i + 1] === 0xa5);
    expect(fib).toBeGreaterThan(0);
    encrypted[fib + 11]! |= 0x01;
    for (const [bytes, status] of [[new Uint8Array(5000), 200], [encrypted, 200], [fixture("essay.doc"), 403]] as const) {
      const { fail } = show(bytes, status);
      await waitFor(() => expect(fail).toHaveBeenCalled());
      cleanup();
    }
  });
});

describe("WordPreview with .docx (R58)", () => {
  it("shows its text, formatting, table and embedded image", async () => {
    const main = await drawn(show(await docxFile()).frame);
    const span = (text: string) => [...main.querySelectorAll("span")].find((s) => s.textContent === text)!;
    expect(main.querySelector("p.docx_heading1")!.textContent).toBe("Dear Grandma");
    expect(span("bold words").style.fontWeight).toBe("bold");
    expect([...main.querySelectorAll("td")].map((td) => td.textContent)).toEqual(["Apples", "12"]);
    expect([...main.querySelectorAll("img")].map((i) => i.src.slice(0, 22))).toContain("data:image/png;base64,");
  });

  it("draws Word's symbol-font bullets as plain characters", async () => {
    const main = await drawn(show(await docxFile()).frame);
    const bullets = [...main.querySelectorAll("style")].flatMap((s) => [...s.textContent!.matchAll(/content: "(.)\\9"/g)].map((m) => m[1]));
    expect(bullets).toEqual(["•", "▪", "✓", "•", "o"]);
    expect(main.textContent).toContain("Done ✓");
    expect(main.textContent).not.toMatch(/[\uf000-\uf0ff]/);
  });

  it("shows no embedded web pages, outside images or working links (N10, R61)", async () => {
    const main = await drawn(show(await docxFile()).frame);
    expect(main.textContent).toContain("a link");
    expect(main.querySelector("[href], iframe, script")).toBeNull();
    expect(main.innerHTML).not.toMatch(/evil\.test|javascript:/);
  });

  it("gives up on a damaged one (R60)", async () => {
    const { fail } = show((await docxFile()).slice(0, 400));
    await waitFor(() => expect(fail).toHaveBeenCalled());
  });
});
