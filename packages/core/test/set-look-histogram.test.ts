import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import type { PlayRecord } from '../src/hud/play-record.ts';
import { HIT_ERROR_BINS, hitBinsAt, recordHitBins } from '../src/hud/hit-bins.ts';
import type { HitBinWindows } from '../src/hud/hit-bins.ts';
import {
  emptyBins,
  fullBins,
  moundBins,
  sampleBins,
} from '../src/style-folders/hit-bins-sample.ts';
import {
  LISTED_SET_MANIFESTS,
  SETS,
  VARIANT_MANIFESTS,
} from '../src/style-packs/builtin/sets/index.ts';
import { FrameScope } from '../src/style-packs/run/frame-scope.ts';
import { evaluateFrame } from '../src/style-packs/run/frame.ts';
import type {
  FrameNode,
  GroupFrame,
  PolygonFrame,
  RectFrame,
  TextFrame,
} from '../src/style-packs/run/frame-types.ts';
import { PackPlayData } from '../src/style-packs/run/play-data.ts';
import { compilePack } from '../src/style-packs/run/program.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Colour, Item, Value } from '../src/style-packs/run/values.ts';
import type { StyleNode, StylePackManifest } from '../src/style-packs/types.ts';
import { STYLE_PACK_LIMITS } from '../src/styles/style-pack-limits.ts';
import type { LookId } from '../src/theme/looks.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { themeValues } from './builtin-pack-fixtures.ts';
import { fontCombinations, spacedTheme } from './look-spacing.ts';
import { colourAt, contrast, paintedOf, pointsOf, textPoints, toFrame } from './painted-frame.ts';
import type { Painted, Rgb } from './painted-frame.ts';
import { find, state, text } from './set-pack-draw.ts';
import { frameIn } from './set-pack-states.ts';
import type { PackState } from './set-pack-states.ts';
import { MEASURER } from './style-pack-run-fixtures.ts';

const ARC = VARIANT_MANIFESTS.find(({ id }) => id === 'builtin:hitError.arc-histogram')!;

type BarColour = 'judged' | 'text' | 'accent';

interface Look {
  readonly id: LookId;
  readonly bars: {
    readonly x: number;
    readonly width: number;
    readonly base: number;
    readonly tallest: number;
    readonly least: number;
    /** What a bar is narrower than its share, or how wide it is itself. */
    readonly gap: number;
    readonly own?: number;
  };
  readonly colour: BarColour;
  /** Whether each bar has a line at its top at all times, which the newest hit only brightens. */
  readonly topped?: true;
  readonly cells: { readonly x: number; readonly widths: readonly number[] };
  /** The nodes the windows are read from, 50 to 100 to 300 to 300 to 100 to 50. */
  readonly windows: 'bands' | 'ticks';
  /** Which ticks are in the colour of the text, not of their judgement. */
  readonly textTicks?: readonly (50 | 100 | 300)[];
  readonly dividers: { readonly y0: number; readonly y1: number } | null;
  readonly mean: readonly string[];
}

const LOOKS: readonly Look[] = [
  {
    id: 'block',
    bars: { x: 12, width: 264, base: 34, tallest: 13, least: 2, gap: 1 },
    colour: 'judged',
    cells: { x: 0, widths: [72, 72, 72, 72] },
    windows: 'bands',
    dividers: null,
    mean: ['mean', 'mean-edge'],
  },
  {
    id: 'hairline',
    bars: { x: 12, width: 264, base: 35, tallest: 14, least: 2, gap: 0, own: 3 },
    colour: 'text',
    cells: { x: 12, widths: [66, 58, 82, 58] },
    windows: 'ticks',
    textTicks: [50, 100, 300],
    dividers: { y0: 41, y1: 53 },
    mean: ['mean', 'mean-edge'],
  },
  {
    id: 'arcade',
    bars: { x: 12, width: 264, base: 35, tallest: 14, least: 3, gap: 2 },
    colour: 'judged',
    cells: { x: 12, widths: [66, 58, 78, 62] },
    windows: 'ticks',
    textTicks: [300],
    dividers: { y0: 42, y1: 53 },
    mean: ['mean', 'mean-edge'],
  },
  {
    id: 'riso',
    bars: { x: 12, width: 260, base: 31, tallest: 11, least: 2, gap: 1.6 },
    colour: 'text',
    cells: { x: 12, widths: [63, 56, 82, 59] },
    windows: 'bands',
    dividers: null,
    mean: ['mean', 'mean-edge', 'mean-tip', 'mean-tip-edge'],
  },
  {
    id: 'visor',
    bars: { x: 14, width: 260, base: 34, tallest: 13, least: 2, gap: 1 },
    colour: 'accent',
    topped: true,
    cells: { x: 12, widths: [68, 60, 76, 60] },
    windows: 'ticks',
    dividers: null,
    mean: ['mean', 'mean-edge', 'mean-tip', 'mean-tip-edge'],
  },
  {
    id: 'facet',
    bars: { x: 12, width: 264, base: 34, tallest: 14, least: 2.5, gap: 1.4 },
    colour: 'judged',
    cells: { x: 12, widths: [66, 58, 79, 61] },
    windows: 'bands',
    dividers: { y0: 42, y1: 52 },
    mean: ['mean', 'mean-edge', 'mean-tip'],
  },
];

const HISTOGRAMS = LOOKS.map((look) => ({
  ...look,
  tokens: SETS.find((tokens) => tokens.id === look.id)!,
  manifest: VARIANT_MANIFESTS.find(
    (manifest) => manifest.id === `builtin:hitError.${look.id}-histogram`,
  )!,
}));

const histogramOf = (id: LookId) => HISTOGRAMS.find((look) => look.id === id)!;

function play(
  bins: readonly Item[] | null,
  values: Record<string, Value> = {},
  params: PackState['params'] = {},
): PackState {
  return state('normal', {
    values: { 'hitError.bins': bins as unknown as Value, ...values },
    params: { ...params },
  });
}

const OD = {
  0: { hit300: 80, hit100: 140, hit50: 200 },
  5: { hit300: 50, hit100: 100, hit50: 150 },
  10: { hit300: 20, hit100: 60, hit50: 100 },
} as const;

/** A play that has just had hits of `offsets`, at clock rate `rate`. */
function hitsOf(offsets: readonly number[], windows: HitBinWindows, rate = 1): PackState {
  const hits = offsets.map((offset, index) => ({ time: 100 * index, offset, result: 300 }));
  const record = { hits, hitBins: recordHitBins(hits as never, windows), clockRate: rate };
  const bins = hitBinsAt(record as unknown as PlayRecord, 100 * (offsets.length - 1));
  return play(bins as unknown as Item[], {
    'hitWindow.great': windows.hit300,
    'hitWindow.ok': windows.hit100,
    'hitWindow.meh': windows.hit50,
    'hitError.average': offsets.reduce((sum, offset) => sum + offset, 0) / offsets.length,
  });
}

const DIGITS = {
  'count.ok': 8888,
  'count.meh': 8888,
  'count.miss': 8888,
  'count.sliderBreak': 8888,
  'hitError.unstableRate': 8888,
} as const;

const SITUATIONS: readonly (readonly [string, PackState])[] = [
  ['a usual play', play(moundBins())],
  ['no hits yet', play(emptyBins(), { 'hitError.average': null, 'hitError.unstableRate': null })],
  ['every bar as high as can be', play(fullBins(), { ...DIGITS, 'hitError.average': 0 })],
  ['one hit', hitsOf([3], OD[5])],
  ['all hits in one bin', hitsOf(new Array<number>(40).fill(1), OD[5])],
  ['hits at both ends of the window', hitsOf([-150, 150, -150, 150], OD[5])],
  ['a play of OD 0', hitsOf([-190, -60, 0, 5, 70, 130], OD[0])],
  ['a play of OD 10', hitsOf([-95, -30, 0, 5, 15, 45], OD[10])],
  ['a play with DT', hitsOf([-95, -30, 0, 5, 15, 45], OD[10], 1.5)],
];

interface Bounds {
  readonly x0: number;
  readonly x1: number;
  readonly y0: number;
  readonly y1: number;
}

function boundsOf({ node, map }: Painted): Bounds {
  const corners =
    node.type === 'polygon'
      ? pointsOf(node.points)
      : ([
          [0, 0],
          [(node as RectFrame).width, (node as RectFrame).height],
        ] as const);
  const points = corners.map((corner) => toFrame(map, corner));
  const [xs, ys] = [points.map(([x]) => x), points.map(([, y]) => y)];
  const line = node.type === 'polygon' ? (node.stroke?.width ?? 0) / 2 : 0;
  return {
    x0: Math.min(...xs) - line,
    x1: Math.max(...xs) + line,
    y0: Math.min(...ys) - line,
    y1: Math.max(...ys) + line,
  };
}

/** Where the capitals or the digits of the text `id` end, with the 4 % a round one reaches lower. */
function lettersEnd(nodes: readonly FrameNode[], id: string): number {
  const { node, map } = paintedOf(nodes).find((painted) => painted.node.id === id)!;
  const { ascent, descent } = node as TextFrame;
  return toFrame(map, [0, (ascent - descent) / 2 + 0.04 * (ascent + descent)])[1];
}

const shapesOf = (nodes: readonly FrameNode[], ids: readonly string[]): Painted[] =>
  paintedOf(nodes).filter(({ node, opacity }) => ids.includes(node.id ?? '') && opacity > 0);

const barsOf = (nodes: readonly FrameNode[]): (Bounds & { readonly fill: Colour })[] =>
  shapesOf(nodes, ['bar']).map((bar) => ({
    ...boundsOf(bar),
    fill: (bar.node as RectFrame | PolygonFrame).fill as Colour,
  }));

const without = (nodes: readonly FrameNode[], ids: readonly string[]): FrameNode[] =>
  nodes.flatMap<FrameNode>((node) =>
    ids.includes(node.id ?? '')
      ? []
      : node.type === 'group'
        ? [{ ...node, children: without(node.children, ids) }]
        : [node],
  );

const rgb = ({ r, g, b }: Colour): Rgb => [r, g, b];

const turned = (theme: Readonly<ComponentTheme>): ComponentTheme => ({
  ...theme,
  colours: { ...theme.colours, text: theme.colours.surface, surface: theme.colours.text },
});

/** The theme with its accent set to white, black, the text, the surface and what it was, by name. */
const accented = (theme: Readonly<ComponentTheme>): (readonly [string, ComponentTheme])[] =>
  Object.entries({
    white: '#ffffff',
    black: '#000000',
    text: theme.colours.text,
    surface: theme.colours.surface.slice(0, 7),
    own: theme.accent,
  }).map(([name, accent]) => [`accent ${name}`, { ...theme, accent }]);

const accentOfText = (theme: Readonly<ComponentTheme>): ComponentTheme => ({
  ...theme,
  accent: theme.colours.text,
});

/** How many shapes the most a frame of `nodes` can expand to. */
const shapeCount = (nodes: readonly StyleNode[]): number =>
  nodes.reduce((sum: number, node) => {
    const inside = [
      ...((node.children as StyleNode[] | undefined) ?? []),
      ...(node.item === undefined ? [] : [node.item as StyleNode]),
    ];
    return sum + (node.type === 'repeat' ? Number(node.max) : 1) * (1 + shapeCount(inside));
  }, 0);

/** One clip that is drawn again and again, as the studio does: its program and scope are kept. */
function clipOf(manifest: StylePackManifest, theme: Readonly<ComponentTheme>, meanLine = true) {
  const hits = Array.from({ length: 60 }, (_, index) => ({
    time: index * 30,
    offset: 60 * Math.sin(index * 2.4),
    result: 300,
  }));
  const record = { hits, hitBins: recordHitBins(hits as never, OD[5]), clockRate: 1 };
  const program = compilePack(manifest);
  const scope = new FrameScope(program.vars);
  scope.params = new Map<string, Value>([
    ['meanLine', meanLine],
    ['counts', true],
    ['ink', colourOfHex(theme.colours.text)],
  ]);
  scope.theme = new Map(Object.entries(themeValues(theme)));
  scope.box = { width: manifest.box.width, height: manifest.box.height };
  scope.play = new PackPlayData(1, new Map(), new Map(), null, new Map(), new Map(), null);
  return (time: number): FrameNode[] => {
    scope.time = time;
    scope.values = new Map<string, Value>([
      ['time', time],
      ['progress.total', 60_000],
      ['hitError.bins', hitBinsAt(record as unknown as PlayRecord, time) as unknown as Value],
      ['hitError.average', 40 * Math.sin(time / 300)],
      ['hitError.unstableRate', 90 + time / 100],
      ['hitWindow.great', OD[5].hit300],
      ['hitWindow.ok', OD[5].hit100],
      ['hitWindow.meh', OD[5].hit50],
      ['count.ok', Math.floor(time / 100)],
      ['count.meh', 0],
      ['count.miss', 0],
      ['count.sliderBreak', 0],
    ]);
    scope.beginFrame();
    const base = { colour: colourOfHex('#ffffff')!, font: 'body', size: 16, weight: 400 } as const;
    return structuredClone(evaluateFrame(program, scope, MEASURER, base));
  };
}

it('is there in every look', () => {
  const ids = VARIANT_MANIFESTS.map(({ id }) => id).filter((id) => id.endsWith('-histogram'));
  expect(ids).toEqual(SETS.map(({ id }) => `builtin:hitError.${id}-histogram`));
});

describe.each(HISTOGRAMS)('the $id histogram', ({ tokens, manifest, bars, ...look }) => {
  const { theme } = tokens;
  const draw = (at: PackState, drawnIn: Readonly<ComponentTheme> = theme): FrameNode[] =>
    frameIn(manifest, at, drawnIn);
  const cell = bars.width / HIT_ERROR_BINS;
  const middle = bars.x + bars.width / 2;

  it('is listed after the look’s own hit error, with the options of Arc’s and few shapes', () => {
    expect(manifest.name).toBe(`${tokens.name}: Histogram`);
    expect((manifest.params ?? []).filter(({ key }) => key !== 'ink')).toEqual(ARC.params);
    expect(manifest.box).toEqual(ARC.box);
    const ids = LISTED_SET_MANIFESTS.filter(({ type }) => type === 'hitError').map(({ id }) => id);
    expect(ids.indexOf(manifest.id)).toBe(ids.indexOf(`builtin:hitError.${tokens.id}`) + 1);
    expect(shapeCount(manifest.root)).toBeLessThanOrEqual(STYLE_PACK_LIMITS.primitives);
  });

  it.each(SITUATIONS)('draws one bar for each bin with hits: %s', (_, at) => {
    const bins = (at.values!['hitError.bins'] as unknown as Item[])
      .map((bin, index) => ({ bin, index }))
      .filter(({ bin }) => (bin.count as number) > 0);
    const drawn = barsOf(draw(at));
    expect(drawn).toHaveLength(bins.length);
    const { great, ok, meh } = theme.colours.judgement;
    for (const [nth, { bin, index }] of bins.entries()) {
      const bar = drawn[nth]!;
      const inset = bars.own === undefined ? bars.gap / 2 : (cell - bars.own) / 2;
      expect(bar.x0).toBeCloseTo(bars.x + index * cell + inset, 5);
      expect(bar.x1 - bar.x0).toBeCloseTo(cell - 2 * inset, 5);
      expect(bar.y1).toBeCloseTo(bars.base, 5);
      const height = Math.max(bars.least, (bin.height as number) * bars.tallest);
      expect(bar.y1 - bar.y0).toBeCloseTo(height, 5);
      const judged = bin.result === 300 ? great : bin.result === 100 ? ok : meh;
      const wanted = { judged, text: theme.colours.text, accent: theme.accent }[look.colour];
      expect(rgb(bar.fill)).toEqual(rgb(colourOfHex(wanted)!));
    }
  });

  it('draws no bar without a hit, nor without a record of the play', () => {
    for (const bins of [emptyBins(), null]) {
      const nodes = draw(play(bins, { 'hitError.average': null }));
      expect(shapesOf(nodes, ['bar', 'lit', 'back', ...look.mean])).toEqual([]);
    }
  });

  it('lights the newest hit’s bar, less as it gets older', () => {
    const lit = (amount: number): FrameNode[] =>
      draw(play(sampleBins([0, 0, 3, 6, 2], { bin: 3, amount })));
    const tops = (nodes: FrameNode[]): Painted[] => shapesOf(nodes, ['lit']);
    if (look.topped === true) {
      const accent = rgb(colourOfHex(theme.accent)!);
      const colours = (amount: number): Rgb[] =>
        tops(lit(amount)).map(({ node }) => rgb((node as RectFrame).fill as Colour));
      expect(colours(0)).toEqual([accent, accent, accent]);
      expect(colours(1)).toEqual([accent, rgb(colourOfHex(theme.colours.text)!), accent]);
      return;
    }
    expect(tops(lit(0))).toEqual([]);
    for (const amount of [0.5, 1]) {
      const [top, ...others] = tops(lit(amount));
      expect(others).toEqual([]);
      expect(top!.opacity).toBe(amount);
      const [at, bar] = [boundsOf(top!), barsOf(lit(amount))[1]!];
      expect([at.x0, at.y0]).toEqual([bar.x0, bar.y0]);
      expect(at.y1).toBeLessThanOrEqual(bar.y1);
    }
  });

  it.each([OD[0], OD[5], OD[10]])('puts the edges of the windows where they are: %o', (windows) => {
    const nodes = draw(hitsOf([0], windows));
    const shares = [windows.hit100 / windows.hit50, windows.hit300 / windows.hit50];
    const wanted = [-1, -shares[0]!, -shares[1]!, shares[1]!, shares[0]!, 1];
    const at =
      look.windows === 'bands'
        ? ['band-50', 'band-100', 'band-300']
            .flatMap((id) => {
              const { x0, x1 } = boundsOf(shapesOf(nodes, [id])[0]!);
              return [x0, x1];
            })
            .sort((a, b) => a - b)
        : ['50-early', '100-early', '300-early', '300-late', '100-late', '50-late'].map((id) => {
            const { x0, x1 } = boundsOf(shapesOf(nodes, [`tick-${id}`])[0]!);
            return (x0 + x1) / 2;
          });
    // Arcade's outer marks stand inside the ends of the line.
    const inside = look.id === 'arcade' ? 2 : 0;
    wanted.forEach((share, index) => {
      const x = middle + (share * bars.width) / 2;
      expect(at[index]).toBeCloseTo(x + (index === 0 ? inside : index === 5 ? -inside : 0), 5);
    });
  });

  it('colours the windows by their judgement', () => {
    const { great, ok, meh } = theme.colours.judgement;
    const fillOf = (id: string): Rgb =>
      rgb((shapesOf(draw(play(moundBins())), [id])[0]!.node as RectFrame).fill as Colour);
    const wanted =
      look.windows === 'bands'
        ? { 'band-300': great, 'band-100': ok, 'band-50': meh }
        : Object.fromEntries(
            (
              [
                [300, great],
                [100, ok],
                [50, meh],
              ] as const
            ).flatMap(([window, judged]) =>
              ['early', 'late'].map((side) => [
                `tick-${window}-${side}`,
                look.textTicks?.includes(window) === true ? theme.colours.text : judged,
              ]),
            ),
          );
    for (const [id, colour] of Object.entries(wanted)) {
      expect(fillOf(id), id).toEqual(rgb(colourOfHex(colour)!));
    }
  });

  it('puts the lines between the counts where a cell starts', () => {
    const lines = shapesOf(draw(play(moundBins())), ['divider-1', 'divider-2', 'divider-3']);
    let end = look.cells.x;
    const starts = look.cells.widths.slice(0, 3).map((width) => (end += width));
    expect(lines.map((line) => boundsOf(line))).toEqual(
      look.dividers === null
        ? []
        : starts.map((x) => ({ x0: x - 0.5, x1: x + 0.5, ...look.dividers! })),
    );
  });

  it('draws the mean where it is and never outside the bars, and the four counts', () => {
    for (const [average, share] of [
      [-500, -1],
      [-30, -0.25],
      [0, 0],
      [90, 0.75],
      [500, 1],
    ] as const) {
      const nodes = draw(
        play(moundBins(), { ...DIGITS, 'hitError.average': average, 'hitWindow.meh': 120 }),
      );
      for (const mark of shapesOf(nodes, look.mean)) {
        const { x0, x1 } = boundsOf(mark);
        expect((x0 + x1) / 2, String(mark.node.id)).toBeCloseTo(
          middle + (share * bars.width) / 2,
          5,
        );
      }
      expect(['ok', 'meh', 'miss', 'break'].map((id) => text(nodes, `${id}-value`))).toEqual(
        new Array<string>(4).fill('8888'),
      );
    }
  });

  it.each([
    ['its own accent', theme],
    ['the accent of the text, which gives the mean an edge', accentOfText(theme)],
  ])(
    'leaves out the mean or the counts with the option off, and nothing else: %s',
    (_, drawnIn) => {
      const at = play(moundBins(), { 'hitError.average': 60 });
      const all = draw(at, drawnIn);
      for (const id of ['mean', 'counts']) expect(find(all, id), id).toBeDefined();
      expect(draw({ ...at, params: { meanLine: false } }, drawnIn)).toEqual(
        without(all, look.mean),
      );
      expect(draw({ ...at, params: { counts: false } }, drawnIn)).toEqual(without(all, ['counts']));
    },
  );

  it('draws the same frame after a seek back as while playing, and as a clip beside it', () => {
    const [clip, other] = [clipOf(manifest, theme), clipOf(manifest, theme, false)];
    const times = Array.from({ length: 60 }, (_, index) => index * 30);
    const otherBefore = times.map(other);
    const forward = times.map(clip);
    expect(times.toReversed().map(clip).toReversed()).toEqual(forward);
    expect(new Set(forward.map((nodes) => JSON.stringify(nodes))).size).toBeGreaterThan(50);
    expect(times.map(other)).toEqual(otherBefore);
    expect(otherBefore).not.toEqual(forward);
  });

  it('keeps the title clear and four digits in their cells, in every font and letter spacing', () => {
    const marks = ['bar', 'back', 'lit', ...look.mean];
    const edges = [look.cells.x];
    for (const width of look.cells.widths) edges.push(edges.at(-1)! + width);
    const moments = [-150, 0, 40, 150].map((average) =>
      play(fullBins(), { ...DIGITS, 'hitError.average': average }),
    );
    for (const [name, fonts] of fontCombinations(theme.fonts)) {
      const measurer = fontMeasurer(fonts);
      for (const spacing of [theme.text.letterSpacing, 0.5]) {
        const where = `${name} ${spacing}`;
        for (const at of moments) {
          const drawnIn = spacedTheme(accentOfText(theme), fonts, spacing);
          const nodes = draw({ ...at, measurer }, drawnIn);
          const { texts, violations } = checkTextBoxes(nodes, manifest.box, measurer, fonts);
          expect(violations, where).toEqual([]);
          const shapes = shapesOf(nodes, marks).map((shape) => ({
            id: shape.node.id,
            ...boundsOf(shape),
          }));
          expect(shapes.length).toBeGreaterThan(HIT_ERROR_BINS);
          for (const id of ['early', 'late', 'ur-label', 'ur-value']) {
            const { x0, x1 } = texts.find((drawn) => drawn.id === id)!;
            const bottom = lettersEnd(nodes, id);
            const touching = shapes.filter(
              (shape) => shape.x0 < x1 && shape.x1 > x0 && shape.y0 < bottom,
            );
            expect(touching, `${where} ${id} ends at ${bottom}`).toEqual([]);
          }
          for (const [index, id] of ['ok', 'meh', 'miss', 'break'].entries()) {
            const [label, value] = ['label', 'value'].map((part) =>
              texts.find((drawn) => drawn.id === `${id}-${part}`)!,
            );
            expect(value!.text).toBe('8888');
            expect(label!.x0, `${where} ${id}`).toBeGreaterThanOrEqual(edges[index]!);
            expect(value!.x1, `${where} ${id}`).toBeLessThanOrEqual(edges[index + 1]!);
          }
        }
      }
    }
  });

  it('shows the bars on what is behind them, with light and with dark text', () => {
    for (const drawnIn of [theme, turned(theme)]) {
      // Hairline and Visor have no plate: the picture is as dark or light as the theme's surface.
      const background = rgb(colourOfHex(drawnIn.colours.surface.slice(0, 7))!);
      const nodes = draw(play(sampleBins(new Array<number>(21).fill(5))), drawnIn);
      const painted = paintedOf(without(nodes, ['mean', 'mean-edge', 'mean-tip']));
      for (const { x0, x1, y0 } of barsOf(nodes)) {
        const x = (x0 + x1) / 2;
        const bar = colourAt(painted, background, [x, y0 + 1]);
        const above = colourAt(painted, background, [x, y0 - 0.5]);
        expect(contrast(bar, above), drawnIn.colours.text).toBeGreaterThanOrEqual(2);
      }
    }
  });

  describe.each(
    [theme, turned(theme)].flatMap((base) =>
      accented(base).map(
        ([name, drawnIn]) => [`${name}, text ${drawnIn.colours.text}`, drawnIn] as const,
      ),
    ),
  )('with %s', (_, drawnIn) => {
    const background = rgb(colourOfHex(drawnIn.colours.surface.slice(0, 7))!);

    it.each([
      ['on the bars', new Array<number>(HIT_ERROR_BINS).fill(5)],
      ['where no bar is', [5]],
    ])('shows the mean %s', (_where, counts) => {
      const seen: { average: number; contrast: number }[] = [];
      for (let average = -100; average <= 119; average += 1.5) {
        const at = play(sampleBins(counts), { 'hitError.average': average });
        const nodes = draw(at, drawnIn);
        const painted = paintedOf(nodes);
        const { x0, x1 } = boundsOf(shapesOf(nodes, ['mean'])[0]!);
        const colour = (x: number): Rgb =>
          colourAt(painted, background, [x, bars.base - bars.tallest / 2 + 0.6]);
        const line = colour((x0 + x1) / 2);
        for (const beside of [x0 - 0.5, x1 + 0.5]) {
          seen.push({ average, contrast: contrast(line, colour(beside)) });
        }
      }
      expect(seen.filter((one) => one.contrast < 2)).toEqual([]);
    });

    it('shows which bar the newest hit is in', () => {
      for (let bin = 0; bin < HIT_ERROR_BINS; bin++) {
        const counts = new Array<number>(HIT_ERROR_BINS).fill(5);
        const [plain, lit] = [0, 1].map((amount) => {
          const nodes = draw(
            play(sampleBins(counts, { bin, amount }), { 'hitError.average': null }),
            drawnIn,
          );
          const { x0, x1, y0 } = barsOf(nodes)[bin]!;
          return colourAt(paintedOf(nodes), background, [(x0 + x1) / 2, y0 + 1]);
        }) as [Rgb, Rgb];
        // The looks' own themes go down to 1.47.
        expect(contrast(lit, plain), `bin ${bin} against the bar`).toBeGreaterThanOrEqual(1.4);
        expect(contrast(lit, background), `bin ${bin} against the plate`).toBeGreaterThanOrEqual(
          1.4,
        );
      }
    });
  });

  it('can read the names and the numbers of the counts, with light and with dark text', () => {
    for (const drawnIn of [theme, turned(theme)]) {
      const background = rgb(colourOfHex(drawnIn.colours.surface.slice(0, 7))!);
      for (const count of [0, 7]) {
        const counts = Object.fromEntries(
          Object.keys(DIGITS)
            .filter((key) => key.startsWith('count.'))
            .map((key) => [key, count]),
        );
        const painted = paintedOf(draw(play(moundBins(), counts), drawnIn));
        for (const id of ['ok', 'meh', 'miss', 'break'].flatMap((name) => [
          `${name}-label`,
          `${name}-value`,
        ])) {
          const at = painted.findIndex(({ node }) => node.id === id && node.type === 'text');
          const { node, map } = painted[at]!;
          const words = node as TextFrame;
          const ink = rgb(words.colour as Colour);
          const under = textPoints(words).map((point) =>
            words.plate == null
              ? colourAt(painted.slice(0, at), background, toFrame(map, point))
              : rgb(words.plate.fill as Colour),
          );
          const { outline } = words;
          // Visor's letters have an edge all round, which shows them where the picture does not.
          const edge = outline === undefined ? 1 : contrast(ink, rgb(outline.colour));
          const least = Math.max(edge, Math.min(...under.map((ground) => contrast(ink, ground))));
          expect(least, `${drawnIn.colours.text} ${count} ${id}`).toBeGreaterThanOrEqual(
            look.id === 'hairline' ? 2 : 4,
          );
        }
      }
    }
  });
});

it('gives Block’s counts their colour only once something is counted', () => {
  const { manifest, tokens } = histogramOf('block');
  const fills = (values: Record<string, Value>): Colour[] =>
    ['ok', 'meh', 'miss', 'break'].map(
      (id) =>
        find<RectFrame>(frameIn(manifest, play(moundBins(), values), tokens.theme), `${id}-block`)!
          .fill as Colour,
    );
  const { ok, meh, miss } = tokens.theme.colours.judgement;
  const rest = '#26262a';
  const none = { 'count.ok': 0, 'count.meh': 0, 'count.miss': 0, 'count.sliderBreak': 0 };
  expect(fills(none)).toEqual([rest, rest, rest, rest].map(colourOfHex));
  expect(fills({ ...none, 'count.meh': 1 })).toEqual([rest, meh, rest, rest].map(colourOfHex));
  expect(fills(DIGITS)).toEqual([ok, meh, miss, tokens.palette.neutral].map(colourOfHex));
});

it('cuts Arcade’s bars every 4 px in the colour of the plate', () => {
  const { manifest, tokens } = histogramOf('arcade');
  const cuts = shapesOf(frameIn(manifest, play(fullBins()), tokens.theme), [
    'cut-1',
    'cut-2',
    'cut-3',
  ]);
  expect(cuts.map((cut) => boundsOf(cut))).toEqual(
    [31, 27, 23].map((y) => ({ x0: 12, x1: 276, y0: y, y1: y + 1 })),
  );
});

it('has no arrows in Hairline’s title and one at each end in the others', () => {
  for (const { id, manifest, tokens } of HISTOGRAMS) {
    const nodes = frameIn(manifest, play(moundBins()), tokens.theme);
    const arrows = ['early-arrow', 'late-arrow'].map((arrow) => find<GroupFrame>(nodes, arrow));
    expect(
      arrows.filter((arrow) => arrow !== undefined),
      id,
    ).toHaveLength(id === 'hairline' ? 0 : 2);
  }
});
