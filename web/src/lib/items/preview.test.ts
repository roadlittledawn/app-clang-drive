import { describe, expect, it } from "vitest";
import { previewKind, TEXT_PREVIEW_MAX, tooBigToPreview, WORD_PREVIEW_MAX } from "./preview";

describe("previewKind (R22)", () => {
  it("previews images, PDFs, video, audio, text, markdown and Word files", () => {
    const k = (ext: string, size = 10) => previewKind({ kind: "FILE", ext, size });
    expect([k("JPG"), k("pdf"), k("mov"), k("m4a"), k("txt"), k("md"), k("DOC"), k("docx")]).toEqual(["image", "pdf", "video", "audio", "text", "markdown", "word", "word"]);
  });

  it("offers a download for everything else, big text files and folders", () => {
    expect(previewKind({ kind: "FILE", ext: "xlsx", size: 10 })).toBeNull();
    expect(previewKind({ kind: "FILE", ext: "svg", size: 10 })).toBeNull();
    expect(previewKind({ kind: "FILE", ext: "html", size: 10 })).toBeNull();
    expect(previewKind({ kind: "FILE", ext: "txt", size: TEXT_PREVIEW_MAX + 1 })).toBeNull();
    expect(previewKind({ kind: "FOLDER", ext: null })).toBeNull();
  });

  it("caps Word files at 20 MB, and tells too big from not previewable (R60)", () => {
    const doc = (size: number) => ({ kind: "FILE", ext: "doc", size });
    expect(previewKind(doc(WORD_PREVIEW_MAX))).toBe("word");
    expect(previewKind(doc(WORD_PREVIEW_MAX + 1))).toBeNull();
    expect(tooBigToPreview(doc(WORD_PREVIEW_MAX + 1))).toBe(true);
    expect(tooBigToPreview({ kind: "FILE", ext: "zip", size: WORD_PREVIEW_MAX + 1 })).toBe(false);
  });
});
