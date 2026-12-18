/** What a panel asks of a hold. */
export interface PressHold {
  /** Whether the panel is to be left as it is: a press that began inside it is going on or was only just let go. */
  held(): boolean;
  /**
   * Whether the press being held began on an element that matches `selector` (or inside one). A
   * second pointer put down while one is held does not change where the press began.
   */
  heldOn(selector: string): boolean;
}

/**
 * Holds a panel's redraw while a pointer press that began inside `root` goes on. A press that
 * blurs a text field commits the field, and the commit redraws the panel before the button is let
 * go: the element the press began on is gone, the release lands on its successor and the browser
 * sends no click, so the first press on a button right after typing does nothing.
 *
 * The hold ends when the pointer is let go, the press is cancelled or the window loses focus, but
 * only one task later, after the click a mouse sends with its release. `released` is called then,
 * for the panel to draw what it held back. On touch the order is not fixed: the tap's mouse press,
 * release and click come in one task of their own, which may run before or after the hold ends. A
 * redraw made on the next frame cannot fall inside the tap; one made at once when the field is
 * left can, once the hold has ended.
 */
export function holdWhilePressed(root: HTMLElement, released: () => void): PressHold {
  let down = false;
  let held = false;
  let began: EventTarget | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  root.addEventListener(
    'pointerdown',
    (event) => {
      if (down) return;
      down = true;
      held = true;
      began = event.target;
      clearTimeout(timer);
      const watch = new AbortController();
      const end = (): void => {
        if (!down) return;
        down = false;
        watch.abort();
        timer = setTimeout(() => {
          held = false;
          released();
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
  return {
    held: () => held,
    heldOn: (selector) => held && (began as Element | null)?.closest?.(selector) != null,
  };
}
