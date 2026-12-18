/** What can take the focus in a panel, in the order of the page. */
const FOCUSABLE = 'button, input, select, textarea, a[href], [tabindex]';

/**
 * Draws `root` again with `draw` and, when the drawing took the focus away from a control of it
 * (a button, a switch, a list), gives the focus to the control of the same kind in the same place
 * of the new drawing. Leaving a field with Tab commits it, and the redraw the commit causes would
 * otherwise replace the control the focus just went to: the focus fell to the page and the Enter
 * that followed did nothing. A field being typed in is left to the panel (the inspector gives
 * its text to the field drawn in its place), as is a focus that went elsewhere.
 */
export function keepingFocus(root: HTMLElement, draw: () => void): void {
  const before = document.activeElement as HTMLElement | null;
  if (
    before === null ||
    before === root ||
    !root.contains(before) ||
    before.tagName === 'INPUT' ||
    before.tagName === 'TEXTAREA'
  ) {
    draw();
    return;
  }
  const at = [...root.querySelectorAll<HTMLElement>(FOCUSABLE)].indexOf(before);
  draw();
  if (at < 0 || before.isConnected) return;
  const now = document.activeElement;
  if (now !== null && now !== document.body) return;
  const next = root.querySelectorAll<HTMLElement>(FOCUSABLE)[at];
  if (next?.tagName === before.tagName) next.focus({ preventScroll: true });
}
