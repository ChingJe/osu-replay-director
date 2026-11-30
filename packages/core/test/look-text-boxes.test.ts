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
import type { Violation } from '../../../test-support/frame-text-boxes.ts';
import { checkAll } from './look-checks.ts';
import type { Checked, MeasurerName, Tier } from './look-checks.ts';
import { ALLOWED } from './look-text-boxes-allowed.ts';
import type { Allowed } from './look-text-boxes-allowed.ts';

/** Whether `entry` lets `violation` pass, found in a frame of `pack` measured and tiered as given. */
function allows(entry: Allowed, found: Checked, violation: Violation): boolean {
  if (entry.pack !== found.pack || entry.rule !== violation.rule) return false;
  if (!entry.measurers.includes(found.measurer) || !entry.tiers.includes(found.tier)) return false;
  if (entry.b === undefined) return violation.b === null && violation.a === entry.a;
  return (
    violation.b !== null &&
    ((violation.a === entry.a && violation.b === entry.b) ||
      (violation.a === entry.b && violation.b === entry.a))
  );
}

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
    const unlisted = CHECKED.flatMap((found) =>
      found.report.violations
        .filter((violation) => !ALLOWED.some((entry) => allows(entry, found, violation)))
        .map(
          (violation) =>
            `${found.pack} | ${found.measurer} ${found.tier} | ${found.where} | ${violation.rule} | ${violation.a} | ${violation.b ?? ''} | ${violation.detail}`,
        ),
    );
    expect(unlisted).toEqual([]);
  });

  it('leave no entry of the list of known ones that does not match where it says it does', () => {
    const stale: string[] = [];
    for (const entry of ALLOWED) {
      for (const measurer of entry.measurers) {
        for (const tier of entry.tiers) {
          const matches = CHECKED.some(
            (found) =>
              found.measurer === measurer &&
              found.tier === tier &&
              found.report.violations.some((violation) => allows(entry, found, violation)),
          );
          if (!matches) {
            stale.push(
              `${entry.pack} | ${measurer} ${tier} | ${entry.rule} | ${entry.a} | ${entry.b ?? ''}`,
            );
          }
        }
      }
    }
    expect(stale).toEqual([]);
  });

  it('give every known one a reason, a measurer and a tier', () => {
    const measurers: MeasurerName[] = ['fixed-width', 'pessimistic'];
    const tiers: Tier[] = ['ordinary', 'extreme'];
    for (const entry of ALLOWED) {
      expect(entry.reason.length).toBeGreaterThan(20);
      expect(entry.pack).not.toContain('*');
      expect(entry.measurers.length).toBeGreaterThan(0);
      expect(entry.tiers.length).toBeGreaterThan(0);
      for (const measurer of entry.measurers) expect(measurers).toContain(measurer);
      for (const tier of entry.tiers) expect(tiers).toContain(tier);
    }
  });
});
