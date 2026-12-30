import axe from "axe-core";
import { expect, vi } from "vitest";

/**
 * Runs axe (WCAG 2.2 A and AA rules) on rendered markup and fails with a readable list of what's
 * wrong. Color contrast is off here: jsdom has no layout or computed colors, so tokens.test.ts
 * checks the palette instead.
 */
export async function expectAccessible(root: Element = document.body): Promise<void> {
  // axe waits on real timers.
  const faked = vi.isFakeTimers();
  if (faked) vi.useRealTimers();
  const result = await axe.run(root, {
    // axe can't reach into frames in jsdom. The frame element itself is still checked.
    iframes: false,
    runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"] },
    rules: {
      "color-contrast": { enabled: false },
      // A component rendered alone isn't a whole page: no landmarks or h1 to expect.
      region: { enabled: false },
      "page-has-heading-one": { enabled: false },
      "landmark-one-main": { enabled: false },
    },
  });
  if (faked) vi.useFakeTimers();
  const problems = result.violations.flatMap((v) =>
    v.nodes.map((n) => `${v.id} (${v.impact}): ${v.help}\n    at ${n.target.join(" ")}\n    ${n.failureSummary?.replace(/\n/g, "\n    ")}`),
  );
  expect(problems, problems.join("\n\n")).toEqual([]);
}
