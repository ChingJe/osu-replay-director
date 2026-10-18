/**
 * Turning a sequence of single input events (`GameInput`) into frames, the
 * engine's unit of input.
 */

import type { InputSource } from '../types.ts';
import type { GameFrame, GameInput } from './types.ts';

/** A frame being put together from inputs at the same time. */
interface OpenFrame {
  readonly time: number;
  position: GameFrame['position'];
  /** Held when the frame begins, in the order the sources went down. */
  readonly heldBefore: readonly InputSource[];
  readonly released: InputSource[];
  readonly pressed: InputSource[];
}

function keysAfter(frame: OpenFrame): InputSource[] {
  return [...frame.heldBefore.filter((key) => !frame.released.includes(key)), ...frame.pressed];
}

/**
 * Frames that do what `inputs` do, in the same order. Inputs at the same
 * time share a frame as long as the frame's fixed order (cursor, then
 * releases in the order the keys went down, then presses) is their own
 * order; otherwise a new frame at the same time begins. An input that
 * changes nothing (pressing a held source, releasing one that is not held)
 * still makes time advance, as a frame without changes. `initiallyHeld`
 * lists the sources held before the first input, in the order they went down.
 */
export function framesFromInputs(
  inputs: readonly GameInput[],
  initiallyHeld: readonly InputSource[] = [],
): GameFrame[] {
  const frames: GameFrame[] = [];
  let open: OpenFrame | null = null;
  let held: InputSource[] = [...initiallyHeld];

  const begin = (time: number): OpenFrame => {
    if (open) frames.push({ time: open.time, position: open.position, keys: keysAfter(open) });
    open = { time, position: null, heldBefore: held, released: [], pressed: [] };
    return open;
  };
  const sameTime = (time: number): OpenFrame | null =>
    open !== null && Object.is(open.time, time) ? open : null;

  for (const input of inputs) {
    const current: OpenFrame | null = sameTime(input.time);
    switch (input.type) {
      case 'move': {
        const frame =
          current !== null &&
          current.position === null &&
          current.released.length === 0 &&
          current.pressed.length === 0
            ? current
            : begin(input.time);
        frame.position = { x: input.x, y: input.y };
        break;
      }
      case 'release': {
        if (!held.includes(input.source)) {
          if (!current) begin(input.time);
          break;
        }
        const last = current?.released.at(-1);
        const frame =
          current !== null &&
          current.pressed.length === 0 &&
          current.heldBefore.includes(input.source) &&
          (last === undefined ||
            current.heldBefore.indexOf(input.source) > current.heldBefore.indexOf(last))
            ? current
            : begin(input.time);
        frame.released.push(input.source);
        held = held.filter((key) => key !== input.source);
        break;
      }
      case 'press': {
        if (held.includes(input.source)) {
          if (!current) begin(input.time);
          break;
        }
        const frame =
          current !== null && !current.released.includes(input.source)
            ? current
            : begin(input.time);
        frame.pressed.push(input.source);
        held = [...held, input.source];
        break;
      }
    }
  }
  const last = open as OpenFrame | null;
  if (last) frames.push({ time: last.time, position: last.position, keys: keysAfter(last) });
  return frames;
}
