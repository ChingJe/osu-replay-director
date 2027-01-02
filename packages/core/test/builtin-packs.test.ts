/**
 * The application's own styles that are style packs: each is a sound pack, the registry lists its
 * options and the needs derived from the values it reads, and the frame each draws follows the
 * play's values, the client and the theme. The combo box deliberately needs only the hits: the
 * beatmap's max combo needs no performance calculation.
 */
import { describe, expect, it } from 'vitest';
import { formatStars } from '../src/star-colors.ts';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import { CARD_MANIFESTS } from '../src/style-packs/builtin/cards/index.ts';
import { LISTED_SET_MANIFESTS } from '../src/style-packs/builtin/sets/index.ts';
import { THUMBNAIL_MANIFESTS } from '../src/style-packs/builtin/thumbnails/index.ts';
import type {
  FrameNode,
  GroupFrame,
  RectFrame,
  TextFrame,
} from '../src/style-packs/run/frame-types.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Value } from '../src/style-packs/run/values.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import {
  BOARD_DATA_OPTIONS,
  BOARD_SCORES_FROM_OPTION,
} from '../src/style-packs/board-data-options.ts';
import { LEADERBOARD_FILTER_OPTIONS } from '../src/style-packs/leaderboard-filter-options.ts';
import { formatStylePackError, validateStylePack } from '../src/style-packs/validate.ts';
import { schemaProblem } from '../src/styles/option-schema.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { CLASSIC, DIRECTOR, byId } from './builtin-pack-fixtures.ts';
import { filesOfPack } from './style-pack-fixtures.ts';
import { frameOf } from './style-pack-run-fixtures.ts';

const pack = (id: string) => BUILTIN_PACKS.find((entry) => entry.manifest.id === id)!;

const WINDOWS = { 'hitWindow.great': 40, 'hitWindow.ok': 80, 'hitWindow.meh': 120 };

describe('the built-in style packs', () => {
  it('are sound packs of the builtin namespace', () => {
    // In the order the registry lists them: by type, a type's packs as its picker shows them.
    expect(BUILTIN_PACKS.map((entry) => entry.manifest.id)).toEqual([
      'builtin:score.classic',
      'builtin:score.small',
      'builtin:accuracy.classic',
      'builtin:accuracy.small',
      'builtin:combo.classic',
      'builtin:combo.small',
      'builtin:combo.box',
      'builtin:progress.classic',
      'builtin:health.classic',
      'builtin:keys.classic',
      'builtin:keys.trail',
      'builtin:hitError.game',
      'builtin:hitError.classic',
      'builtin:hitError.ur',
      'builtin:judgements.classic',
      'builtin:pp.classic',
      'builtin:pp.plain',
      'builtin:pp.fc',
      'builtin:pp.box',
      'builtin:stars.classic',
      'builtin:bpm.classic',
      'builtin:strainGraph.classic',
      'builtin:strainGraph.area',
      'builtin:leaderboard.classic',
      'builtin:leaderboard.compact',
      'builtin:leaderboard.avatar',
      'builtin:leaderboard.card',
      'builtin:playerInfo.classic',
      'builtin:mapInfo.broadcast',
      'builtin:text.plain',
      'builtin:image.plain',
      'builtin:health.avatar',
      // Then the sets, each with its elements in the order of the generators and then its
      // optional styles.
      ...LISTED_SET_MANIFESTS.map((manifest) => manifest.id),
      // And the cards of the scenes.
      ...CARD_MANIFESTS.map((manifest) => manifest.id),
      // And the thumbnails'.
      ...THUMBNAIL_MANIFESTS.map((manifest) => manifest.id),
      // And the characters.
      'builtin:character.ink',
      'builtin:character.horns',
    ]);
    for (const { manifest } of BUILTIN_PACKS) {
      const result = validateStylePack(manifest, filesOfPack(manifest), { allowBuiltin: true });
      const lines = result.ok ? [] : result.errors.map(formatStylePackError);
      expect(lines, manifest.id).toEqual([]);
      // A user's pack may not take the namespace.
      expect(validateStylePack(manifest, filesOfPack(manifest)).ok, manifest.id).toBe(false);
    }
  });

  it('have options that are sound', () => {
    for (const style of BUILTIN_STYLES.styles) {
      expect(schemaProblem(style.options), style.id).toBeNull();
    }
  });

  it('are the styles of the registry, with the options and needs the styles have always had', () => {
    const ur = { key: 'ur', kind: 'boolean', label: 'Unstable rate', default: true };
    const counts = { key: 'counts', kind: 'boolean', label: 'Show counts', default: true };
    const size = (fallback: number, max = 64) => ({
      key: 'size',
      kind: 'number',
      label: 'Text size',
      default: fallback,
      min: 12,
      max,
      step: 1,
      unit: 'px',
    });
    const rowsOption = (fallback: number, max: number, label: string) => ({
      key: 'rows',
      kind: 'number',
      label,
      default: fallback,
      min: 3,
      max,
      step: 1,
    });
    const sortBy = {
      key: 'order',
      kind: 'enum',
      label: 'Sort by',
      default: 'pp',
      choices: [
        { value: 'pp', label: 'pp' },
        { value: 'score', label: 'Score' },
      ],
    };
    // What a leaderboard that follows the play has after how it is sorted.
    const boardSize = {
      key: 'boardSize',
      kind: 'enum',
      label: 'Leaderboard size',
      default: '100',
      choices: [
        { value: '50', label: '50' },
        { value: '100', label: '100' },
      ],
    };
    // The styles that did not always write the mods (they write them unless it is off).
    const showMods = {
      key: 'showMods',
      kind: 'boolean',
      label: 'Show mods',
      default: true,
      help: 'Writes the mods (or draws the icons of the skin chosen under Mod icons). A row with no mods leaves no gap.',
    };
    const following = [
      {
        key: 'listMode',
        kind: 'enum',
        label: 'List',
        default: 'follow',
        choices: [
          { value: 'follow', label: 'Follow player' },
          { value: 'top', label: 'Fixed top' },
        ],
      },
      {
        key: 'anchor',
        kind: 'enum',
        label: 'Player position',
        default: 'bottom',
        choices: [
          { value: 'bottom', label: 'Bottom' },
          { value: 'second', label: '2nd from bottom' },
          { value: 'middle', label: 'Middle' },
        ],
        enabledIf: "var(--listMode) == 'follow'",
      },
      {
        key: 'scrollTime',
        kind: 'number',
        label: 'Scroll time',
        default: 300,
        min: 0,
        max: 1000,
        step: 50,
        unit: 'ms',
        enabledIf: "var(--listMode) == 'follow'",
      },
    ];
    const expected = {
      'builtin:score.classic': { name: 'Classic', needs: [], options: [] },
      'builtin:score.small': { name: 'Small text', needs: [], options: [size(30)] },
      'builtin:accuracy.classic': { name: 'Classic', needs: [], options: [] },
      'builtin:accuracy.small': { name: 'Small text', needs: [], options: [size(24)] },
      // The beatmap's max combo needs no calculation, so the box needs only the hits.
      'builtin:combo.box': {
        name: 'Info box',
        needs: ['hits'],
        options: [{ key: 'max', kind: 'boolean', label: 'Show max combo', default: true }],
      },
      'builtin:judgements.classic': { name: 'Classic', needs: ['hits'], options: [] },
      'builtin:pp.classic': {
        name: 'Classic',
        needs: ['performance'],
        options: [{ key: 'showFc', kind: 'boolean', label: 'Show FC pp', default: true }],
      },
      'builtin:pp.plain': {
        name: 'Number',
        needs: ['performance'],
        options: [
          size(34, 96),
          {
            key: 'decimals',
            kind: 'number',
            label: 'Decimals',
            default: 0,
            min: 0,
            max: 2,
            step: 1,
          },
          { key: 'plate', kind: 'boolean', label: 'Plate', default: true },
        ],
      },
      'builtin:pp.fc': {
        name: 'Number + FC',
        needs: ['performance'],
        options: [
          size(34, 96),
          { key: 'fcLabel', kind: 'text', label: 'FC label', default: 'if FC', maxLength: 24 },
        ],
      },
      'builtin:pp.box': {
        name: 'Info box',
        needs: ['performance'],
        options: [
          { key: 'label', kind: 'text', label: 'Label', default: 'PP', maxLength: 24 },
          { key: 'fc', kind: 'boolean', label: 'Show FC pp', default: true },
        ],
      },
      'builtin:stars.classic': { name: 'Classic', needs: ['performance'], options: [] },
      'builtin:bpm.classic': { name: 'Classic', needs: [], options: [] },
      'builtin:progress.classic': { name: 'Classic', needs: [], options: [] },
      'builtin:keys.classic': {
        name: 'Classic',
        needs: ['keys'],
        options: [counts],
      },
      'builtin:keys.trail': {
        name: 'Trail',
        needs: ['keys'],
        options: [
          {
            key: 'speed',
            kind: 'number',
            label: 'Scroll speed',
            default: 600,
            min: 100,
            max: 1500,
            step: 10,
            unit: 'px/s',
          },
          { key: 'k1', kind: 'colour', label: 'First key colour', default: 'accent' },
          { key: 'k2', kind: 'colour', label: 'Second key colour', default: 'muted' },
          {
            key: 'fade',
            kind: 'number',
            label: 'Fade out',
            default: 60,
            min: 0,
            max: 100,
            step: 1,
            unit: '%',
          },
          counts,
        ],
      },
      'builtin:playerInfo.classic': {
        name: 'Classic',
        needs: ['online'],
        options: [
          {
            key: 'countryAs',
            kind: 'enum',
            label: 'Shown as',
            under: 'country',
            default: 'flag',
            choices: [
              { value: 'flag', label: 'Flag' },
              { value: 'code', label: 'Code' },
            ],
          },
        ],
      },
      // The old drawing also listed `hits`; nothing loads for it, and what the bar reads (the
      // score, the accuracy, the grade) is the engine's own, so the pack's reads give none.
      'builtin:mapInfo.broadcast': {
        name: 'Broadcast bar',
        needs: ['performance', 'online'],
        options: [
          { key: 'corners', kind: 'boolean', label: 'Frame corners', default: true },
          { key: 'player', kind: 'boolean', label: 'Player name', default: true },
          showMods,
        ],
      },
      'builtin:strainGraph.classic': { name: 'Classic', needs: ['performance'], options: [] },
      'builtin:strainGraph.area': {
        name: 'Area',
        needs: ['performance'],
        options: [
          { key: 'aim', kind: 'colour', label: 'Aim colour', default: 'accent' },
          { key: 'speed', kind: 'colour', label: 'Speed colour', default: 'muted' },
          { key: 'progress', kind: 'boolean', label: 'Played portion', default: true },
        ],
      },
      'builtin:leaderboard.classic': {
        name: 'Classic',
        needs: ['performance', 'online'],
        options: [rowsOption(5, 10, 'Rows'), sortBy, boardSize, ...following, showMods],
      },
      'builtin:leaderboard.compact': {
        name: 'Compact rows',
        needs: ['performance', 'online'],
        options: [
          rowsOption(7, 10, 'Rows'),
          sortBy,
          boardSize,
          ...following,
          { key: 'highlight', kind: 'colour', label: 'Highlight', default: 'accent' },
          showMods,
        ],
      },
      'builtin:leaderboard.avatar': {
        name: 'Avatar + grade',
        needs: ['performance', 'online'],
        options: [
          rowsOption(7, 10, 'Rows'),
          sortBy,
          boardSize,
          ...following,
          { key: 'avatar', kind: 'boolean', label: 'Avatars', default: true },
          { key: 'stats', kind: 'boolean', label: 'Score and combo line', default: true },
          { key: 'footer', kind: 'boolean', label: 'Sort order footer', default: true },
        ],
      },
      'builtin:leaderboard.card': {
        name: 'Showcase cards',
        needs: ['performance', 'online'],
        options: [
          rowsOption(6, 8, 'Cards'),
          sortBy,
          boardSize,
          ...following,
          {
            key: 'stagger',
            kind: 'number',
            label: 'Stagger',
            default: 18,
            min: 0,
            max: 40,
            step: 1,
            unit: 'px',
          },
          { key: 'fill', kind: 'colour', label: 'Live card colour', default: '#232328' },
          showMods,
        ],
      },
      'builtin:health.classic': { name: 'Classic', needs: [], options: [] },
      'builtin:combo.classic': { name: 'Classic', needs: ['hits'], options: [] },
      'builtin:combo.small': {
        name: 'Small text',
        needs: ['hits'],
        options: [
          {
            key: 'size',
            kind: 'number',
            label: 'Text size',
            default: 30,
            min: 12,
            max: 64,
            step: 1,
            unit: 'px',
          },
        ],
      },
      'builtin:hitError.game': { name: 'Game', needs: ['hits'], options: [ur] },
      'builtin:hitError.classic': { name: 'Bar', needs: ['hits'], options: [ur] },
      'builtin:hitError.ur': {
        name: 'UR box',
        needs: ['hits'],
        options: [{ key: 'counts', kind: 'boolean', label: 'Miss and 100 counts', default: true }],
      },
    } as const;
    for (const [id, style] of Object.entries(expected)) {
      const found = BUILTIN_STYLES.get(id)!;
      expect(found, id).toBeDefined();
      // Every leaderboard also has the mods filter (see leaderboard-filter-options.test.ts), and a
      // style that reads the place on a leaderboard has the board data (see board-query.test.ts).
      const filter = id.startsWith('builtin:leaderboard.')
        ? [...LEADERBOARD_FILTER_OPTIONS, BOARD_SCORES_FROM_OPTION]
        : found.needs.includes('board')
          ? BOARD_DATA_OPTIONS
          : [];
      // `board` (the style reads the place on a leaderboard) is what the data options follow.
      const needs = found.needs.filter((need) => need !== 'board');
      expect({ name: found.name, needs, options: found.options }, id).toEqual({
        ...style,
        options: [...style.options, ...filter],
      });
      expect(found.pack, id).toBeUndefined();
    }
  });
});

describe('the health bar', () => {
  const frame = (hp: number) =>
    frameOf(pack('builtin:health.classic').manifest, {
      values: { hp, 'progress.total': 1000 },
      theme: CLASSIC,
    });

  it('fills a share of its track, by the half pixel, in the accent', () => {
    const [track, fill] = frame(0.5) as RectFrame[];
    expect(track).toMatchObject({ width: 460, height: 14, radius: [7, 7, 7, 7] });
    expect(fill).toMatchObject({ width: 230, height: 14 });
    expect(fill!.fill).toMatchObject(colourOfHex(CLASSIC_THEME.accent)!);
    expect((frame(0.33) as RectFrame[])[1]!.width).toBe(152);
    expect((frame(0.3335) as RectFrame[])[1]!.width).toBe(153.5);
    expect((frame(1.2) as RectFrame[])[1]!.width).toBe(460);
    expect((frame(-1) as RectFrame[])[1]!.width).toBe(0);
  });
});

describe('the health bar before the play\u2019s values are known', () => {
  it('shows nothing', () => {
    const manifest = pack('builtin:health.classic').manifest;
    expect(
      frameOf(manifest, { values: { hp: 1, 'progress.total': null }, theme: CLASSIC }),
    ).toEqual([]);
  });
});

describe('the classic combo', () => {
  /** The label, then the number and its `x` (which stand in a group of their own). */
  const frame = (combo: number) => {
    const [label, number] = frameOf(pack('builtin:combo.classic').manifest, {
      values: { combo },
      theme: CLASSIC,
    }) as [TextFrame, GroupFrame];
    return [label, ...(number.children as TextFrame[])];
  };

  it('shows the label, the number and the x on one baseline', () => {
    const [label, value, suffix] = frame(12);
    expect(label).toMatchObject({ text: 'COMBO', size: 13, weight: 700 });
    expect(value).toMatchObject({ text: '12', size: 64 });
    expect(suffix).toMatchObject({ text: 'x', size: 36, opacity: 0.9 });
    // The tops are 72.75 px down less the ascent of each line (0.96875 of its size).
    expect(value!.y).toBe(10.75);
    expect(suffix!.y).toBe(37.875);
  });

  it('puts the x after the digits and the comma, 0.64453125 and 0.2445 of the size, and no further than the box allows', () => {
    const suffixAt = (combo: number) => frame(combo)[2]!.x;
    for (const [combo, digits] of [
      [0, 1],
      [9, 1],
      [10, 2],
      [365, 3],
    ] as const) {
      expect(suffixAt(combo), String(combo)).toBe(digits * 0.64453125 * 64);
    }
    expect(suffixAt(1234)).toBeCloseTo((4 * 0.64453125 + 0.2445) * 64, 9);
    // Five digits and more would put the x past the box: it ends at the box's edge, 22 px wide.
    expect(suffixAt(99_999)).toBe(220 - 24);
    expect(suffixAt(123_456)).toBe(220 - 24);
  });

  it('squeezes a number wider than the room the x leaves it in width, to end before the x', () => {
    const [, value, suffix] = frame(1_234_567);
    expect(value!.shrink).toBeLessThan(1);
    expect(value!.shrinkBoth).not.toBe(true);
    expect(value!.textWidth).toBeCloseTo(suffix!.x, 9);
    // A number that fits is drawn as it is.
    expect(frame(412)[1]!.shrink).toBe(1);
  });
});

describe('the small combo', () => {
  const frame = (theme: Record<string, Value>, size = 30) =>
    frameOf(pack('builtin:combo.small').manifest, {
      values: { combo: 12 },
      params: { size },
      theme,
    });
  const line = (nodes: ReturnType<typeof frame>) => (nodes[0] as GroupFrame).children;
  const parts = (nodes: ReturnType<typeof frame>) => {
    const [value, label] = line(nodes) as [TextFrame, GroupFrame];
    return { value, place: label, label: label.children[0] as TextFrame };
  };

  it('shows the combo with its x, then the label beside it', () => {
    const { value, place, label } = parts(frame(CLASSIC));
    expect(value).toMatchObject({ text: '12x', size: 30, valign: 'middle' });
    expect(label).toMatchObject({ text: 'Combo', size: 13 });
    // The label follows the number's width (its shadow's 1 px included) and the 8 px gap.
    expect(place.x).toBe(value.textWidth + 8);
    expect(value.textWidth).toBe('12x'.length * 15 + 1);
    expect(label.x).toBe(0);
    expect(parts(frame(CLASSIC, 44)).value.size).toBe(44);
  });

  it('centres the number on the middle of the box, and the label on its baseline', () => {
    // The line hugs its texts: a text's place in the box is the line's and its own.
    const top = (nodes: ReturnType<typeof frame>) => (nodes[0] as GroupFrame).y;
    const drawn = frame(CLASSIC);
    const { value, place, label } = parts(drawn);
    // The old drawing counted the shadow's 1 px in the height of its texts, so each is half of
    // it above the middle its box says.
    expect(top(drawn) + value.y).toBe(16.5);
    expect(top(drawn) + place.y + label.y).toBeCloseTo(17 + (30 - 13) * 0.22 - 0.5, 9);
    // Without a shadow there is no such offset.
    const flatFrame = frame(DIRECTOR);
    const flat = parts(flatFrame);
    expect(top(flatFrame) + flat.value.y).toBe(17);
    expect(flat.label.x).toBe(0);
  });

  it('draws a line wider than the box smaller as a whole, about its left end, and one that fits as it is', () => {
    const line = (combo: number, size: number) =>
      frameOf(pack('builtin:combo.small').manifest, {
        values: { combo },
        params: { size },
        theme: CLASSIC,
      })[0] as GroupFrame;
    expect(line(12, 30).scaleX).toBe(1);
    const wide = line(99_999, 40);
    expect(wide.scaleX).toBeLessThan(1);
    expect(wide.scaleY).toBe(wide.scaleX);
    expect(wide.x + wide.width * wide.scaleX).toBeCloseTo(160, 9);
    expect(wide.originX).toBe(0);
  });

  it("follows the theme's label style and shadow", () => {
    const { value, label } = parts(frame(CLASSIC));
    expect(label).toMatchObject({ uppercase: false, letterSpacing: 0 });
    expect(value.shadow).toMatchObject({ y: 1, blur: 4 });
    expect(value.shadow!.colour.a).toBeCloseTo(0.7, 9);
    const director = parts(frame(DIRECTOR));
    expect(director.label).toMatchObject({ uppercase: true, text: 'COMBO' });
    expect(director.label.letterSpacing).toBeCloseTo(13 * 0.08, 9);
    // Without a shadow the text has none of its distance either: it counts in its size.
    expect(director.value.shadow).toMatchObject({ y: 0 });
    expect(director.value.shadow!.colour.a).toBe(0);
  });
});

/** The marks of a hit error meter: the oldest first, as the pack reads them. */
const MARKS = [
  { offset: 120, result: 50, fade: 0.9 },
  { offset: -60, result: 100, fade: 0.5 },
  { offset: 0, result: 300, fade: 0 },
];

describe('the bar hit error meter', () => {
  const frame = (values: Record<string, Value> = {}, ur = true) =>
    frameOf(pack('builtin:hitError.classic').manifest, {
      values: { ...WINDOWS, 'hitError.marks': [], 'hitError.unstableRate': 81.6497, ...values },
      params: { ur },
      theme: CLASSIC,
    });

  it('shows the unstable rate with two decimals, a dash before the first hit, when asked', () => {
    expect((byId(frame(), 'ur') as TextFrame).text).toBe('UR 81.65');
    // Not a perfect-looking 0.00 before there is a rate to show.
    expect((byId(frame({ 'hitError.unstableRate': null }), 'ur') as TextFrame).text).toBe('UR —');
    expect(byId(frame({}, false), 'ur')).toBeUndefined();
  });

  it('draws the bands across the bar from the windows', () => {
    const nodes = frame();
    const widths = ['band-50', 'band-100', 'band-300'].map(
      (id) => (byId(nodes, id) as RectFrame).width,
    );
    expect(widths).toEqual([400, 400 * (80 / 120), 400 * (40 / 120)]);
    expect((byId(nodes, 'centre') as RectFrame).x).toBe(198.5);
  });

  it('puts a mark at its error (the 50 window at either end), in its colour, fading', () => {
    const group = byId(frame({ 'hitError.marks': MARKS }), 'marks') as GroupFrame;
    const marks = group.children as RectFrame[];
    expect(marks.map((mark) => mark.x + 1.5)).toEqual([400, 100, 200]);
    expect(marks.map((mark) => mark.opacity)).toEqual(
      [0.1, 0.5, 1].map((alpha) => expect.closeTo(alpha * 0.95, 9)),
    );
    expect(marks.map((mark) => (mark.fill as { g: number }).g)).toEqual(
      ['meh', 'ok', 'great'].map((name) => (CLASSIC[`theme.judgement.${name}`] as { g: number }).g),
    );
  });

  it('shows at most 50 marks', () => {
    const many = Array.from({ length: 60 }, (_, index) => ({
      offset: index,
      result: 300,
      fade: 0,
    }));
    const group = byId(frame({ 'hitError.marks': many }), 'marks') as GroupFrame;
    expect(group.children).toHaveLength(50);
  });
});

describe("the game's hit error meter", () => {
  const frame = (client: string, values: Record<string, Value> = {}, ur = true) =>
    frameOf(pack('builtin:hitError.game').manifest, {
      values: {
        ...WINDOWS,
        client,
        'hitError.marks': [],
        'hitError.average': 0,
        'hitError.unstableRate': 91.234,
        ...values,
      },
      params: { ur },
      theme: CLASSIC,
    });

  it('is as wide as the 50 window at 2.25 pixels a millisecond, centred in its box', () => {
    const nodes = frame('stable');
    const backing = byId(nodes, 'backing') as RectFrame;
    expect(backing.width).toBeCloseTo(2.25 * 120, 9);
    expect(backing.x).toBeCloseTo((670 - 2.25 * 120) / 2, 9);
    const [fifty, hundred, great] = ['band-50', 'band-100', 'band-300'].map(
      (id) => byId(nodes, id) as RectFrame,
    );
    expect(fifty!.width / great!.width).toBeCloseTo(120 / 40, 9);
    expect(hundred!.width / great!.width).toBeCloseTo(80 / 40, 9);
  });

  it("takes the colours of the play's client", () => {
    const colours = (client: string) =>
      ['band-50', 'band-100', 'band-300'].map((id) => {
        const { r, g, b } = (byId(frame(client), id) as RectFrame).fill as {
          r: number;
          g: number;
          b: number;
        };
        return (r << 16) | (g << 8) | b;
      });
    expect(colours('stable')).toEqual([0xd8ac45, 0x55e112, 0x31bae6]);
    expect(colours('lazer')).toEqual([0xffcc22, 0x88b300, 0x66ccff]);
  });

  it("draws the zero line as wide as the play's client does, at the middle", () => {
    const stable = byId(frame('stable'), 'zero') as RectFrame;
    const lazer = byId(frame('lazer'), 'zero') as RectFrame;
    expect(stable.width).toBeCloseTo(1.5 * (1080 / 768), 9);
    expect(lazer.width).toBeCloseTo(1.5 * 2.25, 9);
    expect(stable.x + stable.width / 2).toBe(335);
    expect(lazer.x + lazer.width / 2).toBe(335);
  });

  it('puts a mark at its error, fading from 0.4, added to what is under it, and the arrow at the average', () => {
    const nodes = frame('lazer', {
      'hitError.marks': [
        { offset: 60, result: 100, fade: 0.5 },
        { offset: 0, result: 300, fade: 0 },
      ],
      'hitError.average': -60,
    });
    const marks = (byId(nodes, 'marks') as GroupFrame).children as RectFrame[];
    const half = (2.25 * 120) / 2;
    expect(marks.map((mark) => mark.x + (3 * 1080) / 768 / 2)).toEqual([
      expect.closeTo(335 + half / 2, 9),
      expect.closeTo(335, 9),
    ]);
    expect(marks.map((mark) => mark.opacity)).toEqual([0.2, 0.4]);
    expect(marks.map((mark) => mark.blend)).toEqual(['add', 'add']);
    expect(byId(nodes, 'arrow')!.x).toBeCloseTo(335 - half / 2, 9);
  });

  it('shows the unstable rate only when asked', () => {
    expect((byId(frame('lazer'), 'ur') as TextFrame).text).toBe('UR 91.23');
    // Before the first hit there is no rate: a dash, not a perfect-looking 0.00.
    expect((byId(frame('lazer', { 'hitError.unstableRate': null }), 'ur') as TextFrame).text).toBe(
      'UR —',
    );
    expect(byId(frame('lazer', {}, false), 'ur')).toBeUndefined();
  });
});

describe('the UR box', () => {
  const frame = (theme: Record<string, Value>, values: Record<string, Value> = {}, counts = true) =>
    frameOf(pack('builtin:hitError.ur').manifest, {
      values: {
        ...WINDOWS,
        'hitError.marks': [],
        'hitError.unstableRate': 84.2,
        'count.miss': 2,
        'count.ok': 3,
        ...values,
      },
      params: { counts },
      theme,
    });
  const textOf = (nodes: ReturnType<typeof frame>, id: string) =>
    (byId((byId(nodes, id) as GroupFrame).children, `${id}-value`) as TextFrame).text;

  it('shows the unstable rate, with — before the first hit', () => {
    expect(textOf(frame(CLASSIC), 'ur')).toBe('84.20');
    expect(textOf(frame(CLASSIC, { 'hitError.unstableRate': null }), 'ur')).toBe('—');
  });

  it('shows the misses and the 100s either side of it when asked', () => {
    const nodes = frame(CLASSIC);
    expect(textOf(nodes, 'misses')).toBe('2');
    expect(textOf(nodes, 'hundreds')).toBe('3');
    const without = frame(CLASSIC, {}, false);
    expect(byId(without, 'misses')).toBeUndefined();
    expect(byId(without, 'hundreds')).toBeUndefined();
    expect(byId(without, 'ur')).toBeDefined();
  });

  it("draws the theme's plate: a surface with a rule, the rule alone, or nothing", () => {
    const plates = (plate: string) => {
      const nodes = frame({ ...CLASSIC, 'theme.plate': plate });
      return [byId(nodes, 'plate-fill') !== undefined, byId(nodes, 'plate-rule') !== undefined];
    };
    expect(plates('solid')).toEqual([true, true]);
    expect(plates('outline')).toEqual([false, true]);
    expect(plates('none')).toEqual([false, false]);
  });

  it('puts the bar of marks along the bottom, a tick for each hit', () => {
    const nodes = frame(CLASSIC, { 'hitError.marks': MARKS });
    const marks = (byId(nodes, 'marks') as GroupFrame).children as RectFrame[];
    // 120 px either side of the middle (140), the mark 2 px wide.
    expect(marks.map((mark) => mark.x + 1)).toEqual([260, 80, 140]);
    expect(marks.map((mark) => mark.opacity)).toEqual([expect.closeTo(0.1, 9), 0.5, 1]);
  });
});

/** The text frame `id` anywhere in the frame. */
function textById(nodes: readonly FrameNode[], id: string): TextFrame | undefined {
  for (const node of nodes) {
    if (node.type === 'text' && node.id === id) return node;
    if (node.type === 'group') {
      const found = textById(node.children, id);
      if (found !== undefined) return found;
    }
  }
  return undefined;
}

/** The group frame `id` anywhere in the frame. */
function groupById(nodes: readonly FrameNode[], id: string): GroupFrame | undefined {
  for (const node of nodes) {
    if (node.type !== 'group') continue;
    if (node.id === id) return node;
    const found = groupById(node.children, id);
    if (found !== undefined) return found;
  }
  return undefined;
}

/** The pack's frame with the values of a play whose pp, score and rating are known. */
function widgetFrame(
  id: string,
  values: Record<string, Value> = {},
  params: Record<string, Value> = {},
  theme: Record<string, Value> = CLASSIC,
): FrameNode[] {
  return frameOf(pack(id).manifest, {
    values: { 'progress.total': 1000, ...values },
    params,
    theme,
  });
}

describe('the score and accuracy', () => {
  it('writes the score with eight digits, and small with thousands separators', () => {
    const digits = (score: number) =>
      textById(widgetFrame('builtin:score.classic', { score }), 'value')!.text;
    expect([0, 123456, 1_000_000, 123_456_789].map(digits)).toEqual([
      '00000000',
      '00123456',
      '01000000',
      '123456789',
    ]);
    const small = (score: number) =>
      textById(widgetFrame('builtin:score.small', { score }, { size: 30 }), 'value')!.text;
    expect(small(6_412_830)).toBe('6,412,830');
    expect(small(-5)).toBe('0');
  });

  it("writes the accuracy as the play's client does", () => {
    const text = (id: string, accuracyText: string) =>
      textById(widgetFrame(id, { 'accuracy.text': accuracyText }, { size: 24 }), 'value')!.text;
    expect(text('builtin:accuracy.classic', '98.76')).toBe('98.76%');
    expect(text('builtin:accuracy.small', '100.00')).toBe('100.00%');
  });

  it('puts the label of the small accuracy before the number, the two 8 px apart', () => {
    const line = widgetFrame(
      'builtin:accuracy.small',
      { 'accuracy.text': '98.42' },
      { size: 24 },
    )[0] as GroupFrame;
    const [label, gap, value] = line.children as [TextFrame, GroupFrame, TextFrame];
    // A row that ends at the right edge less the shadow's 1 px; a text's width counts the shadow.
    expect(line.width).toBe(179);
    expect(gap.width).toBe(8);
    // Each text is held by its right edge.
    expect(value.x).toBe(179);
    expect(label.x).toBe(179 - value.textWidth - gap.width);
    expect(value.text).toBe('98.42%');
  });
});

describe('the pp styles', () => {
  const pp = (
    id: string,
    values: Record<string, Value>,
    params: Record<string, Value> = {},
    theme: Record<string, Value> = CLASSIC,
  ) => widgetFrame(id, values, params, theme);

  it('write the pp rounded, and — until the calculation has answered', () => {
    const value = (current: number | null) =>
      textById(pp('builtin:pp.classic', { pp: current }, { showFc: true }), 'value')!.text;
    expect(value(1499.4)).toBe('1,499');
    expect(value(123.5)).toBe('124');
    expect(value(null)).toBe('\u2014');
  });

  it('show nothing until the play\u2019s values are known', () => {
    expect(
      frameOf(pack('builtin:pp.classic').manifest, {
        values: { pp: 5, 'progress.total': null },
        params: { showFc: true },
        theme: CLASSIC,
      }),
    ).toEqual([]);
  });

  it('show the live FC pp below only when it differs, not the figure at the end of the play', () => {
    // `pp.fc` is a different number throughout: it must not be what is shown or compared.
    const fc = (current: number, full: number | null, showFc = true) =>
      textById(
        pp('builtin:pp.classic', { pp: current, 'pp.fc': 999, 'pp.fcNow': full }, { showFc }),
        'fc',
      );
    expect(fc(612.4, 655)!.text).toBe('FC 655');
    expect(fc(655.2, 655.4)).toBeUndefined();
    expect(fc(612, null)).toBeUndefined();
    expect(fc(612.4, 655, false)).toBeUndefined();
  });

  it('write the number with its decimals cut, never rounded up', () => {
    const text = (value: number | null, decimals: number) => {
      const line = (
        pp('builtin:pp.plain', { pp: value }, { size: 34, decimals, plate: true })[2] as GroupFrame
      ).children[0] as TextFrame;
      return line.text;
    };
    expect(text(1234.56, 0)).toBe('1,235');
    expect(text(1234.56, 1)).toBe('1,234.5');
    expect(text(99.999, 2)).toBe('99.99');
    expect(text(null, 2)).toBe('\u2014');
    expect(text(-3.4, 0)).toBe('0');
    expect(text(-3.4, 1)).toBe('0.0');
    expect(text(1234.5, 2)).toBe('1,234.50');
  });

  it('give the plain number the theme\u2019s shadow only without its plate', () => {
    const value = (plate: boolean, theme: Record<string, Value>) => {
      const line = pp('builtin:pp.plain', { pp: 1 }, { size: 34, decimals: 0, plate }, theme).find(
        (node) => node.id === 'line',
      ) as GroupFrame;
      return line.children[0] as TextFrame;
    };
    expect(value(false, CLASSIC).shadow!.y).toBe(1);
    expect(value(true, CLASSIC).shadow!.colour.a).toBe(0);
    expect(value(false, DIRECTOR).shadow!.colour.a).toBe(0);
  });

  it('put the FC label before its number, the gap only when there is a label', () => {
    const fcLine = (fcLabel: string) =>
      groupById(
        pp('builtin:pp.fc', { pp: 10, 'pp.fc': 99, 'pp.fcNow': 20 }, { size: 34, fcLabel }),
        'fc-line',
      )!;
    const [label, gap, number] = fcLine('if FC').children as [TextFrame, GroupFrame, TextFrame];
    expect([label.text, gap.width, number.text]).toEqual(['if FC', 6, '20']);
    expect((fcLine('').children[1] as GroupFrame).width).toBe(0);
  });

  it('show the live FC pp, not the figure at the end of the play, and a dash without it', () => {
    const fcText = (values: Record<string, Value>) =>
      textById(pp('builtin:pp.fc', values, { size: 34, fcLabel: 'if FC' }), 'fc')!.text;
    expect(fcText({ pp: 10, 'pp.fc': 655, 'pp.fcNow': 700 })).toBe('700');
    expect(fcText({ pp: 10, 'pp.fc': 655, 'pp.fcNow': null })).toBe('\u2014');
    expect(fcText({ pp: null, 'pp.fc': 655, 'pp.fcNow': 700 })).toBe('\u2014');
  });

  it('write the box with its label, and the FC pp after the number when asked', () => {
    const numbers = (values: Record<string, Value>, show: boolean) => {
      const nodes = pp('builtin:pp.box', values, { label: 'Perf', fc: show });
      return [
        textById(nodes, 'label')!.text,
        textById(nodes, 'value')!.text,
        textById(nodes, 'rest')!.text,
      ];
    };
    // `pp.fc` is a different number throughout: the box shows the live `pp.fcNow`.
    const at = (current: number | null, now: number | null) => ({
      pp: current,
      'pp.fc': 999,
      'pp.fcNow': now,
    });
    expect(numbers(at(612.4, 655), true)).toEqual(['Perf', '612', ' / 655']);
    expect(numbers(at(612.4, 655), false)).toEqual(['Perf', '612', '']);
    expect(numbers(at(null, 655), true)).toEqual(['Perf', '\u2014', '']);
    expect(numbers(at(612.4, null), true)).toEqual(['Perf', '612', '']);
  });
});

describe('the combo box', () => {
  const box = (values: Record<string, Value>, max = true) =>
    frameOf(pack('builtin:combo.box').manifest, { values, params: { max }, theme: CLASSIC });

  /** The line of the two numbers, where it ends in the box, and how much it is drawn at. */
  const lineOf = (values: Record<string, Value>, max = true) => {
    const numbers = box(values, max).find((node) => node.id === 'numbers') as GroupFrame;
    const line = numbers.children[0] as GroupFrame;
    const [value, rest] = line.children as [TextFrame, TextFrame];
    return { line, value, rest, width: value.textWidth + rest.textWidth };
  };

  it('ends its numbers at the right padding, the combo then the smaller max combo', () => {
    const { line, value, rest, width } = lineOf({ combo: 999, 'beatmap.maxCombo': 999 });
    expect([value.text, rest.text]).toEqual(['999', ' / 999x']);
    expect([value.size, rest.size]).toEqual([32, 22]);
    // Three digits of 16 px and seven characters of 11 px: 125 px, which the 130 px hold.
    expect(width).toBe(125);
    expect([line.scaleX, line.scaleY]).toEqual([1, 1]);
    expect(line.x + line.width).toBe(204);
  });

  it('draws numbers wider than their room smaller, both alike, up to the right padding', () => {
    // Three digits of 16 px and nine characters of 11 px: 147 px for the 130 px beside the label.
    const { line, width } = lineOf({ combo: 412, 'beatmap.maxCombo': 1402 });
    expect(width).toBe(147);
    expect(line.scaleX).toBeCloseTo(130 / 147, 9);
    expect(line.scaleY).toBe(line.scaleX);
    // It is made smaller about its right end, which stays at the padding.
    expect(line.x + line.width).toBe(204);
    expect(line.originX).toBe(line.width);
  });

  it('writes only an x without the max combo, or when it is not asked for', () => {
    const rest = (values: Record<string, Value>, max: boolean) =>
      textById(box(values, max), 'rest')!.text;
    expect(rest({ combo: 1, 'beatmap.maxCombo': null }, true)).toBe('x');
    expect(rest({ combo: 1, 'beatmap.maxCombo': 500 }, false)).toBe('x');
  });
});

describe('the star rating and the tempo', () => {
  it('writes the rating rounded down to two decimals, in the rating\u2019s colour', () => {
    const rating = (stars: number) =>
      textById(
        widgetFrame('builtin:stars.classic', {
          stars,
          'stars.text': formatStars(stars),
          'stars.colour': colourOfHex('#4fc0ff')!,
        }),
        'value',
      )!;
    expect(rating(5.999).text).toBe('5.99');
    expect(rating(4.35).text).toBe('4.35');
    expect(rating(-1).text).toBe('0.00');
    // The text is white, multiplied by the rating's colour.
    expect(rating(4.35).tint).toMatchObject({ r: 0x4f, g: 0xc0, b: 0xff });
  });

  it('show nothing without a rating or a tempo', () => {
    expect(widgetFrame('builtin:stars.classic', { stars: null })).toEqual([]);
    expect(widgetFrame('builtin:bpm.classic', { 'beatmap.bpm': null })).toEqual([]);
  });

  it('write the tempo rounded, and put the unit after its digits', () => {
    const unitX = (bpm: number) => {
      const nodes = widgetFrame('builtin:bpm.classic', { 'beatmap.bpm': bpm });
      return [textById(nodes, 'value')!.text, textById(nodes, 'unit')!.x];
    };
    expect(unitX(175.4)).toEqual(['175', 3 * 0.64453125 * 26 + 6]);
    expect(unitX(99.5)).toEqual(['100', 3 * 0.64453125 * 26 + 6]);
    expect(unitX(99.4)).toEqual(['99', 2 * 0.64453125 * 26 + 6]);
    expect(unitX(1000)[1]).toBe(4 * 0.64453125 * 26 + 6);
  });
});

describe('the judgement counts', () => {
  it('list the 300s, 100s, 50s and misses with their counts', () => {
    const nodes = widgetFrame('builtin:judgements.classic', {
      'count.great': 40,
      'count.ok': 3,
      'count.meh': 1,
      'count.miss': 2,
    });
    const texts = nodes
      .filter((node): node is TextFrame => node.type === 'text')
      .map((node) => node.text);
    expect(texts).toEqual(['300', '40', '100', '3', '50', '1', 'Miss', '2']);
  });
});

describe('the progress widget', () => {
  const frame = (values: Record<string, Value>) =>
    frameOf(pack('builtin:progress.classic').manifest, { values, theme: CLASSIC });
  const known = (nodes: ReturnType<typeof frame>) => (nodes[0] as GroupFrame).children;

  it('writes the time played and the length as minutes and seconds, rounded down', () => {
    const [elapsed, total] = known(
      frame({ 'progress.elapsed': 65_999, 'progress.total': 241_000, progress: 0.27 }),
    ) as TextFrame[];
    expect([elapsed!.text, total!.text]).toEqual(['1:05', '4:01']);
    const [long] = known(
      frame({ 'progress.elapsed': 3_600_000, 'progress.total': 3_600_000, progress: 1 }),
    ) as TextFrame[];
    expect(long!.text).toBe('60:00');
  });

  it('fills a share of its track by the half pixel, and nothing while it is empty', () => {
    const fillAt = (progress: number) =>
      byId(known(frame({ 'progress.elapsed': 0, 'progress.total': 1, progress })), 'fill') as
        RectFrame | undefined;
    expect(fillAt(0.25)).toMatchObject({ width: 85, y: 22, height: 6 });
    expect(fillAt(0.3333)!.width).toBe(113.5);
    // A short fill's corners shrink with it.
    expect(fillAt(0.01)!.radius).toEqual([1.75, 1.75, 1.75, 1.75]);
    expect(fillAt(0)).toBeUndefined();
    expect(fillAt(2)!.width).toBe(340);
  });

  it('shows nothing before the play is known', () => {
    expect(frame({ 'progress.elapsed': null, 'progress.total': null, progress: null })).toEqual([]);
  });
});

describe('the key overlay', () => {
  const frame = (values: Record<string, Value>, counts = true) =>
    frameOf(pack('builtin:keys.classic').manifest, {
      values: {
        'k1.label': 'K1',
        'k2.label': 'K2',
        'k1.count': 3,
        'k2.count': 2,
        'k1.pressed': true,
        'k2.pressed': false,
        ...values,
      },
      params: { counts },
      theme: CLASSIC,
    }) as GroupFrame[];

  it('lights the held key and darkens its text', () => {
    const [first, second] = frame({});
    const lit = (key: GroupFrame, index: number) =>
      byId(key.children, `lit-${index}-fill`) !== undefined;
    expect([lit(first!, 1), lit(second!, 2)]).toEqual([true, false]);
    const text = (key: GroupFrame, id: string) => byId(key.children, id) as TextFrame;
    expect(text(first!, 'label-1')).toMatchObject({ text: 'K1' });
    // The text is white and tinted, so that its edges are those of a white text multiplied.
    expect(text(first!, 'label-1').colour).toMatchObject(colourOfHex('#ffffff')!);
    expect(text(first!, 'label-1').tint).toMatchObject(colourOfHex('#0b1220')!);
    expect(text(second!, 'label-2').tint).toMatchObject(colourOfHex('#ffffff')!);
    expect(text(first!, 'count-1').tint).toMatchObject(colourOfHex('#0b1220')!);
    expect([first!.y, second!.y]).toEqual([0, 88]);
  });

  it('shows the counts under the labels, or centres the labels without them', () => {
    const [first] = frame({});
    expect((byId(first!.children, 'count-1') as TextFrame).text).toBe('3');
    expect((byId(first!.children, 'label-1') as TextFrame).y).toBe(25);
    const [alone] = frame({}, false);
    expect(byId(alone!.children, 'count-1')).toBeUndefined();
    expect((byId(alone!.children, 'label-1') as TextFrame).y).toBe(36);
  });
});

describe('the key trail', () => {
  /** The first key's bars at real time `time` (ms), as the left and right edges in its lane. */
  const bars = (
    presses: { key: number; start: number; end: number }[],
    time: number,
    params: Record<string, Value> = {},
    rate = 1,
  ): { left: number; right: number; opacity: number }[] => {
    const nodes = frameOf(pack('builtin:keys.trail').manifest, {
      values: {
        'k1.label': 'K1',
        'k2.label': 'K2',
        'k1.count': 0,
        'k2.count': 0,
        'k1.pressed': false,
        'k2.pressed': false,
        // The presses are in real ms; the bars are laid out in beatmap ms.
        'keys.presses': presses.map((press) => ({
          ...press,
          beatmapStart: press.start * rate,
          beatmapEnd: press.end * rate,
        })),
        time,
        beatmapTime: time * rate,
        rate,
      },
      params: { speed: 600, fade: 0, counts: true, k1: colourOfHex('#ff0000')!, ...params },
      theme: CLASSIC,
    }) as GroupFrame[];
    const group = byId(nodes[0]!.children, 'bars-1') as GroupFrame;
    return (group.children as RectFrame[]).map((bar) => ({
      left: bar.x,
      right: bar.x + bar.width,
      opacity: bar.opacity,
    }));
  };

  it('drifts each press left from the lane\u2019s right edge as long as it was held', () => {
    // The lane is 290 px; at 600 px/s a press held for 300 ms is 180 px long.
    expect(bars([{ key: 1, start: 2000, end: 2300 }], 2300)).toEqual([
      { left: 110, right: 290, opacity: 1 },
    ]);
    // Released 100 ms ago: it has drifted 60 px.
    expect(bars([{ key: 1, start: 2000, end: 2300 }], 2400)).toEqual([
      { left: 50, right: 230, opacity: 1 },
    ]);
    // A tap of no length leaves the narrowest bar; one gone from the lane is not drawn; the other
    // key's presses are not in this lane.
    expect(bars([{ key: 1, start: 2000, end: 2000 }], 2000)).toEqual([
      { left: 288, right: 290, opacity: 1 },
    ]);
    expect(bars([{ key: 1, start: 100, end: 200 }], 2000)).toEqual([]);
    expect(bars([{ key: 2, start: 1900, end: 2000 }], 2000)).toEqual([]);
  });

  it('cuts a bar at the left edge and fades it with its distance from now', () => {
    expect(bars([{ key: 1, start: 0, end: 2000 }], 2000)).toEqual([
      { left: 0, right: 290, opacity: 1 },
    ]);
    const [drifted] = bars([{ key: 1, start: 2000, end: 2300 }], 2400, { fade: 60 });
    expect(drifted!.opacity).toBeCloseTo(1 - 0.6 * (60 / 290), 12);
    expect(bars([{ key: 1, start: 2000, end: 2300 }], 2400, { fade: 100 })[0]!.opacity).toBeCloseTo(
      1 - 60 / 290,
      12,
    );
  });

  it('lays the bars out bit for bit as the drawing it replaces did', () => {
    // The native order: pixels per ms is speed / 1000 / rate; the distances are differences of
    // beatmap times; the opacity is (fade / 100) * ((W - right) / W). A bar's colour depends on
    // every one of these to the last step (a real-time difference or another grouping of the
    // factors differs in the last bits).
    const width = 290;
    const reference = (
      press: { start: number; end: number },
      time: number,
      speed: number,
      fade: number,
      rate: number,
    ) => {
      const [begin, end, now] = [press.start * rate, press.end * rate, time * rate];
      const pixelsPerMs = speed / 1000 / rate;
      const right = width - (now - end) * pixelsPerMs;
      const start = Math.max(0, width - (now - begin) * pixelsPerMs);
      const left = Math.max(0, Math.min(start, right - 2));
      const opacity = Math.max(0, Math.min(1, 1 - (fade / 100) * ((width - right) / width)));
      return { left, right: left + (right - left), opacity };
    };
    // A fixed pseudo-random walk over rates, speeds, fades and times: the last-bit differences
    // between orders of arithmetic show in a minority of the cases only.
    let seed = 12345;
    const next = (): number => {
      seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
      return seed / 2 ** 32;
    };
    const rates = [1.5, 0.75, 1, 4 / 3, 0.9];
    let checked = 0;
    for (let at = 0; at < 600; at++) {
      const rate = rates[at % rates.length]!;
      const speed = 100 + Math.floor(next() * 1400);
      const fade = Math.floor(next() * 101);
      const time = 1000 + next() * 60000;
      const end = time - next() * 400;
      const start = end - next() * 500;
      const [bar] = bars([{ key: 1, start, end }], time, { speed, fade }, rate);
      const expected = reference({ start, end }, time, speed, fade, rate);
      if (expected.right <= 0 || expected.opacity <= 0) {
        expect(bar).toBeUndefined();
        continue;
      }
      expect(bar!.left).toBe(expected.left);
      expect(bar!.right).toBe(expected.right);
      expect(bar!.opacity).toBe(expected.opacity);
      checked++;
    }
    expect(checked).toBeGreaterThan(200);
  });

  it('drifts at the speed of real time whatever the rate of the play', () => {
    // Twice the speed: the same real moments, the same bars.
    expect(bars([{ key: 1, start: 2000, end: 2300 }], 2400, {}, 2)).toEqual([
      { left: 50, right: 230, opacity: 1 },
    ]);
    // (Beatmap times at a rate that is not a power of two are not exact in floating point.)
    const [slow] = bars([{ key: 1, start: 2000, end: 2300 }], 2400, {}, 0.75);
    expect(slow!.left).toBeCloseTo(50, 9);
    expect(slow!.right).toBeCloseTo(230, 9);
  });
});

describe('the player info', () => {
  const manifest = pack('builtin:playerInfo.classic').manifest;
  const KNOWN = { 'progress.total': 1000, 'player.name': 'example name' };
  const frame = (values: Record<string, Value>) =>
    (frameOf(manifest, { values: { ...KNOWN, ...values }, theme: CLASSIC })[0] as GroupFrame)
      .children;
  const texts = (nodes: readonly FrameNode[]) =>
    nodes.flatMap((node): string[] =>
      node.type === 'text' ? [node.text] : node.type === 'group' ? texts(node.children) : [],
    );
  const mods = (...acronyms: string[]): Value => acronyms.map((acronym) => ({ acronym }));

  it('shows nothing before the play is known', () => {
    expect(frameOf(manifest, { values: { 'player.name': 'x' }, theme: CLASSIC })).toEqual([]);
    expect(frameOf(manifest, { values: { 'progress.total': 5 }, theme: CLASSIC })).toEqual([]);
  });

  it('shows the initial, the name and the mods without the osu! API', () => {
    const nodes = frame({
      'player.avatar': null,
      'player.country': null,
      'play.modList': mods('HD'),
    });
    expect(texts(nodes)).toEqual(['E', 'example name', 'HD']);
    const [tag] = nodes.filter((node) => node.id === 'mods') as GroupFrame[];
    expect(tag!.children[0]).toMatchObject({ x: 76, y: 45 });
  });

  it('lays the country, the mods and the rank out left to right', () => {
    const nodes = frame({
      'player.country': 'JP',
      'player.globalRank': 1234,
      'play.modList': mods('HD', 'DT', 'HR'),
    });
    const country = nodes.find((node) => node.id === 'country') as GroupFrame;
    expect(country.x).toBe(76);
    const tags = (nodes.find((node) => node.id === 'mods') as GroupFrame).children as GroupFrame[];
    expect(tags.map((tag) => tag.x)).toEqual([112, 148, 184]);
    const rank = nodes.find((node) => node.id === 'rank') as TextFrame;
    expect(rank).toMatchObject({ text: '#1,234', x: 76 + 36 * 4 });
  });

  it('draws the line smaller as a whole when the mods and the rank would run past the box', () => {
    const nodes = frame({
      'player.country': 'JP',
      'player.globalRank': 1234,
      'play.modList': mods('HD', 'DT', 'HR', 'FL', 'SO', 'NF', 'EZ'),
    });
    expect(nodes.filter(({ id }) => id === 'country' || id === 'mods' || id === 'rank')).toEqual(
      [],
    );
    const line = nodes.find((node) => node.id === 'details-icons') as GroupFrame;
    expect(texts([line])).toEqual(['JP', 'HD', 'DT', 'HR', 'FL', 'SO', 'NF', '#1,234']);
    expect(line.x).toBe(76);
    expect(line.width * line.scaleX).toBeCloseTo(300 - 76 - 4, 6);
    expect(line.scaleY).toBe(line.scaleX);
  });

  it('starts the rank after the tags there are, and omits what is not known', () => {
    const rank = (values: Record<string, Value>) =>
      frame(values).find((node) => node.id === 'rank') as TextFrame | undefined;
    expect(
      rank({ 'player.globalRank': 5, 'player.country': null, 'play.modList': mods() })!.x,
    ).toBe(76);
    expect(
      rank({ 'player.globalRank': 5, 'player.country': 'JP', 'play.modList': mods('HD') })!.x,
    ).toBe(148);
    expect(rank({ 'player.globalRank': null })).toBeUndefined();
  });

  it('shows the initial only while there is no profile picture', () => {
    const initial = (avatar: Value) =>
      frame({ 'player.avatar': avatar }).find((node) => node.id === 'initial');
    expect(initial(null)).toBeDefined();
    expect(initial({ kind: 'image', source: 'avatar', id: 'a' })).toBeUndefined();
  });
});

describe('the broadcast map info bar', () => {
  const manifest = pack('builtin:mapInfo.broadcast').manifest;
  const VALUES = {
    'progress.total': 1000,
    score: 1_234_567,
    'accuracy.text': '98.76',
    grade: 'S',
    'grade.colour': colourOfHex('#f2c94c')!,
    'player.name': 'example name',
  };
  const frame = (
    values: Record<string, Value> = {},
    params: Record<string, Value> = { corners: true, player: true },
  ) =>
    (
      frameOf(manifest, {
        values: { ...VALUES, ...values },
        params,
        theme: DIRECTOR,
      })[0] as GroupFrame
    ).children;
  const text = (nodes: readonly FrameNode[], id: string) =>
    nodes.find((node) => node.id === id) as TextFrame | undefined;

  it('writes what is not known as a dash and the known values as the old bar did', () => {
    const unknown = frame({ stars: null, 'stars.text': null, 'beatmap.bpm': null });
    expect(text(unknown, 'stars')!.text).toBe('—');
    expect(text(unknown, 'bpm')!.text).toBe('—');
    expect(text(unknown, 'global')!.text).toBe('—');
    expect(text(unknown, 'map')!.text).toBe('—');
    const known = frame({
      stars: 6.999,
      'stars.text': formatStars(6.999),
      'beatmap.bpm': 179.6,
      'player.globalRank': 1284,
      'leaderboard.liveRank': 3,
    });
    expect(text(known, 'stars')!.text).toBe('6.99');
    expect(text(known, 'bpm')!.text).toBe('180');
    expect(text(known, 'global')!.text).toBe('#1,284');
    expect(text(known, 'map')!.text).toBe('#3');
    expect(text(known, 'score')!.text).toBe('1,234,567');
    const result = known.find((node) => node.id === 'result') as GroupFrame;
    expect((result.children as TextFrame[]).map((node) => node.text)).toEqual(['98.76%', 'S']);
    expect((result.children[1] as TextFrame).tint).toEqual(colourOfHex('#f2c94c'));
  });

  it('ends the accuracy 10 px before the grade, whatever the grade is', () => {
    const [accuracy, grade] = (frame().find((node) => node.id === 'result') as GroupFrame)
      .children as TextFrame[];
    // Texts are held by their right edge at the end of their slot.
    expect(grade!.x).toBe(960);
    expect(accuracy!.x).toBe(960 - grade!.textWidth - 10);
  });

  it('colours the star by the rating, muted when it is not known', () => {
    const star = (values: Record<string, Value>) =>
      frame(values).find((node) => node.id === 'star') as { fill: unknown };
    expect(star({ stars: 5, 'stars.colour': colourOfHex('#ff0000')! }).fill).toEqual(
      colourOfHex('#ff0000'),
    );
    expect(star({ stars: null, 'stars.colour': null }).fill).toMatchObject({
      kind: 'colour',
    });
  });

  it('draws the stand-in picture in a tone of the name, and the initial over it', () => {
    const picture = (name: string) =>
      (frame({ 'player.name': name }).find((node) => node.id === 'picture') as GroupFrame).children;
    const tone = (name: string) => (picture(name)[0] as RectFrame).fill;
    expect(tone('example name')).toEqual(tone('example name'));
    const tones = new Set(
      ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'].map((name) => JSON.stringify(tone(name))),
    );
    expect(tones.size).toBeGreaterThan(3);
    expect(picture('')[picture('').length - 1]).toMatchObject({ text: '?', opacity: 0.8 });
  });

  it('draws the corner marks and the name only when the options ask for them', () => {
    const ids = (params: Record<string, Value>) =>
      frame({}, params).flatMap((node) =>
        node.id === 'picture' ? (node as GroupFrame).children.map((child) => child.id) : [node.id],
      );
    expect(ids({ corners: true, player: true })).toContain('corners');
    expect(ids({ corners: false, player: true })).not.toContain('corners');
    expect(ids({ corners: true, player: true })).toContain('name');
    expect(ids({ corners: true, player: false })).not.toContain('name');
  });
});
