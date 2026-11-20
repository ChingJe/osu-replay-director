/**
 * What the packs of the Arcade set draw as a function of their parameters and the play: the rows
 * of chips of the health, the picture that pulses with the beat with its outer ring in kiai, the
 * ranks on slanted blocks, the combo that bounces and, on a break, shakes with a red frame, the
 * slanted trail and round buttons of the keys, the slab rows of the leaderboard and the coloured
 * ticks of the hit error bar.
 */
import { describe, expect, it } from 'vitest';
import { ARCADE_TOKENS } from '../src/style-pack/builtin/sets/arcade.ts';
import { setManifests } from '../src/style-pack/builtin/sets/index.ts';
import type {
  EllipseFrame,
  FrameNode,
  GroupFrame,
  PolygonFrame,
  RectFrame,
  TextFrame,
} from '../src/style-pack/run/frame-types.ts';
import { colourOfHex } from '../src/style-pack/run/values.ts';
import { find, setDrawing, state, text } from './set-pack-draw.ts';
import { frameIn } from './set-pack-states.ts';

const { pack, draw } = setDrawing(ARCADE_TOKENS);

const hex = (value: string) => colourOfHex(value);
const ACCENT = hex('#c6f432');
const DANGER = hex('#ff3d3d');

/** The polygons of the chips of the health, in the order of the two rows. */
function chips(frames: readonly FrameNode[]): PolygonFrame[] {
  const row = (id: string): PolygonFrame[] =>
    (find<GroupFrame>(frames, id)?.children ?? []) as PolygonFrame[];
  return [...row('chips-left'), ...row('chips-right')];
}

/** The number of chips in the accent (or the danger colour) in a row: the lit ones. */
const lit = (row: readonly PolygonFrame[]): number =>
  row.filter((chip) => chip.fill !== null && 'a' in chip.fill && chip.fill.a === 1).length;

describe('the Arcade packs', () => {
  it('are named Arcade, one for each of the twelve elements, with a hard shadow on their text', () => {
    const manifests = setManifests(ARCADE_TOKENS);
    expect(manifests.map((manifest) => manifest.id).sort()).toEqual(
      [
        'accuracy',
        'bpm',
        'combo',
        'health',
        'hitError',
        'keys',
        'leaderboard',
        'playerInfo',
        'pp',
        'score',
        'stars',
        'strainGraph',
      ].map((type) => `builtin:${type}.arcade`),
    );
    for (const manifest of manifests) expect(manifest.name).toBe('Arcade');
    const score = find<TextFrame>(draw('score'), 'value')!;
    expect(score.shadow).toMatchObject({ x: 3, y: 3, blur: 0 });
  });

  it('have the defaults of the design', () => {
    const defaults = (type: string): Record<string, unknown> =>
      Object.fromEntries((pack(type).params ?? []).map((param) => [param.key, param.default]));
    expect(defaults('health')).toEqual({
      fill: 'accent',
      danger: '#ff3d3d',
      dangerAt: 30,
      track: '#000000',
      chips: 20,
      gap: 108,
    });
    expect(defaults('playerInfo')).toMatchObject({ pulse: true, shake: true, ranks: true });
    expect(defaults('score')).toEqual({ separator: 'space', shadow: true });
  });
});

describe('the health chips', () => {
  it('are two rows of twenty slanted chips that light from the middle outwards', () => {
    const frames = draw('health');
    const left = (find<GroupFrame>(frames, 'chips-left')?.children ?? []) as PolygonFrame[];
    const right = (find<GroupFrame>(frames, 'chips-right')?.children ?? []) as PolygonFrame[];
    expect(left).toHaveLength(20);
    expect(right).toHaveLength(20);
    // 72 % of twenty is fourteen lit chips on each side, counted from the middle: the first
    // fourteen of the left row (nearest the gap) and of the right.
    expect(lit(left)).toBe(14);
    expect(lit(right)).toBe(14);
    expect(left.slice(0, 14).every((chip) => chip.fill !== null)).toBe(true);
    expect(left[14]!.fill).toMatchObject({ r: 0, g: 0, b: 0, a: 0.6 });
    // The innermost chips stand against the gap of 108 px in the middle of the 1000 px box.
    expect(left[0]!.x + 22).toBeCloseTo(446, 5);
    expect(right[0]!.x).toBeCloseTo(554, 5);
    // A chip leans: its top edge starts 7 px in.
    expect(left[0]!.points.slice(0, 4)).toEqual([7, 0, 22, 0]);
  });

  it('turn to the low colour below the threshold, and have as many chips as the option says', () => {
    const low = draw('health', state('normal', { values: { hp: 0.2 } }));
    expect(lit(chips(low).slice(0, 20))).toBe(4);
    expect((chips(low)[0]!.fill as { r: number }).r).toBe(DANGER!.r);
    const few = draw('health', state('normal', { params: { chips: 10 } }));
    expect(chips(few)).toHaveLength(20);
    expect(lit(chips(few).slice(0, 10))).toBe(7);
    const none = draw('health', state('normal', { values: { hp: 0 } }));
    expect(lit(chips(none))).toBe(0);
  });
});

describe('the player', () => {
  const player = (at: { phase?: number; kiai?: boolean; pulse?: boolean; none?: boolean } = {}) =>
    draw(
      'playerInfo',
      state('normal', {
        values: {
          kiai: at.kiai ?? false,
          'beat.phase': at.none === true ? null : (at.phase ?? 0.4),
        },
        params: at.pulse === undefined ? {} : { pulse: at.pulse },
      }),
    );

  it('has a circular picture in a ring of the accent', () => {
    const frames = player();
    const ring = find<EllipseFrame>(frames, 'ring')!;
    expect(ring.stroke).toMatchObject({ width: 6, colour: ACCENT });
    expect(ring.width).toBe(70);
    expect(find<RectFrame>(frames, 'stand-in')!.radius).toEqual([32, 32, 32, 32]);
  });

  it('pulses with the beat: largest as the beat starts, back to its size at its end, still without a phase', () => {
    const scaleAt = (phase: number): number =>
      find<GroupFrame>(player({ phase }), 'avatar')!.scaleX;
    expect(scaleAt(0)).toBeCloseTo(1.06, 12);
    expect(scaleAt(0.5)).toBeCloseTo(1.03, 12);
    expect(scaleAt(0.999)).toBeCloseTo(1, 3);
    expect(find<GroupFrame>(player({ none: true }), 'avatar')!.scaleX).toBe(1);
    expect(find<GroupFrame>(player({ pulse: false }), 'avatar')!.scaleX).toBe(1);
  });

  it('has an outer ring only in kiai, that grows and fades over each beat', () => {
    expect(find(player({ kiai: false }), 'kiai-ring')).toBeUndefined();
    expect(find(player({ kiai: true, pulse: false }), 'kiai-ring')).toBeUndefined();
    expect(find(player({ kiai: true, none: true }), 'kiai-ring')).toBeUndefined();
    const at = (phase: number): EllipseFrame =>
      find<EllipseFrame>(player({ kiai: true, phase }), 'kiai-ring')!;
    expect(at(0).scaleX).toBeCloseTo(1, 12);
    expect(at(0).opacity).toBeCloseTo(1, 12);
    expect(at(0.5).scaleX).toBeCloseTo(1.075, 12);
    expect(at(0.5).opacity).toBeCloseTo(0.5, 12);
    // It stands just outside the picture's ring (radius 38) and is centred on the picture.
    expect(at(0).x + at(0).width / 2).toBeCloseTo(190, 12);
    expect(at(0).y + at(0).height / 2).toBeCloseTo(48, 12);
    expect(at(0).width / 2 + 1.5).toBeCloseTo(41, 12);
  });

  it('puts the ranks on slanted light blocks at either end, the country code after the first', () => {
    const frames = player();
    expect(text(frames, 'country-rank-text')).toBe('#3 XX');
    expect(text(frames, 'global-rank-text')).toBe('#12');
    expect(find<TextFrame>(frames, 'country-rank-text')!.colour).toEqual(hex('#000000'));
    expect(find<PolygonFrame>(frames, 'country-rank-block')!.fill).toEqual(hex('#ffffff'));
    const without = draw('playerInfo', state('normal', { params: { country: false } }));
    expect(text(without, 'country-rank-text')).toBe('#3');
    const noApi = draw('playerInfo', state('no-api'));
    expect(find(noApi, 'country-rank-text')).toBeUndefined();
    expect(find(noApi, 'global-rank-text')).toBeUndefined();
  });
});

describe('the top row', () => {
  it('writes the grade in the accent and the score with spaces', () => {
    const accuracy = draw('accuracy');
    expect(find<TextFrame>(accuracy, 'grade')!.colour).toEqual(ACCENT);
    expect(text(draw('score'), 'value')).toBe('6 369 594');
  });
});

describe('the combo', () => {
  const events = { 'combo.break': [{ time: 10_000, data: { lost: 412 } }] };
  const at = (after: number, withEvents = events) =>
    frameIn(pack('combo'), state('normal'), ARCADE_TOKENS.theme, 10_000 + after, withEvents);

  it('stands on a slanted plate with the mark in the accent after the number', () => {
    const frames = draw('combo');
    expect(text(frames, 'value')).toBe('412');
    expect(find<TextFrame>(frames, 'mark')).toMatchObject({ text: 'x', colour: ACCENT });
    expect(text(frames, 'rest')).toBe(' / 520x');
    expect(find<PolygonFrame>(frames, 'plate')!.points.slice(0, 2)).toEqual([16, 0]);
  });

  it('bounces on an increase, from 1.25 times its size back to 1', () => {
    const rise = { 'combo.increase': [{ time: 10_000, data: { value: 413 } }] };
    const scale = (after: number): number =>
      find<TextFrame>(at(after, rise as never), 'value')!.scaleX;
    expect(scale(0)).toBeCloseTo(1.25, 6);
    expect(scale(10)).toBeGreaterThan(1.1);
    expect(scale(400)).toBe(1);
  });

  it('shakes on a break, with the number red and a red frame that grows to the box and fades', () => {
    const shake = (after: number): number => find<GroupFrame>(at(after), 'numbers')!.x;
    expect(shake(0)).toBe(0);
    expect(shake(72)).toBeCloseTo(-12, 6);
    expect(shake(162)).toBeCloseTo(9, 6);
    expect(shake(252)).toBeCloseTo(-5, 6);
    expect(shake(400)).toBe(0);
    expect(find<TextFrame>(at(0), 'value')!.colour).toEqual(DANGER);
    const burst = (after: number): RectFrame => find<RectFrame>(at(after), 'burst')!;
    expect(burst(0).opacity).toBeCloseTo(1, 6);
    expect(burst(0).scaleX).toBeCloseTo(1, 6);
    expect(burst(445).opacity).toBeLessThan(0.01);
    expect(burst(445).scaleX).toBeGreaterThan(1.14);
    expect(burst(445).stroke).toMatchObject({ width: 4, colour: DANGER });
    // Before a break and long after it the frame is not seen.
    expect(find<RectFrame>(draw('combo'), 'burst')!.opacity).toBe(0);
    expect(burst(2000).opacity).toBe(0);
  });
});

describe('the keys', () => {
  it('lean their trail, put the speed on a slanted plate and the key on a round button', () => {
    const frames = draw('keys');
    const block = find<PolygonFrame>(frames, 'block-2')!;
    expect(block.points.slice(0, 2)).toEqual([7, 0]);
    expect(find<PolygonFrame>(frames, 'speed-block-1')!.fill).toEqual(hex('#111111'));
    expect(find(frames, 'bar-1')).toBeUndefined();
    expect(text(frames, 'speed-1')).toBe('180bpm');
    expect(text(frames, 'button-label-1')).toBe('K1');
    expect(text(frames, 'count-2')).toBe('724');
  });

  it('fill the button with the accent and shrink it while the key is down', () => {
    const frames = draw('keys');
    expect(find<GroupFrame>(frames, 'button-1')!.scaleX).toBe(1);
    expect(find<EllipseFrame>(frames, 'button-ring-1')!.fill).toEqual(hex('#111111'));
    expect(find<GroupFrame>(frames, 'button-2')!.scaleX).toBe(0.9);
    expect(find<EllipseFrame>(frames, 'button-ring-2')!.fill).toEqual(ACCENT);
    expect(find<TextFrame>(frames, 'button-label-2')!.colour).toEqual(hex('#000000'));
  });
});

describe('the leaderboard', () => {
  it('is slabs with the rank in a ring, the play’s in the accent with dark writing', () => {
    const frames = draw('leaderboard');
    const rows = (find<GroupFrame>(frames, 'rows')?.children ?? []) as GroupFrame[];
    expect(rows).toHaveLength(8);
    const slabOf = (row: GroupFrame): FrameNode => find(row.children, 'slab')!;
    const live = rows[3]!;
    expect((slabOf(live) as RectFrame).fill).toEqual(ACCENT);
    expect((slabOf(rows[0]!) as RectFrame).fill).toEqual(hex('#111111'));
    expect(find<TextFrame>(live.children, 'name')!.colour).toEqual(hex('#000000'));
    expect(find<TextFrame>(rows[0]!.children, 'name')!.colour).toEqual(hex('#ffffff'));
    expect(text(rows[0]!.children, 'rank')).toBe('1');
    expect(text(rows[0]!.children, 'mods-text')).toBe('HD');
    expect(text(live.children, 'pp')).toBe('515pp');
    expect(find<TextFrame>(rows[0]!.children, 'pp')!.shadow).toBeNull();
  });

  it('says how it is sorted under the rows, in capitals', () => {
    const footer = find<TextFrame>(draw('leaderboard'), 'footer')!;
    expect(footer.text).toBe('SORTED BY SCORE');
  });
});

describe('the hit error bar', () => {
  it('is a base with a tick at the edge of each window in the colour of the judgement', () => {
    const frames = draw('hitError');
    expect(find<RectFrame>(frames, 'base')).toMatchObject({ height: 3, fill: hex('#000000') });
    expect(find<RectFrame>(frames, 'tick-50-early')).toMatchObject({ x: 12, width: 4 });
    expect(find<RectFrame>(frames, 'tick-50-early')!.fill).toEqual(hex('#e8c23a'));
    expect(find<RectFrame>(frames, 'tick-100-late')!.fill).toEqual(hex('#7fdc8a'));
    expect(find<RectFrame>(frames, 'tick-300-early')!.fill).toEqual(hex('#ffffff'));
    expect(find<RectFrame>(frames, 'tick-50-late')!.x).toBeCloseTo(12 + 264 - 4, 6);
    for (const id of ['band-50', 'band-100', 'band-300', 'line']) {
      expect(find(frames, id)).toBeUndefined();
    }
  });

  it('writes the counts in the colour of their judgement', () => {
    const frames = draw('hitError');
    expect(find<TextFrame>(frames, 'miss-value')!.colour).toEqual(hex('#ff6b6b'));
    expect(find<TextFrame>(frames, 'ok-label')!.colour).toEqual(hex('#7fdc8a'));
  });
});

describe('the strain bars', () => {
  it('light the played bars in the accent over a white playhead', () => {
    const frames = draw('strainGraph');
    const bars = (find<GroupFrame>(frames, 'bars')?.children ?? []) as RectFrame[];
    expect(bars).toHaveLength(60);
    expect(bars[0]!.fill).toEqual(ACCENT);
    expect(bars[59]!.fill).toMatchObject({ r: 0, g: 0, b: 0, a: 0.6 });
    expect(find<RectFrame>(frames, 'playhead')!.fill).toEqual(hex('#ffffff'));
    expect(find<RectFrame>(frames, 'title-swatch')).toMatchObject({ width: 7, height: 7 });
    expect(find<RectFrame>(frames, 'title-swatch')!.fill).toEqual(ACCENT);
  });
});
