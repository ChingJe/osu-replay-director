// A card of two plays comes in from nothing: every part of it has an entrance.
import { describe, expect, it } from 'vitest';
import { statesOf } from '../src/style-folders/card-states.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { shownBoxes } from './card-exit-fixtures.ts';
import { cardFrame, lookOfCard } from './card-fixtures.ts';

const PAIRS = CARD_MANIFESTS.filter(({ plays }) => plays === 2);

describe.each(PAIRS.map((manifest) => [manifest.id, manifest] as const))('%s', (_id, manifest) => {
  it('shows nothing in its first frame', () => {
    const { theme } = lookOfCard(manifest.id);
    const measurer = fontMeasurer(theme.fonts);
    const { width, height } = manifest.box;
    const found = new Set<string>();
    for (const state of statesOf(manifest)) {
      for (const finalTag of [false, true]) {
        const shown = { 'scene.finalTag': finalTag };
        const { options } = state;
        const frame = cardFrame(manifest, state, options, 0, theme, measurer, null, [], shown);
        for (const { id } of shownBoxes(frame, [0, 0, width, height])) found.add(id);
      }
    }
    expect([...found]).toEqual([]);
  });
});
