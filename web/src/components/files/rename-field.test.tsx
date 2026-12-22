// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/graphql";
import { RenameField } from "./rename-field";

afterEach(cleanup);

describe("RenameField", () => {
  it("selects the name without its extension, and saves on Enter", async () => {
    const onRename = vi.fn().mockResolvedValue({});
    const onDone = vi.fn();
    render(<RenameField name="Tax Return.pdf" kind="FILE" onRename={onRename} onDone={onDone} />);
    const input = screen.getByLabelText("New name for Tax Return.pdf") as HTMLInputElement;
    expect(document.activeElement).toBe(input);
    expect([input.selectionStart, input.selectionEnd]).toEqual([0, 10]);
    await userEvent.keyboard("Taxes 2024{Enter}");
    expect(onRename).toHaveBeenCalledWith("Taxes 2024.pdf");
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("cancels with Esc, and doesn't save an unchanged name", async () => {
    const onRename = vi.fn();
    const onDone = vi.fn();
    render(<RenameField name="Photos" kind="FOLDER" onRename={onRename} onDone={onDone} />);
    await userEvent.keyboard("Elsewhere{Escape}");
    expect(onRename).not.toHaveBeenCalled();
    expect(onDone).toHaveBeenCalledTimes(1);
  });

  it("keeps the field open with the error when the name is taken", async () => {
    const onRename = vi.fn().mockRejectedValue(new ApiError('Something named "Taxes" is already there.', "CONFLICT", "NAME_TAKEN"));
    const onDone = vi.fn();
    render(<RenameField name="Old" kind="FOLDER" onRename={onRename} onDone={onDone} />);
    await userEvent.keyboard("Taxes{Enter}");
    expect((await screen.findByRole("alert")).textContent).toContain("already there");
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.getByLabelText("New name for Old").getAttribute("aria-invalid")).toBe("true");
  });
});
