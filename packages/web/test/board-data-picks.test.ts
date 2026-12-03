/**
 * The mods picked for the next combination of a leaderboard clip live in the panel only. The
 * studio draws the panel again for changes that are not the user's (a view that finished drawing,
 * a file's name that became known), so the picks are kept for the same clips and go when other
 * clips are shown or the builder is not.
 */
import { describe, expect, it } from 'vitest';
import { forgetPicks, picksOf } from '../src/studio/panel/board-data.ts';

describe('the picks of the combination builder', () => {
  it('are kept while the panel is drawn again for the same clips', () => {
    forgetPicks();
    picksOf('a').add('HR');
    picksOf('a').add('DT');
    expect([...picksOf('a')]).toEqual(['HR', 'DT']);
  });

  it('start again for other clips, and when the builder is not shown', () => {
    picksOf('a').add('HR');
    expect(picksOf('b').size).toBe(0);
    // Back to the first clips: their picks went when the others were shown.
    expect(picksOf('a').size).toBe(0);
    picksOf('a').add('HR');
    forgetPicks();
    expect(picksOf('a').size).toBe(0);
  });
});
