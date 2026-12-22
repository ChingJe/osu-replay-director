/** A press that is dragged: what takes it back before the pointer is let go. */

import { holdHalfDone } from '../project/half-done.ts';

export interface HeldPress {
  /** Another project was put in: ends the press without writing anything. */
  drop(): void;
  /** Esc was pressed, or the screen the press is on is taken down: puts back what it showed. */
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
