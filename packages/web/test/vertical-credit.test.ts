import { describe, expect, it } from 'vitest';
import { BUILTIN_LAYOUT_PRESETS, BUILTIN_PACKS } from '@ord/core';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { PESSIMISTIC_MEASURER } from '../../../test-support/pessimistic-measurer.ts';
import { cardFrame, lookOfCard, ONLINE } from '../../core/test/card-fixtures.ts';
import { MEASURER } from '../../core/test/style-pack-run-fixtures.ts';
import { freeArea } from '@ord/core/edit';
import { COVERED_BY_ANY } from '../src/geometry/platform-areas.ts';

const CARDS = BUILTIN_PACKS.map((pack) => pack.manifest).filter(
  ({ type, orientation }) => type === 'results' && orientation === 'vertical',
);

describe.each(CARDS.map((manifest) => [manifest.id, manifest] as const))('%s', (_, manifest) => {
  const creditOf = (options: Record<string, boolean>, measurer = MEASURER) => {
    const { natural } = manifest.scene!;
    const frame = cardFrame(
      manifest,
      ONLINE,
      options,
      natural,
      lookOfCard(manifest.id).theme,
      measurer,
    );
    return checkTextBoxes(frame, manifest.box).texts.find(({ id }) => id === 'credit');
  };

  it('has the credit line, unless it is turned off', () => {
    expect(creditOf({})?.text).toBe('made with osu-replay-director');
    expect(creditOf({ credit: false })).toBeUndefined();
  });

  it.each([MEASURER, PESSIMISTIC_MEASURER])('has it where no platform covers it', (measurer) => {
    const { x0, y0, x1, y1 } = creditOf({}, measurer)!;
    const free = freeArea(COVERED_BY_ANY);
    expect(x0).toBeGreaterThanOrEqual(free.x);
    expect(y0).toBeGreaterThanOrEqual(free.y);
    expect(x1).toBeLessThanOrEqual(free.x + free.width);
    expect(y1).toBeLessThanOrEqual(free.y + free.height);
  });
});

it('covers the results card of every vertical layout preset', () => {
  const vertical = BUILTIN_LAYOUT_PRESETS.filter(({ shape }) => shape === 'vertical');
  expect(CARDS.map(({ id }) => id)).toEqual(
    vertical.map(({ parts }) => parts.scenes.results[0]!.styleId),
  );
  expect(CARDS.length).toBeGreaterThan(1);
});
