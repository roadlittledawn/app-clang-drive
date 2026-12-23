// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/graphql";
import { MoveDialog } from "./move-dialog";
import { expectAccessible } from "@/test/axe";

const api = vi.hoisted(() => ({ gql: vi.fn() }));
vi.mock("@/lib/api/graphql", async (orig) => ({ ...(await orig<object>()), gql: api.gql }));

/** Folder contents by folder id (null = root). */
const TREE: Record<string, { id: string; name: string; kind: string }[]> = {
  root: [
    { id: "a", name: "Archive", kind: "FOLDER" },
    { id: "p", name: "Photos", kind: "FOLDER" },
    { id: "x", name: "loose.pdf", kind: "FILE" },
  ],
  a: [{ id: "a1", name: "Old", kind: "FOLDER" }],
  a1: [],
  p: [],
};

let move: (vars: Record<string, unknown>) => Promise<unknown>;
beforeEach(() => {
  api.gql.mockReset();
  move = (vars) => Promise.resolve({ moveItems: (vars.ids as string[]).map((id) => ({ id, driveId: "d1" })) });
  api.gql.mockImplementation((doc: unknown, vars: Record<string, unknown>) => {
    if (String(doc).includes("mutation MoveItems")) return move(vars);
    const items = (TREE[(vars.id as string | null) ?? "root"] ?? []).map((i) => ({ ...i, size: null, category: null, ext: null, modifiedAt: "2026-01-01T00:00:00Z", uploaderName: "A" }));
    return Promise.resolve({ folder: { myRole: "OWNER", drive: { id: "d1", name: "", kind: "PERSONAL" }, folder: null, items, nextCursor: null } });
  });
});
afterEach(cleanup);

const onClose = vi.fn();
const onMoved = vi.fn();
const open = (items = [{ id: "p", name: "Photos", kind: "FOLDER", parentId: null }]) =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <MoveDialog items={items} driveId="d1" driveName="My Files" start={[]} onClose={onClose} onMoved={onMoved} />
    </QueryClientProvider>,
  );

describe("MoveDialog", () => {
  it("lists folders but not the ones moving, and moves into the one browsed to", async () => {
    open();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Archive" }));
    expect(screen.queryByRole("button", { name: "Photos" })).toBeNull();
    await user.click(await screen.findByRole("button", { name: "Old" }));
    expect(screen.getByText("Old", { selector: "[aria-current]" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Move here" }));
    const call = api.gql.mock.calls.find(([d]) => String(d).includes("MoveItems"))!;
    expect(call[1]).toEqual({ ids: ["p"], driveId: "d1", parentId: "a1" });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onMoved).toHaveBeenCalledWith({ id: "a1", name: "Old" });
    await expectAccessible();
  });

  it("works by keyboard: arrows, → to open, Backspace to go up", async () => {
    open([{ id: "x", name: "loose.pdf", kind: "FILE", parentId: null }]);
    const user = userEvent.setup();
    (await screen.findByRole("button", { name: "Archive" })).focus();
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement?.textContent).toBe("Photos");
    await user.keyboard("{ArrowUp}{ArrowRight}");
    expect(await screen.findByRole("button", { name: "Old" })).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.textContent).toBe("Old"));
    await user.keyboard("{Backspace}");
    expect(await screen.findByRole("button", { name: "Archive" })).toBeTruthy();
  });

  it("won't move to where it already is, and shows why a move failed", async () => {
    open([{ id: "x", name: "loose.pdf", kind: "FILE", parentId: null }]);
    const user = userEvent.setup();
    await screen.findByRole("button", { name: "Archive" });
    expect((screen.getByRole("button", { name: "Move here" }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByText("It's already here.")).toBeTruthy();
    move = () => Promise.reject(new ApiError('Something named "loose.pdf" is already there.', "CONFLICT", "NAME_TAKEN"));
    await user.click(screen.getByRole("button", { name: "Photos" }));
    await user.click(await screen.findByRole("button", { name: "Move here" }));
    expect((await screen.findByRole("alert")).textContent).toContain("already there");
  });
});
