/**
 * Which clips get the `Mod icons` row of the Inspector: element clips whose style draws icons.
 * A card clip stores the same `skinId`, but the cards draw no icons yet, so it has no row.
 */
import { describe, expect, it } from 'vitest';
import { clipsWithModIcons } from '../src/studio/panel/mod-icon-rows.ts';

const arc = { kind: 'element', type: 'leaderboard', styleId: 'builtin:leaderboard.arc' };
const classic = { kind: 'element', type: 'leaderboard', styleId: 'builtin:leaderboard.classic' };
const card = { kind: 'scene', scene: 'results', styleId: 'builtin:results.classic' };

describe('the clips with a Mod icons row', () => {
  it('are the element clips whose style draws icons', () => {
    expect(clipsWithModIcons([arc, classic])).toEqual([arc]);
  });

  it('leave out a card clip, whatever its style', () => {
    expect(clipsWithModIcons([card, { ...card, styleId: 'imported:third-party.results' }])).toEqual(
      [],
    );
    expect(clipsWithModIcons([card, arc])).toEqual([arc]);
  });

  it('leave out the clips that are not elements', () => {
    expect(clipsWithModIcons([{ kind: 'playfield' }, { kind: 'media' }])).toEqual([]);
  });
});
