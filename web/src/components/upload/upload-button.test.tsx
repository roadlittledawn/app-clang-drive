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

  it("closes its menu with Escape, back to the toggle", async () => {
    render(<UploadButton onFiles={vi.fn()} />);
    const toggle = screen.getByRole("button", { name: "More upload options" });
    await userEvent.click(toggle);
    await userEvent.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(toggle);
  });
});
