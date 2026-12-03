/** Which mods picked for the next leaderboard combination survive the inspector being drawn again. */
import { describe, expect, it } from 'vitest';
import { ModsDraft } from '../src/studio/panel/mods-draft.ts';

const VALUES = [{ order: 'pp', size: '50', 'mods.combos': '' }];

describe('the mods picked for the next combination', () => {
  it('are kept for a redraw of the same clips with the same data', () => {
    const draft = new ModsDraft();
    const picks = draft.picksFor(['a'], VALUES);
    picks.add('HR');
    // A redraw is given values read again from the project: equal, not the same objects.
    const again = draft.picksFor(['a'], JSON.parse(JSON.stringify(VALUES)));
    expect(again).toBe(picks);
    expect([...again]).toEqual(['HR']);
  });

  it('start empty for other clips', () => {
    const draft = new ModsDraft();
    draft.picksFor(['a'], VALUES).add('HR');
    expect(draft.picksFor(['b'], VALUES).size).toBe(0);
    expect(draft.picksFor(['a', 'b'], VALUES).size).toBe(0);
  });

  it('start empty after an edit of the clip data (Add, order, size, mods)', () => {
    for (const edited of [
      [{ order: 'score', size: '50', 'mods.combos': '' }],
      [{ order: 'pp', size: '100', 'mods.combos': '' }],
      [{ order: 'pp', size: '50', 'mods.combos': 'HRDT' }],
    ]) {
      const draft = new ModsDraft();
      draft.picksFor(['a'], VALUES).add('HR');
      expect(draft.picksFor(['a'], edited).size).toBe(0);
    }
  });

  it('are not brought back by going back to what they were drawn for', () => {
    const draft = new ModsDraft();
    draft.picksFor(['a'], VALUES).add('HR');
    draft.picksFor(['b'], VALUES);
    expect(draft.picksFor(['a'], VALUES).size).toBe(0);
  });

  it('start empty after the draft is cleared (another selection, the builder left)', () => {
    // A leaderboard whose builder was left (mode custom, global, custom), another clip selected
    // between two selections of it, or the clip deleted and brought back by an undo: the same
    // clips with the same data are asked for again, and the old picks do not return.
    const draft = new ModsDraft();
    draft.picksFor(['a'], VALUES).add('HR');
    draft.clear();
    expect(draft.picksFor(['a'], VALUES).size).toBe(0);
  });

  it('are kept again after a clear once new picks are made', () => {
    const draft = new ModsDraft();
    draft.picksFor(['a'], VALUES);
    draft.clear();
    draft.picksFor(['a'], VALUES).add('DT');
    expect([...draft.picksFor(['a'], VALUES)]).toEqual(['DT']);
  });
});
