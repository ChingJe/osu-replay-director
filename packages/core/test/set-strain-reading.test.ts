/**
 * The reading strain in the strain graphs of the four sets: Arc draws it as a third area with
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
    const bars = children('bars');
    const segments = children('reading-bars');
    expect(bars).toHaveLength(4);
    // The third section has no reading: no segment.
    expect(segments).toHaveLength(3);
    const parts = [0.2, 0.4, 0.6];
    const totals = [0.8, 1, 0.6];
    [0, 1, 3].forEach((section, i) => {
      const bar = bars[section]!;
      const segment = segments[i]!;
      expect(segment.x).toBe(bar.x);
      expect(segment.width).toBe(bar.width);
      expect(segment.y).toBeCloseTo(bar.y, 9);
      expect(segment.height).toBeCloseTo(bar.height * (parts[i]! / totals[i]!), 9);
    });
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

  it('draw the bars alone as they were with the reading off', () => {
    const on = children('bars');
    const off = children('bars', { showReading: false });
    expect(off).toEqual(on);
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
