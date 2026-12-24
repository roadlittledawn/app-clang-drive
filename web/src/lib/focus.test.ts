// @vitest-environment jsdom
import { expect, it } from "vitest";
import { refocusItem } from "./focus";

it("puts focus back on the item's row once the panel is gone", async () => {
  document.body.innerHTML = `<button data-item-id="a">Deed.pdf</button><button data-item-id='x"y'>Odd</button>`;
  refocusItem("a");
  await new Promise((r) => requestAnimationFrame(r));
  expect(document.activeElement?.textContent).toBe("Deed.pdf");
  refocusItem('x"y'); // any characters in the id
  await new Promise((r) => requestAnimationFrame(r));
  expect(document.activeElement?.textContent).toBe("Odd");
  refocusItem(undefined); // nothing to do
});
