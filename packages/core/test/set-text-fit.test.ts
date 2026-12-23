/**
 * Long numbers stay in their room: the texts that hold a count, the accuracy or a line of
 * counts are shrunk to the width they have, in every set, so that a large value does not run
 * into what stands beside it. The measurer of the frame tests is a fixed-width one, so these
 * check that a text is held to its limit (and where the limit lies), not how wide a font is.
 */
import { describe, expect, it } from 'vitest';
import type { GroupFrame, TextFrame } from '../src/style-packs/run/frame-types.ts';
import { find, leftOf, setDrawing, state } from './set-pack-draw.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import { CHECKED_SETS, frameIn } from './set-pack-states.ts';
import { SET_MANIFESTS } from '../src/style-packs/builtin/sets/index.ts';
import { FONT_IDS } from '../src/theme/theme.ts';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { PESSIMISTIC_MEASURER } from '../../../test-support/pessimistic-measurer.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import type { SetTokens } from '../src/style-packs/builtin/sets/token-types.ts';
import { MODS_TEXT_FLOOR } from '../src/style-packs/builtin/leaderboard-shared.ts';

describe('the keys', () => {
  for (const { tokens } of CHECKED_SETS) {
    it(`keep a five-digit count in its column in the ${tokens.id} set`, () => {
      const { draw } = setDrawing(tokens);
      const keys = draw('keys', state('normal', { values: { 'k1.count': 12345 } }));
      const count = {
        ...find<TextFrame>(keys, 'count-1')!,
        x: leftOf(keys, 'count-1')!,
      };
      const { width, inset } = tokens.keys.count;
      expect(count.text).toBe('12345');
      expect(count.textWidth).toBeLessThanOrEqual(width - inset);
      // It is right-aligned, so the column's left edge is where a long count ends up.
      const unit = find<TextFrame>(keys, 'speed-unit-1');
      if (unit !== undefined) {
        expect(count.x - count.textWidth).toBeGreaterThanOrEqual(
          leftOf(keys, 'speed-unit-1')! + unit.textWidth,
        );
      }
    });
  }
});

describe('the accuracy of a set with labels', () => {
  for (const { tokens } of CHECKED_SETS.filter(
    ({ tokens }) => tokens.topRow.shape.kind === 'stacked',
  )) {
    it(`keeps a full 100.00% SSH inside its box in the ${tokens.id} set`, () => {
      const { draw, pack } = setDrawing(tokens);
      const full = state('normal', { values: { 'accuracy.text': '100.00', grade: 'SSH' } });
      const line = find<GroupFrame>(draw('accuracy', full), 'line')!;
      const parts = line.children as TextFrame[];
      expect(parts.map((part) => part.text)).toEqual(['100.00', '%', ' SSH']);
      expect(parts.reduce((sum, part) => sum + part.textWidth, 0)).toBeLessThanOrEqual(
        pack('accuracy').box.width,
      );
    });
  }
});

describe('the accuracy on paper', () => {
  it.each(FONT_IDS)(
    'has one size for the whole play and room for 100.00% with SS in %s',
    (font) => {
      const riso = CHECKED_SETS.find(({ tokens }) => tokens.id === 'riso')!;
      const theme = { ...riso.theme, fonts: { ...riso.theme.fonts, numbers: font } };
      const manifest = SET_MANIFESTS.find(({ id }) => id === 'builtin:accuracy.riso')!;
      const measurer = fontMeasurer(theme.fonts);
      const drawn = (percent: string, grade: string) => {
        const values = { 'accuracy.text': percent, grade };
        const frame = frameIn(manifest, state('normal', { values, measurer }), theme);
        return checkTextBoxes(frame, manifest.box, measurer, theme.fonts).texts;
      };
      const perfect = drawn('100.00', 'SS');
      const usual = drawn('98.42', 'S');
      for (const id of ['value', 'over']) {
        const [one, other] = [perfect, usual].map((texts) => texts.find((text) => text.id === id)!);
        expect(one!.size * one!.shrink, id).toBe(other!.size * other!.shrink);
      }
      const off = 4;
      for (const { id, x0, x1 } of perfect) {
        expect(x0, id!).toBeGreaterThanOrEqual(2);
        expect(x1, id!).toBeLessThanOrEqual(manifest.box.width - off - 1);
      }
    },
  );
});

describe('the hit error counts', () => {
  for (const { tokens } of CHECKED_SETS) {
    it(`keep a six-digit count inside its cell in the ${tokens.id} set`, () => {
      const { draw, pack } = setDrawing(tokens);
      const wide = state('normal', {
        values: {
          'count.ok': 123_456,
          'count.meh': 234_567,
          'count.miss': 345_678,
          'count.sliderBreak': 456_789,
        },
      });
      const frames = draw('hitError', wide);
      const cell = (pack('hitError').box.width - 2 * 12) / 4;
      for (const id of ['ok', 'meh', 'miss', 'break']) {
        const label = find<TextFrame>(frames, `${id}-label`)!;
        const value = find<TextFrame>(frames, `${id}-value`)!;
        expect(label.textWidth + value.textWidth, id).toBeLessThanOrEqual(cell - 6);
      }
    });
  }
});

describe('the leaderboard rows of a set with lines', () => {
  for (const { tokens } of CHECKED_SETS.filter(
    ({ tokens }) => tokens.leaderboard.shape.kind === 'lines',
  )) {
    it(`keep a large combo and many misses clear of the accuracy in the ${tokens.id} set`, () => {
      const { draw } = setDrawing(tokens);
      const long = state('normal', {
        values: {
          'leaderboard.rows': [
            {
              rank: 1,
              'rank.text': '1',
              name: 'Alder',
              avatar: null,
              pp: 702,
              score: 99_999_999,
              'score.total': 99_999_999,
              accuracy: 1,
              'combo.max': 12_345,
              'count.miss': 1234,
              mods: 'HDDT',
              grade: 'S',
              'grade.colour': colourOfHex('#f1c94a')!,
              'accuracy.text': '100.00',
              live: false,
            },
          ],
        },
      });
      const row = (
        find<GroupFrame>(draw('leaderboard', long), 'rows')!.children as GroupFrame[]
      )[0]!;
      const { nameX } = tokens.leaderboard.shape as { nameX: number };
      const parts = ['score', 'combo', 'misses'].map((id) => find<TextFrame>(row.children, id)!);
      const accuracy = find<TextFrame>(row.children, 'accuracy')!;
      // The details group lays its parts out in a row from the name's x, 12 px apart, and is
      // drawn smaller as a whole where they are long.
      const { scaleX } = find<GroupFrame>(row.children, 'details')!;
      const details = (parts.reduce((sum, part) => sum + part.textWidth, 0) + 2 * 12) * scaleX;
      expect(parts.map((part) => part.text)).toEqual(['100M', '12,345X', '1234 MISS']);
      expect(nameX + details).toBeLessThanOrEqual(accuracy.x - accuracy.textWidth);
    });
  }
});

describe('the leaderboard rows of a set with slabs', () => {
  for (const { tokens } of CHECKED_SETS.filter(
    ({ tokens }) => tokens.leaderboard.shape.kind === 'slabs',
  )) {
    const row = (over: Record<string, unknown>) => {
      const { draw } = setDrawing(tokens);
      const long = state('normal', {
        values: {
          'leaderboard.rows': [
            {
              rank: 1,
              'rank.text': '1',
              name: 'Alder',
              avatar: null,
              pp: 702,
              score: 99_999_999,
              'score.total': 99_999_999,
              accuracy: 1,
              'combo.max': 12_345,
              'count.miss': 123,
              mods: 'HDDT',
              grade: 'S',
              'grade.colour': colourOfHex('#f1c94a')!,
              'accuracy.text': '100.00',
              live: false,
              ...over,
            },
          ],
        },
      });
      const rows = find<GroupFrame>(draw('leaderboard', long), 'rows')!.children as GroupFrame[];
      return (id: string) => find<TextFrame>(rows[0]!.children, id)!;
    };
    /** The left and right edge of a text in the content's own coordinates. */
    const span = (frame: TextFrame): readonly [number, number] => {
      const right = frame.align === 'right' ? frame.x : frame.x + frame.textWidth;
      return [right - frame.textWidth, right];
    };

    it(`keep three-digit misses clear of the combo in the ${tokens.id} set`, () => {
      const at = row({});
      expect(at('misses').text).toBe('123');
      expect(span(at('combo'))[1]).toBeLessThan(span(at('misses'))[0]);
      // Far more digits than a play has are squeezed instead of running together.
      const more = row({ 'count.miss': 123_456, 'combo.max': 12_345_678 });
      expect(span(more('combo'))[1]).toBeLessThan(span(more('misses'))[0]);
      expect(span(more('score'))[1]).toBeLessThan(span(more('combo'))[0]);
    });

    it(`keep the widest grade between the ring and the name in the ${tokens.id} set`, () => {
      const { rank } = tokens.leaderboard.shape as { rank: { x: number; side: number } };
      // SSH is the longest grade a row can show; wide letters are the worst case.
      for (const measurer of [undefined, PESSIMISTIC_MEASURER]) {
        const at = leaderboardRow(tokens, { grade: 'SSH', name: 'Alder' }, measurer);
        // The grade is centred on its x.
        const grade = at('grade');
        const [left, right] = [grade.x - grade.textWidth / 2, grade.x + grade.textWidth / 2];
        expect(left, 'clear of the ring').toBeGreaterThan(rank.x + rank.side / 2);
        expect(right, 'clear of the name').toBeLessThan(edges(at('name'))[0]);
      }
    });

    it(`keep a long name clear of the pp and of the grade in the ${tokens.id} set`, () => {
      const at = row({ name: 'A name that is much too long' });
      expect(span(at('name'))[1]).toBeLessThan(span(at('pp'))[0]);
      // The grade stands between the ring and the name, clear of both (the ring is `rank.side` wide).
      const { rank } = tokens.leaderboard.shape as { rank: { x: number; side: number } };
      const grade = at('grade');
      const [left, right] = [grade.x - grade.textWidth / 2, grade.x + grade.textWidth / 2];
      expect(left).toBeGreaterThan(rank.x + rank.side / 2);
      expect(right).toBeLessThan(span(at('name'))[0]);
    });
  }
});

/** The one row a leaderboard with `over` set on the live row's values shows, whatever the set. */
function leaderboardRow(
  tokens: SetTokens,
  over: Record<string, unknown>,
  measurer?: TextMeasurer,
  params: Record<string, boolean> = {},
) {
  const { draw } = setDrawing(tokens);
  const board = state('normal', {
    ...(measurer === undefined ? {} : { measurer }),
    params,
    values: {
      'leaderboard.rows': [
        {
          rank: 1,
          'rank.text': '1',
          name: 'Alder',
          avatar: null,
          pp: 1499,
          score: 2_147_483_647,
          'score.total': 2_147_483_647,
          accuracy: 1,
          'combo.max': 99_999,
          'count.miss': 0,
          mods: '',
          grade: 'S',
          'grade.colour': colourOfHex('#f1c94a')!,
          'accuracy.text': '100.00',
          live: false,
          ...over,
        },
      ],
    },
  });
  const row = (find<GroupFrame>(draw('leaderboard', board), 'rows')!.children as GroupFrame[])[0]!;
  // A text in a group of the row is in the row's coordinates, as one that stands in the row is.
  return (id: string): TextFrame => ({
    ...find<TextFrame>(row.children, id)!,
    x: leftOf(row.children, id)!,
  });
}

/** The left and right edge of a text in the row's own coordinates. */
function edges(frame: TextFrame): readonly [number, number] {
  const left = frame.align === 'right' ? frame.x - frame.textWidth : frame.x;
  return [left, left + frame.textWidth];
}

describe('the total score of a leaderboard row', () => {
  const scores: readonly (readonly [number, string])[] = [
    [7_300_000, '7.3M'],
    [99_900_000, '99.9M'],
    [99_950_000, '100M'],
    [214_748_364, '215M'],
    [999_400_000, '999M'],
    [999_500_000, '1.00B'],
    [2_147_483_647, '2.15B'],
  ];
  for (const { tokens } of CHECKED_SETS) {
    it(`is written as at most five characters, up to the largest score, in the ${tokens.id} set`, () => {
      for (const [total, text] of scores) {
        const score = leaderboardRow(tokens, { 'score.total': total })('score');
        expect(score.text.toLowerCase(), String(total)).toBe(text.toLowerCase());
      }
    });

    it(`does not squeeze the widest score of an ordinary play in the ${tokens.id} set`, () => {
      // 99.9M is the widest score a play of the usual size has (a hundred million is 100M).
      const fixed = leaderboardRow(tokens, { 'score.total': 99_900_000, 'combo.max': 1548 })(
        'score',
      );
      expect(fixed.text.toLowerCase()).toBe('99.9m');
      // The fixed-width font's digits are about as wide as a real font's: nothing below 0.8.
      expect(fixed.shrink).toBeGreaterThanOrEqual(0.8);
      const wide = leaderboardRow(
        tokens,
        { 'score.total': 99_900_000, 'combo.max': 1548 },
        PESSIMISTIC_MEASURER,
      )('score');
      expect(wide.shrink).toBeGreaterThanOrEqual(0.55);
    });

    it(`ends the score before the combo of five digits in the ${tokens.id} set`, () => {
      const at = leaderboardRow(tokens, {});
      const score = at('score');
      expect(score.text.toLowerCase()).toBe('2.15b');
      // The score starts at the left and the combo ends at the right, so the combo's left edge is
      // wherever its text starts; the lines and paper sets lay them out in a row, so they have
      // their own room.
      if (tokens.leaderboard.shape.kind !== 'lines' && tokens.leaderboard.shape.kind !== 'paper') {
        expect(edges(score)[1]).toBeLessThan(edges(at('combo'))[0]);
      }
    });
  }
});

describe('the names of a leaderboard row', () => {
  for (const { tokens } of CHECKED_SETS) {
    it(`write a name of fifteen letters whole and clear of the pp in the ${tokens.id} set`, () => {
      for (const name of ['WWWWWWWWWWWWWWW', 'Mixed Case Name']) {
        const at = leaderboardRow(tokens, { name });
        const frame = at('name');
        expect(frame.text.toLowerCase(), name).toBe(name.toLowerCase());
        expect(frame.shrink, name).toBeGreaterThanOrEqual(0.4);
        expect(edges(frame)[1], name).toBeLessThan(edges(at('pp'))[0]);
      }
    });

    it(`give a name of fifteen full-width letters all the room but 8 px before the pp in the ${tokens.id} set`, () => {
      // Full-width letters: the wide ones of the Visor's small names fit as they are.
      const at = leaderboardRow(tokens, { name: '夜'.repeat(15) }, PESSIMISTIC_MEASURER);
      expect(at('name').shrink).toBeLessThan(1);
      expect(at('name').shrink).toBeGreaterThan(0.3);
      expect(edges(at('pp'))[0] - edges(at('name'))[1]).toBeCloseTo(8, 6);
    });

    it(`keep a name that fits at its full size in the ${tokens.id} set`, () => {
      expect(leaderboardRow(tokens, { name: 'Alder' })('name').shrink).toBe(1);
    });
  }
});

describe('the grade on the corner of a row’s picture', () => {
  for (const { tokens } of CHECKED_SETS.filter(({ tokens }) =>
    ['plain', 'blocks'].includes(tokens.leaderboard.shape.kind),
  )) {
    const { avatar, grade: place } = tokens.leaderboard.shape as {
      avatar: { x: number; side: number };
      grade: { without: { maxWidth: number } };
    };
    // The frames are in the row content's own pixels, which start at the box's edge here, so
    // that they compare with the tokens (the picture's place is the content's).
    it(`has its row content at the origin, at full scale, in the ${tokens.id} set`, () => {
      expect(tokens.leaderboard.row.left).toBe(0);
      expect(leaderboardRow(tokens, {})('grade').x).toBeCloseTo(
        (tokens.leaderboard.shape as { grade: { withAvatar: { x: number } } }).grade.withAvatar.x,
        9,
      );
    });
    // SS is the widest grade of a play and SSH the widest a row can show; wide letters are the worst case.
    for (const grade of ['S', 'SS', 'SSH']) {
      for (const [label, measurer] of [
        ['fixed-width', undefined],
        ['pessimistic', PESSIMISTIC_MEASURER],
      ] as const) {
        it(`keeps ${grade} on the picture and clear of the name in the ${tokens.id} set, ${label}`, () => {
          const at = leaderboardRow(tokens, { grade, name: 'Alder' }, measurer);
          const frame = at('grade');
          expect(frame.text).toBe(grade);
          // It ends at the picture's right edge (the row's content starts at 0 here).
          expect(frame.x).toBeLessThanOrEqual(avatar.x + avatar.side);
          expect(frame.x - frame.textWidth).toBeGreaterThanOrEqual(avatar.x);
          expect(frame.x).toBeLessThan(at('name').x);
        });

        it(`keeps ${grade} under the rank without pictures in the ${tokens.id} set, ${label}`, () => {
          const at = leaderboardRow(tokens, { grade }, measurer, { avatars: false });
          const frame = at('grade-bare');
          expect(frame.textWidth).toBeLessThanOrEqual(place.without.maxWidth + 1e-6);
          expect(frame.x + frame.textWidth / 2).toBeLessThan(at('name').x);
          // It clears the rank by 2 px (the widest rank is as wide as its room), or stands on a
          // line of its own below it.
          const rankFrame = at('rank');
          const rankRight =
            rankFrame.x +
            (tokens.leaderboard.shape as { rank: { maxWidth: number } }).rank.maxWidth / 2;
          const clear = frame.x - frame.textWidth / 2 - rankRight;
          expect(clear >= 2 || frame.y - rankFrame.y >= 12, `clear by ${clear}`).toBe(true);
        });
      }
    }
  }
});

/** Whether the mods of a row are one text of the row's own (the sets with no plate for them), not text on a plate. */
function modsInRow(tokens: SetTokens): boolean {
  return tokens.leaderboard.shape.kind === 'lines' || tokens.leaderboard.shape.kind === 'bracket';
}

describe('the mods of a leaderboard row', () => {
  // The most a row can plausibly carry: six mods (twelve characters), more than a play has.
  const LONG = 'HDHRDTFLSOPF';
  /** The width the mods have in their plate or between the columns, by the set's row shape. */
  function room(tokens: SetTokens): number {
    const shape = tokens.leaderboard.shape;
    if (shape.kind === 'lines') return shape.fromRight.pp - shape.fromRight.mods - 4;
    if (shape.kind === 'bracket') return shape.modsText.room;
    if (shape.kind === 'slabs') return shape.mods.width - 2 * shape.mods.lean;
    return shape.mods.width - 2 * ('padding' in shape.mods ? shape.mods.padding : 3);
  }
  for (const { tokens } of CHECKED_SETS) {
    for (const [label, measurer] of [
      ['fixed-width', undefined],
      ['pessimistic', PESSIMISTIC_MEASURER],
    ] as const) {
      it(`shrinks a long combination evenly to a floor, then ends it with an ellipsis, in the ${tokens.id} set, ${label}`, () => {
        const mods = leaderboardRow(tokens, { mods: LONG }, measurer);
        const frame = modsInRow(tokens) ? mods('mods') : mods('mods-text');
        // Not squeezed below the floor: what does not fit there is cut and marked.
        expect(frame.text).not.toBe(LONG);
        expect(frame.text.endsWith('…')).toBe(true);
        expect(LONG.startsWith(frame.text.slice(0, -1))).toBe(true);
        expect(frame.textWidth).toBeLessThanOrEqual(room(tokens) + 1e-6);
        expect(frame.shrink).toBeGreaterThanOrEqual(MODS_TEXT_FLOOR);
        expect(frame.shrink).toBeLessThan(1);
      });
    }

    for (const [label, measurer] of [
      ['fixed-width', undefined],
      ['pessimistic', PESSIMISTIC_MEASURER],
    ] as const) {
      it(`writes up to three mods whole, squeezed in width only, in the ${tokens.id} set, ${label}`, () => {
        for (const combination of ['HD', 'HDDT', 'HDDTHR']) {
          const frame = (
            modsInRow(tokens)
              ? leaderboardRow(tokens, { mods: combination }, measurer)('mods')
              : leaderboardRow(tokens, { mods: combination }, measurer)('mods-text')
          ) as TextFrame;
          expect(frame.text).toBe(combination);
          expect(frame.shrink, combination).toBeGreaterThanOrEqual(MODS_TEXT_FLOOR);
          // Squeezed in width only: the letters keep their height.
          expect(frame.shrinkBoth, combination).not.toBe(true);
        }
      });
    }

    it(`leaves a short combination at full size in the ${tokens.id} set`, () => {
      const at = leaderboardRow(tokens, { mods: 'HD' });
      const frame = modsInRow(tokens) ? at('mods') : at('mods-text');
      expect(frame.text).toBe('HD');
      expect(frame.shrink).toBe(1);
    });
  }
});
