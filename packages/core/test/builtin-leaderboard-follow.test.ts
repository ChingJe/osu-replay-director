/**
 * The leaderboards of the Classic, Avatar + grade, Compact and Showcase cards styles follow the
 * play: the options that say how, the first rows of before when the list is asked to stay at the
 * top, and the window when it follows (where the rows stand, how the top of the list fades, the
 * break below the last score the website gave, what stands under or around the window, a rank of
 * three digits).
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type {
  FrameNode,
  GroupFrame,
  RectFrame,
  TextFrame,
} from '../src/style-packs/run/frame-types.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import { validateStylePack } from '../src/style-packs/validate.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { START, TIME, find, following, state, windowNames, windowRows } from './set-pack-draw.ts';
import { frameIn } from './set-pack-states.ts';
import type { PackState } from './set-pack-states.ts';

/** What each style's window is made of: its rows, the step from one row to the next, the rank. */
interface Style {
  readonly name: string;
  readonly rows: number;
  /** How far a row (not the play's) is from the next in the window, in pixels at the style's default rows. */
  readonly step: number;
  /** How wide the rank may be (a style without a squeeze for it has none). */
  readonly rankMaxWidth: number | null;
  /** How wide a rank of three digits is squeezed to (it leaves a gap before the name). */
  readonly rankTightWidth: number | null;
  /** The id of the texts that hold the rank, and what they say for a place. */
  readonly rankText: (place: number) => string;
}

const STYLES: readonly Style[] = [
  {
    name: 'classic',
    rows: 5,
    step: 44,
    rankMaxWidth: 40,
    rankTightWidth: 36,
    rankText: (place) => `#${place}`,
  },
  { name: 'compact', rows: 7, step: 30, rankMaxWidth: 22, rankTightWidth: 18, rankText: String },
  {
    name: 'avatar',
    rows: 7,
    step: 56,
    rankMaxWidth: 22,
    rankTightWidth: 22,
    rankText: (place) => `${place}`,
  },
  { name: 'card', rows: 6, step: 66, rankMaxWidth: null, rankTightWidth: null, rankText: String },
];

const manifestOf = (name: string) =>
  BUILTIN_PACKS.find((entry) => entry.manifest.id === `builtin:leaderboard.${name}`)!.manifest;

const draw = (name: string, at: PackState, time?: number): FrameNode[] =>
  frameIn(manifestOf(name), at, CLASSIC_THEME, time);

describe.each(STYLES)('the leaderboard $name', (style) => {
  const { name, rows, step } = style;
  const drawn = (at: PackState, time?: number) => draw(name, at, time);
  /** The state of a play at `count` scores with the place `place`, on the style's default rows. */
  const on = (count: number, place: number, more: Partial<PackState> = {}, known = true) =>
    following(count, place, { ...more, params: { rows, ...more.params } }, known);

  it('has the three options, the list following the play by default', () => {
    const manifest = manifestOf(name);
    const params = manifest.params!.filter((param) =>
      ['listMode', 'anchor', 'scrollTime'].includes(param.key),
    );
    expect(params).toMatchObject([
      { key: 'listMode', label: 'List', default: 'follow' },
      { key: 'anchor', label: 'Player position', default: 'bottom' },
      { key: 'scrollTime', label: 'Scroll time', default: 300, min: 0, max: 1000, step: 50 },
    ]);
    // The pack is of a format that has `follow`, and it is a sound pack.
    expect(manifest.formatVersion).toBeGreaterThanOrEqual(2);
    expect(
      validateStylePack(JSON.parse(JSON.stringify(manifest)), ['style.json'], {
        allowBuiltin: true,
      }),
    ).toMatchObject({ ok: true });
  });

  it('draws the first rows as it did, and no window, when the list is asked to stay at the top', () => {
    const nodes = drawn(state('normal', { params: { listMode: 'top' } }));
    expect(find(nodes, name === 'card' ? 'cards' : 'rows')).toBeDefined();
    expect(find(nodes, 'window')).toBeUndefined();
  });

  it('draws the window, and not the first rows, when it follows the play', () => {
    const nodes = drawn(on(40, 25));
    expect(find(nodes, 'window')).toBeDefined();
    expect(find(nodes, name === 'card' ? 'cards' : 'rows')).toBeUndefined();
    expect(find(nodes, 'name-follow')).toBeDefined();
  });

  it('stands the play’s row on the last row, the rows above it scrolled off, and draws it last', () => {
    const nodes = drawn(on(40, 25));
    const window = find<GroupFrame>(nodes, 'window')!;
    expect(window.clip).toBe(true);
    const cards = windowRows(nodes);
    expect(cards).toHaveLength(rows);
    expect(windowNames(cards)).toEqual([
      ...Array.from({ length: rows - 1 }, (_, index) => `rival ${25 - (rows - 2) + index}`),
      'player',
    ]);
    // The rows above the play’s stand one step apart from the window’s top.
    expect(cards.slice(0, -1).map((row) => row.y)).toEqual(
      cards.slice(0, -1).map((_, index) => index * step),
    );
    expect(cards.at(-1)!.y).toBeCloseTo((rows - 1) * step, 5);
  });

  it('dims the row at the top while the list is scrolled, and the play’s row never', () => {
    const cards = windowRows(drawn(on(40, 25)));
    // 100 - 55 % at the top row; the rows below it and the play’s row as they are.
    expect(cards[0]!.opacity).toBeCloseTo(0.45, 5);
    expect(cards.slice(1).map((row) => row.opacity)).toEqual(cards.slice(1).map(() => 1));
    // At the top of the list nothing is above the window, so nothing is dimmed.
    expect(windowRows(drawn(on(40, 3))).every((row) => row.opacity === 1)).toBe(true);
  });

  it('moves the rows part of the way while the play passes a score, and fades the one leaving', () => {
    // The play climbs from 26 scores above it to 25 and is half way there.
    const swap = on(40, 25, {
      time: TIME,
      places: [
        [START, 26],
        [TIME - 150, 25],
      ],
    });
    const cards = windowRows(drawn(swap));
    // The list is scrolled by a part of a row: its rows stand half a step off the grid.
    expect(cards[0]!.y).toBeCloseTo(-0.5 * step, 5);
    expect(cards[1]!.y).toBeCloseTo(0.5 * step, 5);
    // The row leaving at the top is half in view and half as visible as the rows below.
    expect(cards[0]!.opacity).toBeCloseTo(0.5 * (1 - 0.55), 5);
    expect(cards[1]!.opacity).toBeCloseTo(1 - 0.55 * 0.5, 5);
    expect(cards.at(-1)!.y).toBeCloseTo((rows - 1) * step, 5);
  });

  it('shows three dots between the last score and a play whose place is not known', () => {
    const nodes = drawn(on(100, 100, {}, false));
    const dots = find<GroupFrame>(nodes, 'break')!;
    const [first, second, third] = dots.children;
    expect(dots.children).toHaveLength(3);
    // One above the other, a step apart, about the middle of the break’s row.
    expect(second!.y - first!.y).toBeCloseTo(8, 5);
    expect(third!.y - second!.y).toBeCloseTo(8, 5);
    expect(first!.x).toBe(second!.x);
    expect(dots.opacity).toBeCloseTo(0.75, 5);
    // The break is the row above the play’s; the play has no rank.
    const live = windowRows(nodes).at(-1)!;
    expect(find<TextFrame>(live.children, 'name-follow')!.text).toBe('Player');
    expect(dots.y).toBeCloseTo(live.y - step, 5);
    // No break while the place is known.
    expect(find(drawn(on(100, 50)), 'break')).toBeUndefined();
  });

  it('does not work out a window for the rows of the top', () => {
    let asked = 0;
    const places = (): null => {
      asked++;
      return null;
    };
    drawn(state('normal', { params: { listMode: 'top' }, places }));
    expect(asked).toBe(0);
    drawn(on(40, 25, { places }));
    expect(asked).toBeGreaterThan(0);
  });

  if (style.rankMaxWidth !== null && style.rankTightWidth !== null) {
    const maxWidth = style.rankMaxWidth;
    const tightWidth = style.rankTightWidth;
    it('squeezes a rank of three digits into the room of the rank, and leaves one of two digits', () => {
      // A measurer in which the rank of two digits takes four fifths of its room and a rank of
      // three digits (or the `#` and two digits) more than it.
      const twoDigits = style.rankText(26).length;
      const glyph = (0.8 * maxWidth) / twoDigits;
      const measurer: TextMeasurer = {
        measure: (run) => {
          const width = [...run.text].length * glyph;
          return {
            width,
            ascent: run.size * 0.8,
            descent: run.size * 0.2,
            capHeight: run.size * 0.7,
            leftBearing: 0,
            rightBearing: 0,
            lines: [width],
            lineHeight: run.size,
          };
        },
      };
      const rankOf = (count: number, place: number): TextFrame => {
        const nodes = drawn(on(count, place, { measurer }));
        return find<TextFrame>(windowRows(nodes).at(-1)!.children, 'rank-follow')!;
      };
      const three = rankOf(100, 100);
      expect(three.text).toBe(style.rankText(101));
      expect(three.textWidth).toBeCloseTo(tightWidth, 5);
      const two = rankOf(40, 25);
      expect(two.text).toBe(style.rankText(26));
      expect(two.textWidth).toBeCloseTo(0.8 * maxWidth, 5);
    });
  }
});

describe('the leaderboard classic’s window', () => {
  it('is as high as its rows and the gaps between them, as the first rows are', () => {
    const height = (at: PackState) => find<GroupFrame>(draw('classic', at), 'window')!.height;
    expect(height(following(40, 25))).toBe(5 * 44 - 4);
    // The list is shorter than the rows: the scores and the play’s row.
    expect(height(following(2, 2))).toBe(3 * 44 - 4);
    const top = find<GroupFrame>(
      draw('classic', state('normal', { params: { listMode: 'top' } })),
      'rows',
    )!;
    expect(top.children.at(-1)!.y + 40).toBe(5 * 44 - 4);
  });

  it('puts the dots in the column of the ranks', () => {
    const dots = find<GroupFrame>(draw('classic', following(100, 100, {}, false)), 'break')!;
    expect(dots.children[0]!.x + 1.8).toBeCloseTo(27, 5);
  });
});

describe('the leaderboard compact’s window', () => {
  const nodes = (at: PackState) => draw('compact', at);

  it('stands on the plate, which fits the rows of the list however many there are', () => {
    const plate = (at: PackState) => find<RectFrame>(nodes(at), 'plate-fill')!;
    expect(plate(following(40, 25)).height).toBe(7 * 30 + 8 - 1);
    expect(plate(following(2, 2)).height).toBe(3 * 30 + 8 - 1);
    // More rows than the box holds at full height: the rows are lower than 30 (222 / 10) and the
    // window is as high as the rows of the plate.
    const crowded = following(40, 25, { params: { rows: 10 } });
    expect(find<GroupFrame>(nodes(crowded), 'window')!.height).toBeCloseTo(222, 5);
    expect(plate(crowded).height).toBeCloseTo(222 + 8 - 1, 5);
    expect(find<GroupFrame>(nodes(following(40, 25)), 'window')).toMatchObject({ x: 0, y: 4 });
  });
});

describe('the leaderboard avatar’s window', () => {
  const nodes = (at: PackState) => draw('avatar', at);

  it('stands on the plate with the footer under it, whatever height it has', () => {
    const footer = (at: PackState) => find<TextFrame>(nodes(at), 'footer')!;
    const plate = (at: PackState) => find<RectFrame>(nodes(at), 'plate-fill')!;
    expect(footer(following(40, 25)).y).toBe(4 + 7 * 56 + 15);
    expect(plate(following(40, 25)).height).toBe(7 * 56 + 30 + 8 - 1);
    // A list of three: the scores and the play’s row.
    expect(footer(following(2, 2)).y).toBe(4 + 3 * 56 + 15);
    expect(plate(following(2, 2)).height).toBe(3 * 56 + 30 + 8 - 1);
    // The break takes a row.
    expect(footer(following(5, 5, {}, false)).y).toBe(4 + 7 * 56 + 15);
    expect(plate(following(5, 5, {}, false)).height).toBe(7 * 56 + 30 + 8 - 1);
    // The first rows of before are as they were.
    const top = state('normal', { params: { listMode: 'top', rows: 6 } });
    expect(footer(top).y).toBe(4 + 6 * 56 + 15);
  });

  it('puts the window inside the plate’s margin, the rows as wide as the first rows', () => {
    const window = find<GroupFrame>(nodes(following(40, 25)), 'window')!;
    expect(window).toMatchObject({ x: 4, y: 4, width: 332 });
    const [first] = windowRows(nodes(following(40, 25)));
    expect(first!.width).toBe(332);
    expect(find<TextFrame>(first!.children, 'stats-follow')!.text).toMatch(/x/);
  });

  it('puts the dots in the column of the pictures, or at the names without them', () => {
    const dot = (params: Record<string, boolean>) =>
      find<GroupFrame>(nodes(following(100, 100, { params }, false)), 'break')!.children[0]!;
    // The picture is the row’s height less 12: 44 px at the full height of 56.
    expect(dot({}).x + 1.8).toBeCloseTo(8 + 20 + 10 + 22, 5);
    expect(dot({ avatar: false }).x + 1.8).toBeCloseTo(8 + 20 + 10, 5);
  });
});

describe('the leaderboard card’s window', () => {
  const nodes = (at: PackState) => draw('card', at);
  const cards = (at: PackState) => windowRows(nodes(at));

  it('is as high as its cards, the gaps between and what the play’s card is taller', () => {
    expect(find<GroupFrame>(nodes(following(40, 25)), 'window')!.height).toBe(6 * 66 - 8 + 14);
    expect(find<GroupFrame>(nodes(following(2, 2)), 'window')!.height).toBe(3 * 66 - 8 + 14);
  });

  it('makes the play’s card taller, in the fill colour, and steps the others in from it', () => {
    const rows = cards(following(40, 25, { params: { rows: 6 } }));
    expect(rows.map((card) => card.height)).toEqual([58, 58, 58, 58, 58, 72]);
    // A card steps in by the stagger for every place between it and the play’s card.
    expect(rows.map((card) => card.x)).toEqual([90, 72, 54, 36, 18, 0]);
    expect(rows.map((card) => card.width)).toEqual([330, 348, 366, 384, 402, 420]);
    // Below the play’s card, in the middle of the play passing a score, the cards are lower
    // by what the play’s is taller.
    const swap = following(40, 25, {
      time: TIME,
      places: [
        [START, 26],
        [TIME - 150, 25],
      ],
      params: { rows: 6 },
    });
    const moving = cards(swap);
    const live = moving.at(-1)!;
    const below = moving.filter((card) => card.y > live.y && card !== live);
    for (const card of below) expect(card.x).toBeGreaterThan(0);
  });

  it('puts the dots in the middle of the card the break takes the place of', () => {
    const dots = find<GroupFrame>(nodes(following(100, 100, {}, false)), 'break')!;
    // The break is a card above the play’s: it steps in by one stagger.
    expect(dots.children[0]!.x + 1.8).toBeCloseTo((420 + 18) / 2, 5);
    const live = cards(following(100, 100, {}, false)).at(-1)!;
    expect(dots.y).toBeCloseTo(live.y - 66, 5);
  });
});
