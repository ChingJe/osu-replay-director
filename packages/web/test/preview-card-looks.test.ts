// The looks the preview makes views for: one for each distinct look of the cards on the time line
// (two cards of one look share a view, two looks of one scene have two), and their keys, which a
// restyle changes and a split, move or trim does not.
import { afterEach, describe, expect, it } from 'vitest';
import { applyEdit, cardClipsOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import { setInstalledPacks } from '../src/render/pack/installed-packs.ts';
import { cardLooks } from '../src/studio/preview/card-looks.ts';
import { editContext, newTimeline } from './project-fixtures.ts';

afterEach(() => setInstalledPacks([]));

const lookKeys = (timeline: EditTimeline): string[] => [...cardLooks(timeline).keys()].sort();

/** The new time line with the edit applied. */
function edited(timeline: EditTimeline, edit: Parameters<typeof applyEdit>[1]): EditTimeline {
  const result = applyEdit(timeline, edit, editContext());
  if (!result.ok) throw new Error(result.reason);
  return result.timeline;
}

describe('the looks of the cards of a time line', () => {
  it('has one for each kind of card in a new project', () => {
    const looks = [...cardLooks(newTimeline()).values()];
    expect(looks.map((entry) => entry.kind)).toEqual(['playerCard', 'beatmapCard', 'results']);
  });

  it('has one look for two cards of one look, and two for two looks of one scene', () => {
    const split = edited(newTimeline(), {
      op: 'split',
      clips: ['results'],
      at: cardClipsOf(newTimeline()).find((card) => card.scene === 'results')!.start + 2000,
      alone: false,
    });
    expect(cardClipsOf(split).filter((card) => card.scene === 'results')).toHaveLength(2);
    // The halves are alike: one view draws both.
    expect(cardLooks(split).size).toBe(3);
    const [, second] = cardClipsOf(split).filter((card) => card.scene === 'results');
    const restyled = edited(split, {
      op: 'setLook',
      clips: [second!.id],
      styleId: 'builtin:results.block',
    });
    const results = [...cardLooks(restyled).values()].filter((entry) => entry.kind === 'results');
    expect(results.map((entry) => entry.look.styleId).sort()).toEqual([
      'builtin:results.arc',
      'builtin:results.block',
    ]);
  });

  it('has a look for each results card with best scores of its own, and none for a card without', () => {
    const split = edited(newTimeline(), {
      op: 'split',
      clips: ['results'],
      at: cardClipsOf(newTimeline()).find((card) => card.scene === 'results')!.start + 2000,
      alone: false,
    });
    const [first, second] = cardClipsOf(split).filter((card) => card.scene === 'results');
    const typed = edited(split, {
      op: 'setTopPlays',
      changes: [{ clip: second!.id, row: 's:1', set: { shown: false } }],
    });
    const results = [...cardLooks(typed).values()].filter((entry) => entry.kind === 'results');
    // The first half keeps the website's scores, the second has its own list: two views.
    expect(results).toHaveLength(2);
    expect(results.map((entry) => entry.own.topPlays !== undefined).sort()).toEqual([false, true]);
    expect(first!.topPlays).toBeUndefined();
    // Changing what the other card lists changes its look and not the first's.
    const again = edited(typed, {
      op: 'setTopPlays',
      changes: [{ clip: second!.id, row: 's:2', set: { pp: 5 } }],
    });
    expect(lookKeys(again)).not.toEqual(lookKeys(typed));
    expect(
      [...cardLooks(again).values()].filter(
        (entry) => entry.kind === 'results' && entry.own.topPlays === undefined,
      ),
    ).toHaveLength(1);
  });

  it('has a look of its own for a card with beatmap values, drawn from them', () => {
    const typed = edited(newTimeline(), {
      op: 'setBeatmap',
      clips: [cardClipsOf(newTimeline()).find((card) => card.scene === 'beatmapCard')!.id],
      field: 'favourites',
      value: 7,
    });
    const [only] = [...cardLooks(typed).values()].filter((entry) => entry.kind === 'beatmapCard');
    expect(only!.own.beatmap).toEqual({ favourites: 7 });
    expect(lookKeys(typed)).not.toEqual(lookKeys(newTimeline()));
  });

  it('is drawn in the scene’s default for a style this version does not have', () => {
    const base = newTimeline();
    const [first] = cardClipsOf(base).filter((card) => card.scene === 'results');
    first!.styleId = 'example:results.gone';
    first!.options = { stale: true };
    const [only] = [...cardLooks(base).values()].filter((entry) => entry.kind === 'results');
    expect(only!.look.styleId).toBe('builtin:results.arc');
    expect(only!.look.options).not.toHaveProperty('stale');
  });

  it('is drawn in the plain card of two, in the shape of the video, for one of two plays', () => {
    const base = newTimeline();
    const [first] = cardClipsOf(base).filter((card) => card.scene === 'results');
    first!.styleId = 'example:results.gone';
    first!.options = { 'left-play': 'second' };
    first!.secondPlayer = { name: 'Typed Two' };
    for (const [video, suffix] of [
      [base, ''],
      [{ ...base, shape: 'vertical' }, '-vertical'],
    ] as const) {
      const looks = [...cardLooks(video).values()];
      const only = looks.find((entry) => entry.kind === 'results')!;
      expect(only.look.styleId).toBe(`builtin:results.arc-pair${suffix}`);
      expect(only.look.options).toMatchObject({ 'left-play': 'second' });
      expect(only.own.secondPlayer).toEqual({ name: 'Typed Two' });
    }
  });
});

describe('the keys of the looks', () => {
  it('change when a card is restyled, and not when a card is split or moved or trimmed', () => {
    const base = newTimeline();
    const key = lookKeys(base);
    const results = cardClipsOf(base).find((card) => card.scene === 'results')!;
    const split = edited(base, {
      op: 'split',
      clips: ['results'],
      at: results.start + 2000,
      alone: false,
    });
    expect(lookKeys(split)).toEqual(key);
    const [firstHalf] = cardClipsOf(split).filter((card) => card.scene === 'results');
    const trimmed = edited(split, {
      op: 'trim',
      clips: [firstHalf!.id],
      edge: 'end',
      to: firstHalf!.start + 1500,
      alone: true,
    });
    expect(lookKeys(trimmed)).toEqual(key);
    expect(
      lookKeys(
        edited(base, { op: 'setLook', clips: ['results'], styleId: 'builtin:results.block' }),
      ),
    ).not.toEqual(key);
    expect(
      lookKeys(
        edited(base, {
          op: 'setLook',
          clips: ['results'],
          option: { key: 'topPlays', value: false },
        }),
      ),
    ).not.toEqual(key);
  });

  it('do not depend on the order of the options or of the cards', () => {
    const base = newTimeline();
    const key = lookKeys(base);
    const reversed = structuredClone(base);
    for (const card of cardClipsOf(reversed)) {
      card.options = Object.fromEntries(Object.entries(card.options).reverse());
    }
    expect(lookKeys(reversed)).toEqual(key);
  });
});
