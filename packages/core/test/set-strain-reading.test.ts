/**
 * The reading strain in the strain graphs of the five sets: Arc draws it as a third area with
 * its own legend entry, the sets with bars as the top segment of every bar, in the colour of the
 * `reading` option, and `showReading` takes it away again.
 */
import { describe, expect, it } from 'vitest';
import { ARC_TOKENS } from '../src/style-packs/builtin/sets/arc.ts';
import { ARCADE_TOKENS } from '../src/style-packs/builtin/sets/arcade.ts';
import { BLOCK_TOKENS } from '../src/style-packs/builtin/sets/block.ts';
import { HAIRLINE_TOKENS } from '../src/style-packs/builtin/sets/hairline.ts';
import type {
  GroupFrame,
  PolygonFrame,
  RectFrame,
  TextFrame,
} from '../src/style-packs/run/frame-types.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Item } from '../src/style-packs/run/values.ts';
import { find, setDrawing, state, text } from './set-pack-draw.ts';

/** Four sections; the play is at 0.4, between the second and the third. */
const SECTIONS: Item[] = [
  { x: 0.125, aim: 0.5, speed: 0.3, reading: 0.2, total: 0.8, readingPart: 0.2 },
  { x: 0.375, aim: 0.6, speed: 0.4, reading: 0.9, total: 1, readingPart: 0.4 },
  { x: 0.625, aim: 0.2, speed: 0.1, reading: 0.1, total: 0.5, readingPart: 0 },
  { x: 0.875, aim: 0.3, speed: 0.3, reading: 0.3, total: 0.6, readingPart: 0.6 },
];

const at = (params: Record<string, unknown> = {}) =>
  state('normal', {
    values: { strains: SECTIONS, 'strains.position': 0.4, 'strains.readingPeak': 0.9 },
    params: params as Record<string, never>,
  });

const BAR_SETS = [
  ['Block', BLOCK_TOKENS, '#ff3b30'],
  ['Arcade', ARCADE_TOKENS, '#ff3d3d'],
] as const;

describe.each(BAR_SETS)('the %s strain bars', (_name, tokens, readingColour) => {
  const { draw } = setDrawing(tokens);
  const children = (id: string, params?: Record<string, unknown>) =>
    (find<GroupFrame>(draw('strainGraph', at(params)), id)?.children ?? []) as RectFrame[];

  it('stand the reading segment on top of each bar, the height of its part of the total', () => {
    const whole = children('bars', { showReading: false });
    const bars = children('bars');
    const segments = children('reading-bars');
    expect(bars).toHaveLength(4);
    // The third section has no reading: no segment.
    expect(segments).toHaveLength(3);
    const parts = [0.2, 0.4, 0.6];
    const totals = [0.8, 1, 0.6];
    [0, 1, 3].forEach((section, i) => {
      const segment = segments[i]!;
      const bar = whole[section]!;
      expect(segment.x).toBe(bar.x);
      expect(segment.width).toBe(bar.width);
      expect(segment.y).toBe(bar.y);
      expect(segment.height).toBe(Math.round(bar.height * (parts[i]! / totals[i]!)));
    });
  });

  it('start a played bar where its reading segment ends, and keep a bar not played whole', () => {
    const whole = children('bars', { showReading: false });
    const bars = children('bars');
    const [first, second, last] = children('reading-bars');
    // Played (the play is at 0.4): the bar under the segment, edge to edge, down to the base.
    for (const [bar, segment, all] of [
      [bars[0]!, first!, whole[0]!],
      [bars[1]!, second!, whole[1]!],
    ] as const) {
      expect(bar.y).toBe(segment.y + segment.height);
      expect(bar.y + bar.height).toBe(all.y + all.height);
    }
    // Played without reading, and not played yet: the whole bar, as with the reading off.
    expect(bars[2]).toEqual(whole[2]);
    expect(bars[3]).toEqual(whole[3]);
    expect(last!.y).toBe(bars[3]!.y);
    // Not dimmed, every bar is played: the last one too is cut under its segment.
    const lit = children('bars', { dim: false });
    const litSegments = children('reading-bars', { dim: false });
    expect(lit[3]!.y).toBe(litSegments[2]!.y + litSegments[2]!.height);
  });

  it('draw the played part in the reading colour and the rest dimmed', () => {
    const [first, second, last] = children('reading-bars');
    expect(first!.fill).toEqual(colourOfHex(readingColour));
    expect(second!.fill).toEqual(colourOfHex(readingColour));
    expect(last!.fill).toMatchObject({ a: 0.4 });
    const lit = children('reading-bars', { dim: false });
    expect(lit.every((bar) => JSON.stringify(bar.fill) === JSON.stringify(first!.fill))).toBe(true);
  });

  it('take the colour of the reading option', () => {
    const [first] = children('reading-bars', { reading: colourOfHex('#00ff00') });
    expect(first!.fill).toEqual(colourOfHex('#00ff00'));
  });

  it('write the skills in the title, and drop the segments and the word when it is off', () => {
    const title = (frames: ReturnType<typeof draw>) => text(frames, 'title-skills')?.toLowerCase();
    expect(title(draw('strainGraph', at()))).toBe('aim + speed + reading');
    const off = draw('strainGraph', at({ showReading: false }));
    expect(find(off, 'reading-bars')).toBeUndefined();
    expect(title(off)).toBe('aim + speed');
  });

  it('draw each bar whole, from its top to the base, with the reading off', () => {
    const off = children('bars', { showReading: false });
    const segments = children('reading-bars');
    expect(off[0]!.y).toBe(segments[0]!.y);
    expect(new Set(off.map((bar) => bar.y + bar.height)).size).toBe(1);
  });
});

/** As many sections as the most bars, rising and falling, a third of each reading. */
const MANY: Item[] = Array.from({ length: 400 }, (_, i) => {
  const total = 0.05 + 0.95 * Math.abs(Math.sin(i * 0.37));
  return {
    x: (i + 0.5) / 400,
    aim: total,
    speed: total,
    reading: total,
    total,
    readingPart: total / 3,
  };
});

/** Twenty sections at the edges: no strain, all of it, no reading, a speck of it, only reading. */
const EDGES: Item[] = Array.from({ length: 20 }, (_, i) => {
  const total = [0, 1, 0.5, 0.001][i % 4]!;
  const readingPart = [0, 1e-4, total, total / 2, 1][Math.floor(i / 4)]! * (i < 16 ? 1 : total);
  return { x: (i + 0.5) / 20, aim: total, speed: total, reading: total, total, readingPart };
});

describe.each([
  ['Block', BLOCK_TOKENS],
  ['Hairline', HAIRLINE_TOKENS],
  ['Arcade', ARCADE_TOKENS],
] as const)('the %s strain bars at any count', (_name, tokens) => {
  const { draw } = setDrawing(tokens);
  const shape = tokens.strainGraph.shape;
  if (shape.kind !== 'bars') throw new Error('a set with bars');
  const { inset, gap } = shape;
  const HEIGHT = 162;
  const frames = (
    count: number,
    width: number,
    strains: Item[],
    params: Record<string, unknown> = {},
  ) =>
    draw(
      'strainGraph',
      state('normal', {
        box: { width, height: HEIGHT },
        values: { strains, 'strains.position': 0.5, 'strains.readingPeak': 1 },
        params: { bars: count, ...params },
      }),
    );
  const rects = (drawn: ReturnType<typeof draw>, id: string) =>
    (find<GroupFrame>(drawn, id)?.children ?? []) as RectFrame[];

  // The box the built-in layouts give the strain graph, another, and one of a fractional width.
  describe.each([304, 316, 305.5])('in a box %f wide', (boxWidth) => {
    // The slots share out the whole units of the chart.
    const chart = Math.floor(boxWidth - 2 * inset.x);
    // The fewest bars whose slot has no room for a bar two units wide and its gap: from there on
    // the bars touch.
    const solid = Math.floor(chart / (gap + 2)) + 1;
    it.each([20, 60, solid - 1, solid, 100, 120, 150, 199, 200])(
      'put every edge of %i bars on a whole unit, without overlap, inside the chart',
      (count) => {
        const drawn = frames(count, boxWidth, MANY);
        const bars = rects(drawn, 'bars');
        const segments = rects(drawn, 'reading-bars');
        // As many bars as asked for: none dropped when they get thin.
        expect(bars).toHaveLength(count);
        expect(segments).toHaveLength(count);
        const slot = chart / count;
        const touching = slot < gap + 2;
        expect(touching).toBe(count >= solid);
        const widthOf = (i: number) =>
          touching ? Math.round((i + 1) * slot) - Math.round(i * slot) : Math.floor(slot) - gap;
        for (const [i, bar] of bars.entries()) {
          const segment = segments[i]!;
          for (const value of [bar.x, bar.y, bar.width, bar.height, segment.y, segment.height]) {
            expect(Number.isInteger(value), `${value} of bar ${i}`).toBe(true);
          }
          expect(bar.x).toBe(inset.x + Math.round(i * slot));
          const width = widthOf(i);
          expect(bar.width).toBe(width);
          expect(width).toBeGreaterThanOrEqual(1);
          expect(segment.x).toBe(bar.x);
          expect(segment.width).toBe(width);
          if (i > 0) {
            const before = bars[i - 1]!;
            // Touching bars meet edge to edge: no overlap, no seam. Others keep a gap.
            if (touching) expect(bar.x).toBe(before.x + before.width);
            else expect(bar.x).toBeGreaterThanOrEqual(before.x + before.width + gap);
          }
          expect(bar.x + width).toBeLessThanOrEqual(inset.x + chart);
          expect(segment.y).toBeGreaterThanOrEqual(inset.y);
          expect(bar.y + bar.height).toBe(HEIGHT - inset.y);
          // The segment sits on the bar: never under it (played) or apart from its top (not played).
          expect(bar.y === segment.y || bar.y === segment.y + segment.height).toBe(true);
        }
      },
    );
  });

  it('give even the most bars a slot of more than a unit, the box being no narrower than its own', () => {
    const drawn = frames(200, 72, MANY);
    const bars = rects(drawn, 'bars');
    expect(bars).toHaveLength(200);
    for (const [i, bar] of bars.entries()) {
      expect(bar.width).toBeGreaterThanOrEqual(1);
      if (i > 0) expect(bar.x).toBe(bars[i - 1]!.x + bars[i - 1]!.width);
    }
  });

  it('keep a bar and a reading segment of any strain at least a unit high, inside the chart', () => {
    for (const params of [{}, { dim: false }, { showReading: false }]) {
      const drawn = frames(20, 304, EDGES, params);
      const bars = rects(drawn, 'bars');
      const segments = rects(drawn, 'reading-bars');
      const withReading = EDGES.filter((item) => (item.readingPart as number) > 0).length;
      expect(bars).toHaveLength(20);
      expect(segments).toHaveLength(params.showReading === false ? 0 : withReading);
      for (const bar of bars) {
        expect(bar.height).toBeGreaterThanOrEqual(0);
        expect(bar.y + bar.height).toBe(HEIGHT - inset.y);
      }
      // With the reading off, or not played yet, a bar of no strain is still a unit high.
      const whole = frames(20, 304, EDGES, { showReading: false });
      for (const bar of rects(whole, 'bars')) expect(bar.height).toBeGreaterThanOrEqual(1);
      for (const segment of segments) {
        expect(segment.height).toBeGreaterThanOrEqual(1);
        expect(segment.y + segment.height).toBeLessThanOrEqual(HEIGHT - inset.y);
      }
    }
  });
});

describe('the Hairline strain bars', () => {
  const { draw } = setDrawing(HAIRLINE_TOKENS);

  it('draw the reading segment in the accent', () => {
    const frames = draw('strainGraph', at());
    const [first] = find<GroupFrame>(frames, 'reading-bars')!.children as RectFrame[];
    expect(first!.fill).toEqual(find<RectFrame>(frames, 'playhead')!.fill);
    expect(text(frames, 'title-skills')?.toLowerCase()).toBe('aim + speed + reading');
  });
});

describe('the Arc strain graph', () => {
  const { draw } = setDrawing(ARC_TOKENS);

  it('draws reading as a third area after the speed, with its legend entry', () => {
    const frames = draw('strainGraph', at());
    const area = find<PolygonFrame>(frames, 'reading-area')!;
    expect(area).toBeDefined();
    expect(area.points).not.toEqual(find<PolygonFrame>(frames, 'speed-area')!.points);
    expect(text(frames, 'reading-name')).toBe('reading');
    expect(find<RectFrame>(frames, 'reading-swatch')!.fill).toEqual(colourOfHex('#ff6b6b'));
  });

  it('outlines the area in the reading colour, as the aim is, so it stands out from the speed', () => {
    const frames = draw('strainGraph', at());
    const line = find<PolygonFrame>(frames, 'reading-line')!;
    expect(line.stroke).toMatchObject({ width: 1.5, colour: colourOfHex('#ff6b6b') });
    expect(find<PolygonFrame>(frames, 'aim-line')!.stroke).toMatchObject({ width: 1.5 });
    expect(find(draw('strainGraph', at({ showReading: false })), 'reading-line')).toBeUndefined();
  });

  it('leaves the outline out when the reading never gets tall, and keeps the area', () => {
    const outline = (peak: number | null) =>
      find<PolygonFrame>(
        draw(
          'strainGraph',
          state('normal', { values: { ...at().values, 'strains.readingPeak': peak } }),
        ),
        'reading-line',
      );
    expect(outline(0.01)).toBeUndefined();
    expect(outline(0)).toBeUndefined();
    expect(outline(null)).toBeUndefined();
    expect(outline(0.02)).toBeDefined();
    expect(outline(0.8)).toBeDefined();
    const tiny = state('normal', { values: { ...at().values, 'strains.readingPeak': 0.01 } });
    expect(find(draw('strainGraph', tiny), 'reading-area')).toBeDefined();
  });

  it('puts the area at the height of the reading, 1 being the top of the graph', () => {
    // The graph is 132 high; a reading of 0.9 is 1 + 0.1 * 130 from the top.
    const area = find<PolygonFrame>(draw('strainGraph', at()), 'reading-area')!;
    const heights = area.points.filter((_, i) => i % 2 === 1);
    expect(heights.some((y) => Math.abs(y - (1 + (1 - 0.9) * 130)) < 1e-9)).toBe(true);
  });

  it('takes the colour of the reading option', () => {
    const swatch = find<RectFrame>(
      draw('strainGraph', at({ reading: colourOfHex('#00ff00') })),
      'reading-swatch',
    )!;
    expect(swatch.fill).toEqual(colourOfHex('#00ff00'));
  });

  it('leaves the area and the legend entry out when it is off', () => {
    const frames = draw('strainGraph', at({ showReading: false }));
    expect(find(frames, 'reading-area')).toBeUndefined();
    expect(find<TextFrame>(frames, 'reading-name')).toBeUndefined();
    expect(find(frames, 'aim-name')).toBeDefined();
  });
});
