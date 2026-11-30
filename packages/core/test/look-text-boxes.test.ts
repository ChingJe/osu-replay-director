/**
 * The text box checker (`test-support/frame-text-boxes.ts`) on every card of the built-in
 * looks, every pack of the built-in sets of styles and every built-in thumbnail style, in each
 * of the states they are checked in, the extreme data set among them, with two measurers: the
 * fixed-width font of the frame tests and a pessimistic one (wide letters, wide digits, full-width
 * CJK). What the built-in styles do wrong today is in `look-text-boxes-allowed.ts`, each entry for
 * one pack, one measurer and one tier of states; anything else, and any entry that no longer
 * matches in every place it names, fails.
 */
import { describe, expect, it } from 'vitest';
import { shapeProblems, staleEntries, unlisted } from '../../../test-support/look-allowlist.ts';
import { checkAll } from './look-checks.ts';
import { ALLOWED } from './look-text-boxes-allowed.ts';

const CHECKED = checkAll();

describe('the text boxes of the built-in styles', () => {
  it('are checked in every state of every card, set and thumbnail style', () => {
    const packs = new Set(CHECKED.map((entry) => entry.pack));
    // Twelve cards (three kinds, four looks), the sets' packs, the four thumbnail styles.
    expect(packs.size).toBeGreaterThan(60);
    for (const measurer of ['fixed-width', 'pessimistic'] as const) {
      for (const tier of ['ordinary', 'extreme'] as const) {
        expect(
          CHECKED.some((entry) => entry.measurer === measurer && entry.tier === tier),
          `${measurer} ${tier}`,
        ).toBe(true);
      }
    }
    for (const kind of ['playerCard', 'beatmapCard', 'results', 'leaderboard', 'thumbnail']) {
      const texts = CHECKED.filter((entry) => entry.pack.startsWith(`builtin:${kind}.`));
      expect(texts.length, kind).toBeGreaterThan(0);
      expect(
        texts.some((entry) => entry.report.texts.length > 0),
        kind,
      ).toBe(true);
    }
  });

  it('have no overlap, overflow or squeeze that is not on the list of known ones', () => {
    expect(unlisted(CHECKED, ALLOWED)).toEqual([]);
  });

  it('leave no entry of the list of known ones that does not match where it says it does', () => {
    expect(staleEntries(CHECKED, ALLOWED, process.platform)).toEqual([]);
  });

  it('give every known one a reason, a measurer and a tier', () => {
    expect(shapeProblems(ALLOWED, ['fixed-width', 'pessimistic'])).toEqual([]);
  });

  it('refuse an entry that has no reason, or a measurer, tier or platform that does not exist', () => {
    const good = {
      pack: 'builtin:results.arc',
      rule: 'squashed',
      a: 'title',
      measurers: ['fixed-width'],
      tiers: ['extreme'],
      reason: 'A long title is shrunk to fit its box.',
    } as const;
    expect(shapeProblems([good], ['fixed-width'])).toEqual([]);
    expect(shapeProblems([{ ...good, platforms: ['linux', 'win32'] }], ['fixed-width'])).toEqual(
      [],
    );
    expect(shapeProblems([{ ...good, platforms: ['darwin'] }], ['fixed-width'])).toHaveLength(1);
    expect(shapeProblems([{ ...good, platforms: [] }], ['fixed-width'])).toHaveLength(1);
    expect(shapeProblems([{ ...good, reason: 'short' }], ['fixed-width'])).toHaveLength(1);
    expect(shapeProblems([good], ['pessimistic'])).toHaveLength(1);
  });
});
