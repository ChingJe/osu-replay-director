/** A press that is dragged: what takes it back before the pointer is let go. */

import { holdHalfDone } from '../project/half-done.ts';

/** A `HalfDone` thing whose `leave` is what Esc does too. */
export interface HeldPress {
  drop(): void;
  takeBack(): void;
}

function take(event: KeyboardEvent): void {
  event.preventDefault();
  event.stopPropagation();
}

/** Keeps the repeats of the Esc held down from whatever else acts on it, until it is let go. */
export function takeEscRepeats(): void {
  const listening = new AbortController();
  const { signal } = listening;
  const stop = (): void => listening.abort();
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.code !== 'Escape') return;
      if (event.repeat) take(event);
      else stop();
    },
    { capture: true, signal },
  );
  document.addEventListener('keyup', (event) => event.code === 'Escape' && stop(), {
    capture: true,
    signal,
  });
  // The key may be let go in the other window.
  window.addEventListener('blur', stop, { signal });
}

/** Holds a press until the function returned is called, which `drop` and `takeBack` do as well. */
export function holdPress(press: HeldPress): () => void {
  const letGo = holdHalfDone({ drop: () => press.drop(), leave: () => press.takeBack() });
  const listening = new AbortController();
  document.addEventListener(
    'keydown',
    (event) => {
      if (event.code !== 'Escape') return;
      take(event);
      press.takeBack();
      takeEscRepeats();
    },
    { capture: true, signal: listening.signal },
  );
  return () => {
    letGo();
    listening.abort();
  };
}
