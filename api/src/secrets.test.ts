import { describe, expect, it, vi } from "vitest";
import { ssmSecret } from "./secrets.js";

describe("ssmSecret", () => {
  it("reads the decrypted value once and caches it", async () => {
    const send = vi.fn(async () => ({ Parameter: { Value: "mongodb+srv://x" } }));
    const get = ssmSecret("/clang-drive/mongodb-uri", "us-west-2", { send } as never);
    expect(await get()).toBe("mongodb+srv://x");
    expect(await get()).toBe("mongodb+srv://x");
    expect(send).toHaveBeenCalledOnce();
    const input = (send.mock.calls[0] as unknown as [{ input: unknown }])[0].input;
    expect(input).toEqual({ Name: "/clang-drive/mongodb-uri", WithDecryption: true });
  });

  it("retries after a failure", async () => {
    const send = vi
      .fn()
      .mockRejectedValueOnce(new Error("throttled"))
      .mockResolvedValueOnce({ Parameter: { Value: "ok" } });
    const get = ssmSecret("/p", "us-west-2", { send } as never);
    await expect(get()).rejects.toThrow("throttled");
    expect(await get()).toBe("ok");
  });

  it("rejects an empty parameter", async () => {
    const get = ssmSecret("/p", "us-west-2", { send: async () => ({ Parameter: {} }) } as never);
    await expect(get()).rejects.toThrow("empty");
  });
});
