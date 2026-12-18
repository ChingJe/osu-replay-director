/**
 * How the layers of the strain chart on a card are merged when neighbouring skills share a
 * colour: the merged layer shows wherever either of its layers would, whichever of them has the
 * test that hides it.
 */
import { describe, expect, it } from 'vitest';
import { layerVisible, mergedLayers } from '../src/style-packs/builtin/cards/parts/charts.ts';
import { parseExpression } from '../src/style-packs/expression.ts';
import type { Expr } from '../src/style-packs/expression.ts';
import type { StrainLayer } from '../src/style-packs/builtin/cards/parts/charts.ts';

/** The value of the small expressions of this test (`and`, `or`, `==`, names and `null`), where the names of the play have the values given. */
function resultOf(expr: Expr, values: Readonly<Record<string, unknown>>): unknown {
  switch (expr.kind) {
    case 'null':
      return null;
    case 'name':
      return values[expr.name];
    case 'binary': {
      const left = resultOf(expr.left, values);
      const right = resultOf(expr.right, values);
      if (expr.op === 'and') return left === true && right === true;
      if (expr.op === 'or') return left === true || right === true;
      if (expr.op === '==') return left === right;
      throw new Error(`The test does not read ${expr.op}.`);
    }
    default:
      throw new Error(`The test does not read ${expr.kind}.`);
  }
}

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

  it('shows a merged layer on a failed play’s own chart only when the play did not fail', () => {
    const [merged] = mergedLayers([
      { ...UPPER, visible: 'has.b' },
      { ...LOWER, visible: 'has.a' },
    ]);
    const { visible } = layerVisible(true, merged!.visible);
    expect(visible).toBe('play.failedAt == null and ((has.b) or (has.a))');
    const shown = (failedAt: number | null, b: boolean, a: boolean): unknown =>
      resultOf(parseExpression(visible!), { 'play.failedAt': failedAt, 'has.b': b, 'has.a': a });
    // A play that failed shows neither part, whichever of them has its data.
    for (const [b, a] of [
      [true, false],
      [false, true],
      [true, true],
    ] as const) {
      expect(shown(1500, b, a), `failed, b ${b}, a ${a}`).toBe(false);
      expect(shown(null, b, a), `not failed, b ${b}, a ${a}`).toBe(true);
    }
    expect(shown(null, false, false)).toBe(false);
  });

  it('puts no failure test on the layers of a play that is not a failed one’s own chart', () => {
    expect(layerVisible(false, undefined)).toEqual({});
    expect(layerVisible(false, 'has.a')).toEqual({ visible: 'has.a' });
    expect(layerVisible(true, undefined)).toEqual({ visible: 'play.failedAt == null' });
  });
});
