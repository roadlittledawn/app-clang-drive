import { describe, expect, it, vi } from "vitest";
import { MAX_TOASTS, ToastStore } from "./store";

describe("ToastStore", () => {
  it("keeps the newest three, oldest first", () => {
    const store = new ToastStore();
    for (const n of [1, 2, 3, 4]) store.show({ text: `t${n}` });
    expect(store.getSnapshot().map((t) => t.text)).toEqual(["t2", "t3", "t4"]);
    expect(store.getSnapshot()).toHaveLength(MAX_TOASTS);
  });

  it("updates a toast in place, bumping its version so its timer restarts", () => {
    const store = new ToastStore();
    const id = store.show({ text: "Moved", action: { label: "Undo", run: () => {} } });
    store.update(id, { text: "Restored" });
    expect(store.getSnapshot()).toEqual([{ id, text: "Restored", version: 1 }]);
    store.update(999, { text: "nothing" });
    expect(store.getSnapshot()).toHaveLength(1);
  });

  it("runs a button action once and removes the button", () => {
    const store = new ToastStore();
    const run = vi.fn();
    const id = store.show({ text: "Moved", action: { label: "Undo", run } });
    store.act(id);
    store.act(id);
    expect(run).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot()[0]!.action).toBeUndefined();
  });

  it("tells subscribers about changes", () => {
    const store = new ToastStore();
    const listener = vi.fn();
    const off = store.subscribe(listener);
    const id = store.show({ text: "a" });
    store.dismiss(id);
    store.dismiss(id);
    expect(listener).toHaveBeenCalledTimes(2);
    off();
    store.show({ text: "b" });
    expect(listener).toHaveBeenCalledTimes(2);
  });
});
