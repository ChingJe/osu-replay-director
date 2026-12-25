/**
 * The built-in Facet styles with `Gem facets` on: what is written on a stone reads on every face
 * under it and stays on the stone, the lit face stays small, and the texts stay where they were.
 */
import { describe, expect, it } from 'vitest';
import { fontMeasurer } from '../../../test-support/font-measurer.ts';
import { PESSIMISTIC_MEASURER } from '../../../test-support/pessimistic-measurer.ts';
import { IDENTITY, compose, corners, own } from '../src/style-folders/frame-affine.ts';
import type { Map2 } from '../src/style-folders/frame-affine.ts';
import { checkTextBoxes } from '../src/style-folders/frame-text-boxes.ts';
import { BUILTIN_STYLES } from '../src/style-packs/builtin-styles.ts';
import type { FrameNode, TextFrame } from '../src/style-packs/run/frame-types.ts';
import type { TextMeasurer } from '../src/style-packs/run/text-measure.ts';
import { colourOfHex, isColour } from '../src/style-packs/run/values.ts';
import type { Colour } from '../src/style-packs/run/values.ts';
import type { StylePackManifest } from '../src/style-packs/types.ts';
import { BUILTIN_THEMES } from '../src/theme/theme.ts';
import type { ComponentTheme } from '../src/theme/theme.ts';
import { cardFrame } from './card-fixtures.ts';
import { statesOf, timeOf } from './card-pack-states.ts';
import { GEM_KEY, GEM_STYLE_IDS, gemStates, packOf } from './gem-facets-cases.ts';
import { frameIn } from './set-pack-states.ts';
import type { PackState } from '../src/style-folders/hud-states.ts';

type Point = readonly [number, number];

interface Shape {
  readonly key: string;
  readonly id: string;
  readonly order: number;
  readonly points: readonly Point[];
  readonly fill: Colour;
}

interface Written {
  readonly key: string;
  readonly order: number;
  readonly node: TextFrame;
  readonly box: readonly [number, number, number, number];
}

interface Drawn {
  readonly shapes: readonly Shape[];
  readonly texts: readonly Written[];
}

const THEME = BUILTIN_THEMES.facet;
const REAL_FONTS = fontMeasurer(THEME.fonts);
/** The widest figures a theme can have. */
const WIDE_FONTS = { ...THEME.fonts, numbers: 'jetbrains-mono' } as const;
const LONG_PP = [
  { name: 'four digits', values: { pp: 8888, 'pp.fcNow': 9999 } },
  { name: 'five digits', values: { pp: 12_345, 'pp.fcNow': 23_456 } },
];

const HEX = (colour: Colour): string =>
  `#${[colour.r, colour.g, colour.b].map((part) => Math.round(part).toString(16).padStart(2, '0')).join('')}`;

const apply = (map: Map2, [x, y]: Point): Point => [
  map.a * x + map.c * y + map.e,
  map.b * x + map.d * y + map.f,
];

function outline(node: FrameNode): Point[] | null {
  if (node.type === 'rect') {
    return [
      [0, 0],
      [node.width, 0],
      [node.width, node.height],
      [0, node.height],
    ];
  }
  if (node.type !== 'polygon') return null;
  return Array.from({ length: node.points.length / 2 }, (_, i): Point => [
    node.points[2 * i]!,
    node.points[2 * i + 1]!,
  ]);
}

function drawn(frame: readonly FrameNode[], measurer: TextMeasurer | undefined): Drawn {
  const shapes: Shape[] = [];
  const texts: Written[] = [];
  let order = 0;
  const pack = { width: 4000, height: 4000 };
  // The cells of a list have one id: each is told apart by its turn.
  const seen = new Map<string, number>();
  const walk = (nodes: readonly FrameNode[], map: Map2, path: string): void => {
    for (const node of nodes) {
      if (node.opacity === 0) continue;
      const named = `${path}/${node.id ?? node.type}`;
      const turn = seen.get(named) ?? 0;
      seen.set(named, turn + 1);
      const key = `${named}#${turn}`;
      order += 1;
      if (node.type === 'group') {
        walk(node.children, compose(map, own(node)), key);
      } else if (node.type === 'text') {
        const [box] = checkTextBoxes([node], pack, measurer ?? null).texts;
        if (box === undefined) continue;
        const inset = (box.y1 - box.y0) * 0.15;
        const { y0, y1 } = box.glyphs ?? { y0: box.y0 + inset, y1: box.y1 - inset };
        const placed = corners(map, [
          [box.x0, y0],
          [box.x1, y1],
        ]);
        texts.push({ key, order, node, box: placed });
      } else {
        const points = outline(node);
        const fill = 'fill' in node ? node.fill : null;
        if (points === null || !isColour(fill) || fill.a === 0) continue;
        const at = compose(map, own(node));
        const placed = points.map((point) => apply(at, point));
        shapes.push({ key, id: node.id ?? '', order, points: placed, fill });
      }
    }
  };
  walk(frame, IDENTITY, '');
  return { shapes, texts };
}

function holds(points: readonly Point[], [x, y]: Point): boolean {
  let inside = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, ay] = points[i]!;
    const [bx, by] = points[j]!;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  }
  return inside;
}

/** The dark a stone is set in, and the lines of its setting: not faces. */
const isSetting = (shape: Shape): boolean =>
  /-(setting|back|frame-top|frame-bottom)$/.test(shape.id);

interface Scene {
  readonly name: string;
  readonly measurer: TextMeasurer | undefined;
  readonly frame: (gem: boolean, theme: Readonly<ComponentTheme>) => FrameNode[];
}

function scenes(manifest: StylePackManifest): Scene[] {
  if (manifest.scene !== undefined) {
    return statesOf(manifest).flatMap((state) =>
      [undefined, 7, 8888, 12_345].map((pp): Scene => ({
        name: `${state.name} | pp ${pp ?? 'as it is'}`,
        measurer: undefined,
        frame: (gem, theme) => {
          const data =
            pp === undefined || state.data.play.pp === null
              ? state.data
              : { ...state.data, play: { ...state.data.play, pp, fcPp: pp + 13 } };
          return cardFrame(
            manifest,
            data,
            { ...state.options, [GEM_KEY]: gem } as Record<string, boolean | string>,
            timeOf(state, manifest),
            theme,
            undefined,
            null,
            [],
            { 'scene.finalTag': true },
          );
        },
      })),
    );
  }
  const measurers = [
    ['fixed', undefined, THEME.fonts],
    ['fonts', REAL_FONTS, THEME.fonts],
    ['pessimistic', PESSIMISTIC_MEASURER, THEME.fonts],
    ['wide fonts', fontMeasurer(WIDE_FONTS), WIDE_FONTS],
  ] as const;
  return [...gemStates(manifest), ...LONG_PP].flatMap((state) =>
    measurers.map(([measured, measurer, fonts]): Scene => ({
      name: `${state.name} | ${measured}`,
      measurer,
      frame: (gem, theme) => {
        const set = {
          ...state,
          params: { ...('params' in state ? state.params : {}), [GEM_KEY]: gem },
          ...(measurer === undefined ? {} : { measurer }),
        };
        return frameIn(manifest, set as PackState, { ...theme, fonts });
      },
    })),
  );
}

interface Frames {
  readonly on: Drawn;
  readonly off: Drawn;
  readonly faces: readonly Shape[];
  readonly stone: readonly Shape[];
}

function framesOf(scene: Scene, theme: Readonly<ComponentTheme>): Frames {
  const on = drawn(scene.frame(true, theme), scene.measurer);
  const off = drawn(scene.frame(false, theme), scene.measurer);
  const flat = new Set(off.shapes.map((shape) => shape.key));
  const stone = on.shapes.filter((shape) => !flat.has(shape.key));
  return { on, off, stone, faces: stone.filter((shape) => !isSetting(shape)) };
}

function samples([x0, y0, x1, y1]: Written['box']): Point[] {
  // Out to the edges of the box, a hair inside so that a shared edge counts.
  const along = (from: number, to: number, share: number): number =>
    from + 0.01 + (to - from - 0.02) * share;
  return Array.from({ length: 13 * 5 }, (_, at): Point => [
    along(x0, x1, (at % 13) / 12),
    along(y0, y1, Math.floor(at / 13) / 4),
  ]);
}

const topAt = (shapes: readonly Shape[], point: Point, below: number): Shape | undefined =>
  shapes.findLast((shape) => shape.order < below && holds(shape.points, point));

const luminance = ({ r, g, b }: Colour): number => {
  const [red, green, blue] = [r, g, b].map((part) => {
    const share = part / 255;
    return share <= 0.04045 ? share / 12.92 : ((share + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
};

function contrast(one: Colour, other: Colour): number {
  const [high, low] = [luminance(one), luminance(other)].sort((a, b) => b - a) as [number, number];
  return (high + 0.05) / (low + 0.05);
}

function hue(degrees: number, lightness: number): string {
  const part = (n: number): string => {
    const k = (n + degrees / 30) % 12;
    const amount = 0.9 * Math.min(lightness, 1 - lightness);
    const value = lightness - amount * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(value * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${part(0)}${part(8)}${part(4)}`;
}

const NAMED_ACCENTS = [
  ...[THEME.accent, '#ffd200', '#e5484d', '#1b1f6b', '#7b3fe4'],
  ...['#ffffff', '#000000', '#808080'],
];
const SWEPT_ACCENTS = [0.25, 0.5, 0.75].flatMap((lightness) =>
  Array.from({ length: 24 }, (_, i) => hue(i * 15, lightness)),
);

function inked({ on, off }: Frames): Written[] {
  const flat = new Map(off.texts.map((text) => [text.key, HEX(text.node.colour)]));
  return on.texts.filter((text) => {
    const was = flat.get(text.key);
    return was === undefined || was !== HEX(text.node.colour);
  });
}

function troubles(frames: Frames): string[] {
  const found: string[] = [];
  const written = new Set(inked(frames).map((text) => text.key));
  const flat = new Map(frames.off.texts.map((text) => [text.key, text]));
  for (const text of frames.on.texts) {
    const points = samples(text.box);
    const covering = frames.faces.filter((face) => face.order > text.order);
    if (points.some((point) => covering.some((face) => holds(face.points, point))))
      found.push(`${text.key} is covered by a face`);
    const under = points.map((point) => topAt(frames.on.shapes, point, text.order));
    const faces = new Set(
      under.filter((shape) => shape !== undefined && frames.faces.includes(shape)),
    );
    if (faces.size === 0) continue;
    const onStone = under.filter((shape) => shape !== undefined && frames.faces.includes(shape));
    if (written.has(text.key) && onStone.length < points.length)
      found.push(`${text.key} "${text.node.text}" reaches past its stone`);
    // A row keeps its colours on a gem, so a text of it may read no worse than on the flat plate.
    const before = written.has(text.key) ? undefined : flat.get(text.key);
    points.forEach((point, at) => {
      const face = under[at];
      if (face === undefined || !faces.has(face)) return;
      const ratio = contrast(text.node.colour, face.fill);
      const plate = before && topAt(frames.off.shapes, point, before.order);
      const least = plate ? Math.min(4.5, contrast(text.node.colour, plate.fill)) : 4.5;
      if (ratio < least - 0.01) found.push(`${text.key} on ${face.id}: ${ratio.toFixed(2)}`);
    });
  }
  return found;
}

const unique = (found: readonly string[]): string[] => [...new Set(found)];

describe.each(GEM_STYLE_IDS)('%s with Gem facets', (id) => {
  const manifest = packOf(id);
  const all = scenes(manifest);

  it('draws a stone', () => {
    expect(all.some((scene) => framesOf(scene, THEME).faces.length > 0)).toBe(true);
  });

  it('keeps every text of every state readable on its stone and clear of it', () => {
    const found = all.flatMap((scene) =>
      troubles(framesOf(scene, THEME)).map((trouble) => `${scene.name}: ${trouble}`),
    );
    expect(found).toEqual([]);
  });

  const stony = (entry: Scene): boolean => framesOf(entry, THEME).faces.length > 0;
  const few = (): Scene[] => [
    all.find(stony)!,
    all.find((entry) => /five digits|pp 12345/.test(entry.name) && stony(entry))!,
  ];
  const inAccents = (scenesOf: readonly Scene[], accents: readonly string[]): string[] =>
    scenesOf.flatMap((scene) =>
      accents.flatMap((accent) =>
        troubles(framesOf(scene, { ...THEME, accent })).map(
          (trouble) => `${scene.name}: ${accent}: ${trouble}`,
        ),
      ),
    );

  it('reads at 4.5:1 on every face in violet, yellow, red, dark blue, purple, white, black, grey', () => {
    // A pp counter has one number on its stone, so every state of it is cheap to look at.
    const scenesOf = manifest.type === 'pp' ? all : few();
    expect(inAccents(scenesOf, NAMED_ACCENTS)).toEqual([]);
  });

  it('reads at 4.5:1 on every face in the colour circle at three lightnesses', () => {
    expect(inAccents(few(), SWEPT_ACCENTS)).toEqual([]);
  });

  it('leaves the texts where they were', () => {
    // The rank of a leaderboard makes room for the lit corner, the tag for the claw above it.
    const moved: Readonly<Record<string, number>> = { rank: 4, 'final-tag-text': 12 };
    const found = all.flatMap((scene) => {
      const { on, off } = framesOf(scene, THEME);
      const before = new Map(off.texts.map((text) => [text.key, text]));
      return on.texts.flatMap((text) => {
        const was = before.get(text.key);
        // A row of figures too wide for the stone is made smaller, so that it stays on it.
        const height = ([, y0, , y1]: Written['box']): number => y1 - y0;
        if (was === undefined || height(text.box) < height(was.box) - 0.01) return [];
        const most = Object.entries(moved).find(([part]) => text.key.includes(part))?.[1] ?? 0;
        const by = Math.max(...text.box.map((edge, i) => Math.abs(edge - was.box[i]!)));
        return by > most + 0.01 ? [`${scene.name}: ${text.key} moved ${by.toFixed(1)} px`] : [];
      });
    });
    expect(unique(found)).toEqual([]);
  });

  it('writes on a stone with no outline or shadow of the theme', () => {
    const theme = { ...THEME, text: { ...THEME.text, outline: 0.08, shadow: 0.8 } };
    const written = all.flatMap((scene) => {
      const frames = framesOf(scene, theme);
      return inked(frames).filter((text) =>
        samples(text.box).every((point) => {
          const top = topAt(frames.on.shapes, point, text.order);
          return top !== undefined && frames.faces.includes(top);
        }),
      );
    });
    const edged = written.filter(({ node }) => node.outline !== undefined || node.shadow !== null);
    expect(unique(edged.map(({ key }) => key))).toEqual([]);
  });

  it('has the faces at the top and left lighter than the table, the right and bottom darker', () => {
    const table = luminance(colourOfHex(THEME.accent)!);
    // The bezel of the grade has a side that faces the other way at each edge of the diamond.
    const faces = all
      .flatMap((scene) => framesOf(scene, THEME).faces)
      .filter((face) => !face.id.startsWith('grade'));
    const lit = faces.filter((face) => /-(top|upper|bright|left|left-face)$/.test(face.id));
    const shaded = faces.filter((face) => /-(right-face|right|bottom|low|dark)$/.test(face.id));
    expect(lit.length).toBeGreaterThan(0);
    expect(shaded.length).toBeGreaterThan(0);
    const wrong = [
      ...lit.filter((face) => luminance(face.fill) <= table),
      ...shaded.filter((face) => luminance(face.fill) >= table),
    ];
    expect(unique(wrong.map((face) => face.id))).toEqual([]);
  });

  it('lights no more than 6 % of a stone', () => {
    const scene = all.find((entry) => framesOf(entry, THEME).faces.length > 0)!;
    const { faces } = framesOf(scene, THEME);
    const lightest = Math.max(...faces.map((face) => luminance(face.fill)));
    for (const kind of ['bezel', 'stone']) {
      const stone = faces.filter((face) => face.id.startsWith('grade') === (kind === 'bezel'));
      if (stone.length === 0) continue;
      const xs = stone.flatMap((face) => face.points.map(([x]) => x));
      const ys = stone.flatMap((face) => face.points.map(([, y]) => y));
      let lit = 0;
      let whole = 0;
      for (let x = Math.min(...xs) + 0.5; x < Math.max(...xs); x += 1) {
        for (let y = Math.min(...ys) + 0.5; y < Math.max(...ys); y += 1) {
          const top = stone.findLast((face) => holds(face.points, [x, y]));
          // A rectangular stone is all of its box; the bezel only what it draws.
          if (kind === 'stone' || top !== undefined) whole += 1;
          if (top !== undefined && luminance(top.fill) === lightest) lit += 1;
        }
      }
      expect(lit / whole, kind).toBeLessThanOrEqual(0.06);
    }
  });
});

describe.each(['builtin:results.facet', 'builtin:results.facet-vertical'])(
  '%s of a failed play',
  (id) => {
    it('draws no stone where the pp would be', () => {
      const manifest = packOf(id);
      const failed = statesOf(manifest).filter((state) => state.data.play.failed !== null);
      expect(failed.length).toBeGreaterThan(0);
      const stones = failed.flatMap((state) => {
        const frame = (gem: boolean) =>
          drawn(
            cardFrame(
              manifest,
              state.data,
              { ...state.options, [GEM_KEY]: gem } as Record<string, boolean | string>,
              timeOf(state, manifest),
              THEME,
            ),
            undefined,
          ).shapes;
        const flat = new Set(frame(false).map((shape) => shape.key));
        return frame(true)
          .filter((shape) => !flat.has(shape.key) && !shape.id.startsWith('grade'))
          .map((shape) => `${state.name}: ${shape.id}`);
      });
      expect(unique(stones)).toEqual([]);
    });
  },
);

describe.each(['builtin:results.facet', 'builtin:results.facet-vertical'])(
  'the diamond round the grade of %s',
  (id) => {
    // The sides and the claws are one shape each, turned and mirrored into place.
    const settled = () => {
      const manifest = packOf(id);
      const state = statesOf(manifest).find((entry) => entry.time === 'settle')!;
      const options = { ...state.options, [GEM_KEY]: true } as Record<string, boolean | string>;
      const time = timeOf(state, manifest);
      return drawn(cardFrame(manifest, state.data, options, time, THEME), undefined).shapes;
    };
    const corner = ([x, y]: Point): string => `${Math.round(x)},${Math.round(y)}`;
    const middleOf = (points: readonly Point[]): Point => [
      points.reduce((sum, [x]) => sum + x, 0) / points.length,
      points.reduce((sum, [, y]) => sum + y, 0) / points.length,
    ];

    it('has a side in each quarter and both halves of each claw', () => {
      const shapes = settled();
      const named = (end: string): Shape => shapes.find((shape) => shape.id === end)!;
      const [cx, cy] = middleOf(
        ['left-top', 'top-right', 'left-bottom', 'bottom-right'].flatMap(
          (side) => named(`grade-gem-${side}-in`).points,
        ),
      );
      const quarter = (shape: Shape): string => {
        const [x, y] = middleOf(shape.points);
        return `${x < cx ? 'left' : 'right'}-${y < cy ? 'top' : 'bottom'}`;
      };
      const sides = [
        ['left-top', 'left-top'],
        ['top-right', 'right-top'],
        ['left-bottom', 'left-bottom'],
        ['bottom-right', 'right-bottom'],
      ] as const;
      for (const [name, where] of sides) {
        for (const part of ['out', 'in']) {
          expect(quarter(named(`grade-gem-${name}-${part}`)), `${name} ${part}`).toBe(where);
        }
      }
      for (const tip of ['top', 'left', 'right', 'bottom']) {
        const halves = [1, 2].map((half) => named(`grade-gem-claw-${tip}-${half}`));
        // The two halves share the tip and the point, and each has a side of its own.
        const corners = new Set(halves.flatMap((half) => half.points.map(corner)));
        expect(corners.size, `${tip} claw`).toBe(4);
        const [x, y] = middleOf(halves.flatMap((half) => half.points));
        const across = x < cx ? 'left' : 'right';
        const down = y < cy ? 'top' : 'bottom';
        expect(Math.abs(x - cx) > Math.abs(y - cy) ? across : down, `${tip} claw`).toBe(tip);
      }
    });
  },
);

describe('the shapes of the built-in Facet styles', () => {
  it.each(GEM_STYLE_IDS)('%s declares the option, on for a new look', (id) => {
    const option = BUILTIN_STYLES.get(id)!.options.find((spec) => spec.key === GEM_KEY);
    expect(option).toMatchObject({ kind: 'boolean', label: 'Gem facets', default: true });
  });

  it.each(['builtin:leaderboard.facet', 'builtin:leaderboard.facet-chase'])(
    '%s draws the own row with two shapes more at most',
    (id) => {
      for (const scene of scenes(packOf(id))) {
        const { stone } = framesOf(scene, THEME);
        expect(stone.length, scene.name).toBeLessThanOrEqual(2);
      }
    },
  );
});
