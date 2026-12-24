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

/** Claude's image limits on Haiku 5.5 (the high-resolution tier): long edge, and visual tokens (28 px tiles). */
export const CLAUDE_MAX_EDGE = 2576;
export const CLAUDE_MAX_TOKENS = 4784;

/** The largest size within Claude's limits, so it reads the image as sent and isn't billed for detail it drops. */
export function claudeSize(width: number, height: number): { width: number; height: number } {
  let s = Math.min(1, CLAUDE_MAX_EDGE / Math.max(width, height));
  const tokens = (k: number) => Math.ceil((width * k) / 28) * Math.ceil((height * k) / 28);
  while (tokens(s) > CLAUDE_MAX_TOKENS) s *= 0.97;
  return { width: Math.max(1, Math.floor(width * s)), height: Math.max(1, Math.floor(height * s)) };
}

/** The image as an upright JPEG sized for Claude (flattened onto white, first frame only). */
export async function imageForClaude(bytes: Uint8Array): Promise<Uint8Array> {
  const { default: sharp } = await import("sharp");
  const input = sharp(bytes, { limitInputPixels: 100_000_000, pages: 1 });
  const meta = await input.metadata();
  const sideways = (meta.orientation ?? 1) >= 5;
  const w = (sideways ? meta.height : meta.width) ?? 1;
  const h = (sideways ? meta.width : meta.height) ?? 1;
  const size = claudeSize(w, h);
  const out = await input.rotate().resize(size).flatten({ background: "#ffffff" }).jpeg({ quality: 85 }).toBuffer();
  return new Uint8Array(out);
}
