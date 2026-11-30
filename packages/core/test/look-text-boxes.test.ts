/**
 * The text box checker (`test-support/frame-text-boxes.ts`) on every card of the built-in
 * looks, every pack of the built-in sets of styles and every built-in thumbnail style, in each
 * of the states they are checked in, the extreme data set among them, with two measurers: the
 * fixed-width font of the frame tests and a pessimistic one (wide letters, wide digits, full-width
 * CJK). What the built-in styles do wrong today is in `look-text-boxes-allowed.ts`; anything
 * else, and any entry there that no longer matches, fails.
 */
import { describe, expect, it } from 'vitest';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import type { TextReport, Violation } from '../../../test-support/frame-text-boxes.ts';
import { PESSIMISTIC_MEASURER } from '../../../test-support/pessimistic-measurer.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import {
  THUMBNAIL_ARC,
  THUMBNAIL_ARCADE,
  THUMBNAIL_BLOCK,
  THUMBNAIL_HAIRLINE,
} from '../src/style-packs/builtin/thumbnails/thumbnail-sets.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import { CHECKED_LOOKS, cardFrame } from './card-fixtures.ts';
import { statesOf, timeOf } from './card-pack-states.ts';
import { ALLOWED } from './look-text-boxes-allowed.ts';
import type { Allowed } from './look-text-boxes-allowed.ts';
import { PACK_STATES, appliesTo, checkedPacks, frameIn } from './set-pack-states.ts';
import { MEASURER } from './style-pack-run-fixtures.ts';
import { thumbnailFrame } from './thumbnail-pack-fixtures.ts';
import { thumbnailStates } from './thumbnail-states.ts';

const MEASURERS: readonly (readonly [string, TextMeasurer])[] = [
  ['fixed-width', MEASURER],
  ['pessimistic', PESSIMISTIC_MEASURER],
];

/** HUD states that are a moment of an animation (rows pass each other, part of a row is out of view). */
const MOVING = new Set(['follow-swap']);

/** One frame checked: where it is from, and what the checker says. */
interface Checked {
  readonly pack: string;
  readonly where: string;
  readonly report: TextReport;
}

/** Every frame of every surface, checked with every measurer. */
function checkAll(): Checked[] {
  const found: Checked[] = [];
  const add = (
    pack: string,
    where: string,
    frame: Parameters<typeof checkTextBoxes>[0],
    box: { width: number; height: number },
  ): void => {
    found.push({ pack, where, report: checkTextBoxes(frame, box) });
  };
  for (const [measurerName, measurer] of MEASURERS) {
    for (const manifest of CARD_MANIFESTS) {
      const { theme } = CHECKED_LOOKS.find((look) => manifest.id.endsWith(`.${look.tokens.id}`))!;
      // A card is looked at settled: what moves in and out is not meant to be overlap-free.
      for (const state of statesOf(manifest).filter((entry) => entry.time === 'settle')) {
        const frame = cardFrame(
          manifest,
          state.data,
          state.options,
          timeOf(state, manifest),
          theme,
          measurer,
        );
        add(manifest.id, `${state.name}, ${measurerName}`, frame, manifest.box);
      }
    }
    for (const { manifest, theme } of checkedPacks()) {
      for (const state of PACK_STATES.filter(
        (entry) => !MOVING.has(entry.name) && appliesTo(manifest, entry),
      )) {
        add(
          manifest.id,
          `${state.name}, ${measurerName}`,
          frameIn(manifest, { ...state, measurer }, theme),
          manifest.box,
        );
      }
    }
    for (const set of [THUMBNAIL_ARC, THUMBNAIL_BLOCK, THUMBNAIL_HAIRLINE, THUMBNAIL_ARCADE]) {
      for (const state of thumbnailStates()) {
        const frame = thumbnailFrame(set, {}, state.facts, state.images ?? {}, {}, measurer);
        add(set.id, `${state.name}, ${measurerName}`, frame, set.box);
      }
    }
  }
  return found;
}

function covers(entry: Allowed, pack: string): boolean {
  return entry.pack.endsWith('*') ? pack.startsWith(entry.pack.slice(0, -1)) : entry.pack === pack;
}

function allows(entry: Allowed, pack: string, violation: Violation): boolean {
  if (!covers(entry, pack) || entry.rule !== violation.rule) return false;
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
    for (const [name] of MEASURERS) {
      expect(CHECKED.some((entry) => entry.where.endsWith(name))).toBe(true);
    }
    expect(CHECKED.some((entry) => entry.where.includes('extreme'))).toBe(true);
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
    const unlisted = CHECKED.flatMap((entry) =>
      entry.report.violations
        .filter((violation) => !ALLOWED.some((allowed) => allows(allowed, entry.pack, violation)))
        .map(
          (violation) =>
            `${entry.pack} | ${entry.where} | ${violation.rule} | ${violation.a} | ${violation.b ?? ''} | ${violation.detail}`,
        ),
    );
    expect(unlisted).toEqual([]);
  });

  it('leave no entry of the list of known ones that nothing matches any more', () => {
    const stale = ALLOWED.filter(
      (allowed) =>
        !CHECKED.some((entry) =>
          entry.report.violations.some((violation) => allows(allowed, entry.pack, violation)),
        ),
    ).map((allowed) => `${allowed.pack} | ${allowed.rule} | ${allowed.a} | ${allowed.b ?? ''}`);
    expect(stale).toEqual([]);
  });

  it('give every known one a reason', () => {
    for (const allowed of ALLOWED) expect(allowed.reason.length).toBeGreaterThan(20);
  });
});
