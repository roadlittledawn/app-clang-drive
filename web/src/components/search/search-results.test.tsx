// @vitest-environment jsdom
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { locationHref, SearchResults, type Hit } from "./search-results";
import { expectAccessible } from "@/test/axe";

afterEach(cleanup);

const hit = (over: Partial<Hit["item"]> = {}, highlights: Hit["highlights"] = []): Hit => ({
  driveName: "Family",
  highlights,
  item: {
    id: "f1",
    kind: "FILE",
    name: "Apple pie.pdf",
    driveId: "d1",
    parentId: "p1",
    category: "pdf",
    size: 2048,
    modifiedAt: "2019-03-04T10:00:00.000Z",
    uploaderName: "Mom",
    path: [{ id: "p1", name: "Grandma's Recipes" }],
    drive: { myRole: "EDITOR" },
    ...over,
  },
});

describe("locationHref", () => {
  it("opens a file's folder with the file picked out, and a folder itself", () => {
    expect(locationHref(hit().item)).toBe("/drive/d1/folder/p1?item=f1");
    expect(locationHref(hit({ parentId: null, path: [] }).item)).toBe("/drive/d1?item=f1");
    expect(locationHref(hit({ kind: "FOLDER", id: "p9" }).item)).toBe("/drive/d1/folder/p9");
    // A file shared on its own: its folder isn't the user's to open.
    expect(locationHref(hit({ parentId: null, path: [], drive: { myRole: "NONE" } }).item)).toBe("/shared?item=f1");
  });
});

describe("SearchResults", () => {
  it("shows the name, where it lives, and the matching passage with the words marked", async () => {
    const parts = [
      { text: "Six apples, ", hit: false },
      { text: "cinnamon", hit: true },
      { text: ", a butter crust", hit: false },
    ];
    render(<SearchResults hits={[hit({}, [{ field: "extractedText", parts }])]} />);
    const link = screen.getByRole("link", { name: /Apple pie\.pdf/ });
    expect(link.getAttribute("href")).toBe("/drive/d1/folder/p1?item=f1");
    expect(within(link).getByText("Family / Grandma's Recipes")).toBeTruthy();
    expect(within(link).getByText("cinnamon").tagName).toBe("MARK");
    expect(link.textContent).toContain("2.0 KB · Mom · Mar 4, 2019");
    await expectAccessible();
  });
});
