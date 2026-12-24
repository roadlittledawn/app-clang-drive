import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/**
 * WCAG AA contrast for the design tokens, in both themes (N7). Reads the OKLCH values straight
 * from globals.css, so changing a token re-checks every pairing that uses it.
 */
type Oklch = [l: number, c: number, h: number];

const css = readFileSync(new URL("./globals.css", import.meta.url), "utf8");
const tokens = new Map<string, { light: Oklch; dark: Oklch }>();
const num = String.raw`([\d.]+)`;
const oklch = String.raw`oklch\(${num}% ${num} ${num}\)`;
for (const m of css.matchAll(new RegExp(String.raw`--color-([\w-]+): light-dark\(${oklch}, ${oklch}\)`, "g"))) {
  const v = m.slice(2).map(Number);
  tokens.set(m[1]!, { light: [v[0]! / 100, v[1]!, v[2]!], dark: [v[3]! / 100, v[4]!, v[5]!] });
}

/** OKLCH → relative luminance (via OKLab → linear sRGB, clipped to gamut). */
function luminance([L, C, h]: Oklch): number {
  const a = C * Math.cos((h * Math.PI) / 180);
  const b = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const clip = (x: number) => Math.min(1, Math.max(0, x));
  const r = clip(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s);
  const g = clip(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s);
  const bl = clip(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s);
  return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
}

function contrast(fg: Oklch, bg: Oklch): number {
  const [hi, lo] = [luminance(fg), luminance(bg)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const TEXT = 4.5;
const UI = 3;
const pairs: [fg: string, bg: string, min: number][] = [
  ...["paper", "paper-raised", "paper-sunken"].flatMap((bg): [string, string, number][] => [
    ["ink", bg, TEXT],
    ["ink-muted", bg, TEXT],
  ]),
  ["accent", "paper", TEXT],
  ["accent", "paper-raised", TEXT],
  ["accent-strong", "accent-soft", TEXT],
  ["on-accent", "accent", TEXT],
  ["signal", "paper", TEXT],
  ["signal", "paper-raised", TEXT],
  ["rule-strong", "paper", UI],
  ["rule-strong", "paper-raised", UI],
  // Selected rows and pressed toggles (accent-soft) hold text, muted dates and sizes included.
  ["ink", "accent-soft", TEXT],
  ["ink-muted", "accent-soft", TEXT],
  // Hover and sunken fills.
  ["accent", "paper-sunken", TEXT],
  ["signal", "paper-sunken", TEXT],
  ["rule-strong", "paper-sunken", UI],
  // Errors on their soft fill.
  ["signal", "signal-soft", TEXT],
  ["ink", "signal-soft", TEXT],
  // Switches: the track against the panel, the knob against the track, in both states.
  ["accent", "paper-raised", UI],
  ["ink-muted", "paper-sunken", UI],
  ["on-accent", "accent", UI],
];

describe("design tokens", () => {
  it("parses every color token", () => {
    expect(tokens.size).toBeGreaterThanOrEqual(20);
    for (const [fg, bg] of pairs) {
      expect(tokens.has(fg), fg).toBe(true);
      expect(tokens.has(bg), bg).toBe(true);
    }
  });

  for (const theme of ["light", "dark"] as const) {
    it.each(pairs)(`${theme}: %s on %s ≥ %s:1`, (fg, bg, min) => {
      const ratio = contrast(tokens.get(fg)![theme], tokens.get(bg)![theme]);
      expect(ratio, `${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(min);
    });
  }

  it("never uses pure black or white", () => {
    for (const [name, t] of tokens) {
      for (const [l, c] of [t.light, t.dark]) expect(l === 0 || (l === 1 && c === 0), name).toBe(false);
    }
  });
});
