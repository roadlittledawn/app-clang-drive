// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { expectAccessible } from "./axe";

describe("expectAccessible", () => {
  it("fails on real problems and names them", async () => {
    document.body.innerHTML = `<button><svg></svg></button><img src="x.png"><input type="text">`;
    const err = await expectAccessible().then(() => null, (e: Error) => e);
    expect(err?.message).toContain("button-name");
    expect(err?.message).toContain("image-alt");
    expect(err?.message).toContain("label");
  });

  it("passes clean markup", async () => {
    document.body.innerHTML = `<button aria-label="Close"><svg aria-hidden="true"></svg></button><img src="x.png" alt=""><label>Name <input type="text"></label>`;
    await expectAccessible();
  });
});
