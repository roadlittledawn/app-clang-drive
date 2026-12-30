/**
 * Draws a Word file into `container`, which must be inside the preview's sandboxed frame
 * (word-preview.tsx). Throws when the file can't be read: damaged, password-protected, or not
 * really a Word file. Each library loads only when it's needed (N12).
 */
export async function mountWord(container: HTMLElement, bytes: ArrayBuffer): Promise<void> {
  // By content, not by name: a .docx is a zip, and either kind may carry the other's extension.
  const [p, k] = new Uint8Array(bytes);
  await (p === 0x50 && k === 0x4b ? mountDocx(container, bytes) : mountDoc(container, bytes));
  finish(container);
}

async function mountDocx(container: HTMLElement, bytes: ArrayBuffer): Promise<void> {
  const { renderAsync } = await import("docx-preview");
  await renderAsync(bytes, container, undefined, {
    // Images and fonts as data: links, so there are no blob: links to clean up.
    useBase64URL: true,
    // Web pages embedded in the file, which it would show in frames of their own.
    renderAltChunks: false,
  });
}

async function mountDoc(container: HTMLElement, bytes: ArrayBuffer): Promise<void> {
  const { mountMsDoc, parseMsDocToHtml } = await import("@file-viewer/doc");
  // The library's defaults, spelled out: links and linked images never point outside the file.
  const rendered = await parseMsDocToHtml(bytes, { renderOptions: { externalLinkPolicy: "block", externalResourcePolicy: "block" } });
  mountMsDoc(container, rendered);
}

/**
 * Word writes bullets and check marks as codes in its Symbol and Wingdings fonts (U+F000 to U+F0FF),
 * which most devices don't have or browsers can't draw. These are the common ones as plain characters.
 */
const SYMBOLS: Record<string, string> = {
  "\uf0b7": "•", "\uf06c": "●", "\uf0a7": "▪", "\uf06e": "■", "\uf06f": "□", "\uf0a8": "□", "\uf071": "❑", "\uf076": "❖",
  "\uf075": "◆", "\uf0d8": "➢", "\uf0e0": "→", "\uf0e8": "→", "\uf0fc": "✓", "\uf0fb": "✗", "\uf0fe": "☑", "\uf0fd": "☒", "\uf02d": "–",
};

/**
 * Makes links plain text to the browser (R61), keeps paragraphs on their own lines, draws Word's
 * bullets, and rejects a file nothing could be read from.
 */
function finish(container: HTMLElement): void {
  const texts = container.ownerDocument.createTreeWalker(container, 4 /* NodeFilter.SHOW_TEXT */);
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    const text = node.nodeValue ?? "";
    // docx-preview draws list bullets from its styles, so there an unknown code is still a bullet.
    const unknown = node.parentElement?.localName === "style" ? "•" : undefined;
    const clean = text
      // Paragraphs that share their formatting (list items, in files not saved by Word) can come out as
      // one, with Word's paragraph mark (a carriage return, which browsers don't draw) between them.
      .replace(/\r\n?/g, "\n")
      .replace(/[\uf000-\uf0ff]/g, (c) => SYMBOLS[c] ?? unknown ?? c);
    if (clean !== text) node.nodeValue = clean;
  }
  for (const link of container.querySelectorAll("a, area")) for (const attr of ["href", "xlink:href", "target", "download", "ping"]) link.removeAttribute(attr);
  const body = [...container.children].filter((el) => el.localName !== "style");
  if (!body.some((el) => el.textContent?.trim() || el.querySelector("img, svg"))) throw new Error("Nothing to show in this file");
}
