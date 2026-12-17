/**
 * Holding a panel's redraw while the pointer button is down inside it. A press that blurs a text
 * field commits the field, and the commit redraws the panel before the button is let go: the
 * element the press began on is gone, the release lands on its successor and the browser sends no
 * click, so the first press on a button right after typing does nothing.
 */

/** What a panel asks of a hold. */
export interface PressHold {
  /** Whether a press that began inside the panel is going on. */
  held(): boolean;
}

/**
 * Tells whether a press that began inside `root` is going on, until the pointer is let go (or the
 * press is cancelled, or the window loses focus). `released` is called then, after the click of
 * the press was delivered, for the panel to draw what it held back.
 */
export function holdWhilePressed(root: HTMLElement, released: () => void): PressHold {
  let pressed = false;
  root.addEventListener(
    'pointerdown',
    () => {
      if (pressed) return;
      pressed = true;
      const watch = new AbortController();
      const end = (): void => {
        if (!pressed) return;
        pressed = false;
        watch.abort();
        // The click follows the release in the same task; a redraw from the release itself would
        // replace its target first.
        setTimeout(() => {
          if (!pressed) released();
        }, 0);
      };
      const options = { capture: true, signal: watch.signal };
      document.addEventListener('pointerup', end, options);
      document.addEventListener('pointercancel', end, options);
      // A release outside the window may never be told: a move with no button down ends the press.
      document.addEventListener(
        'pointermove',
        (event) => (event.buttons === 0 ? end() : undefined),
        options,
      );
      window.addEventListener('blur', end, { signal: watch.signal });
    },
    true,
  );
  return { held: () => pressed };
}
