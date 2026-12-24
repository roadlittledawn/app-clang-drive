import { describe, expect, it } from "vitest";
import { runPool } from "./pool";

const tick = () => new Promise((r) => setTimeout(r, 1));

describe("runPool", () => {
  it("runs everything, never more than the limit at once", async () => {
    let active = 0;
    let peak = 0;
    const done: number[] = [];
    await runPool([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 4, async (n) => {
      active++;
      peak = Math.max(peak, active);
      await tick();
      done.push(n);
      active--;
    });
    expect(peak).toBe(4);
    expect(done.sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });

  it("stops starting work after a failure, aborts the rest and rethrows", async () => {
    const started: number[] = [];
    const aborted: number[] = [];
    const run = runPool([1, 2, 3, 4, 5, 6], 2, async (n, signal) => {
      started.push(n);
      if (n === 1) throw new Error("boom");
      await new Promise<void>((resolve) => {
        signal.addEventListener("abort", () => {
          aborted.push(n);
          resolve();
        });
        setTimeout(resolve, 50);
      });
    });
    await expect(run).rejects.toThrow("boom");
    expect(started).toEqual([1, 2]);
    expect(aborted).toEqual([2]);
  });

  it("stops when the caller aborts", async () => {
    const outer = new AbortController();
    const run = runPool([1, 2, 3], 1, async (_n, signal) => {
      outer.abort(new Error("stop"));
      expect(signal.aborted).toBe(true);
    }, outer.signal);
    await expect(run).rejects.toThrow("stop");
  });
});
