/**
 * Placing a popup list (a select's listbox or a dropdown menu) by its button, and keeping its
 * active item in view. A list longer than the window scrolls inside itself instead of running
 * off the screen.
 */

/**
 * Where a popup (a menu, a tooltip) goes: in the modal dialog on top when one is open (a modal
 * dialog and what it holds are above the rest of the page, which is inert), else in the body.
 */
export function overlayHost(): HTMLElement {
  const open = document.querySelectorAll<HTMLElement>('dialog[open]');
  return open.length === 0 ? document.body : open[open.length - 1]!;
}

/** Space between the button and the list, and between the list and the window's edge. */
const GAP = 4;

/**
 * Sets the vertical place and the height limit of the fixed-position `popup`, which must be
 * shown already: below `anchor`, or above it when the list does not fit below and there is more
 * room above. Its height is at most the room on that side, so that a long list scrolls.
 */
export function placeVertically(popup: HTMLElement, anchor: DOMRect): void {
  popup.style.maxHeight = '';
  const natural = popup.offsetHeight;
  const below = Math.max(0, window.innerHeight - anchor.bottom - 2 * GAP);
  const above = Math.max(0, anchor.top - 2 * GAP);
  const upward = natural > below && above > below;
  const room = upward ? above : below;
  popup.style.maxHeight = `${room}px`;
  const height = Math.min(natural, room);
  popup.style.top = `${upward ? anchor.top - GAP - height : anchor.bottom + GAP}px`;
}

/**
 * Scrolls `list` as little as it takes to show the whole of `item`, one of its children. Only
 * the list scrolls: `scrollIntoView` would scroll the page behind it as well.
 */
function revealItem(list: HTMLElement, item: HTMLElement): void {
  const style = getComputedStyle(list);
  const padTop = parseFloat(style.paddingTop) || 0;
  const padBottom = parseFloat(style.paddingBottom) || 0;
  const top = item.offsetTop - padTop;
  const bottom = item.offsetTop + item.offsetHeight + padBottom;
  if (top < list.scrollTop) list.scrollTop = top;
  else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
}

/** Moves the focus `step` items on in `list`, past its ends too; from its first or last when none has it. */
export function stepItem(list: HTMLElement, items: readonly HTMLElement[], step: 1 | -1): void {
  const at = items.indexOf(document.activeElement as HTMLElement);
  const from = at < 0 && step < 0 ? 0 : at;
  focusItem(list, items[(from + step + items.length) % items.length]);
}

/** Focuses `item` of `list` and scrolls it into view within the list only. */
export function focusItem(list: HTMLElement, item: HTMLElement | undefined): void {
  if (item === undefined) return;
  item.focus({ preventScroll: true });
  revealItem(list, item);
}
