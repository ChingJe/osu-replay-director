import { holdPress } from './held-press.ts';

export interface SliderPress {
  /** The value the setting has, when the slider's steps may not hold it; read when a drag begins. */
  at?(): number;
  move(value: number, by: 'drag' | 'key'): void;
  /** A drag that moved it was let go at another place than it began, or a key moved it. */
  commit?(value: number): void;
  /** Its drag was taken back, or let go where it began: what `move` showed is to be put back to `was`. */
  takeBack(was: number): void;
  /** Another project was put in during its drag: nothing may be written. */
  drop(was: number): void;
}

export function onSlider(input: HTMLInputElement, on: SliderPress): void {
  /** From the press until the `change` of its release has come. */
  let press: {
    readonly start: string;
    readonly was: number;
    /**
     * It was taken back. The browser goes on with its own drag, and ends it with a `change`
     * (Chromium's `SliderThumbElement::DefaultEventHandler` and `StopDragging`).
     */
    refused: boolean;
    release(): void;
  } | null = null;
  // A `change` also ends a press that moved nothing.
  let moved = false;
  const valueNow = (): number => on.at?.() ?? Number(input.value);
  const putBack = (tell: (was: number) => void): void => {
    if (press === null) return;
    press.release();
    press.refused = true;
    input.value = String(press.was);
    if (!moved) return;
    moved = false;
    tell(press.was);
  };
  const refuse = (was: number): void => {
    input.value = String(on.at?.() ?? was);
  };
  const settle = (): void => {
    if (!moved) return;
    moved = false;
    if (press !== null && input.value === press.start) on.takeBack(press.was);
    else on.commit?.(Number(input.value));
  };
  input.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || input.disabled) return;
    press?.release();
    moved = false;
    const { pointerId } = event;
    const listening = new AbortController();
    const release = holdPress({
      drop: () => putBack((was) => on.drop(was)),
      takeBack: () => putBack((was) => on.takeBack(was)),
    });
    const mine = { start: input.value, was: valueNow(), refused: false, release };
    press = mine;
    const letGo = (up: PointerEvent): void => {
      if (up.pointerId !== pointerId) return;
      listening.abort();
      release();
      // Chromium ends the drag at the `mouseup`, which follows this event in the same task.
      setTimeout(() => {
        if (press !== mine) return;
        if (input.value === mine.start) settle();
        press = null;
      });
    };
    const listen = { capture: true, signal: listening.signal };
    document.addEventListener('pointerup', letGo, listen);
    document.addEventListener('pointercancel', letGo, listen);
  });
  input.addEventListener('input', () => {
    if (press?.refused === true) {
      refuse(press.was);
      return;
    }
    moved = true;
    on.move(Number(input.value), press === null ? 'key' : 'drag');
  });
  input.addEventListener('change', () => {
    if (press?.refused === true) refuse(press.was);
    else settle();
  });
}
