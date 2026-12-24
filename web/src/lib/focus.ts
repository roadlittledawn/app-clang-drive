/**
 * After a panel closes, puts keyboard focus back on the row it was opened from (once the panel is
 * gone and the list has rendered), so a keyboard user carries on where they were.
 */
export function refocusItem(id: string | undefined): void {
  if (!id) return;
  requestAnimationFrame(() =>
    Array.from(document.querySelectorAll<HTMLElement>("[data-item-id]"))
      .find((el) => el.dataset.itemId === id)
      ?.focus(),
  );
}
