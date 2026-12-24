// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useSyncExternalStore } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { TransferError, type Transport, type UploadApi } from "@/lib/upload/engine";
import { UploadManager } from "@/lib/upload/manager";
import { summarize, UploadTray } from "./upload-tray";
import { expectAccessible } from "@/test/axe";

const dest = { driveId: "d1", parentId: null, folderName: "Letters" };
const file = (name: string, size = 1000) => ({ name, size, type: "text/plain", slice: () => ({ size }) as Blob }) as File;

/** S3 that holds each PUT until the test says how it ends. */
function controllableManager() {
  const pending = new Map<string, { progress: (n: number) => void; ok: () => void; fail: () => void }>();
  const api: UploadApi = {
    begin: async (i) => ({ item: { id: i.name, name: i.name }, method: "SINGLE", url: i.name, contentType: "text/plain", partSize: null, partCount: null }),
    signParts: async () => [],
    complete: async (id) => ({ id, name: id }),
    abort: async () => true,
  };
  const transport: Transport = {
    put: (url, _body, { onProgress, signal }) =>
      new Promise((resolve, reject) => {
        pending.set(url, { progress: onProgress, ok: () => resolve({ etag: null }), fail: () => reject(new TransferError("x", 400)) });
        signal.addEventListener("abort", () => {
          pending.delete(url);
          reject(signal.reason);
        });
      }),
  };
  const manager = new UploadManager({ api, transport, sleep: async () => {} });
  const until = (name: string) => vi.waitFor(() => expect(pending.has(name)).toBe(true));
  const step = async (fn: () => void) => {
    await act(async () => {
      fn();
      await new Promise((r) => setTimeout(r, 5));
    });
  };
  return { manager, pending, until, step };
}

function Harness({ manager }: { manager: UploadManager }) {
  const entries = useSyncExternalStore(manager.subscribe, manager.getSnapshot);
  return <UploadTray manager={manager} entries={entries} />;
}

describe("UploadTray", () => {
  afterEach(cleanup);

  it("shows each file's progress and the batch's, then where the files went", async () => {
    const { manager, pending, until, step } = controllableManager();
    render(<Harness manager={manager} />);
    expect(screen.queryByRole("region", { name: "Uploads" })).toBeNull();

    await step(() => manager.add([file("a.txt", 1000), file("b.txt", 3000)], dest));
    await until("a.txt");
    expect(screen.getByRole("heading").textContent).toBe("Uploading 1 of 2");
    await step(() => pending.get("a.txt")!.progress(500));
    const bar = screen.getByRole("progressbar", { name: "Uploading a.txt" });
    expect(bar.getAttribute("aria-valuenow")).toBe("50");
    expect(screen.getByText(/^50% · /)).toBeTruthy();
    expect(screen.getByText(/of 3.9 KB$/)).toBeTruthy();

    await step(() => pending.get("a.txt")!.ok());
    await until("b.txt");
    await step(() => pending.get("b.txt")!.ok());
    expect(screen.getByRole("heading").textContent).toBe("2 uploaded");
    expect(screen.getAllByText("In Letters")).toHaveLength(2);
    expect(screen.getByText("Uploaded b.txt. 2 uploaded.")).toBeTruthy();

    await userEvent.click(screen.getByRole("button", { name: "Close uploads" }));
    expect(screen.queryByRole("region", { name: "Uploads" })).toBeNull();
    await expectAccessible();
  });

  it("marks files uploaded unread (R56)", async () => {
    const { manager, until, step } = controllableManager();
    render(<Harness manager={manager} />);
    await step(() => manager.add([file("1040.pdf")], dest, { skipContents: true }));
    await step(() => manager.add([file("photo.jpg")], dest));
    await until("1040.pdf");
    expect(screen.getAllByText("(contents not read)")).toHaveLength(1);
    await expectAccessible();
  });

  it("explains a failure in signal red, announces it, and retries the file", async () => {
    const { manager, pending, until, step } = controllableManager();
    render(<Harness manager={manager} />);
    await step(() => manager.add([file("a.txt")], dest));
    await until("a.txt");
    await step(() => pending.get("a.txt")!.fail());
    expect(screen.getByRole("heading").textContent).toBe("1 couldn't upload");
    const reason = screen.getByText("Storage refused the upload (400).");
    expect(reason.className).toContain("text-signal");
    expect(screen.getByText("Couldn't upload a.txt: Storage refused the upload (400).")).toBeTruthy();

    pending.delete("a.txt");
    await userEvent.click(screen.getByRole("button", { name: "Retry a.txt" }));
    await until("a.txt");
    expect(screen.getByRole("heading").textContent).toBe("Uploading 1 of 1");
  });

  it("cancels a file and can't be closed while files are uploading", async () => {
    const { manager, until, step } = controllableManager();
    render(<Harness manager={manager} />);
    await step(() => manager.add([file("a.txt")], dest));
    await until("a.txt");
    expect(screen.queryByRole("button", { name: "Close uploads" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "Cancel a.txt" }));
    expect(screen.getByText("Cancelled")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Close uploads" })).toBeTruthy();
  });

  it("pauses while the browser is offline and carries on when it's back", async () => {
    const { manager, pending, until, step } = controllableManager();
    const setOnline = (on: boolean) => {
      Object.defineProperty(navigator, "onLine", { configurable: true, get: () => on });
      window.dispatchEvent(new Event(on ? "online" : "offline"));
    };
    try {
      render(<Harness manager={manager} />);
      await step(() => manager.add([file("a.txt", 1000)], dest));
      await until("a.txt");
      await step(() => pending.get("a.txt")!.progress(400));
      await step(() => setOnline(false));
      expect(screen.getByText("Waiting for connection… 40% sent")).toBeTruthy();
      expect(screen.getByText(/Paused: you're offline/)).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Retry a.txt" })).toBeNull();
      await step(() => setOnline(true));
      await until("a.txt");
      await step(() => pending.get("a.txt")!.ok());
      expect(screen.getByRole("heading").textContent).toBe("1 uploaded");
    } finally {
      Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
    }
  });

  it("collapses to its header", async () => {
    const { manager, until, step } = controllableManager();
    render(<Harness manager={manager} />);
    await step(() => manager.add([file("a.txt")], dest));
    await until("a.txt");
    await userEvent.click(screen.getByRole("button", { name: "Collapse uploads" }));
    expect(screen.getByRole("button", { name: "Expand uploads" }).getAttribute("aria-expanded")).toBe("false");
    expect(screen.getByRole("list", { hidden: true }).hasAttribute("inert")).toBe(true);
  });
});

describe("summarize", () => {
  const e = (status: string) => ({ status }) as never;
  it("counts the batch", () => {
    expect(summarize([e("done"), e("uploading"), e("queued")])).toBe("Uploading 2 of 3");
    expect(summarize([e("done"), e("failed"), e("failed")])).toBe("2 couldn't upload");
    expect(summarize([e("done"), e("cancelled")])).toBe("1 uploaded");
    expect(summarize([e("cancelled")])).toBe("Uploads cancelled");
  });
});
