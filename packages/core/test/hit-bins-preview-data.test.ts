/**
 * The made-up `hitError.bins` of the preview states and the extreme data set: the start of a play
 * has the 21 places with no hit in them, the big-numbers variant has the highest counts, and a
 * style that reads the list draws both.
 */
import { describe, expect, it } from 'vitest';
import { extremeFor } from '../../../test-support/extreme-data.ts';
import { HIT_ERROR_BINS } from '../src/hud/hit-bins.ts';
import { hudPreviewValues } from '../src/style-folders/preview-cases.ts';
import { VARIANT_MANIFESTS } from '../src/style-packs/builtin/sets/index.ts';
import type { GroupFrame } from '../src/style-packs/run/frame-types.ts';
import type { Item, Value } from '../src/style-packs/run/values.ts';
import { ARC_THEME } from '../src/theme/theme.ts';
import { find, state } from './set-pack-draw.ts';
import { frameIn } from './set-pack-states.ts';

const HISTOGRAM = VARIANT_MANIFESTS.find(
  (manifest) => manifest.id === 'builtin:hitError.arc-histogram',
)!;

const binsOf = (values: Record<string, Value>): Item[] => {
  const bins = values['hitError.bins'];
  if (!Array.isArray(bins)) throw new Error('hitError.bins is not a list');
  return bins as unknown as Item[];
};

const barsOf = (values: Record<string, Value>): GroupFrame[] =>
  (find<GroupFrame>(frameIn(HISTOGRAM, state('normal', { values }), ARC_THEME), 'bins')
    ?.children ?? []) as GroupFrame[];

describe('the made-up hit error bins', () => {
  it('are 21 places with no hit in them at the start of a play, and draw as 21 empty places', () => {
    const start = hudPreviewValues().find((entry) => entry.name === 'start')!;
    const bins = binsOf(start.values);
    expect(bins).toHaveLength(HIT_ERROR_BINS);
    expect(bins.every((bin) => bin.count === 0 && bin.height === 0 && bin.lit === 0)).toBe(true);
    const groups = barsOf(start.values);
    expect(groups).toHaveLength(HIT_ERROR_BINS);
    expect(groups.every((group) => group.children.every((child) => child.opacity === 0))).toBe(
      true,
    );
  });

  it('are as full as a count can be in the big-numbers variant, and draw without a failure', () => {
    const { hud } = extremeFor('hud').find((variant) => variant.name === 'big-numbers')!;
    const bins = binsOf(hud);
    expect(bins).toHaveLength(HIT_ERROR_BINS);
    expect(bins.every((bin) => bin.count === 99_999 && bin.height === 1)).toBe(true);
    expect(bins.filter((bin) => (bin.lit as number) > 0)).toHaveLength(1);
    expect(barsOf(hud)).toHaveLength(HIT_ERROR_BINS);
  });
});
