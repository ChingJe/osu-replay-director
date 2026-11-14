/**
 * Dragging a number field sideways to change it (the DOM side; the arithmetic is in `number-drag-math.ts`): a press on
 * the field that moves is a drag, one that does not is a click that puts the cursor in the field
 * to type. While it drags, the pointer is locked where it is (when the browser allows), so that it
 * cannot run into the edge of the screen. The value shows live in the field and, if the caller
 * gives `live`, in the project; the whole drag is one step of the history (`end`). Esc takes it
 * back.
 */

import { NumberDrag } from './number-drag-math.ts';

/** How a number field is dragged. */
export interface ScrubConfig {
  /** How much one pixel changes the value (Shift: ten times as much, Alt or Ctrl: a tenth). */
  readonly perPixel: number;
  /** What one pixel changes with Shift or Ctrl held, instead of the tenfold and tenth. */
  readonly stepWith?: { readonly shift?: number; readonly ctrl?: number };
  /** How the field writes `value` (the number itself by default); a field that is no number sets it with `parse`. */
  format?(value: number): string;
  /** The value a field's text means; null when it means none (0 is taken then). */
  parse?(text: string): number | null;
  readonly min?: number;
  readonly max?: number;
  /** Decimals the value keeps (2 by default). */
  readonly decimals?: number;
  /** Shows `value` while the drag goes on (an edit in progress); without it only the field does. */
  live?(value: number): void;
  /** The drag ended on `value`: one step of the history. Without it the field's own commit runs. */
  end?(value: number): void;
  /** The drag was taken back (Esc): drops what `live` showed. */
  cancel?(): void;
}

let scrubbing = false;

/** Whether a number field is being dragged (the panels do not draw themselves again meanwhile). */
export function isScrubbing(): boolean {
  return scrubbing;
}

/** `value` kept to `decimals` places. */
function rounded(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
}

/**
 * Makes `input` draggable as `config` says. `commit` is what a drag without `config.end` does
 * with its final value, if it changed.
 */
export function attachScrub(
  input: HTMLInputElement,
  config: ScrubConfig,
  commit: (value: number) => void,
): void {
  const decimals = config.decimals ?? 2;
  input.dataset.scrub = '';
  // The press must not focus the field or start a selection in it (a click focuses it on release).
  input.addEventListener('mousedown', (event) => {
    if (event.button === 0 && !input.disabled && document.activeElement !== input) {
      event.preventDefault();
    }
  });
  input.addEventListener('pointerdown', (event) => {
    // A field being typed in keeps its caret; only a press with the main button starts a drag.
    if (event.button !== 0 || input.disabled || document.activeElement === input) return;
    if (scrubbing) return;
    event.preventDefault();
    const typed = input.value;
    const read = config.parse === undefined ? input.valueAsNumber : config.parse(input.value);
    const startValue = read !== null && Number.isFinite(read) ? read : 0;
    const show = (shown: number): string => config.format?.(shown) ?? String(shown);
    const drag = new NumberDrag({
      start: startValue,
      perPixel: config.perPixel,
      ...(config.stepWith === undefined ? {} : { stepWith: config.stepWith }),
      ...(config.min === undefined ? {} : { min: config.min }),
      ...(config.max === undefined ? {} : { max: config.max }),
      clientX: event.clientX,
    });
    let value = startValue;
    let began = false;
    const abort = new AbortController();
    const listen = { capture: true, signal: abort.signal };

    const finish = (): void => {
      abort.abort();
      if (began && document.pointerLockElement === input) document.exitPointerLock();
      if (began) {
        // The click that ends a drag must not focus the field (the label around it would).
        const stop = (click: Event): void => {
          click.preventDefault();
          click.stopPropagation();
        };
        document.addEventListener('click', stop, { capture: true, once: true });
        setTimeout(() => document.removeEventListener('click', stop, true), 200);
        if (document.activeElement === input) input.blur();
      }
      input.classList.remove('is-scrubbing');
      scrubbing = false;
    };
    const take = (): void => {
      finish();
      input.value = typed;
      config.cancel?.();
    };

    document.addEventListener(
      'pointermove',
      (move) => {
        const next = drag.move({
          clientX: move.clientX,
          movementX: move.movementX,
          shift: move.shiftKey,
          alt: move.altKey,
          ctrl: move.ctrlKey || move.metaKey,
        });
        if (drag.dragging && !began) {
          began = true;
          scrubbing = true;
          input.classList.add('is-scrubbing');
          // The browser may refuse (no user gesture left, or no support): the drag then follows
          // the pointer's own position.
          try {
            const requested = input.requestPointerLock() as Promise<void> | undefined;
            requested?.catch(() => undefined);
          } catch {
            // Refused: carry on unlocked.
          }
        }
        if (next === null) return;
        value = rounded(next, decimals);
        input.value = show(value);
        config.live?.(value);
      },
      listen,
    );
    document.addEventListener(
      'pointerlockchange',
      () => {
        if (!began) return;
        const locked = document.pointerLockElement === input;
        input.dataset.scrubLocked = String(locked);
        if (locked) drag.lock();
        else drag.unlock();
      },
      listen,
    );
    document.addEventListener(
      'pointerup',
      () => {
        const dragged = began;
        finish();
        if (!dragged) {
          // A click: the cursor goes into the field, with its text selected to be typed over.
          input.focus();
          // Only until the user types: a frame that comes late (the page is busy drawing) must
          // not select what is already typed, or the next key would replace it.
          let typedIn = false;
          input.addEventListener('input', () => (typedIn = true), { once: true });
          // After the click that follows this press, which would put the caret in the text.
          const select = (): void => {
            if (typedIn) return;
            input.select();
            // The browser's own handling of the release may come later still.
            requestAnimationFrame(() => {
              if (!typedIn && document.activeElement === input) input.select();
            });
          };
          input.addEventListener('click', select, { once: true });
          setTimeout(() => input.removeEventListener('click', select), 500);
          return;
        }
        if (config.end !== undefined) config.end(value);
        else if (value !== startValue) commit(value);
      },
      listen,
    );
    document.addEventListener('pointercancel', take, listen);
    document.addEventListener(
      'keydown',
      (key) => {
        if (key.code !== 'Escape') return;
        key.preventDefault();
        key.stopPropagation();
        take();
      },
      listen,
    );
  });
}
