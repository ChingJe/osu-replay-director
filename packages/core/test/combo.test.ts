import { describe, expect, it } from 'vitest';
import { comboColourOf, computeCombos, resolveComboColours } from '../src/objects/combo.ts';
import type { ComboInput } from '../src/objects/combo.ts';
import type { Rgb } from '../src/types.ts';

function object(kind: ComboInput['kind'], newCombo = false, comboColourSkip = 0): ComboInput {
  return { kind, time: 0, newCombo, comboColourSkip };
}

function at(time: number, kind: ComboInput['kind'] = 'circle', comboColourSkip = 0): ComboInput {
  return { kind, time, newCombo: false, comboColourSkip };
}

describe('computeCombos', () => {
  it('returns nothing for no objects', () => {
    expect(computeCombos([])).toEqual([]);
  });

  it('starts a combo on the first object even without the flag', () => {
    const combos = computeCombos([object('circle'), object('circle'), object('slider')]);
    expect(combos.map((c) => c.newCombo)).toEqual([true, false, false]);
    expect(combos.map((c) => c.comboNumber)).toEqual([1, 2, 3]);
    expect(combos.map((c) => c.comboColourIndex)).toEqual([1, 1, 1]);
    expect(combos.map((c) => c.lastInCombo)).toEqual([false, false, true]);
  });

  it('restarts numbering and advances the colour on a new combo', () => {
    const combos = computeCombos([
      object('circle', true),
      object('circle'),
      object('slider', true),
      object('circle'),
      object('circle'),
      object('circle', true),
    ]);
    expect(combos.map((c) => c.comboNumber)).toEqual([1, 2, 1, 2, 3, 1]);
    expect(combos.map((c) => c.comboColourIndex)).toEqual([1, 1, 2, 2, 2, 3]);
    expect(combos.map((c) => c.lastInCombo)).toEqual([false, true, false, false, true, true]);
  });

  it('skips extra colours by the colour skip value', () => {
    const combos = computeCombos([
      object('circle', true),
      object('circle', true, 2),
      object('circle', true, 1),
      object('circle', true),
    ]);
    expect(combos.map((c) => c.comboColourIndex)).toEqual([1, 4, 6, 7]);
  });

  it('ignores a colour skip on an object without the new combo flag', () => {
    const combos = computeCombos([object('circle', false, 3), object('circle', false, 3)]);
    expect(combos.map((c) => c.comboColourIndex)).toEqual([1, 1]);
    expect(combos.map((c) => c.comboNumber)).toEqual([1, 2]);
  });

  it('forces a new combo after a spinner', () => {
    const combos = computeCombos([
      object('circle', true),
      object('circle'),
      object('spinner'),
      object('circle'),
      object('circle'),
    ]);
    expect(combos.map((c) => c.newCombo)).toEqual([true, false, false, true, false]);
    expect(combos.map((c) => c.comboNumber)).toEqual([1, 2, 3, 1, 2]);
    expect(combos.map((c) => c.comboColourIndex)).toEqual([1, 1, 1, 2, 2]);
    expect(combos[2]!.lastInCombo).toBe(true);
  });

  it('never starts a combo on a spinner, even when flagged', () => {
    const combos = computeCombos([
      object('circle', true),
      object('spinner', true, 3),
      object('circle', true),
    ]);
    expect(combos.map((c) => c.newCombo)).toEqual([true, false, true]);
    // The spinner's flag and colour skip leave the colour counter alone.
    expect(combos.map((c) => c.comboColourIndex)).toEqual([1, 1, 2]);
  });

  it('does not apply the colour skip of a forced new combo', () => {
    const combos = computeCombos([object('spinner'), object('circle', false, 2), object('circle')]);
    expect(combos.map((c) => c.newCombo)).toEqual([false, true, false]);
    expect(combos.map((c) => c.comboColourIndex)).toEqual([0, 1, 1]);
    expect(combos.map((c) => c.comboNumber)).toEqual([1, 1, 2]);
  });
});

describe('computeCombos: breaks', () => {
  it('forces a new combo on the first object after a break', () => {
    const combos = computeCombos([at(1000), at(1100), at(6000), at(6100)], [{ endTime: 5000 }]);
    expect(combos.map((c) => c.newCombo)).toEqual([true, false, true, false]);
    expect(combos.map((c) => c.comboNumber)).toEqual([1, 2, 1, 2]);
    expect(combos.map((c) => c.comboColourIndex)).toEqual([1, 1, 2, 2]);
    expect(combos.map((c) => c.lastInCombo)).toEqual([false, true, false, true]);
  });

  it('requires the object to start strictly after the break ends', () => {
    const onEnd = computeCombos([at(1000), at(5000)], [{ endTime: 5000 }]);
    expect(onEnd.map((c) => c.newCombo)).toEqual([true, false]);
    const after = computeCombos([at(1000), at(5001)], [{ endTime: 5000 }]);
    expect(after.map((c) => c.newCombo)).toEqual([true, true]);
  });

  it('does not apply the colour skip of an unflagged object after a break', () => {
    const combos = computeCombos([at(1000), at(6000, 'circle', 3)], [{ endTime: 5000 }]);
    expect(combos.map((c) => c.comboColourIndex)).toEqual([1, 2]);
  });

  it('advances the colour only once when the object is also flagged', () => {
    const flagged: ComboInput = { kind: 'circle', time: 6000, newCombo: true, comboColourSkip: 1 };
    const combos = computeCombos([at(1000), flagged], [{ endTime: 5000 }]);
    expect(combos.map((c) => c.comboColourIndex)).toEqual([1, 3]);
  });

  it('forces one new combo after several breaks in a row', () => {
    const combos = computeCombos(
      [at(1000), at(9000), at(9100)],
      [{ endTime: 3000 }, { endTime: 5000 }, { endTime: 8000 }],
    );
    expect(combos.map((c) => c.comboColourIndex)).toEqual([1, 2, 2]);
  });

  it('handles a break before the first object and one after the last', () => {
    const combos = computeCombos([at(1000), at(1100)], [{ endTime: 500 }, { endTime: 9000 }]);
    expect(combos.map((c) => c.newCombo)).toEqual([true, false]);
    expect(combos.map((c) => c.comboColourIndex)).toEqual([1, 1]);
  });

  it('lets a spinner use up the forced new combo', () => {
    // The spinner is the first object after the break. It starts no combo
    // itself; the circle after it starts exactly one, because of the spinner.
    const combos = computeCombos(
      [at(1000), at(1100), at(6000, 'spinner'), at(8000), at(8100)],
      [{ endTime: 5000 }],
    );
    expect(combos.map((c) => c.newCombo)).toEqual([true, false, false, true, false]);
    expect(combos.map((c) => c.comboNumber)).toEqual([1, 2, 3, 1, 2]);
    expect(combos.map((c) => c.comboColourIndex)).toEqual([1, 1, 1, 2, 2]);
  });
});

describe('combo colours', () => {
  const red: Rgb = { r: 255, g: 0, b: 0 };
  const green: Rgb = { r: 0, g: 255, b: 0 };
  const blue: Rgb = { r: 0, g: 0, b: 255 };

  it('prefers beatmap colours over skin colours', () => {
    expect(resolveComboColours([red], [green, blue])).toEqual([red]);
    expect(resolveComboColours([], [green, blue])).toEqual([green, blue]);
  });

  it('starts with the second colour and uses the first one last', () => {
    const colours = [red, green, blue];
    expect(comboColourOf(colours, 1)).toBe(green);
    expect(comboColourOf(colours, 2)).toBe(blue);
    expect(comboColourOf(colours, 3)).toBe(red);
    expect(comboColourOf(colours, 4)).toBe(green);
  });

  it('copes with a single colour and with none', () => {
    expect(comboColourOf([red], 5)).toBe(red);
    expect(comboColourOf([], 5)).toEqual({ r: 255, g: 255, b: 255 });
  });
});
