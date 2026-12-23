import { describe, expect, it } from "vitest";
import { docxWith, odtWith, pdfWithText, pptxWith, xlsxWith } from "../test/fixtures.js";
import { officeText, pdfText, routeFor, textFrom, truncateUtf8 } from "./extract.js";

describe("routeFor", () => {
  it("sends each type to its extractor, and skips what isn't processed", () => {
    expect(routeFor({ ext: "pdf", size: 10 })).toEqual({ kind: "pdf" });
    expect(routeFor({ ext: "docx", size: 10 })).toEqual({ kind: "office", format: "docx" });
    expect(routeFor({ ext: "ods", size: 10 })).toEqual({ kind: "office", format: "odf" });
    expect(routeFor({ ext: "md", size: 10 })).toEqual({ kind: "text" });
    expect(routeFor({ ext: "", mimeType: "text/plain", size: 10 })).toEqual({ kind: "text" });
    expect(routeFor({ ext: "jpg", category: "image", size: 10 })).toEqual({ kind: "image" });
    expect(routeFor({ ext: "heic", category: "image", size: 10 })).toMatchObject({ kind: "skip", reason: expect.stringContaining("image type") });
    expect(routeFor({ ext: "mov", category: "video", size: 10 })).toMatchObject({ kind: "skip", reason: expect.stringContaining("Video") });
    expect(routeFor({ ext: "zip", category: "archive", size: 10 })).toMatchObject({ kind: "skip" });
    expect(routeFor({ ext: "doc", category: "document", size: 10 })).toMatchObject({ kind: "skip" });
  });

  it("skips files too big to read", () => {
    expect(routeFor({ ext: "txt", size: 3 * 1024 ** 3 })).toMatchObject({ kind: "skip", reason: "Files over 2 GB aren't processed." });
    expect(routeFor({ ext: "pdf", size: 400 * 1024 ** 2 })).toMatchObject({ kind: "skip" });
  });
});

describe("extractors", () => {
  it("reads plain text, dropping a BOM and squeezing whitespace", () => {
    expect(textFrom(new TextEncoder().encode("\uFEFFHello   world\r\n\r\n\r\n\r\nBye\t\tnow"))).toBe("Hello world\n\nBye now");
  });

  it("reads a PDF's text layer", async () => {
    const { text, pages } = await pdfText(pdfWithText(["Quarterly property tax (2024)", "Parcel 18-221"]));
    expect(pages).toBe(1);
    expect(text).toContain("Quarterly property tax (2024)");
    expect(text).toContain("Parcel 18-221");
  });

  it("refuses something that isn't a PDF", async () => {
    await expect(pdfText(new TextEncoder().encode("not a pdf"))).rejects.toThrow();
  });

  it("reads Word, PowerPoint, Excel and OpenDocument files", () => {
    expect(officeText(docxWith(["Dear Grandma,", "Thanks &amp; love"]), "docx")).toBe("Dear Grandma,\nThanks & love");
    const slides = Array.from({ length: 10 }, (_, i) => [`Slide ${i + 1}`]);
    const pptx = officeText(pptxWith(slides), "pptx");
    expect(pptx.indexOf("Slide 2")).toBeLessThan(pptx.indexOf("Slide 10"));
    expect(officeText(xlsxWith(["Budget", "Groceries"], [42, 7.5]), "xlsx")).toBe("Budget\nGroceries\n42 7.5");
    expect(officeText(odtWith(["Recipe: lemon bars", "Bake 25 minutes"]), "odf")).toBe("Recipe: lemon bars\nBake 25 minutes");
  });

  it("refuses a damaged Office file", () => {
    expect(() => officeText(new Uint8Array([1, 2, 3]), "docx")).toThrow();
  });

  it("cuts text to a byte limit without splitting a character", () => {
    expect(truncateUtf8("abc", 10)).toBe("abc");
    expect(truncateUtf8("ééé", 5)).toBe("éé");
  });
});
