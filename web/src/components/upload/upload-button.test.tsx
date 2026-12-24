// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UploadButton } from "./upload-button";

const file = (name: string, webkitRelativePath = "") => Object.assign(new File(["x"], name), { webkitRelativePath }) as File;

describe("UploadButton", () => {
  afterEach(cleanup);

  it("picks files in one click", async () => {
    const onFiles = vi.fn();
    render(<UploadButton onFiles={onFiles} />);
    const input = screen.getByLabelText("Choose files to upload") as HTMLInputElement;
    const click = vi.spyOn(input, "click");
    await userEvent.click(screen.getByRole("button", { name: "Upload" }));
    expect(click).toHaveBeenCalled();
  });

  it("offers a folder from its menu, by mouse or keyboard, and hands over the files with their folders", async () => {
    const onFiles = vi.fn();
    render(<UploadButton onFiles={onFiles} />);
    const folderInput = screen.getByLabelText("Choose a folder to upload") as HTMLInputElement;
    expect(folderInput.hasAttribute("webkitdirectory")).toBe(true);
    const click = vi.spyOn(folderInput, "click");

    const toggle = screen.getByRole("button", { name: "More upload options" });
    await userEvent.click(toggle);
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "Files…" }));
    await userEvent.keyboard("{ArrowDown}");
    expect(document.activeElement).toBe(screen.getByRole("menuitem", { name: "A folder…" }));
    await userEvent.keyboard("{Enter}");
    expect(click).toHaveBeenCalled();
    expect(screen.queryByRole("menu")).toBeNull();

    await userEvent.upload(folderInput, [file("a.jpg", "Trip/a.jpg"), file("b.jpg", "Trip/Day 1/b.jpg")]);
    const got = onFiles.mock.calls[0]![0] as { file: File; relativePath: string }[];
    expect(got.map((f) => [f.relativePath, f.file.name])).toEqual([
      ["Trip", "a.jpg"],
      ["Trip/Day 1", "b.jpg"],
    ]);
  });

  it("uploads files or a folder unread when chosen from the menu, and normally otherwise (R56)", async () => {
    const onFiles = vi.fn();
    render(<UploadButton onFiles={onFiles} />);
    const filesInput = screen.getByLabelText("Choose files to upload") as HTMLInputElement;
    const folderInput = screen.getByLabelText("Choose a folder to upload") as HTMLInputElement;
    vi.spyOn(filesInput, "click");
    const folderClick = vi.spyOn(folderInput, "click");

    await userEvent.click(screen.getByRole("button", { name: "More upload options" }));
    expect(screen.getByText("Not searchable by their words, and never sent to AI.")).toBeTruthy();
    await userEvent.click(screen.getByRole("menuitem", { name: "Files, unread…" }));
    await userEvent.upload(filesInput, [file("1040.pdf")]);
    expect(onFiles.mock.calls[0]![1]).toEqual({ skipContents: true });

    await userEvent.click(screen.getByRole("button", { name: "More upload options" }));
    await userEvent.click(screen.getByRole("menuitem", { name: "A folder, unread…" }));
    expect(folderClick).toHaveBeenCalled();
    await userEvent.upload(folderInput, [file("w2.pdf", "Taxes/w2.pdf")]);
    expect(onFiles.mock.calls[1]![1]).toEqual({ skipContents: true });

    // The main button is a normal upload again.
    await userEvent.click(screen.getByRole("button", { name: "Upload" }));
    await userEvent.upload(filesInput, [file("photo.jpg")]);
    expect(onFiles.mock.calls[2]![1]).toEqual({ skipContents: false });
  });

  it("says so instead in a folder that's already unread", async () => {
    render(<UploadButton onFiles={vi.fn()} folderUnread />);
    await userEvent.click(screen.getByRole("button", { name: "More upload options" }));
    expect(screen.queryByRole("menuitem", { name: "Files, unread…" })).toBeNull();
    expect(screen.getByText(/nothing uploaded here will be/)).toBeTruthy();
  });

  it("closes its menu with Escape, back to the toggle", async () => {
    render(<UploadButton onFiles={vi.fn()} />);
    const toggle = screen.getByRole("button", { name: "More upload options" });
    await userEvent.click(toggle);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(toggle);
  });
});
