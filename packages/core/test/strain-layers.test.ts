/**
 * How the layers of the strain chart on a card are merged when neighbouring skills share a
 * colour: the merged layer shows wherever either of its layers would, whichever of them has the
 * test that hides it.
 */
import { describe, expect, it } from 'vitest';
import { mergedLayers } from '../src/style-packs/builtin/cards/parts/charts.ts';
import type { StrainLayer } from '../src/style-packs/builtin/cards/parts/charts.ts';

const UPPER: StrainLayer = { value: 'a + b', base: 'a', colour: '#fff', fill: 0.55 };
const LOWER: StrainLayer = { value: 'a', colour: '#fff', fill: 0.4 };

describe('merging the layers of the strain chart', () => {
  it('stands as high as the highest layer and rests where the lowest does', () => {
    expect(mergedLayers([UPPER, LOWER])).toEqual([{ value: 'a + b', colour: '#fff', fill: 0.55 }]);
  });

  it('shows always when the lower layer does, and the upper one has a test', () => {
    const [layer] = mergedLayers([{ ...UPPER, visible: 'has.b' }, LOWER]);
    expect(layer!.visible).toBeUndefined();
  });

  it('shows always when the upper layer does, and the lower one has a test', () => {
    const [layer] = mergedLayers([UPPER, { ...LOWER, visible: 'has.a' }]);
    expect(layer!.visible).toBeUndefined();
  });

  it('shows where either test holds when both layers have one', () => {
    const [layer] = mergedLayers([
      { ...UPPER, visible: 'has.b' },
      { ...LOWER, visible: 'has.a' },
    ]);
    expect(layer!.visible).toBe('(has.b) or (has.a)');
  });

  it('keeps the test of a layer that is not merged', () => {
    const merged = mergedLayers([
      { ...UPPER, visible: 'has.b' },
      { ...LOWER, colour: '#000' },
    ]);
    expect(merged).toHaveLength(2);
    expect(merged[0]!.visible).toBe('has.b');
  });

  it('takes the larger fill of the two, whichever layer has it', () => {
    expect(mergedLayers([UPPER, LOWER])[0]!.fill).toBe(0.55);
    expect(mergedLayers([{ ...UPPER, fill: 0.2 }, LOWER])[0]!.fill).toBe(0.4);
  });

  it('merges a run of layers of one colour into one', () => {
    const merged = mergedLayers([
      { value: 'a + b + c', base: 'a + b', colour: '#fff', fill: 0.55, visible: 'has.c' },
      UPPER,
      LOWER,
    ]);
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ value: 'a + b + c' });
    expect(merged[0]!.base).toBeUndefined();
    expect(merged[0]!.visible).toBeUndefined();
  });
});
