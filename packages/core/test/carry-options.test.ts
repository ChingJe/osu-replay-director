// What option values a clip keeps when another version of its style replaces the one it is
// drawn in: the person's changes stay, the values left alone follow the new defaults.
import { describe, expect, it } from 'vitest';
import { carryOptions } from '../src/scenes/carry-options.ts';
import type { OptionSchema } from '../src/styles/option-schema.ts';
import { LEADERBOARD_SIZE_KEY } from '../src/widgets/leaderboard-size.ts';

const num = (key: string, def: number, min = 0, max = 100) =>
  ({ key, label: key, kind: 'number', default: def, min, max, step: 1 }) as const;
const bool = (key: string, def: boolean) =>
  ({ key, label: key, kind: 'boolean', default: def }) as const;
const choice = (key: string, def: string, values: string[]) =>
  ({
    key,
    label: key,
    kind: 'enum',
    default: def,
    choices: values.map((value) => ({ value, label: value })),
  }) as const;

describe('carrying option values to another version of a style', () => {
  const v1: OptionSchema = [num('size', 10), bool('glow', false)];

  it('gives a value left at the old default the new default', () => {
    const v2: OptionSchema = [num('size', 20), bool('glow', true)];
    expect(carryOptions({ size: 10, glow: false }, v1, v2)).toEqual({ size: 20, glow: true });
  });

  it('keeps a value the person changed, when the new version accepts it', () => {
    const v2: OptionSchema = [num('size', 20), bool('glow', true)];
    expect(carryOptions({ size: 40, glow: false }, v1, v2)).toEqual({ size: 40, glow: true });
  });

  it('gives the new default to a changed value the new version does not accept', () => {
    const narrow: OptionSchema = [num('size', 20, 0, 30), bool('glow', false)];
    // The value waits under a reserved key, for a version that accepts it.
    expect(carryOptions({ size: 40, glow: false }, v1, narrow)).toEqual({
      size: 20,
      glow: false,
      zKeptSize: 40,
    });
    const other: OptionSchema = [choice('size', 'a', ['a', 'b']), bool('glow', false)];
    expect(carryOptions({ size: 40, glow: false }, v1, other)).toEqual({
      size: 'a',
      glow: false,
      zKeptSize: 40,
    });
  });

  it('fills in an option the clip holds no value of with the new default', () => {
    const v2: OptionSchema = [num('size', 20), bool('glow', true), num('extra', 7)];
    expect(carryOptions({ size: 10 }, v1, v2)).toEqual({ size: 20, glow: true, extra: 7 });
  });

  it('keeps the value of a removed option only when the person changed it, and finds it again', () => {
    const without: OptionSchema = [num('size', 10)];
    const kept = carryOptions({ size: 10, glow: true }, v1, without);
    expect(kept).toEqual({ size: 10, zKeptGlow: true });
    // An option left alone is not kept: it follows the default of whichever version brings it back.
    expect(carryOptions({ size: 10, glow: false }, v1, without)).toEqual({ size: 10 });
    const back: OptionSchema = [num('size', 10), bool('glow', false)];
    expect(carryOptions(kept, without, back)).toEqual({ size: 10, glow: true });
    // ... and what was kept is used up once it is.
    // Left alone through the version that had none, then brought back with another default.
    const other: OptionSchema = [num('size', 10), bool('glow', true)];
    expect(carryOptions({ size: 10 }, without, other)).toEqual({ size: 10, glow: true });
  });

  it('keeps the data a clip ranks a play by, whatever the new default is', () => {
    const before: OptionSchema = [num(LEADERBOARD_SIZE_KEY, 50, 1, 100)];
    const after: OptionSchema = [num(LEADERBOARD_SIZE_KEY, 80, 1, 100)];
    expect(carryOptions({ [LEADERBOARD_SIZE_KEY]: 50 }, before, after)).toEqual({
      [LEADERBOARD_SIZE_KEY]: 50,
    });
    // Without the option, the value waits for a version that has it again.
    const kept = carryOptions({ [LEADERBOARD_SIZE_KEY]: 50 }, before, []);
    expect(Object.values(kept)).toEqual([50]);
    expect(carryOptions(kept, [], before)[LEADERBOARD_SIZE_KEY]).toBe(50);
  });

  it('holds at most 31 values and leaves room for the box a clip keeps, the new version’s first', () => {
    const many: OptionSchema = Array.from({ length: 31 }, (_, i) => num(`k${i}`, 1));
    const values = Object.fromEntries([
      ...many.map((spec) => [spec.key, 2] as const),
      ['zKeptOldOne', 5],
      ['zKeptOldTwo', 6],
    ]);
    const result = carryOptions(values, many, many.slice(0, 30));
    expect(Object.keys(result)).toHaveLength(31);
    expect(Object.keys(result).slice(0, 30)).toEqual(many.slice(0, 30).map((spec) => spec.key));
    // The value of the option that went comes before the ones already kept.
    expect(result.zKeptK30).toBe(2);
    expect(result.zKeptOldOne).toBeUndefined();
  });

  it('gives back a value a version could not hold, when a version that can is shown again', () => {
    const wide: OptionSchema = [num('size', 10, 0, 100)];
    const narrow: OptionSchema = [num('size', 10, 0, 50)];
    const out = carryOptions({ size: 80 }, wide, narrow);
    expect(out.size).toBe(10);
    expect(carryOptions(out, narrow, wide)).toEqual({ size: 80 });
    // Through a second version that cannot hold it either.
    const narrower: OptionSchema = [num('size', 20, 0, 30)];
    expect(carryOptions(carryOptions(out, narrow, narrower), narrower, wide)).toEqual({ size: 80 });
  });

  it('lets the person’s change meanwhile win over what was kept', () => {
    const wide: OptionSchema = [num('size', 10, 0, 100)];
    const narrow: OptionSchema = [num('size', 10, 0, 50)];
    const out = carryOptions({ size: 80 }, wide, narrow);
    expect(carryOptions({ ...out, size: 33 }, narrow, wide)).toEqual({ size: 33 });
  });
});
