import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { checkTextBoxes } from '../../../test-support/frame-text-boxes.ts';
import { STYLE_PACK_LIMITS } from '../src/styles/style-pack-limits.ts';
import {
  LISTED_SET_MANIFESTS,
  SETS,
  VARIANT_MANIFESTS,
} from '../src/style-packs/builtin/sets/index.ts';
import { FrameScope } from '../src/style-packs/run/frame-scope.ts';
import { evaluateFrame } from '../src/style-packs/run/frame.ts';
import type {
  FrameNode,
  PolygonFrame,
  RectFrame,
  TextFrame,
} from '../src/style-packs/run/frame-types.ts';
import { PackPlayData } from '../src/style-packs/run/play-data.ts';
import { compilePack } from '../src/style-packs/run/program.ts';
import { colourOfHex } from '../src/style-packs/run/values.ts';
import type { Colour, Value } from '../src/style-packs/run/values.ts';
import type { StyleNode, StylePackManifest } from '../src/style-packs/types.ts';
import type { LookId } from '../src/theme/looks.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { themeValues } from './builtin-pack-fixtures.ts';
import { fontCombinations, spacedTheme } from './look-spacing.ts';
import {
  colourAt,
  contrast,
  covers,
  over,
  paintedOf,
  textPoints,
  toFrame,
} from './painted-frame.ts';
import type { Rgb } from './painted-frame.ts';
import { TIME, find, state, text } from './set-pack-draw.ts';
import { frameIn } from './set-pack-states.ts';
import type { PackState } from './set-pack-states.ts';
import { MEASURER } from './style-pack-run-fixtures.ts';

const ARC_TRACK = VARIANT_MANIFESTS.find((manifest) => manifest.id === 'builtin:combo.arc-track')!;
const FULL = 1000;

type ColourName = 'accent' | 'text' | 'muted' | 'surface';

/** What the picture says: how far the fill goes and where the mark of the best stands, px of the box. */
interface Reading {
  readonly fill: number;
  readonly best: number;
  readonly bestColour: Colour;
}

interface Look {
  readonly id: LookId;
  readonly read: (nodes: readonly FrameNode[]) => Reading;
  /** The same as they should be, for the shares of the full combo. */
  readonly wanted: (now: number, best: number, theme: Readonly<ComponentTheme>) => Reading;
  /** Every node of the track, for the frames that have none of them. */
  readonly track: readonly string[];
  readonly bestIds: readonly string[];
  readonly fcIds: readonly string[];
  /** Whether the fill flashes on a break, and not only the number or the plate. */
  readonly flashes: boolean;
  /** The top of the track under the number, px; null: the track is over it. */
  readonly under: number | null;
  /** The left and right end of the plate or the frame round FC, px; null: it has none. */
  readonly fcBox: readonly [number, number] | null;
}

const themed = (theme: Readonly<ComponentTheme>, name: ColourName): Colour =>
  colourOfHex(name === 'accent' ? theme.accent : theme.colours[name])!;

const rect = (nodes: readonly FrameNode[], id: string): RectFrame => find<RectFrame>(nodes, id)!;
const right = (node: RectFrame): number => node.x + node.width;
const fillOf = (node: RectFrame | PolygonFrame): Colour => node.fill as Colour;

const chipsOf = (nodes: readonly FrameNode[]): PolygonFrame[] =>
  paintedOf(nodes)
    .map(({ node }) => node)
    .filter((node): node is PolygonFrame => node.id === 'fill-chip');

const CHIPS = 20;
const CHIP_REST = colourOfHex('#333333');
const chipsLit = (share: number): number => Math.ceil(Number((share * CHIPS).toFixed(6)));

const LOOKS: readonly Look[] = [
  {
    id: 'block',
    under: 44,
    fcBox: [194, 240],
    flashes: true,
    track: ['track', 'fill', 'cap', 'notch', 'fc-plate', 'fc'],
    bestIds: ['notch'],
    fcIds: ['fc-tag'],
    read: (nodes) => {
      const notch = rect(nodes, 'notch');
      return { fill: right(rect(nodes, 'fill')), best: notch.x, bestColour: fillOf(notch) };
    },
    wanted: (now, best, theme) => ({
      fill: now * 194,
      best: best * 194 - (now === best ? 5 : 0),
      bestColour: themed(theme, now === best ? 'accent' : 'muted'),
    }),
  },
  {
    id: 'hairline',
    under: null,
    fcBox: null,
    flashes: true,
    track: ['fill', 'cap', 'notch', 'now', 'fc'],
    bestIds: ['notch'],
    fcIds: ['fc'],
    read: (nodes) => {
      const [now, notch] = [rect(nodes, 'now'), find<RectFrame>(nodes, 'notch')];
      return {
        fill: right(rect(nodes, 'fill')),
        best: notch?.x ?? now.x + 1,
        bestColour: fillOf(notch ?? now),
      };
    },
    wanted: (now, best, theme) => ({
      fill: now * 240,
      // The mark of the combo is 2 px wide and ends where the track does.
      best: Math.min(best * 240, 239),
      bestColour: now === best ? themed(theme, 'accent') : { ...themed(theme, 'text'), a: 0.85 },
    }),
  },
  {
    id: 'arcade',
    under: 36,
    fcBox: [184, 228],
    flashes: false,
    track: ['fill-chip', 'fc-plate', 'fc'],
    bestIds: [],
    fcIds: ['fc-tag'],
    read: (nodes) => {
      const colours = chipsOf(nodes).map((chip) => JSON.stringify(fillOf(chip)));
      const accent = JSON.stringify(
        themed(SETS.find(({ id }) => id === 'arcade')!.theme, 'accent'),
      );
      const best = colours.findIndex(
        (colour) => colour !== accent && colour !== JSON.stringify(CHIP_REST),
      );
      const lit = colours.lastIndexOf(accent) + 1;
      return {
        // The best stands on the last lit chip while the combo is the best.
        fill: best === lit ? lit + 1 : lit,
        best: best + 1,
        bestColour: fillOf(chipsOf(nodes)[best]!),
      };
    },
    wanted: (now, best, theme) => ({
      fill: chipsLit(now),
      best: chipsLit(best),
      bestColour: now === best ? themed(theme, 'text') : colourOfHex('#a8a8a8')!,
    }),
  },
  {
    id: 'riso',
    under: 33,
    fcBox: null,
    flashes: true,
    track: ['track', 'best', 'fill', 'cap', 'fc-under', 'fc'],
    bestIds: ['best'],
    fcIds: ['fc-under', 'fc'],
    read: (nodes) => ({
      fill: right(rect(nodes, 'fill')),
      best: right(rect(nodes, 'best')),
      bestColour: fillOf(rect(nodes, 'best')),
    }),
    wanted: (now, best) => ({
      fill: 14 + now * 202,
      best: 14 + best * 202,
      bestColour: colourOfHex('#2a55e6')!,
    }),
  },
  {
    id: 'visor',
    under: 39,
    fcBox: [191, 227],
    flashes: true,
    track: ['track-edge', 'track', 'scale-tick', 'fill', 'notch', 'notch-now', 'fc-frame', 'fc'],
    bestIds: ['notch', 'notch-now'],
    fcIds: ['fc-tag'],
    read: (nodes) => {
      const hollow = find<PolygonFrame>(nodes, 'notch');
      const solid = find<PolygonFrame>(nodes, 'notch-now');
      expect([hollow, solid].filter((mark) => mark !== undefined)).toHaveLength(1);
      return {
        fill: right(rect(nodes, 'fill')),
        best: (hollow ?? solid)!.x,
        bestColour: (hollow?.stroke?.colour ?? fillOf(solid!)) as Colour,
      };
    },
    wanted: (now, best, theme) => ({
      fill: 13 + now * 214,
      best: 13 + best * 214,
      bestColour: themed(theme, now === best ? 'accent' : 'text'),
    }),
  },
  {
    id: 'facet',
    under: 36.5,
    fcBox: [184, 224],
    flashes: false,
    track: ['track', 'fill', 'fill-core', 'notch', 'fc-plate', 'fc'],
    bestIds: ['notch'],
    fcIds: ['fc-tag'],
    read: (nodes) => {
      const [bar, notch] = [
        find<PolygonFrame>(nodes, 'fill')!,
        find<PolygonFrame>(nodes, 'notch')!,
      ];
      return { fill: bar.x + bar.points[6]!, best: notch.x, bestColour: fillOf(notch) };
    },
    wanted: (now, best, theme) => ({
      fill: 16 + now * 208,
      best: 16 + best * 208 - 5,
      bestColour: now === best ? themed(theme, 'text') : colourOfHex('#4a3d6a')!,
    }),
  },
];

const TRACKS = LOOKS.map((look) => ({
  ...look,
  tokens: SETS.find((tokens) => tokens.id === look.id)!,
  manifest: VARIANT_MANIFESTS.find((manifest) => manifest.id === `builtin:combo.${look.id}-track`)!,
}));

function play(
  combo: number,
  best: number,
  values: Record<string, Value> = {},
  more: Partial<PackState> = {},
): PackState {
  return state('normal', {
    ...more,
    values: {
      combo,
      'combo.max': best,
      'beatmap.maxCombo': FULL,
      'count.miss': 0,
      'count.sliderBreak': 0,
      ...values,
    },
  });
}

const MISSED = { 'count.miss': 1 };
const SLIDER_BROKEN = { 'count.sliderBreak': 1 };

const MOMENTS = [
  { name: 'while nothing broke', at: play(640, 640), fc: true },
  { name: 'after a miss', at: play(130, 640, MISSED), fc: false },
  { name: 'after a slider break', at: play(420, 640, SLIDER_BROKEN), fc: false },
  { name: 'past the best before the break', at: play(850, 850, MISSED), fc: false },
  { name: 'at the full combo', at: play(FULL, FULL), fc: true },
] as const;

const shareOf = (at: PackState, key: string): number => (at.values![key] as number) / FULL;

const without = (nodes: readonly FrameNode[], ids: readonly string[]): FrameNode[] =>
  nodes.flatMap<FrameNode>((node) =>
    ids.includes(node.id ?? '')
      ? []
      : node.type === 'group'
        ? [{ ...node, children: without(node.children, ids) }]
        : [node],
  );

const rgb = ({ r, g, b }: Colour): Rgb => [r, g, b];

/** One clip that is drawn again and again, as the studio does: its program and scope are kept. */
function clipOf(manifest: StylePackManifest, theme: Readonly<ComponentTheme>, notch = true) {
  const program = compilePack(manifest);
  const scope = new FrameScope(program.vars);
  scope.params = new Map<string, Value>([
    ['notch', notch],
    ['fcTag', true],
    ['ink', themed(theme, 'text')],
  ]);
  scope.theme = new Map(Object.entries(themeValues(theme)));
  scope.box = { width: manifest.box.width, height: manifest.box.height };
  const track = (steps: readonly (readonly [number, number])[]) => ({
    initial: 0,
    times: steps.map(([time]) => time),
    values: steps.map(([, value]) => value),
  });
  const combo = track([
    [100, 300],
    [200, 640],
    [1000, 0],
    [1500, 130],
  ]);
  const best = track([
    [100, 300],
    [200, 640],
  ]);
  scope.play = new PackPlayData(
    1,
    new Map([['combo.break', [{ time: 1000, data: { lost: 640 } }]]]),
    new Map([
      ['combo', combo],
      ['combo.max', best],
    ]),
    null,
    new Map(),
    new Map(),
    null,
  );
  const last = ({ times, values }: typeof combo, time: number): number =>
    values[times.findLastIndex((step) => step <= time)] ?? 0;
  return (time: number): FrameNode[] => {
    scope.time = time;
    scope.values = new Map<string, Value>([
      ['time', time],
      ['progress.total', 60_000],
      ['combo', last(combo, time)],
      ['combo.max', last(best, time)],
      ['beatmap.maxCombo', FULL],
      ['count.miss', time < 1000 ? 0 : 1],
      ['count.sliderBreak', 0],
    ]);
    scope.beginFrame();
    const base = { colour: colourOfHex('#ffffff')!, font: 'body', size: 16, weight: 400 } as const;
    return structuredClone(evaluateFrame(program, scope, MEASURER, base));
  };
}

it('is there in every look', () => {
  const tracks = VARIANT_MANIFESTS.filter((manifest) => manifest.id.endsWith('-track'));
  expect(tracks.map((manifest) => manifest.id)).toEqual(
    SETS.map((tokens) => `builtin:combo.${tokens.id}-track`),
  );
});

describe.each(TRACKS)('the $id combo track', ({ tokens, manifest, ...look }) => {
  const { theme } = tokens;
  const draw = (at: PackState, time?: number, drawnIn: Readonly<ComponentTheme> = theme) =>
    frameIn(manifest, at, drawnIn, time);

  it('is listed after the look’s own combo, with the options of Arc’s', () => {
    expect(manifest.name).toBe(`${tokens.name}: Combo track`);
    expect((manifest.params ?? []).filter(({ key }) => key !== 'ink')).toEqual(ARC_TRACK.params);
    expect(manifest.box).toEqual(ARC_TRACK.box);
    const ids = LISTED_SET_MANIFESTS.filter((entry) => entry.type === 'combo').map(({ id }) => id);
    expect(ids.indexOf(manifest.id)).toBe(ids.indexOf(`builtin:combo.${tokens.id}`) + 1);
    const count = (nodes: readonly StyleNode[]): number =>
      nodes.reduce((sum: number, node) => {
        const inside = [
          ...((node.children as StyleNode[] | undefined) ?? []),
          ...(node.item === undefined ? [] : [node.item as StyleNode]),
        ];
        return sum + (node.type === 'repeat' ? Number(node.max) : 1) * (1 + count(inside));
      }, 0);
    expect(count(manifest.root)).toBeLessThanOrEqual(STYLE_PACK_LIMITS.primitives);
  });

  it.each(MOMENTS)('shows the combo, the best and FC $name', ({ at, fc }) => {
    const nodes = draw(at);
    const wanted = look.wanted(shareOf(at, 'combo'), shareOf(at, 'combo.max'), theme);
    const { fill, best, bestColour } = look.read(nodes);
    expect(fill).toBeCloseTo(wanted.fill, 5);
    expect(best).toBeCloseTo(wanted.best, 5);
    expect(bestColour).toEqual(wanted.bestColour);
    expect(text(nodes, 'value')).toBe(
      at.values!.combo === FULL ? '1,000' : String(at.values!.combo),
    );
    expect(text(nodes, 'fc')).toBe(fc ? 'FC' : undefined);
    for (const id of look.fcIds) expect(find(nodes, id) !== undefined, id).toBe(fc);
  });

  it('draws only the number without the full combo, and no mark of the best before the first hit', () => {
    for (const full of [null, 0]) {
      const nodes = draw(play(412, 412, { 'beatmap.maxCombo': full }));
      expect(text(nodes, 'value')).toBe('412');
      expect(find(nodes, 'length')).toBeUndefined();
      for (const id of look.track) expect(find(nodes, id), `${full} ${id}`).toBeUndefined();
    }
    const start = draw(play(0, 0));
    expect(find(start, 'length')).toBeDefined();
    for (const id of look.bestIds) expect(find(start, id), id).toBeUndefined();
    expect(new Set(chipsOf(start).map((chip) => JSON.stringify(fillOf(chip)))).size).toBe(
      look.id === 'arcade' ? 1 : 0,
    );
  });

  it('leaves out the mark of the best or FC with its option off, and nothing else', () => {
    for (const { name, at } of MOMENTS) {
      const all = draw(at);
      const drawn = (params: Record<string, boolean>) => draw({ ...at, params });
      // The best of Arcade is the colour of a chip, and Block's end line stands where FC is not.
      if (look.id !== 'arcade') {
        expect(drawn({ notch: false }), name).toEqual(without(all, look.bestIds));
      }
      expect(without(drawn({ fcTag: false }), ['cap']), name).toEqual(
        without(all, [...look.fcIds, 'cap']),
      );
      if (look.id === 'block') {
        expect(find(all, 'cap') === undefined, name).toBe(find(all, 'fc') !== undefined);
        expect(find(drawn({ fcTag: false }), 'cap'), name).toBeDefined();
      }
    }
  });

  it('settles from a break in 600 ms to the look’s own colours', () => {
    const at = play(0, 640, MISSED, {
      events: { 'combo.break': [{ time: TIME, data: { lost: 640 } }] },
    });
    const calm = without(draw(play(0, 640, MISSED)), ['burst']);
    const struck = draw(at, TIME);
    expect(without(struck, ['burst'])).not.toEqual(calm);
    const broken = colourOfHex(
      { 'theme.accent': theme.accent, 'theme.judgement.miss': theme.colours.judgement.miss }[
        tokens.counters.breakColour
      ] ?? tokens.counters.breakColour,
    );
    if (look.flashes) expect(fillOf(rect(struck, 'fill'))).toEqual(broken);
    else expect(find(struck, 'length')).toEqual(find(calm, 'length'));
    const settled = draw(at, TIME + 600);
    expect(without(settled, ['burst'])).toEqual(calm);
    expect(find<RectFrame>(settled, 'burst')?.opacity ?? 0).toBe(0);
  });

  it('draws the same frame after a seek back as while playing, and as a clip beside it', () => {
    const clip = clipOf(manifest, theme);
    const other = clipOf(manifest, theme, false);
    const times = Array.from({ length: 60 }, (_, index) => index * 30);
    const otherBefore = times.map(other);
    const forward = times.map(clip);
    const back = times.toReversed().map(clip).toReversed();
    expect(back).toEqual(forward);
    expect(new Set(forward.map((nodes) => JSON.stringify(nodes))).size).toBeGreaterThan(10);
    expect(times.map(other)).toEqual(otherBefore);
    expect(otherBefore).not.toEqual(forward);
  });

  it('keeps five digits, their commas and FC clear of everything, in every font and letter spacing', () => {
    const at = play(88_888, 88_888, { 'beatmap.maxCombo': 99_999 });
    for (const [name, fonts] of fontCombinations(theme.fonts)) {
      const measurer = fontMeasurer(fonts);
      for (const spacing of [theme.text.letterSpacing, 0.5]) {
        const drawnIn = spacedTheme(theme, fonts, spacing);
        const nodes = draw({ ...at, measurer }, undefined, drawnIn);
        expect(text(nodes, 'value')).toBe('88,888');
        const { texts, violations } = checkTextBoxes(nodes, manifest.box, measurer, fonts);
        expect(violations, `${name} ${spacing}`).toEqual([]);
        const numbers = Math.max(
          ...texts.filter(({ id }) => id === 'value' || id === 'mark').map(({ x1 }) => x1),
        );
        // The tail of a comma may touch the bar under it in Riso and Arcade, by less than a pixel.
        const { commas } = texts.find(({ id }) => id === 'value')!;
        expect(commas, `${name} ${spacing}`).toBeLessThan((look.under ?? manifest.box.height) + 1);
        const fc = texts.find(({ id }) => id === 'fc')!;
        const [left, end] = look.fcBox ?? [fc.x0, fc.x1];
        expect(fc.x0, `${name} ${spacing}`).toBeGreaterThanOrEqual(left);
        expect(fc.x1, `${name} ${spacing}`).toBeLessThanOrEqual(end);
        expect(left - numbers, `${name} ${spacing}`).toBeGreaterThan(2);
      }
    }
  });
});

it('lights no chip too many where the share of the full combo is a whole number of Arcade’s chips', () => {
  const { manifest, read, tokens } = TRACKS.find(({ id }) => id === 'arcade')!;
  for (let chips = 1; chips <= CHIPS; chips++) {
    for (const full of [20, 300, FULL, 2540]) {
      const combo = (full * chips) / CHIPS;
      const nodes = frameIn(
        manifest,
        play(combo, combo, { 'beatmap.maxCombo': full }),
        tokens.theme,
      );
      expect(read(nodes).fill, `${combo} of ${full}`).toBe(chips);
      if (chips === CHIPS) continue;
      const over = play(combo + 1, combo + 1, { 'beatmap.maxCombo': full });
      expect(read(frameIn(manifest, over, tokens.theme)).fill).toBe(chips + 1);
    }
  }
});

it('keeps Block’s mark of the best on the track when the best is nearly the full combo', () => {
  const { manifest, tokens } = TRACKS.find(({ id }) => id === 'block')!;
  for (const [now, best] of [
    [10, 999],
    [999, 999],
    [1, 1],
  ] as const) {
    const notch = rect(frameIn(manifest, play(now, best, MISSED), tokens.theme), 'notch');
    expect(notch.x).toBeGreaterThanOrEqual(0);
    expect(right(notch)).toBeLessThanOrEqual(194);
  }
});

it('keeps the middle of Facet’s diamond 5 px inside the ends of the track', () => {
  const { manifest, tokens } = TRACKS.find(({ id }) => id === 'facet')!;
  const at = (best: number): number =>
    find<PolygonFrame>(frameIn(manifest, play(0, best, MISSED), tokens.theme), 'notch')!.x;
  expect(at(1)).toBe(21);
  expect(at(FULL)).toBe(219);
});

it('draws the bright line of Facet inside the fill, and none in a fill too short for it', () => {
  const { manifest, tokens } = TRACKS.find(({ id }) => id === 'facet')!;
  const lines = Array.from({ length: 200 }, (_, index) => {
    const nodes = frameIn(manifest, play(index + 1, 640, MISSED), tokens.theme);
    const [bar, line] = [find<PolygonFrame>(nodes, 'fill')!, find<RectFrame>(nodes, 'fill-core')];
    if (line === undefined) return null;
    expect(line.width, `at ${index + 1}`).toBeGreaterThan(0);
    expect(line.x).toBeGreaterThan(bar.x);
    expect(right(line)).toBeLessThan(bar.x + bar.points[6]!);
    return line;
  });
  expect(lines[0]).toBeNull();
  expect(lines.at(-1)).not.toBeNull();
});

describe('what stands out in the combo tracks', () => {
  /** The least contrast of the text `id` with what is painted under its letters. */
  function textContrast(nodes: readonly FrameNode[], id: string, background: Rgb): number {
    const painted = paintedOf(nodes);
    const at = painted.findIndex(({ node }) => node.id === id);
    const { node, map } = painted[at]!;
    const ink = rgb((node as TextFrame).colour as Colour);
    return Math.min(
      ...textPoints(node as TextFrame).map((point) =>
        contrast(ink, colourAt(painted.slice(0, at), background, toFrame(map, point))),
      ),
    );
  }

  const ACCENTS = ['#ffffff', '#000000', '#7f7f7f', '#d02020', '#2050d0', '#20a040', '#ffd200'];

  it.each(['block', 'arcade', 'facet'] as const)('can read FC on any accent (%s)', (id) => {
    const { manifest, tokens } = TRACKS.find((track) => track.id === id)!;
    for (const accent of [tokens.theme.accent, ...ACCENTS]) {
      const nodes = frameIn(manifest, play(640, 640), { ...tokens.theme, accent });
      expect(textContrast(nodes, 'fc', [0, 0, 0]), accent).toBeGreaterThanOrEqual(4);
    }
  });

  /** How the mark stands out from what is beside it, left and right, at the line `y` across it. */
  function markContrasts(
    nodes: readonly FrameNode[],
    isMark: (node: FrameNode) => boolean,
    y: number,
  ): { readonly left: number; readonly right: number } {
    const painted = paintedOf(nodes);
    const mark = painted.filter(({ node }) => isMark(node));
    const across = Array.from({ length: 481 }, (_, half) => half / 2);
    const inside = across.filter((x) => mark.some((shape) => covers(shape, [x, y])));
    expect(inside.length).toBeGreaterThan(0);
    const at = (x: number): Rgb => colourAt(painted, [0, 0, 0], [x, y]);
    const strongest = (beside: number): number =>
      Math.max(...inside.map((x) => contrast(at(x), at(beside))));
    return { left: strongest(inside[0]! - 1), right: strongest(inside.at(-1)! + 1) };
  }

  it.each([
    ['block', 50],
    ['hairline', 7],
    ['arcade', 42],
    ['visor', 34.5],
    ['facet', 42],
  ] as const)('can tell the best from what is beside it (%s)', (id, y) => {
    const { manifest, tokens, bestIds } = TRACKS.find((track) => track.id === id)!;
    const best = [themed(tokens.theme, 'text'), colourOfHex('#a8a8a8')].map((colour) =>
      JSON.stringify(colour),
    );
    const isMark = (node: FrameNode): boolean =>
      id === 'arcade'
        ? node.id === 'fill-chip' && best.includes(JSON.stringify(fillOf(node as PolygonFrame)))
        : [...bestIds, 'now'].includes(node.id ?? '');
    for (const { name, at } of MOMENTS.filter((moment) => moment.at.values!.combo !== FULL)) {
      const nodes = frameIn(manifest, at, tokens.theme);
      const away = at.values!.combo !== at.values!['combo.max'];
      const drawn = away && id === 'hairline' ? without(nodes, ['now']) : nodes;
      const sides = markContrasts(drawn, isMark, y);
      expect(sides.right, name).toBeGreaterThanOrEqual(3);
      // At the best the mark ends the fill, which shows the place on that side.
      if (away) expect(sides.left, name).toBeGreaterThanOrEqual(3);
    }
  });

  const turned = (theme: Readonly<ComponentTheme>): ComponentTheme => ({
    ...theme,
    colours: { ...theme.colours, text: theme.colours.surface, surface: theme.colours.text },
  });

  it('can tell the fill of Block from the rest of the track with text of any brightness', () => {
    const { manifest, tokens } = TRACKS.find((track) => track.id === 'block')!;
    const { theme } = tokens;
    const greys = Array.from({ length: 52 }, (_, step) => {
      const channel = (step * 5).toString(16).padStart(2, '0');
      return { ...theme, colours: { ...theme.colours, text: `#${channel.repeat(3)}` } };
    });
    for (const drawnIn of [theme, turned(theme), ...greys]) {
      const nodes = frameIn(manifest, play(130, 640, MISSED), drawnIn);
      const [fill, rest, best] = ['fill', 'track', 'notch'].map((id) =>
        rgb(fillOf(rect(nodes, id))),
      ) as [Rgb, Rgb, Rgb];
      expect(contrast(fill, rest), drawnIn.colours.text).toBeGreaterThanOrEqual(2);
      expect(contrast(best, rest), drawnIn.colours.text).toBeGreaterThanOrEqual(2);
    }
  });

  it('can tell the chip of Arcade’s best from the dark ones in a theme of dark text', () => {
    const { manifest, tokens, read } = TRACKS.find((track) => track.id === 'arcade')!;
    for (const drawnIn of [tokens.theme, turned(tokens.theme)]) {
      const { bestColour } = read(frameIn(manifest, play(640, 640), drawnIn));
      expect(contrast(rgb(bestColour), rgb(CHIP_REST!))).toBeGreaterThanOrEqual(2);
    }
  });

  it('can tell the inks of Riso apart where they lie over each other and where they do not', () => {
    const { manifest, tokens } = TRACKS.find((track) => track.id === 'riso')!;
    const painted = paintedOf(frameIn(manifest, play(420, 640, SLIDER_BROKEN), tokens.theme));
    const [pink, both, blue, paper] = [
      [50, 34],
      [50, 39],
      [120, 39],
      [200, 39],
    ].map((point) => colourAt(painted, [0, 0, 0], point as [number, number])) as [
      Rgb,
      Rgb,
      Rgb,
      Rgb,
    ];
    expect(contrast(pink, paper)).toBeGreaterThanOrEqual(3);
    expect(contrast(blue, paper)).toBeGreaterThanOrEqual(3);
    // The combo's end is seen at the pink edge above as well.
    expect(contrast(both, blue)).toBeGreaterThanOrEqual(2.3);
  });

  it('can read FC of Riso, printed in two inks, on the paper', () => {
    const { manifest, tokens } = TRACKS.find((track) => track.id === 'riso')!;
    const nodes = frameIn(manifest, play(640, 640), tokens.theme);
    const paper = rgb(themed(tokens.theme, 'surface'));
    const under = rgb(find<TextFrame>(nodes, 'fc-under')!.colour as Colour);
    const front = find<TextFrame>(nodes, 'fc')!;
    expect(front.blend).toBe('multiply');
    expect(contrast(under, paper)).toBeGreaterThanOrEqual(4);
    expect(contrast(over(under, front.colour, 1, true), paper)).toBeGreaterThanOrEqual(4.5);
  });
});
