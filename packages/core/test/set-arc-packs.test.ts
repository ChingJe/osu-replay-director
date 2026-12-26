/**
 * What the packs of the Arc set draw as a function of their parameters and the play: the numbers
 * of the design (each parameter's default, the bars that shorten with the health, the score's
 * separators, the hit error module with and without its panel, the leaderboard's rows and how
 * they shrink, the keys' speed in two units, the counters' animations).
 */
import { describe, expect, it } from 'vitest';
import { setManifests } from '../src/style-packs/builtin/sets/index.ts';
import { ARC_TOKENS } from '../src/style-packs/builtin/sets/arc.ts';
import type {
  GroupFrame,
  PolygonFrame,
  RectFrame,
  TextFrame,
} from '../src/style-packs/run/frame-types.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Value } from '../src/style-packs/run/values.ts';
import { ARC_THEME } from '../src/theme/theme.ts';
import { find, setDrawing, state, text } from './set-pack-draw.ts';
import { frameIn } from './set-pack-states.ts';

const { pack, draw } = setDrawing(ARC_TOKENS);
const PACKS = new Map(setManifests(ARC_TOKENS).map((manifest) => [manifest.id, manifest]));

describe('the Arc packs', () => {
  it('are named Arc, one for each of the thirteen elements', () => {
    expect([...PACKS.keys()].sort()).toEqual(
      [
        'accuracy',
        'bpm',
        'combo',
        'health',
        'hitError',
        'keys',
        'leaderboard',
        'mods',
        'playerInfo',
        'pp',
        'score',
        'stars',
        'strainGraph',
      ].map((type) => `builtin:${type}.arc`),
    );
    for (const manifest of PACKS.values()) expect(manifest.name).toBe('Arc');
  });

  it('have the parameters of the design with their defaults', () => {
    const defaults = (type: string): Record<string, unknown> =>
      Object.fromEntries((pack(type).params ?? []).map((param) => [param.key, param.default]));
    expect(defaults('health')).toEqual({
      fill: 'accent',
      danger: '#ff6b78',
      dangerAt: 30,
      track: '#23272c',
      thickness: 8,
    });
    expect(defaults('playerInfo')).toEqual({
      avatar: true,
      name: true,
      ranks: true,
      country: true,
      countryAs: 'flag',
      shake: true,
    });
    expect(defaults('stars')).toEqual({ shadow: true });
    expect(defaults('bpm')).toEqual({ shadow: true });
    expect(defaults('accuracy')).toEqual({ grade: true, shadow: true });
    expect(defaults('score')).toEqual({ separator: 'space', shadow: true });
    expect(defaults('strainGraph')).toMatchObject({
      reading: '#ff6b6b',
      showReading: true,
      legend: true,
      dim: true,
    });
    expect(defaults('leaderboard')).toEqual({
      rows: 8,
      order: 'pp',
      boardSize: '100',
      listMode: 'follow',
      anchor: 'bottom',
      scrollTime: 300,
      avatars: true,
      modsGap: 4,
      otherRows: 55,
      footer: true,
    });
    expect(defaults('keys')).toMatchObject({ bpm: true, bpmUnit: 'half', trail: true });
    expect(defaults('combo')).toEqual({ max: true });
    expect(defaults('hitError')).toEqual({
      panel: true,
      ur: true,
      average: true,
      counts: true,
      sliderBreaks: true,
    });
    expect(defaults('pp')).toEqual({ fc: true });
  });
});

describe('the health bars', () => {
  /** The first and last points of a bar as drawn. */
  const ends = (id: string, hp: number): [number, number, number, number] | null => {
    const bar = find<PolygonFrame>(draw('health', state('normal', { values: { hp } })), id);
    if (bar === undefined) return null;
    const points = bar.points;
    return [points[0]!, points[1]!, points[points.length - 2]!, points[points.length - 1]!];
  };

  it('run along the curve from the outer ends to the gap in the middle', () => {
    expect(ends('track-left', 1)).toEqual([10, 26, 456, 54]);
    expect(ends('track-right', 1)).toEqual([990, 26, 544, 54]);
    // Full health: the fill is the whole track.
    expect(ends('fill-left', 1)).toEqual([10, 26, 456, 54]);
    expect(ends('fill-right', 1)).toEqual([990, 26, 544, 54]);
  });

  it('shorten from the outer end as the health falls, and end where the health ends', () => {
    const half = ends('fill-left', 0.5)!;
    // Half the length of the line is gone: the fill starts about half way along it (the straight
    // run is 330 of a line of about 460).
    expect(half[0]).toBeGreaterThan(200);
    expect(half[0]).toBeLessThan(400);
    expect(half.slice(2)).toEqual([456, 54]);
    const quarter = ends('fill-left', 0.25)!;
    expect(quarter[0]).toBeGreaterThan(half[0]);
    // The right bar is the mirror image.
    expect(ends('fill-right', 0.5)![0]).toBeCloseTo(1000 - half[0], 5);
    // No health, no fill; the track stays.
    expect(ends('fill-left', 0)).toBeNull();
    expect(ends('track-left', 0)).not.toBeNull();
  });

  it('turn to the warning colour below the threshold', () => {
    const colourOf = (hp: number): string => {
      const bar = find<PolygonFrame>(
        draw('health', state('normal', { values: { hp } })),
        'fill-left',
      )!;
      const { r, g, b } = bar.stroke!.colour;
      return `${r},${g},${b}`;
    };
    expect(colourOf(0.31)).toBe('74,163,223');
    expect(colourOf(0.29)).toBe('255,107,120');
  });

  it('are as thick as asked, with round caps', () => {
    const bar = find<PolygonFrame>(
      draw('health', state('normal', { params: { thickness: 12 } })),
      'fill-left',
    )!;
    expect(bar.stroke).toMatchObject({ width: 12, cap: 'round' });
  });
});

describe('the score', () => {
  const written = (separator: string): string =>
    text(draw('score', state('normal', { params: { separator } })), 'value')!;

  it('writes its thousands with a space, a comma or nothing', () => {
    expect(written('space')).toBe('6 369 594');
    expect(written('comma')).toBe('6,369,594');
    expect(written('none')).toBe('6369594');
  });

  it('is squeezed into its box when it is wider, and only then', () => {
    const value = find<TextFrame>(draw('score'), 'value')!;
    expect(value.tabular).toBe(true);
    expect(value.shrink).toBe(1);
    // Twelve digits and their separators do not fit the 160 px box: the text is squeezed.
    const wide = find<TextFrame>(
      draw('score', state('normal', { values: { score: 123_456_789_012 } })),
      'value',
    )!;
    expect(wide.shrink).toBeLessThan(1);
    expect(wide.shrink).toBeGreaterThan(0.5);
  });
});

describe('the top row', () => {
  it('shows each number as the design says, and nothing the play does not have', () => {
    expect(text(draw('stars'), 'value')).toBe('9.61');
    expect(text(draw('bpm'), 'value')).toBe('285bpm');
    const accuracy = draw('accuracy');
    expect(text(accuracy, 'value')).toBe('98.42%');
    expect(text(accuracy, 'grade')).toBe('S');
    expect(find<TextFrame>(accuracy, 'grade')!.colour).toMatchObject({ r: 111, g: 220, b: 140 });
    // No pp calculation: no star rating.
    expect(draw('stars', state('no-performance'))).toEqual([]);
  });

  it('leave out the grade and the shadow when asked', () => {
    expect(
      find(draw('accuracy', state('normal', { params: { grade: false } })), 'grade'),
    ).toBeUndefined();
    const shadow = (on: boolean): number =>
      find<TextFrame>(draw('bpm', state('normal', { params: { shadow: on } })), 'value')!.shadow!
        .colour.a;
    expect(shadow(true)).toBe(1);
    expect(shadow(false)).toBe(0);
  });
});

describe('the player', () => {
  it('shows the picture’s stand-in, the name and the ranks, and without the API only the first two', () => {
    const normal = draw('playerInfo', state('normal', { params: { countryAs: 'code' } }));
    expect(text(normal, 'initial')).toBe('P');
    expect(text(normal, 'name')).toBe('Player');
    expect(text(normal, 'country-number')).toBe('#3');
    expect(text(normal, 'code')).toBe('FI');
    expect(find(draw('playerInfo'), 'code')).toBeUndefined();
    expect(find(draw('playerInfo'), 'flag')).toMatchObject({ type: 'image' });
    expect(text(normal, 'global-number')).toBe('#12');
    const offline = draw('playerInfo', state('no-api'));
    expect(text(offline, 'name')).toBe('Player');
    expect(find(offline, 'country-rank')).toBeUndefined();
    expect(find(offline, 'global-rank')).toBeUndefined();
  });

  it('keeps a six- or seven-digit rank inside the element’s box', () => {
    const frames = draw(
      'playerInfo',
      state('normal', { values: { 'player.globalRank': 1234567, 'player.countryRank': 1234567 } }),
    );
    const width = find<GroupFrame>(frames, 'known')!.width;
    const country = find<TextFrame>(frames, 'country-number')!;
    const global = find<TextFrame>(frames, 'global-number')!;
    // The country rank is right-aligned on its x, the global rank left-aligned.
    expect(country.x - country.textWidth).toBeGreaterThanOrEqual(0);
    expect(global.x + global.textWidth).toBeLessThanOrEqual(width);
  });

  it('shakes the picture on a miss for 300 ms, and not when it is switched off', () => {
    const events = { miss: [{ time: 10_000, data: {} }] };
    const turn = (at: number, shake = true): number =>
      find<GroupFrame>(
        frameIn(
          pack('playerInfo'),
          state('normal', { params: { shake } }),
          ARC_THEME,
          10_000 + at,
          events,
        ),
        'avatar',
      )!.rotation;
    expect(turn(60)).toBeCloseTo(-8);
    expect(turn(150)).toBeCloseTo(6);
    expect(turn(240)).toBeCloseTo(-3);
    expect(turn(400)).toBe(0);
    expect(turn(60, false)).toBe(0);
  });
});

describe('the hit error module', () => {
  it('stands on a panel with its header, or without it with the unstable rate above the bar', () => {
    const on = draw('hitError');
    expect(find(on, 'plate')).toBeDefined();
    expect(text(on, 'ur-value')).toBe('137.72');
    expect(text(on, 'mean')).toBe('+3.4 ms');
    expect(find<RectFrame>(on, 'band-50')).toMatchObject({ x: 12, y: 28, width: 264, height: 6 });
    const off = draw('hitError', state('panel-off'));
    expect(find(off, 'plate')).toBeUndefined();
    expect(find(off, 'mean')).toBeUndefined();
    expect(text(off, 'ur-free-value')).toBe('137.72');
    expect(find<RectFrame>(off, 'band-50')).toMatchObject({ x: 0, y: 24, width: 288, height: 8 });
  });

  it('writes the counts in their judgement colours, with the slider breaks as the last', () => {
    const counts = draw('hitError');
    expect(['ok', 'meh', 'miss', 'break'].map((id) => text(counts, `${id}-value`))).toEqual([
      '14',
      '2',
      '1',
      '1',
    ]);
    const colour = find<TextFrame>(counts, 'miss-value')!.colour;
    expect(colour).toEqual(colourOfHex('#ff6b6b'));
    const without = draw('hitError', state('normal', { params: { sliderBreaks: false } }));
    expect(find(without, 'break')).toBeUndefined();
    // Three cells share the width the four did.
    expect(find<GroupFrame>(without, 'ok')!.width).toBeCloseTo(88);
    expect(
      find(draw('hitError', state('normal', { params: { counts: false } })), 'counts'),
    ).toBeUndefined();
  });

  it('puts the mean error on the bar by its window', () => {
    // 3.4 ms of a 120 ms window on a bar of 264: 3.74 px right of the middle (144).
    expect(find<RectFrame>(draw('hitError'), 'mean-tick')!.x).toBeCloseTo(144 + 3.74 - 1.5, 1);
    const early = draw('hitError', state('normal', { values: { 'hitError.average': -120 } }));
    expect(find<RectFrame>(early, 'mean-tick')!.x).toBeCloseTo(12 - 1.5, 1);
  });
});

describe('the leaderboard', () => {
  /** The board's rows when `rows` are asked for (of a board of twelve players). */
  const rowsOf = (rows: number, more: Record<string, Value> = {}): GroupFrame[] => {
    const players = 12;
    const list = Array.from({ length: players }, (_, index) => ({
      rank: index + 1,
      name: index === 3 ? 'Player' : `Rival ${index}`,
      avatar: null,
      pp: 600 - index,
      score: 5_000_000 - index * 1000,
      'score.total': 5_000_000 - index * 1000,
      accuracy: 0.97,
      'combo.max': 900,
      'count.miss': 0,
      mods: index === 5 ? '' : 'HD',
      grade: 'A',
      'grade.colour': colourOfHex('#6fdc8c'),
      'accuracy.text': '97.00',
      live: index === 3,
    }));
    const board = find<GroupFrame>(
      draw(
        'leaderboard',
        state('normal', { values: { 'leaderboard.rows': list }, params: { rows, ...more } }),
      ),
      'rows',
    )!;
    return board.children as GroupFrame[];
  };

  it('shows the rows asked for, with the live row among them, and says how it is sorted', () => {
    expect(rowsOf(8)).toHaveLength(8);
    expect(rowsOf(3)).toHaveLength(3);
    const nodes = draw('leaderboard');
    expect(text(nodes, 'footer')).toBe('Sorted by score');
    const live = rowsOf(3).filter((row) => find(row.children, 'mark') !== undefined);
    expect(live).toHaveLength(1);
    // Without the website's leaderboard nothing is drawn.
    expect(draw('leaderboard', state('no-api'))).toEqual([]);
  });

  it('keeps a row 47 high until there are too many, then shrinks them to fit the box', () => {
    const rows = rowsOf(8);
    expect(rows.map((row) => row.y)).toEqual([0, 47, 94, 141, 188, 235, 282, 329]);
    const crowded = rowsOf(12);
    const step = crowded[1]!.y;
    expect(step).toBeCloseTo((400 - 24) / 12, 5);
    expect(crowded[11]!.y + step).toBeLessThanOrEqual(400 - 24 + 1e-9);
    const content = find<GroupFrame>(crowded[0]!.children, 'content')!;
    expect(content.scaleX).toBeCloseTo(step / 47, 5);
    expect(content.scaleY).toBeCloseTo(step / 47, 5);
  });

  it('writes a row’s columns, dims the rows that are not the play shown, and the mods only when there are some', () => {
    const [first] = rowsOf(8);
    expect(text(first!.children, 'name')).toBe('Rival 0');
    expect(text(first!.children, 'score')).toBe('5.0M');
    expect(text(first!.children, 'pp')).toBe('600pp');
    expect(text(first!.children, 'accuracy')).toBe('97.00%');
    // The whole row of another player is at the option's share, the play's row is whole.
    expect(find<GroupFrame>(first!.children, 'others')!.opacity).toBeCloseTo(0.55);
    expect(find<GroupFrame>(rowsOf(8)[3]!.children, 'others')!.opacity).toBe(1);
    // The sixth player has no mods: no tag.
    expect(find(rowsOf(8)[5]!.children, 'mods')).toBeUndefined();
    expect(find(first!.children, 'mods')).toBeDefined();
  });

  it('writes the gliding pp of the pp element in the play’s row, not the pp it is about to reach', () => {
    // The pp rose from 480 to 515.4 a tenth of a second ago: both numbers are on their way.
    const rise = { initial: 480, times: [9900], values: [515.4] };
    const live = state('normal', {
      values: {
        'leaderboard.rows': [
          {
            rank: 1,
            name: 'Player',
            avatar: null,
            pp: 515.4,
            score: 6_000_000,
            'score.total': 6_000_000,
            accuracy: 0.98,
            'combo.max': 400,
            'count.miss': 0,
            mods: '',
            grade: 'S',
            'grade.colour': colourOfHex('#f1c94a'),
            'accuracy.text': '98.00',
            live: true,
          },
        ],
      },
      tracks: { pp: rise },
    });
    const board = find<GroupFrame>(draw('leaderboard', live), 'rows')!;
    const row = text(board.children, 'pp');
    const element = text(draw('pp', live), 'value');
    expect(element).not.toBe('515');
    expect(row).toBe(`${element}pp`);
    // Once the glide is over both show the pp.
    expect(text(find<GroupFrame>(draw('leaderboard', live, 11_000), 'rows')!.children, 'pp')).toBe(
      '515pp',
    );
  });

  it('ranks by the raw pp while the play’s row writes the gliding one', () => {
    // The pp rose from 440 to 515.4 a tenth of a second ago, past a rival with 500pp. The rows
    // are ordered by the pp itself (the order is in the list the pack is given), so the play's
    // row is already above the rival; its text is the gliding number the pp element shows, which
    // has not reached 500 yet. A rank change is an event, the number a motion.
    const row = (name: string, pp: number, live: boolean, rank: number) => ({
      rank,
      name,
      avatar: null,
      pp,
      score: 6_000_000,
      'score.total': 6_000_000,
      accuracy: 0.98,
      'combo.max': 400,
      'count.miss': 0,
      mods: '',
      grade: 'S',
      'grade.colour': colourOfHex('#f1c94a'),
      'accuracy.text': '98.00',
      live,
    });
    const rise = { initial: 440, times: [9900], values: [515.4] };
    const at = state('normal', {
      values: { 'leaderboard.rows': [row('Player', 515.4, true, 1), row('Rival', 500, false, 2)] },
      tracks: { pp: rise },
    });
    const [first, second] = find<GroupFrame>(draw('leaderboard', at), 'rows')!
      .children as GroupFrame[];
    expect(text(first!.children, 'name')).toBe('Player');
    expect(first!.y).toBeLessThan(second!.y);
    const shown = Number.parseInt(text(first!.children, 'pp')!, 10);
    expect(shown).toBeLessThan(500);
    expect(text(second!.children, 'pp')).toBe('500pp');
  });

  it('can leave out the pictures and the footer', () => {
    const none = draw(
      'leaderboard',
      state('normal', { params: { avatars: false, footer: false } }),
    );
    expect(find(none, 'picture')).toBeUndefined();
    expect(find(none, 'footer')).toBeUndefined();
  });
});

describe('the keys', () => {
  it('give a key’s speed in half notes, or in quarter notes (half as much)', () => {
    expect(text(draw('keys'), 'speed-1')).toBe('180bpm');
    const quarter = draw('keys', state('normal', { params: { bpmUnit: 'quarter' } }));
    expect(text(quarter, 'speed-1')).toBe('90bpm');
    expect(text(quarter, 'speed-2')).toBe('45bpm');
    expect(text(draw('keys'), 'count-2')).toBe('724');
  });

  it('draw a block for each press on the trail, and none when the trail is off', () => {
    const blocks = (params: Record<string, Value>): number => {
      const nodes = draw('keys', state('normal', { params }));
      return (['blocks-1', 'blocks-2'] as const).reduce((total, id) => {
        const repeat = find<GroupFrame>(nodes, id);
        return total + (repeat === undefined ? 0 : repeat.children.length);
      }, 0);
    };
    // The twelve presses: six on each key, the oldest 4 s back (at 600 px/s that is off the trail).
    expect(blocks({})).toBeGreaterThan(0);
    expect(blocks({ trail: false })).toBe(0);
  });

  it('light the bar of the key that is down', () => {
    const bar = (id: string): RectFrame => find<RectFrame>(draw('keys'), id)!;
    expect(bar('bar-2').fill).toEqual(colourOfHex('#4aa3df'));
    expect(bar('bar-1').fill).toEqual(colourOfHex('#2c3036'));
  });
});

describe('the counters', () => {
  it('write the combo with the highest combo, and pop on an increase', () => {
    const nodes = draw('combo');
    expect(text(nodes, 'value')).toBe('412');
    expect(text(nodes, 'rest')).toBe(' / 520x');
    expect(text(draw('combo', state('normal', { params: { max: false } })), 'rest')).toBe('x');
    const events = { 'combo.increase': [{ time: 10_000, data: { value: 413 } }] };
    const scale = (at: number): number =>
      find<TextFrame>(
        frameIn(pack('combo'), state('normal'), ARC_THEME, 10_000 + at, events),
        'value',
      )!.scaleX;
    expect(scale(0)).toBeCloseTo(1.12);
    // Eased out: more than half way down from the pop at the middle of its time.
    expect(scale(75)).toBeLessThan(1.06);
    expect(scale(75)).toBeGreaterThan(1);
    expect(scale(150)).toBe(1);
  });

  it('flash the combo in the miss colour when it breaks, and settle back to the text colour', () => {
    const events = { 'combo.break': [{ time: 10_000, data: { lost: 412 } }] };
    const colour = (at: number) =>
      find<TextFrame>(
        frameIn(pack('combo'), state('normal'), ARC_THEME, 10_000 + at, events),
        'value',
      )!.colour;
    expect(colour(0)).toMatchObject({ r: 255, g: 107, b: 107 });
    expect(colour(600)).toMatchObject({ r: 240, g: 240, b: 240 });
  });

  it('write the pp and, after it, the pp as a full combo from here, or the unit alone', () => {
    const nodes = draw('pp');
    expect(text(nodes, 'value')).toBe('515');
    expect(text(nodes, 'rest')).toBe(' / 1,477pp');
    expect(text(draw('pp', state('normal', { params: { fc: false } })), 'rest')).toBe('pp');
    const none = draw('pp', state('no-performance'));
    expect(text(none, 'value')).toBe('—');
    expect(text(none, 'rest')).toBe('pp');
  });

  it('lean towards each other, under a rule in the accent', () => {
    const combo = find<PolygonFrame>(draw('combo'), 'plate')!;
    expect(combo.points).toEqual([14, 0, 240, 0, 226, 56, 0, 56]);
    const pp = find<PolygonFrame>(draw('pp'), 'plate')!;
    expect(pp.points).toEqual([0, 0, 226, 0, 240, 56, 14, 56]);
    expect(find<RectFrame>(draw('pp'), 'rule')).toMatchObject({ x: 0, width: 226, height: 3 });
    expect(find<RectFrame>(draw('combo'), 'rule')).toMatchObject({ x: 14, width: 226, height: 3 });
  });
});

describe('the strain graph', () => {
  it('dims what is not played yet, and marks where the play is', () => {
    const nodes = draw('strainGraph');
    // The graph is 132 high (the legend takes 30 of the 162) and 304 wide; the play is 0.46 along.
    // The position is held to the half pixel: 0.46 of 304 is 139.84, drawn at 140.
    expect(find<RectFrame>(nodes, 'dim')).toMatchObject({ x: 140, width: 164, height: 132 });
    expect(find<RectFrame>(nodes, 'marker')!.x).toBe(139);
    const plain = draw('strainGraph', state('normal', { params: { dim: false, legend: false } }));
    expect(find(plain, 'dim')).toBeUndefined();
    expect(find(plain, 'legend')).toBeUndefined();
  });
});
