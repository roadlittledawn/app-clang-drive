/**
 * Draws a Word file into `container`, which must be inside the preview's sandboxed frame
 * (word-preview.tsx). Throws when the file can't be read: damaged, password-protected, or not
 * really a Word file. The library loads only when it's needed (N12).
 */
export async function mountWord(container: HTMLElement, bytes: ArrayBuffer): Promise<void> {
  const { mountMsDoc, parseMsDocToHtml } = await import("@file-viewer/doc");
  // The library's defaults, spelled out: links and linked images never point outside the file.
  const rendered = await parseMsDocToHtml(bytes, { renderOptions: { externalLinkPolicy: "block", externalResourcePolicy: "block" } });
  mountMsDoc(container, rendered);
  finish(container);
}

/**
 * Makes links plain text to the browser (R61), keeps paragraphs on their own lines, and rejects a
 * file nothing could be read from.
 */
function finish(container: HTMLElement): void {
  // Paragraphs that share their formatting (list items, in files not saved by Word) can come out as
  // one, with Word's paragraph mark (a carriage return, which browsers don't draw) between them.
  const texts = container.ownerDocument.createTreeWalker(container, 4 /* NodeFilter.SHOW_TEXT */);
  for (let node = texts.nextNode(); node; node = texts.nextNode()) if (node.nodeValue?.includes("\r")) node.nodeValue = node.nodeValue.replace(/\r\n?/g, "\n");
  for (const link of container.querySelectorAll("a, area")) for (const attr of ["href", "xlink:href", "target", "download", "ping"]) link.removeAttribute(attr);
  const body = [...container.children].filter((el) => el.localName !== "style");
  if (!body.some((el) => el.textContent?.trim() || el.querySelector("img, svg"))) throw new Error("Nothing to show in this file");
}
