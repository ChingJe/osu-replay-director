/**
 * Which clips get the `Mod icons` row of the Inspector: the element and card clips whose style
 * draws icons, the same clips the property catalogue lists the row for.
 */
import { describe, expect, it } from 'vitest';
import { clipsWithModIcons } from '../src/studio/panel/mod-icon-rows.ts';

const arc = { kind: 'element', type: 'leaderboard', styleId: 'builtin:leaderboard.arc' };
// The Arc player box writes no mods of its own: it draws no icons.
const plain = { kind: 'element', type: 'playerInfo', styleId: 'builtin:playerInfo.arc' };
const card = { kind: 'scene', scene: 'results', styleId: 'builtin:results.arc' };
const unlistedCard = { kind: 'scene', scene: 'results', styleId: 'imported:not-installed.results' };

describe('the clips with a Mod icons row', () => {
  it('are the element clips whose style draws icons', () => {
    expect(clipsWithModIcons([arc, plain], 'horizontal')).toEqual([arc]);
  });

  it('are the card clips whose style draws icons, with the elements in one list', () => {
    expect(clipsWithModIcons([card, arc, plain], 'horizontal')).toEqual([card, arc]);
    const player = { ...card, scene: 'playerCard', styleId: 'builtin:playerCard.arc' };
    expect(clipsWithModIcons([player], 'horizontal')).toEqual([player]);
  });

  it('count a card clip of a style that is not installed as the default style of its card', () => {
    expect(clipsWithModIcons([unlistedCard], 'horizontal')).toEqual([unlistedCard]);
  });

  it('leave out the clips that are not elements', () => {
    expect(clipsWithModIcons([{ kind: 'playfield' }, { kind: 'media' }], 'horizontal')).toEqual([]);
  });
});
