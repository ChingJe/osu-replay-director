/** A press that is dragged: what takes it back before the pointer is let go. */

import { holdHalfDone } from '../project/half-done.ts';

/** A `HalfDone` thing whose `leave` is what Esc does too. */
export interface HeldPress {
  drop(): void;
  takeBack(): void;
}

/** Holds a press until the function returned is called, which `drop` and `takeBack` do as well. */
export function holdPress(press: HeldPress): () => void {
  const letGo = holdHalfDone({ drop: () => press.drop(), leave: () => press.takeBack() });
  const listening = new AbortController();
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.code !== 'Escape') return;
      event.preventDefault();
      event.stopPropagation();
      press.takeBack();
    },
    { capture: true, signal: listening.signal },
  );
  return () => {
    letGo();
    listening.abort();
  };
}
