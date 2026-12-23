// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BottomDock } from "@/components/shell/bottom-dock";
import { TOAST_MS, ToastStore } from "@/lib/toast/store";
import { ToastProvider } from "./toast-provider";
import { expectAccessible } from "@/test/axe";

let store: ToastStore;
function renderDock(tray = <section aria-label="Uploads" />) {
  store = new ToastStore();
  render(
    <ToastProvider store={store}>
      <BottomDock tray={tray} />
    </ToastProvider>,
  );
}
const show = (text: string, action?: Parameters<ToastStore["show"]>[0]["action"]) => act(() => void store.show({ text, action }));
const toastTexts = () => screen.queryAllByRole("listitem").map((li) => li.querySelector("p")!.textContent);
const advance = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("toasts", () => {
  it("sit above the upload tray, newest last, at most three", async () => {
    renderDock();
    for (const n of [1, 2, 3, 4]) show(`Toast ${n}`);
    expect(toastTexts()).toEqual(["Toast 2", "Toast 3", "Toast 4"]);
    const list = screen.getByRole("list", { name: "Notifications" });
    const tray = screen.getByRole("region", { name: "Uploads" });
    expect(list.compareDocumentPosition(tray) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await expectAccessible();
  });

  it("dismiss themselves after 8 seconds", () => {
    renderDock();
    show("Moved “a.pdf” to the trash.");
    advance(TOAST_MS - 1);
    expect(toastTexts()).toHaveLength(1);
    advance(1);
    expect(toastTexts()).toHaveLength(0);
  });

  it("pause while hovered or focused, then finish the time that was left", () => {
    renderDock();
    show("Moved");
    const toast = screen.getByRole("listitem");
    advance(5000);
    fireEvent.mouseEnter(toast);
    advance(20_000);
    expect(toastTexts()).toHaveLength(1);
    fireEvent.mouseLeave(toast);
    advance(2999);
    expect(toastTexts()).toHaveLength(1);

    fireEvent.focus(within(toast).getByRole("button", { name: "Dismiss" }));
    advance(20_000);
    expect(toastTexts()).toHaveLength(1);
    fireEvent.blur(within(toast).getByRole("button", { name: "Dismiss" }));
    advance(1);
    expect(toastTexts()).toHaveLength(0);
  });

  it("pause while the tab is in the background", () => {
    renderDock();
    show("Moved");
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    advance(20_000);
    expect(toastTexts()).toHaveLength(1);
    hidden.mockReturnValue(false);
    act(() => void document.dispatchEvent(new Event("visibilitychange")));
    advance(TOAST_MS);
    expect(toastTexts()).toHaveLength(0);
  });

  it("run Undo once, and restart the timer when updated", () => {
    renderDock();
    const run = vi.fn();
    let id = 0;
    act(() => {
      id = store.show({ text: "Moved", action: { label: "Undo", run } });
    });
    advance(6000);
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    expect(run).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Undo" })).toBeNull();
    act(() => store.update(id, { text: "Restored" }));
    fireEvent.mouseLeave(screen.getByRole("listitem"));
    advance(TOAST_MS - 1);
    expect(toastTexts()).toEqual(["Restored"]);
    advance(1);
    expect(toastTexts()).toEqual([]);
  });

  it("close with × or Escape, and offer links", () => {
    renderDock();
    show("One");
    show("Restored Family.", { label: "Open it", href: "/drive/d1" });
    expect(screen.getByRole("link", { name: "Open it" }).getAttribute("href")).toBe("/drive/d1");
    fireEvent.click(within(screen.getAllByRole("listitem")[0]!).getByRole("button", { name: "Dismiss" }));
    expect(toastTexts()).toEqual(["Restored Family."]);
    fireEvent.keyDown(screen.getByRole("listitem"), { key: "Escape" });
    expect(toastTexts()).toEqual([]);
  });

  it("announce the newest message to screen readers", () => {
    renderDock();
    const live = document.querySelector('[aria-live="polite"]')!;
    expect(live.textContent).toBe("");
    show("Moved “a.pdf” to the trash.", { label: "Undo", run: () => {} });
    expect(live.textContent).toBe("Moved “a.pdf” to the trash. Undo is available.");
  });
});
