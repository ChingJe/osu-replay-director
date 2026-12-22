/**
 * Combo numbering and combo colour selection.
 *
 * Follows osu!lazer's `OsuHitObject.UpdateComboInformation` and the legacy
 * hit object parser (Copyright (c) ppy Pty Ltd, MIT Licence).
 */

import type { Rgb } from '../types.ts';

export interface ComboInput {
  kind: 'circle' | 'slider' | 'spinner';
  /** Start time. */
  time: number;
  /** The new-combo flag from the file. */
  newCombo: boolean;
  /** Extra colours to skip, from the file. Only honoured together with the flag. */
  comboColourSkip: number;
}

/** The part of a break that matters for combos. */
export interface ComboBreak {
  endTime: number;
}

export interface ComboInfo {
  /** Whether the object starts a new combo after applying the forced cases. */
  newCombo: boolean;
  /** 1-based number within the combo. */
  comboNumber: number;
  /** Running colour counter, see `comboColourOf`. */
  comboColourIndex: number;
  lastInCombo: boolean;
}

/**
 * Per object, whether it is the first to start later than the end of a break (the legacy
 * decoder's `postProcessBreaks`): it starts a new combo whatever its flag says.
 *
 * @param breaks Break periods in file order, on the same time base as the objects.
 */
export function followsBreak(
  objects: readonly Pick<ComboInput, 'time'>[],
  breaks: readonly ComboBreak[],
): boolean[] {
  let currentBreak = 0;
  return objects.map((object) => {
    const first = currentBreak;
    while (currentBreak < breaks.length && breaks[currentBreak]!.endTime < object.time) {
      currentBreak++;
    }
    return currentBreak > first;
  });
}

/**
 * Computes combo information for objects in play order.
 *
 * - A new combo starts on an object with the flag, on the first object, on
 *   the first object after a spinner and on the first object after a break
 *   ({@link followsBreak}).
 * - Each new combo advances the colour counter by 1 plus the object's colour
 *   skip; the skip only counts when the object itself carries the flag.
 * - Spinners never start a combo: they have no number or colour of their own
 *   and simply continue the counters of the object before them. A spinner that
 *   is the first object after a break uses up the break's forced new combo,
 *   but the object after the spinner starts one anyway.
 *
 * @param breaks Break periods in file order, on the same time base as the objects.
 */
export function computeCombos(
  objects: readonly ComboInput[],
  breaks: readonly ComboBreak[] = [],
): ComboInfo[] {
  const result: ComboInfo[] = [];
  let colourIndex = 0;
  let indexInCombo = -1;
  let previous: ComboInput | null = null;
  const afterBreak = followsBreak(objects, breaks);

  for (const [i, object] of objects.entries()) {
    indexInCombo += 1;
    const startsCombo =
      object.kind !== 'spinner' &&
      (object.newCombo || afterBreak[i] || previous === null || previous.kind === 'spinner');

    if (startsCombo) {
      indexInCombo = 0;
      colourIndex += 1 + (object.newCombo ? object.comboColourSkip : 0);
      const last = result.at(-1);
      if (last) last.lastInCombo = true;
    }

    result.push({
      newCombo: startsCombo,
      comboNumber: indexInCombo + 1,
      comboColourIndex: colourIndex,
      lastInCombo: false,
    });
    previous = object;
  }

  const last = result.at(-1);
  if (last) last.lastInCombo = true;
  return result;
}

const WHITE: Rgb = { r: 255, g: 255, b: 255 };

/**
 * Picks the list of combo colours to play with: the beatmap's `[Colours]`
 * when it defines any, otherwise the skin's.
 */
export function resolveComboColours(
  beatmapColours: readonly Rgb[],
  skinColours: readonly Rgb[],
): readonly Rgb[] {
  return beatmapColours.length > 0 ? beatmapColours : skinColours;
}

/**
 * Colour of an object given the resolved colour list (`Combo1` first). The
 * first combo of a beatmap uses `Combo2` and `Combo1` comes last, as in stable.
 */
export function comboColourOf(colours: readonly Rgb[], comboColourIndex: number): Rgb {
  if (colours.length === 0) return WHITE;
  return colours[comboColourIndex % colours.length]!;
}
