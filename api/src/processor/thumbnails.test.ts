import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { makeThumbnails } from "./thumbnails.js";

describe("makeThumbnails", () => {
  it("makes small and large webp thumbnails, upright and never enlarged", async () => {
    // 2000×1000, stored sideways (EXIF orientation 6 = rotate 90° clockwise to view).
    const photo = await sharp({ create: { width: 2000, height: 1000, channels: 3, background: "#c33" } })
      .jpeg()
      .withMetadata({ orientation: 6 })
      .toBuffer();
    const { small, large } = await makeThumbnails(photo);
    const s = await sharp(small).metadata();
    const l = await sharp(large).metadata();
    expect(s).toMatchObject({ format: "webp", width: 160, height: 320 });
    expect(l).toMatchObject({ format: "webp", width: 640, height: 1280 });

    const tiny = await sharp({ create: { width: 100, height: 50, channels: 3, background: "#000" } }).png().toBuffer();
    expect(await sharp((await makeThumbnails(tiny)).large).metadata()).toMatchObject({ width: 100, height: 50 });
  });

  it("refuses bytes that aren't an image", async () => {
    await expect(makeThumbnails(new TextEncoder().encode("nope"))).rejects.toThrow();
  });
});
