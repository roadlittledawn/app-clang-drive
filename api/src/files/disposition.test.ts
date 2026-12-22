import { describe, expect, it } from "vitest";
import { deliveryFor, filenameParams } from "./disposition.js";

describe("deliveryFor (R22, content safety)", () => {
  it("previews safe types inline, typed by extension rather than by the upload's claim", () => {
    expect(deliveryFor("Beach.JPG", "application/octet-stream", true)).toEqual({
      inline: true,
      contentType: "image/jpeg",
      contentDisposition: `inline; filename="Beach.JPG"; filename*=UTF-8''Beach.JPG`,
    });
    expect(deliveryFor("scan.pdf", "application/pdf", true).inline).toBe(true);
    expect(deliveryFor("notes.md", "text/markdown", true).contentType).toBe("text/plain; charset=utf-8");
  });

  it("never serves HTML, SVG or unknown types inline", () => {
    for (const [name, type] of [
      ["page.html", "text/html"],
      ["logo.svg", "image/svg+xml"],
      ["feed.xml", "application/xml"],
      ["tool.exe", "application/x-msdownload"],
      ["noext", "text/plain"],
    ]) {
      const d = deliveryFor(name!, type, true);
      expect(d.inline, name).toBe(false);
      expect(d.contentDisposition, name).toMatch(/^attachment; /);
    }
  });

  it("downloads in the stored type, but never as something a browser might run", () => {
    expect(deliveryFor("Budget.xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", false).contentType).toBe(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    );
    for (const t of ["text/html", "image/svg+xml", "application/xhtml+xml", "text/javascript", "application/xml"]) {
      expect(deliveryFor("x", t, false).contentType, t).toBe("application/octet-stream");
    }
    expect(deliveryFor("x.jpg", undefined, false).contentType).toBe("application/octet-stream");
    expect(deliveryFor("Beach.jpg", "image/jpeg", false).contentDisposition).toMatch(/^attachment; /);
  });
});

describe("filenameParams", () => {
  it("gives an ASCII fallback and the exact name in UTF-8", () => {
    expect(filenameParams(`Résumé "final".pdf`)).toBe(`filename="Resume final.pdf"; filename*=UTF-8''R%C3%A9sum%C3%A9%20%22final%22.pdf`);
    expect(filenameParams("家族.jpg")).toBe(`filename="__.jpg"; filename*=UTF-8''%E5%AE%B6%E6%97%8F.jpg`);
    expect(filenameParams("Mom's (old) recipes*.txt")).toBe(`filename="Mom's (old) recipes*.txt"; filename*=UTF-8''Mom%27s%20%28old%29%20recipes%2A.txt`);
  });
});
