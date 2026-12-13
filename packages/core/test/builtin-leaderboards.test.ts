/**
 * The leaderboard styles that are style packs: how many rows they draw and which (the play being
 * shown always among them), the places and sizes of rows and cards, what each row writes in the
 * board's order, and nothing at all without a leaderboard. The numbers are those the drawings the
 * packs replaced used: a row's height is its share of the box up to a most, the live card is
 * taller and the cards step in from it.
 */
import { describe, expect, it } from 'vitest';
import { BUILTIN_PACKS } from '../src/style-packs/builtin/index.ts';
import type {
  FrameNode,
  GroupFrame,
  RectFrame,
  TextFrame,
} from '../src/style-packs/run/frame-types.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Item, Value } from '../src/style-packs/run/values.ts';
import { CLASSIC, DIRECTOR, byId } from './builtin-pack-fixtures.ts';
import { frameOf } from './style-pack-run-fixtures.ts';

const manifestOf = (id: string) =>
  BUILTIN_PACKS.find((entry) => entry.manifest.id === id)!.manifest;
const ACCENT = colourOfHex('#8e9aff')!;

/** A leaderboard row; ranks follow the order, `live` marks the play being shown. */
function row(rank: number, name: string, live = false, extra: Record<string, Value> = {}): Item {
  return {
    rank,
    'rank.text': String(rank),
    name,
    avatar: null,
    pp: 612.4 - rank,
    score: 6_412_830 - rank * 1000,
    'score.total': 6_412_830 - rank * 1000,
    accuracy: 0.9842,
    'combo.max': 1234,
    'count.miss': 0,
    mods: 'HDDT',
    grade: 'S',
    'grade.colour': colourOfHex('#f2c94c')!,
    'accuracy.text': '98.42',
    live,
    ...extra,
  };
}

/** Ten rows named Aaa… (rank from 1), the live one at index `live` (none: null). */
function board(live: number | null, count = 10): Item[] {
  return Array.from({ length: count }, (_, index) =>
    row(index + 1, `${String.fromCharCode(65 + index)}${'x'.repeat(index)}`, index === live),
  );
}

interface Options {
  rows?: number;
  order?: 'pp' | 'score';
  [key: string]: Value | undefined;
}

/** The frame of the leaderboard pack `id` on `rows`; the group `board` and what is in it. */
function drawn(
  id: string,
  rows: Value,
  options: Options,
  theme: Record<string, Value> = CLASSIC,
): readonly FrameNode[] {
  const params: Record<string, Value> = {
    rows: 7,
    order: 'pp',
    highlight: ACCENT,
    avatar: true,
    stats: true,
    footer: true,
    stagger: 18,
    fill: colourOfHex('#232328')!,
    // The tests of the rows look at the first rows of the list; the window has its own below.
    listMode: 'top',
    anchor: 'bottom',
    scrollTime: 300,
    ...(options as Record<string, Value>),
  };
  const nodes = frameOf(manifestOf(id), {
    values: { 'leaderboard.rows': rows, 'leaderboard.order': rows === null ? null : params.order! },
    params,
    theme,
  });
  const [group] = nodes as GroupFrame[];
  return group === undefined ? [] : group.children;
}

/** The texts among `nodes` (a row's value column also holds the mods' column when the row writes them). */
const textsOf = (nodes: readonly FrameNode[]): TextFrame[] =>
  nodes.filter((node): node is TextFrame => node.type === 'text');

/** The children of the node `id` among `nodes`. */
const inside = (nodes: readonly FrameNode[], id: string): readonly FrameNode[] =>
  (byId(nodes, id) as GroupFrame).children;

/** The node `id` among `nodes` or in the groups under them. */
function find(nodes: readonly FrameNode[], id: string): FrameNode | undefined {
  for (const node of nodes) {
    if (node.id === id) return node;
    const found = node.type === 'group' ? find(node.children, id) : undefined;
    if (found !== undefined) return found;
  }
  return undefined;
}

const text = (nodes: readonly FrameNode[], id: string) => find(nodes, id) as TextFrame;

const NAMES = (nodes: readonly FrameNode[]) =>
  (nodes as GroupFrame[]).map((card) => text(card.children, 'name').text);

describe('every leaderboard style', () => {
  const STYLES = ['classic', 'compact', 'avatar', 'card'].map(
    (name) => `builtin:leaderboard.${name}`,
  );

  it('draws nothing without a leaderboard', () => {
    for (const id of STYLES) expect(drawn(id, null, {}), id).toEqual([]);
  });

  it('draws the first rows, with the live row among them wherever it is', () => {
    for (const id of STYLES) {
      const cap = id.endsWith('card') ? 6 : 7;
      const rows = (live: number | null, shown = cap) =>
        inside(drawn(id, board(live), { rows: shown }), id.endsWith('card') ? 'cards' : 'rows');
      expect(rows(null), id).toHaveLength(cap);
      expect(rows(1), id).toHaveLength(cap);
      expect(rows(8), id).toHaveLength(cap);
      expect(rows(null, 3), id).toHaveLength(3);
      // Fewer rows than asked for: all of them.
      expect(
        inside(drawn(id, board(null, 4), { rows: cap }), id.endsWith('card') ? 'cards' : 'rows'),
        id,
      ).toHaveLength(4);
    }
  });

  it('shows the live row last when it is beyond the rows shown', () => {
    const names = (id: string, rows: number) => {
      const shown = inside(drawn(id, board(8), { rows }), id.endsWith('card') ? 'cards' : 'rows');
      return (shown as GroupFrame[]).map((one) => text(one.children, 'name').text);
    };
    for (const id of STYLES) {
      const [first, , , , , , last] = names(id, 7);
      expect(first, id).toBe('A');
      expect(last, id).toBe(`I${'x'.repeat(8)}`);
      expect(names(id, 3), id).toEqual(['A', 'Bx', `I${'x'.repeat(8)}`]);
    }
  });

  it('cuts a name that no player can have with an ellipsis, and shrinks any other to fit', () => {
    for (const id of STYLES) {
      const long = [row(1, 'Quite A Long Player Name', true)];
      const name = (options: Options) =>
        text(
          (
            inside(
              drawn(id, long, options),
              id.endsWith('card') ? 'cards' : 'rows',
            )[0] as GroupFrame
          ).children,
          'name',
        ).text;
      // The classic rows cut at 14 characters without the mods, as they always did; with them, and
      // in the Showcase styles, a name of up to 16 is shrunk and a longer one cut.
      const cut = id.endsWith('classic') ? 'Quite A Long …' : 'Quite A Long Pl…';
      expect(name({}), id).toBe(cut);
      expect(name({ showMods: true }), id).toBe('Quite A Long Pl…');
    }
  });
});

describe('the classic rows', () => {
  const id = 'builtin:leaderboard.classic';
  const frame = (live: number | null, options: Options = {}, rows = board(live)) =>
    inside(drawn(id, rows, { rows: 5, ...options }), 'rows') as GroupFrame[];

  it('stacks the rows 44 px apart without a record of the list moving', () => {
    expect(frame(0).map((one) => one.y)).toEqual([0, 44, 88, 132, 176]);
    expect(frame(0, { rows: 3 }).map((one) => one.y)).toEqual([0, 44, 88]);
    expect(frame(0).map((one) => [one.width, one.height])).toEqual(Array(5).fill([280, 40]));
  });

  it('writes the rank, the name and the value of each row in the board’s order', () => {
    const texts = (one: GroupFrame) =>
      ['rank', 'name', 'value'].map((name) => text(one.children, name).text);
    expect(texts(frame(null)[1]!)).toEqual(['#2', 'Bx', '610pp']);
    expect(texts(frame(null, { order: 'score' })[1]!)).toEqual(['#2', 'Bx', '6,410,830']);
    const unknown = frame(0, {}, [row(1, 'A', true, { pp: null })]);
    expect(text(unknown[0]!.children, 'value').text).toBe('—pp');
    // A live row whose place is not known (below every score the website gave) has a dash.
    const noPlace = frame(0, {}, [row(1, 'A', true, { rank: null, 'rank.text': '—' })]);
    expect(text(noPlace[0]!.children, 'rank').text).toBe('—');
  });

  it('draws the live row filled and framed in the accent, the others plain', () => {
    const rows = frame(2);
    const flags = (one: GroupFrame) =>
      ['plain', 'live-fill', 'live-rule'].map((id) => byId(one.children, id) !== undefined);
    expect(rows.map(flags)).toEqual([
      [true, false, false],
      [true, false, false],
      [false, true, true],
      [true, false, false],
      [true, false, false],
    ]);
    const live = rows[2]!;
    expect((byId(live.children, 'live-fill') as RectFrame).fill).toMatchObject({
      r: 0x2e,
      g: 0x45,
      b: 0x5a,
      a: 0.8,
    });
    expect((byId(live.children, 'live-rule') as RectFrame).stroke).toEqual({
      width: 2,
      colour: CLASSIC['theme.accent'],
    });
    expect((byId(rows[0]!.children, 'plain') as RectFrame).fill).toMatchObject({ a: 0.55 });
    expect(byId(live.children, 'plain')).toBeUndefined();
  });

  it('tints the rank and the value white for the live row and light grey for the others, not the name', () => {
    const rows = frame(1);
    for (const id of ['rank', 'value']) {
      expect(text(rows[1]!.children, id).tint).toMatchObject({ r: 255, g: 255, b: 255 });
      expect(text(rows[0]!.children, id).tint).toMatchObject({ r: 0xcf, g: 0xd4, b: 0xde });
    }
    expect(text(rows[0]!.children, 'name').tint).toBeNull();
    expect(text(rows[1]!.children, 'name').tint).toBeNull();
  });

  it('holds the value at the right edge and puts the texts on the old drawing’s places', () => {
    const [first] = frame(0);
    expect(text(first!.children, 'rank')).toMatchObject({ x: 10, y: 20, size: 17, weight: 700 });
    expect(text(first!.children, 'name')).toMatchObject({ x: 52, y: 20, size: 17, weight: 600 });
    expect(text(first!.children, 'value')).toMatchObject({
      x: 270,
      y: 20,
      size: 15,
      align: 'right',
    });
    // Inter and no shadow, as the other classic widgets' texts but without their soft shadow.
    expect(text(first!.children, 'name')).toMatchObject({ font: 'inter', shadow: null });
  });
});

describe('the compact rows', () => {
  const id = 'builtin:leaderboard.compact';
  const frame = (live: number | null, options: Options = {}, theme = CLASSIC) =>
    drawn(id, board(live), options, theme);

  it('sizes rows by the share of the box, at most 30 px, and the plate by the rows shown', () => {
    // 7 rows: 222 / 7 = 31.7, held to 30; 8 rows: 27.75.
    const rows = (count: number) => inside(frame(0, { rows: count }), 'rows') as GroupFrame[];
    expect(rows(7).map((one) => one.y)).toEqual([4, 34, 64, 94, 124, 154, 184]);
    expect(rows(8)[1]!.y).toBe(4 + 27.75);
    expect(rows(10)[1]!.y).toBeCloseTo(4 + 22.2, 9);
    const plate = byId(frame(0, { rows: 7 }), 'plate-fill') as RectFrame;
    expect(plate).toMatchObject({ x: 0.5, y: 0.5, width: 299, height: 7 * 30 + 8 - 1 });
    // Fewer rows than asked for: the plate fits them.
    const short = byId(drawn(id, board(null, 4), { rows: 7 }), 'plate-fill') as RectFrame;
    expect(short.height).toBe(4 * 30 + 8 - 1);
  });

  it('sizes the text by the row: 60 % of it, at most 18 px', () => {
    const size = (count: number) =>
      text((inside(frame(0, { rows: count }), 'rows')[0] as GroupFrame).children, 'name').size;
    expect(size(7)).toBe(18);
    expect(size(8)).toBe(Math.round(27.75 * 0.6));
    expect(size(10)).toBe(Math.round(22.2 * 0.6));
  });

  it('marks the live row and tints its name white, the others by the theme', () => {
    const rows = inside(frame(2), 'rows') as GroupFrame[];
    const live = rows.map((one) => one.children.some((node) => node.id === 'mark'));
    expect(live).toEqual([false, false, true, false, false, false, false]);
    const tint = (one: GroupFrame) => text(one.children, 'name').tint;
    expect(tint(rows[2]!)).toEqual(CLASSIC['theme.text']);
    // The others: halfway from the text colour to the muted one.
    expect(tint(rows[0]!)).not.toEqual(CLASSIC['theme.text']);
    expect(tint(rows[0]!)).toMatchObject({ a: 1 });
  });

  it('writes the rank, the name, and the value in the board’s order', () => {
    const first = (options: Options, rows: Item[] = board(0)) =>
      (inside(drawn(id, rows, options), 'rows')[0] as GroupFrame).children;
    expect(text(first({}), 'rank').text).toBe('1');
    expect(
      text(first({}, [row(1, 'A', true, { rank: null, 'rank.text': '—' })]), 'rank').text,
    ).toBe('—');
    const pp = textsOf(inside(first({ order: 'pp' }), 'value-column'));
    expect(pp.map((node) => node.text)).toEqual(['611', 'pp']);
    const score = textsOf(inside(first({ order: 'score' }), 'value-column'));
    expect(score.map((node) => node.text)).toEqual(['6,411,830']);
    // A row without pp writes a dash.
    const unknown = textsOf(inside(first({}, [row(1, 'A', true, { pp: null })]), 'value-column'));
    expect(unknown[0]!.text).toBe('—');
    // The pp as the director theme writes labels: in capitals.
    const director = textsOf(
      (
        (inside(drawn(id, board(0), {}, DIRECTOR), 'rows')[0] as GroupFrame).children.find(
          (node) => node.id === 'value-column',
        ) as GroupFrame
      ).children,
    );
    expect(director[1]!.text).toBe('PP');
    expect(director[1]!.uppercase).toBe(true);
    expect(pp[1]!.uppercase).toBe(false);
  });

  it('holds the value against the right edge, the unit after it when ranking by pp', () => {
    const column = (order: 'pp' | 'score') =>
      textsOf(
        inside((inside(frame(0, { order }), 'rows')[0] as GroupFrame).children, 'value-column'),
      );
    const [value, unit] = column('pp');
    // The unit ends 10 px from the right edge; the value ends 4 px before it.
    expect(unit!.x).toBe(290);
    expect(value!.x).toBe(290 - unit!.textWidth - 4);
    expect(column('score')[0]!.x).toBe(290);
    // The unit sits a little lower than the value's middle by the text size.
    expect(unit!.y).toBeCloseTo(15 + (18 - 11) * 0.22, 12);
  });

  it('highlights with the colour of the option', () => {
    const red = colourOfHex('#ff0000')!;
    const rows = inside(frame(0, { highlight: red }), 'rows') as GroupFrame[];
    const bar = byId(rows[0]!.children, 'mark') as RectFrame;
    expect(bar).toMatchObject({ width: 3, height: 30 });
    expect(bar.fill).toEqual(red);
    expect((byId(rows[0]!.children, 'tint') as RectFrame).fill).toMatchObject({ ...red, a: 0.14 });
  });
});

describe('the avatar rows', () => {
  const id = 'builtin:leaderboard.avatar';
  const frame = (live: number | null, options: Options = {}, theme = CLASSIC) =>
    drawn(id, board(live), options, theme);
  const first = (options: Options = {}, rows: Item[] = board(0)) =>
    (inside(drawn(id, rows, options), 'rows')[0] as GroupFrame).children;

  it('fits the rows and the footer to the box', () => {
    // 440 - 8 - 30 = 402 for 7 rows: 57.4, held to 56; 8 rows: 50.25.
    const rows = (count: number, footer = true) =>
      inside(frame(0, { rows: count, footer }), 'rows') as GroupFrame[];
    expect(rows(7)[1]!.y).toBe(4 + 56);
    expect(rows(8)[1]!.y).toBe(4 + 50.25);
    expect(rows(8, false)[1]!.y).toBe(4 + (440 - 8) / 8);
    const plate = (footer: boolean) =>
      byId(frame(0, { rows: 7, footer }), 'plate-fill') as RectFrame;
    expect(plate(true).height).toBe(7 * 56 + 30 + 8 - 1);
    expect(plate(false).height).toBe(7 * 56 + 8 - 1);
  });

  it('writes what the board is sorted by under the rows, when asked to', () => {
    const footer = (options: Options, theme = CLASSIC) =>
      byId(frame(0, options, theme), 'footer') as TextFrame | undefined;
    expect(footer({ order: 'pp' })).toMatchObject({
      text: 'Sorted by pp',
      x: 170,
      y: 4 + 7 * 56 + 15,
    });
    expect(footer({ order: 'score' })!.text).toBe('Sorted by score');
    expect(footer({ footer: false })).toBeUndefined();
    expect(footer({}, DIRECTOR)!.uppercase).toBe(true);
  });

  it('frames the live row with corner marks and lifts it from the plate', () => {
    const rows = inside(frame(1), 'rows') as GroupFrame[];
    expect(rows.map((one) => one.children.some((node) => node.id === 'live'))).toEqual([
      false,
      true,
      false,
      false,
      false,
      false,
      false,
    ]);
    const lift = byId(inside(rows[1]!.children, 'live'), 'lift') as RectFrame;
    // Opaque: the surface without its opacity, a little towards the text colour.
    expect(lift.fill).toMatchObject({ a: 1 });
  });

  it('writes the stats line, the accuracy and the grade as the old rows did', () => {
    const nodes = first();
    expect(text(nodes, 'rank').text).toBe('01');
    expect(
      text(first({}, [row(1, 'A', true, { rank: null, 'rank.text': '—' })]), 'rank').text,
    ).toBe('—');
    expect(text(nodes, 'stats').text).toBe('1,234x · HDDT');
    expect(text(nodes, 'accuracy')).toMatchObject({ text: '98.42%', x: 324, align: 'right' });
    const line = inside(nodes, 'name-line') as TextFrame[];
    expect(line.map((node) => node.text)).toEqual(['A', 'S']);
    expect(line[1]!.tint).toEqual(colourOfHex('#f2c94c'));
    // The grade follows the name by 8 px.
    expect(line[1]!.x).toBe(line[0]!.textWidth + 8);
    expect(text(first({}, [row(1, 'A', true, { mods: '' })]), 'stats').text).toBe('1,234x');
    expect(byId(first({ stats: false }), 'stats')).toBeUndefined();
    expect(byId(first({ stats: false }), 'accuracy')).toBeUndefined();
  });

  it('puts the name higher with the stats line, lower without it', () => {
    const y = (options: Options) => (inside(first(options), 'name-line')[0] as TextFrame).y;
    // Row 56 high: middle 28.
    expect(y({ stats: true })).toBe(20);
    expect(y({ stats: false })).toBe(28);
  });

  it('draws the stand-in on a tone of the name with its initial, the picture over it', () => {
    const picture = (rows: Item[]) => inside(first({}, rows), 'picture');
    const nodes = picture([row(1, 'example', true)]);
    // Without a picture the image is left out.
    expect(nodes.map((node) => node.type)).toEqual(['rect', 'text']);
    expect((nodes[1] as TextFrame).text).toBe('E');
    const ref = { kind: 'image', source: 'avatar', id: 'a' } as const;
    // With a picture, the initial is not drawn.
    // With a picture only the picture is drawn: neither the tone nor the initial shows through it.
    expect(picture([row(1, 'example', true, { avatar: ref })]).map((node) => node.type)).toEqual([
      'image',
    ]);
    expect((picture([row(1, 'example', true)])[0] as RectFrame).fill).toEqual(
      (picture([row(2, 'example')])[0] as RectFrame).fill,
    );
    expect(first({ avatar: false }).some((node) => node.id === 'picture')).toBe(false);
  });

  it('starts the name after the picture, or after the rank without one', () => {
    const x = (options: Options) => (byId(first(options), 'name-line') as GroupFrame).x;
    expect(x({ avatar: true })).toBe(38 + 44 + 10);
    expect(x({ avatar: false })).toBe(38);
  });
});

describe('the showcase cards', () => {
  const id = 'builtin:leaderboard.card';
  const frame = (live: number | null, options: Options = {}, rows = board(live, 8)) =>
    inside(drawn(id, rows, { rows: 6, ...options }), 'cards') as GroupFrame[];

  it('fits the cards to the box: the live one is taller, the gaps are 8 px', () => {
    // (420 - 14 - 5 * 8) / 6 = 61: held to 58.
    const cards = frame(2);
    expect(cards.map((card) => card.height)).toEqual([58, 58, 72, 58, 58, 58]);
    expect(cards.map((card) => card.y)).toEqual([0, 66, 132, 212, 278, 344]);
    // 8 cards: (406 - 56) / 8 = 43.75.
    const eight = frame(0, { rows: 8 });
    expect(eight[1]!.height).toBe(43.75);
    expect(eight[0]!.height).toBe(43.75 + 14);
  });

  it('steps the cards in by the stagger for each card between them and the live one', () => {
    expect(frame(2).map((card) => card.x)).toEqual([36, 18, 0, 18, 36, 54]);
    expect(frame(2, { stagger: 0 }).map((card) => card.x)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(frame(2).map((card) => card.width)).toEqual([384, 402, 420, 402, 384, 366]);
    // Without a live card among those shown the stack does not step.
    const noLive = frame(null, {}, board(null, 8));
    expect(noLive.map((card) => card.x)).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('shows the live card last when it ranks below the cards shown', () => {
    const cards = frame(7);
    expect(NAMES(cards).at(-1)).toBe(`H${'x'.repeat(7)}`);
    expect(cards.map((card) => card.x)).toEqual([90, 72, 54, 36, 18, 0]);
    expect(cards.at(-1)!.height).toBe(72);
  });

  it('fills the live card with the option’s colour at the plate’s opacity, and outlines it', () => {
    const live = frame(0)[0]!;
    const plate = byId(live.children, 'plate-fill') as RectFrame;
    expect(plate.fill).toMatchObject({ r: 0x23, g: 0x23, b: 0x28, a: CLASSIC_SURFACE_ALPHA });
    expect((byId(live.children, 'plate-rule') as RectFrame).stroke!.colour).toEqual(
      CLASSIC['theme.accent'],
    );
    expect(byId(live.children, 'frame')).toBeDefined();
    const other = frame(0)[1]!;
    expect((byId(other.children, 'plate-fill') as RectFrame).fill).toEqual(
      CLASSIC['theme.surface'],
    );
    expect(byId(other.children, 'frame')).toBeUndefined();
    // The grade square is a solid colour.
    expect((byId(other.children, 'grade-fill') as RectFrame).fill).toMatchObject({ a: 1 });
  });

  it('writes the grade, name, rank with accuracy, and the value of each card', () => {
    const [card] = frame(0);
    const nodes = card!.children;
    expect(text(nodes, 'grade')).toMatchObject({ text: 'S', size: 34 });
    expect(text(nodes, 'name')).toMatchObject({ text: 'A', size: 24 });
    expect(text(nodes, 'detail').text).toBe('#1 · 98.42%');
    const noPlace = [row(1, 'A', true, { rank: null, 'rank.text': '—' })];
    const cardOf = (rows: Item[]) =>
      (inside(drawn(id, rows, { rows: 6 }), 'cards')[0] as GroupFrame).children;
    expect(text(cardOf(noPlace), 'detail').text).toBe('— · 98.42%');
    expect(text(frame(2)[0]!.children, 'name').size).toBe(19);
    expect((inside(nodes, 'value-column') as TextFrame[]).map((node) => node.text)).toEqual([
      '611',
      'PP',
    ]);
    const score = drawn(id, board(0), { rows: 6, order: 'score' });
    const value = inside((inside(score, 'cards')[0] as GroupFrame).children, 'value-column');
    expect((value as TextFrame[]).map((node) => node.text)).toEqual(['6,411,830']);
  });
});

const CLASSIC_SURFACE_ALPHA = CLASSIC['theme.surfaceAlpha'] as number;
