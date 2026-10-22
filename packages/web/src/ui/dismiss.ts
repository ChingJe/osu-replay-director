/**
 * Closing a popup (a menu or a listbox) when the user turns away from it: a press of the
 * pointer outside it, or the window losing the focus. A popup left open while another
 * window had the focus would otherwise keep the keyboard when the user comes back, and
 * take the keys meant for the page (Space for play, say).
 */

/** What made the user leave the popup. */
export type LeaveCause = 'pointer' | 'blur';

/**
 * Calls `close` when the pointer is pressed outside the popup (`isInside` says what is in
 * it) or the window loses the focus, until `signal` aborts.
 */
export function closeWhenLeft(
  isInside: (target: Node) => boolean,
  close: (cause: LeaveCause) => void,
  signal: AbortSignal,
): void {
  document.addEventListener(
    'pointerdown',
    (event) => {
      if (!isInside(event.target as Node)) close('pointer');
    },
    { capture: true, signal },
  );
  window.addEventListener('blur', () => close('blur'), { signal });
}
