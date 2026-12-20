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

/** What acts after the click is dispatched, so that a draw made at the click is too early (see `holdWhilePressed`). */
const ACTS_AFTER_CLICK = 'label, input, select, textarea, summary, a[href]';

/** A box or a radio: its `change` comes after its click, in the same task, once it has acted. */
const CHANGES_AFTER_CLICK = 'input[type="checkbox"], input[type="radio"]';

/**
 * Holds a panel's redraw while a pointer press that began inside `root` goes on. A press that
 * blurs a text field commits the field, and the commit redraws the panel before the button is let
 * go: the element the press began on is gone, the release lands on its successor and the browser
 * sends no click, so the first press on a button right after typing does nothing.
 *
 * The hold ends when the click of the press has been handled: a draw that the click's own
 * handlers ask for is made at once, when they are done. It ends one task after the pointer is let
 * go instead when no click comes (a drag, a cancel, the window losing focus), when a handler of
 * the click stops it from reaching the window, and when the click is on a control that acts after
 * the click was dispatched: a box, a radio or a list (`input`, `select`, `textarea`), a `label`
 * that passes the click on, a `summary`, a link. A box fires `input` and `change` only if it is
 * still in the page by then, so a panel drawn in between would lose the choice. A box or a radio
 * clicked (also through its label) ends the hold once its own `change` has been handled, in the
 * same task; the timer ends it when no `change` comes or a handler stops it from reaching the
 * window. `released` is called when the hold ends, for the panel to draw what it held back. On
 * touch the order is not fixed: the tap's mouse press, release and click come in one task of their
 * own, which may run before or after the hold ends. A redraw made on the next frame cannot fall
 * inside the tap; one made at once when the field is left can, once the hold has ended.
 */
export function holdWhilePressed(root: HTMLElement, released: () => void): PressHold {
  let down = false;
  let held = false;
  let began: EventTarget | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let release: AbortController | undefined;
  const finish = (): void => {
    clearTimeout(timer);
    release?.abort();
    if (!held) return;
    held = false;
    released();
  };
  root.addEventListener(
    'pointerdown',
    (event) => {
      if (down) return;
      down = true;
      held = true;
      began = event.target;
      clearTimeout(timer);
      release?.abort();
      const watch = new AbortController();
      const end = (): void => {
        if (!down) return;
        down = false;
        watch.abort();
        timer = setTimeout(finish, 0);
        release = new AbortController();
        let clicked: EventTarget | null = null;
        window.addEventListener(
          'click',
          (event) => {
            const target = event.target as Element | null;
            if (target?.closest?.(ACTS_AFTER_CLICK) == null) finish();
            else clicked = target;
          },
          { signal: release.signal },
        );
        window.addEventListener(
          'change',
          (event) => {
            const target = event.target as Element | null;
            if (target !== null && target === clicked && target.matches?.(CHANGES_AFTER_CLICK)) {
              finish();
            }
          },
          { signal: release.signal },
        );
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
