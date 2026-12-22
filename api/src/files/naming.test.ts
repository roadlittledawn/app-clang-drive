import { describe, expect, it } from "vitest";
import { categoryOf, cleanMimeType, extensionOf, withCopyNumber } from "./naming.js";

describe("file naming", () => {
  it("finds the extension", () => {
    expect(extensionOf("Scan.PDF")).toBe("pdf");
    expect(extensionOf("archive.tar.gz")).toBe("gz");
    expect(extensionOf("README")).toBe("");
    expect(extensionOf(".env")).toBe("");
    expect(extensionOf("trailing.")).toBe("");
  });

  it("numbers copies before the extension, keeping its case", () => {
    expect(withCopyNumber("photo.JPG", 2)).toBe("photo (2).JPG");
    expect(withCopyNumber("notes", 1)).toBe("notes (1)");
    expect(withCopyNumber(".env", 1)).toBe(".env (1)");
  });

  it("categorizes by extension, then MIME type", () => {
    expect(categoryOf("budget.xlsx", "application/octet-stream")).toBe("spreadsheet");
    expect(categoryOf("IMG_1.HEIC", "application/octet-stream")).toBe("image");
    expect(categoryOf("scan", "application/pdf")).toBe("pdf");
    expect(categoryOf("clip.mov", "video/quicktime")).toBe("video");
    expect(categoryOf("song", "audio/mpeg")).toBe("audio");
    expect(categoryOf("x.bin", "application/octet-stream")).toBe("other");
    // Browsers often send no type for these.
    expect(categoryOf("Christmas 1994.MOV", "application/octet-stream")).toBe("video");
    expect(categoryOf("voicemail.m4a", "")).toBe("audio");
    expect(categoryOf("scan.tiff", "")).toBe("image");
  });

  it("keeps valid MIME types and replaces anything else", () => {
    expect(cleanMimeType("Text/Plain; charset=utf-8")).toBe("text/plain");
    expect(cleanMimeType("")).toBe("application/octet-stream");
    expect(cleanMimeType("not a type")).toBe("application/octet-stream");
    expect(cleanMimeType(undefined)).toBe("application/octet-stream");
  });
});
