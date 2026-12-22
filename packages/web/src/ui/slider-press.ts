/** What the pointer and the keys do to a range input: its moves, its commit, and a drag taken back. */

import { holdPress } from './held-press.ts';

export interface SliderPress {
  /** The slider was moved to `value`. */
  move(value: number): void;
  /** It was let go, or a key moved it (the browser's `change`). */
  commit?(value: number): void;
  /** Its drag was taken back: it is at `was` again, and what `move` showed is to be put back. */
  takeBack(was: number): void;
  /** Another project was put in during its drag: it is at `was` again, and nothing may be written. */
  drop(was: number): void;
  /** What it stands at until the pointer is let go after that, when that can be another value than `was`. */
  rest?(): number;
}

export function onSlider(input: HTMLInputElement, on: SliderPress): void {
  let press: { readonly was: string; moved: boolean; release(): void } | null = null;
  // The browser goes on with a drag of its own that was taken back, and ends it with a `change`.
  let refused: (() => string) | null = null;
  const end = (): void => {
    press?.release();
    press = null;
  };
  const putBack = (tell: (was: number) => void): void => {
    if (press === null) return;
    const { was, moved } = press;
    end();
    refused = () => (on.rest === undefined ? was : String(on.rest()));
    input.value = was;
    if (moved) tell(Number(was));
  };
  input.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || input.disabled) return;
    end();
    refused = null;
    const { pointerId } = event;
    const listening = new AbortController();
    const release = holdPress({
      drop: () => putBack((was) => on.drop(was)),
      takeBack: () => putBack((was) => on.takeBack(was)),
    });
    press = { was: input.value, moved: false, release };
    const letGo = (up: PointerEvent): void => {
      if (up.pointerId !== pointerId) return;
      listening.abort();
      end();
      // The `change` of this release comes in the same task.
      setTimeout(() => (refused = null));
    };
    const listen = { capture: true, signal: listening.signal };
    document.addEventListener('pointerup', letGo, listen);
    document.addEventListener('pointercancel', letGo, listen);
  });
  input.addEventListener('input', () => {
    if (refused !== null) {
      input.value = refused();
      return;
    }
    if (press !== null) press.moved = true;
    on.move(Number(input.value));
  });
  input.addEventListener('change', () => {
    if (refused === null) on.commit?.(Number(input.value));
    else input.value = refused();
  });
}
