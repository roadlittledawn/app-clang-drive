import { describe, expect, it } from "vitest";
import { previewKind, TEXT_PREVIEW_MAX } from "./preview";

describe("previewKind (R22)", () => {
  it("previews images, PDFs, video, audio, text and markdown", () => {
    const k = (ext: string, size = 10) => previewKind({ kind: "FILE", ext, size });
    expect([k("JPG"), k("pdf"), k("mov"), k("m4a"), k("txt"), k("md")]).toEqual(["image", "pdf", "video", "audio", "text", "markdown"]);
  });

  it("offers a download for everything else, big text files and folders", () => {
    expect(previewKind({ kind: "FILE", ext: "docx", size: 10 })).toBeNull();
    expect(previewKind({ kind: "FILE", ext: "svg", size: 10 })).toBeNull();
    expect(previewKind({ kind: "FILE", ext: "html", size: 10 })).toBeNull();
    expect(previewKind({ kind: "FILE", ext: "txt", size: TEXT_PREVIEW_MAX + 1 })).toBeNull();
    expect(previewKind({ kind: "FOLDER", ext: null })).toBeNull();
  });
});
