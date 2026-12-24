// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ItemList, type ListItem } from "./item-list";
import { DEFAULT_SORT } from "./sort";

const item = (id: string, kind: "FILE" | "FOLDER", name: string): ListItem => ({
  id,
  kind,
  name,
  size: kind === "FILE" ? 2048 : null,
  skipContents: false,
  category: kind === "FILE" ? "pdf" : null,
  ext: kind === "FILE" ? "pdf" : null,
  modifiedAt: "2026-03-04T10:00:00.000Z",
  uploaderName: "Alice",
  thumbnailUrl: null,
});

const ITEMS = [
  item("f1", "FOLDER", "Letters"),
  item("f2", "FOLDER", "Photos"),
  item("d1", "FILE", "Budget.pdf"),
  item("d2", "FILE", "Deed.pdf"),
  item("d3", "FILE", "Will.pdf"),
];

function renderList(layout: "list" | "grid" = "list", onSort = vi.fn()) {
  render(
    <ItemList
      items={ITEMS}
      layout={layout}
      sort={DEFAULT_SORT}
      onSort={onSort}
      hrefFor={(i) => (i.kind === "FOLDER" ? `/drive/x/folder/${i.id}` : undefined)}
    />,
  );
  const el = (name: string) => screen.getByLabelText(name);
  // Focus the list's Tab stop. (jsdom ignores CSS, so the column headers, hidden on narrow screens,
  // would come first in Tab order.)
  const enter = () => ITEMS.map((i) => el(i.name)).find((e) => e.tabIndex === 0)!.focus();
  return { onSort, el, enter };
}

describe("ItemList keyboard navigation", () => {
  afterEach(cleanup);

  it("is a single Tab stop", async () => {
    const { el, enter } = renderList();
    expect(ITEMS.filter((i) => el(i.name).tabIndex === 0).map((i) => i.name)).toEqual(["Letters"]);
    enter();
    await userEvent.tab();
    // Tab leaves the list instead of walking through every item.
    expect(ITEMS.some((i) => document.activeElement === el(i.name))).toBe(false);
  });

  it("moves with the arrow keys and jumps with Home and End", async () => {
    const { el, enter } = renderList();
    enter();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}");
    expect(document.activeElement).toBe(el("Budget.pdf"));
    expect(el("Budget.pdf").tabIndex).toBe(0);
    expect(el("Letters").tabIndex).toBe(-1);
    await userEvent.keyboard("{ArrowUp}");
    expect(document.activeElement).toBe(el("Photos"));
    await userEvent.keyboard("{End}");
    expect(document.activeElement).toBe(el("Will.pdf"));
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(el("Will.pdf"));
    await userEvent.keyboard("{Home}");
    expect(document.activeElement).toBe(el("Letters"));
  });

  it("returns to the last focused item when tabbing back in", async () => {
    const { el, enter } = renderList();
    enter();
    await userEvent.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}");
    expect(el("Deed.pdf").tabIndex).toBe(0);
    await userEvent.tab();
    await userEvent.tab({ shift: true });
    expect(document.activeElement).toBe(el("Deed.pdf"));
  });

  it("ignores left and right in a list", async () => {
    const { el, enter } = renderList();
    enter();
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(el("Letters"));
  });

  it("moves by row in a grid", async () => {
    // Lay the grid out 3 per row: jsdom has no layout, so give each tile a position.
    const rect = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const index = ITEMS.findIndex((i) => i.name === this.getAttribute("aria-label"));
      return { top: Math.floor(index / 3) * 100, left: (index % 3) * 100 } as DOMRect;
    });
    const { el, enter } = renderList("grid");
    enter();
    // Row 1: Letters, Photos, Budget. Row 2: Deed, Will.
    await userEvent.keyboard("{ArrowRight}");
    expect(document.activeElement).toBe(el("Photos"));
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(el("Will.pdf"));
    await userEvent.keyboard("{ArrowLeft}{ArrowUp}");
    expect(document.activeElement).toBe(el("Letters"));
    rect.mockRestore();
  });

  it("makes folders links (Enter opens them) and files focusable", () => {
    const { el } = renderList();
    expect(el("Photos").getAttribute("href")).toBe("/drive/x/folder/f2");
    expect(el("Deed.pdf").tagName).toBe("DIV");
    expect(el("Deed.pdf").getAttribute("aria-describedby")).toBe("meta-d2");
  });
});

describe("ItemList sort headers", () => {
  afterEach(cleanup);

  it("asks to sort by the clicked column and announces the current order", async () => {
    const { onSort } = renderList();
    expect(screen.getByRole("button", { name: "Sort by Name, ascending" })).toBeTruthy();
    await userEvent.click(screen.getByRole("button", { name: "Sort by Modified" }));
    expect(onSort).toHaveBeenCalledWith("MODIFIED");
  });
});

describe("ItemList actions", () => {
  afterEach(cleanup);

  const renderWith = (props: Partial<Parameters<typeof ItemList>[0]>) =>
    render(
      <ItemList
        items={ITEMS}
        layout="list"
        sort={DEFAULT_SORT}
        onSort={vi.fn()}
        hrefFor={(i) => (i.kind === "FOLDER" ? `/drive/x/folder/${i.id}` : undefined)}
        {...props}
      />,
    );

  it("selects a file by click or Enter, and opens details with i or the details button", async () => {
    const onSelect = vi.fn();
    const onDetails = vi.fn();
    renderWith({ onSelect, onDetails });
    const user = userEvent.setup();
    await user.click(screen.getByLabelText("Budget.pdf"));
    expect(onSelect).toHaveBeenLastCalledWith(expect.objectContaining({ id: "d1" }));
    screen.getByLabelText("Deed.pdf").focus();
    await user.keyboard("{Enter}");
    expect(onSelect).toHaveBeenLastCalledWith(expect.objectContaining({ id: "d2" }));
    screen.getByLabelText("Letters").focus();
    await user.keyboard("i");
    expect(onDetails).toHaveBeenLastCalledWith(expect.objectContaining({ id: "f1" }));
    await user.click(screen.getByRole("button", { name: "Details for Will.pdf" }));
    expect(onDetails).toHaveBeenLastCalledWith(expect.objectContaining({ id: "d3" }));
    expect(screen.getByRole("button", { name: "Details for Will.pdf" }).tabIndex).toBe(-1);
  });

  it("previews a file with Space or a double-click", async () => {
    const onOpen = vi.fn();
    renderWith({ onOpen, onSelect: vi.fn() });
    screen.getByLabelText("Deed.pdf").focus();
    await userEvent.keyboard(" ");
    expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ id: "d2" }));
    await userEvent.dblClick(screen.getByLabelText("Will.pdf"));
    expect(onOpen).toHaveBeenLastCalledWith(expect.objectContaining({ id: "d3" }));
  });

  it("starts renaming with F2 and shows the field in the row", async () => {
    const onRename = vi.fn();
    const { rerender } = renderWith({ onRename });
    screen.getByLabelText("Photos").focus();
    await userEvent.keyboard("{F2}");
    expect(onRename).toHaveBeenCalledWith(expect.objectContaining({ id: "f2" }));
    rerender(
      <ItemList
        items={ITEMS}
        layout="list"
        sort={DEFAULT_SORT}
        onSort={vi.fn()}
        hrefFor={() => undefined}
        renamingId="f2"
        renameField={(i) => <input aria-label={`Rename ${i.name}`} />}
      />,
    );
    expect(screen.getByLabelText("Rename Photos")).toBeTruthy();
    expect(screen.queryByLabelText("Photos")).toBeNull();
  });

  it("moves an item dropped on a folder, but not onto itself or a file", () => {
    const onDropInto = vi.fn();
    renderWith({ onDropInto });
    const data = new Map<string, string>();
    const dataTransfer = {
      setData: (t: string, v: string) => data.set(t, v),
      getData: (t: string) => data.get(t) ?? "",
      get types() {
        return [...data.keys()];
      },
      effectAllowed: "",
      dropEffect: "",
    };
    const budget = screen.getByLabelText("Budget.pdf");
    const letters = screen.getByLabelText("Letters");
    expect(budget.getAttribute("draggable")).toBe("true");
    fireEvent.dragStart(budget, { dataTransfer });
    fireEvent.dragOver(letters, { dataTransfer });
    expect(letters.hasAttribute("data-drop-target")).toBe(true);
    fireEvent.drop(letters, { dataTransfer });
    expect(onDropInto).toHaveBeenCalledWith(expect.objectContaining({ id: "f1" }), "d1");

    onDropInto.mockClear();
    fireEvent.drop(screen.getByLabelText("Deed.pdf"), { dataTransfer });
    fireEvent.dragStart(letters, { dataTransfer });
    fireEvent.drop(letters, { dataTransfer });
    expect(onDropInto).not.toHaveBeenCalled();
  });

  it("isn't draggable for viewers", () => {
    renderWith({});
    expect(screen.getByLabelText("Budget.pdf").getAttribute("draggable")).toBeNull();
  });
});

describe("ItemList grid previews", () => {
  it("shows an image's thumbnail, and the type icon when there's none or it fails to load", () => {
    const photo = { ...item("p1", "FILE", "Porch.jpg"), category: "image", ext: "jpg", thumbnailUrl: "https://thumbs.example/p1.webp" };
    const { container } = render(
      <ItemList items={[photo, ITEMS[2]]} layout="grid" sort={DEFAULT_SORT} onSort={vi.fn()} hrefFor={() => undefined} />,
    );
    const imgs = container.querySelectorAll("img");
    expect(imgs).toHaveLength(1);
    expect(imgs[0].getAttribute("src")).toBe("https://thumbs.example/p1.webp");
    expect(imgs[0].getAttribute("alt")).toBe("");
    fireEvent.error(imgs[0]);
    expect(container.querySelectorAll("img")).toHaveLength(0);
  });
});
