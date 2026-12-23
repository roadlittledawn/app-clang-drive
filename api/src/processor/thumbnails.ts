/** Thumbnail sizes: the long edge in pixels. Small for lists and grids, large for the details panel. */
export const THUMB_SIZES = { small: 320, large: 1280 } as const;

/**
 * Two webp thumbnails of an image, turned upright from its EXIF orientation and never enlarged.
 * Only the first frame of an animated image is used.
 */
export async function makeThumbnails(bytes: Uint8Array): Promise<{ small: Uint8Array; large: Uint8Array }> {
  const { default: sharp } = await import("sharp");
  // Guard against decompression bombs: refuse images over 100 megapixels.
  const base = sharp(bytes, { limitInputPixels: 100_000_000, pages: 1 }).rotate();
  const resize = (edge: number) =>
    base.clone().resize({ width: edge, height: edge, fit: "inside", withoutEnlargement: true }).webp({ quality: 78 }).toBuffer();
  const [small, large] = await Promise.all([resize(THUMB_SIZES.small), resize(THUMB_SIZES.large)]);
  return { small: new Uint8Array(small), large: new Uint8Array(large) };
}
