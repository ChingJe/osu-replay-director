/**
 * The flat faces of a cut gem in an accent colour: one lamp, at the upper left, gives each face its
 * tone from the way it faces. Also the style option that shows the gem in place of a flat plate.
 */

import type { StyleNode, StyleParam } from '../types.ts';

/** A number of pixels, or an expression that gives one. */
type Size = number | string;
type Points = Size[][];

export const GEM_FACETS_PARAM: StyleParam = {
  key: 'gemFacets',
  kind: 'boolean',
  label: 'Gem facets',
  default: true,
  help: 'Cut faces in the accent colour, like a gem.',
};

export const GEM = `var(--${GEM_FACETS_PARAM.key})`;

export const gemOr = (gem: Size, flat: Size): string => `${GEM} ? ${gem} : ${flat}`;

const shownWhen = (node: StyleNode, condition: string): StyleNode => ({
  ...node,
  visible: node.visible === undefined ? condition : `${condition} and (${String(node.visible)})`,
});

export const whenGem = (node: StyleNode): StyleNode => shownWhen(node, GEM);
export const whenFlat = (node: StyleNode): StyleNode => shownWhen(node, `not ${GEM}`);

export const onGem = (text: StyleNode, accent: string): StyleNode => ({
  ...text,
  colour: gemOr(gemInk(accent), String(text.colour)),
  onChip: GEM,
});

const DARK = 'theme.surfaceSolid';

const FACING = {
  upperLeft: [-1, -1],
  top: [0, -1],
  left: [-1, 0],
  upperRight: [1, -1],
  lowerLeft: [-1, 1],
  bottom: [0, 1],
  right: [1, 0],
  lowerRight: [1, 1],
} as const;
type Facing = keyof typeof FACING;

/** The lamp stands up and to the left of the screen, this far from the line of sight (radians). */
const ZENITH = Math.PI / 4;
const LAMP = [-Math.SQRT1_2, -Math.SQRT1_2] as const;
/** How far a face leans from the table, degrees. */
const TILT = 35;

/** The share of white (positive) or black (negative) of a face that looks `(x, y)`. */
function shade([x, y]: readonly [number, number], tilt: number): number {
  const lean = (tilt * Math.PI) / 180;
  const along = (x * LAMP[0] + y * LAMP[1]) / Math.hypot(x, y);
  const lit = Math.sin(lean) * Math.sin(ZENITH) * along + (Math.cos(lean) - 1) * Math.cos(ZENITH);
  return Math.round((lit >= 0 ? Math.min(0.6, lit * 2.1) : lit * 0.3) * 1000) / 1000;
}

/** The colour of a face of a stone in `accent` that looks `facing` and leans `tilt` degrees. */
export function faceTone(
  accent: string,
  facing: Facing | readonly [number, number],
  tilt = TILT,
): string {
  const share = shade(typeof facing === 'string' ? FACING[facing] : facing, tilt);
  if (Math.abs(share) < 0.005) return accent;
  return share > 0 ? `mix(${accent}, #ffffff, ${share})` : `mix(${accent}, #000000, ${-share})`;
}

/** The colour of the thin line of a setting: lighter for a dark accent, which would not show. */
export const settingTone = (accent: string): string =>
  `mix(${accent}, #ffffff, luma(${accent}) > 0.18 ? 0.12 : 0.35)`;

export const settingStroke = (
  accent: string,
): { width: number; colour: string; join: 'miter' } => ({
  width: 1.5,
  colour: settingTone(accent),
  join: 'miter',
});

// The middle step is for accents of middling light, where near black falls short of 4.5:1.
export const gemInk = (accent: string): string =>
  `(luma(${accent}) > 0.201 ? #111111 : luma(${accent}) > 0.18 ? #000000 : #ffffff)`;

// White ink does not read on the lit corner, so long figures on such a stone have less room.
export const gemRoom = (accent: string, darkInk: number, whiteInk: number): string =>
  `(luma(${accent}) > 0.18 ? ${darkInk} : ${whiteInk})`;

const plus = (a: Size, b: Size): Size =>
  typeof a === 'number' && typeof b === 'number' ? a + b : b === 0 ? a : `(${a}) + ${b}`;
const minus = (a: Size, b: Size): Size =>
  typeof a === 'number' && typeof b === 'number' ? a - b : b === 0 ? a : `(${a}) - (${b})`;

/** A rectangle with its corners cut at 45 degrees; a corner left out is square. */
export interface GemBox {
  readonly x0: Size;
  readonly y0: Size;
  readonly x1: Size;
  readonly y1: Size;
  readonly cut: {
    readonly tl?: Size;
    readonly tr?: Size;
    readonly br?: Size;
    readonly bl?: Size;
  };
}

/** The cut of a corner of a shape `gap` px inside one that is cut by `cut`. */
export const insetCut = (cut: number, gap: number): number =>
  Math.max(0, Math.round((cut - gap * 0.59) * 10) / 10);

function gemOutline({ x0, y0, x1, y1, cut }: GemBox): Points {
  const { tl = 0, tr = 0, br = 0, bl = 0 } = cut;
  return [
    [x0, plus(y0, tl)],
    [plus(x0, tl), y0],
    [minus(x1, tr), y0],
    [x1, plus(y0, tr)],
    [x1, minus(y1, br)],
    [minus(x1, br), y1],
    [plus(x0, bl), y1],
    [x0, minus(y1, bl)],
  ];
}

const polygon = (
  id: string,
  points: Points,
  fill: string,
  more: Record<string, unknown> = {},
): StyleNode => ({ type: 'polygon', id, points, fill, ...more });

export const gemSetting = (id: string, box: GemBox, accent: string): StyleNode =>
  polygon(id, gemOutline(box), DARK, { stroke: settingStroke(accent) });

/**
 * The faces at the edges of a stone, each as wide as it is told. `bright` is how far the lit corner
 * reaches along the top and the left; `lower` and `dark` are the two lower corners.
 */
export const gemFaces = {
  bright(id: string, { x0, y0, cut }: GemBox, accent: string, size: number): StyleNode {
    const tl = cut.tl ?? 0;
    const points = [
      [x0, plus(y0, tl)],
      [plus(x0, tl), y0],
      [plus(x0, size), y0],
      [x0, plus(y0, size)],
    ];
    return polygon(id, points, faceTone(accent, 'upperLeft'));
  },
  /** `from` is where the face starts, clear of the lit corner. */
  top(id: string, { x0, y0, x1, cut }: GemBox, accent: string, size: number, from: number) {
    const end = minus(x1, cut.tr ?? 0);
    const points = [
      [plus(x0, from), y0],
      [end, y0],
      [end, plus(y0, size)],
      [plus(x0, from - size), plus(y0, size)],
    ];
    return polygon(id, points, faceTone(accent, 'top'));
  },
  bottom(id: string, { x0, x1, y1, cut }: GemBox, accent: string, size: number): StyleNode {
    const start = plus(x0, cut.bl ?? 0);
    const end = minus(x1, cut.br ?? 0);
    const points = [
      [start, y1],
      [end, y1],
      [end, minus(y1, size)],
      [start, minus(y1, size)],
    ];
    return polygon(id, points, faceTone(accent, 'bottom'));
  },
  left(
    id: string,
    { x0, y0, y1 }: GemBox,
    accent: string,
    size: { readonly bright: number; readonly left: number; readonly lower: number },
  ): StyleNode {
    const points = [
      [x0, plus(y0, size.bright)],
      [plus(x0, size.left), plus(y0, size.bright - size.left)],
      [plus(x0, size.left), minus(y1, size.lower - size.left)],
      [x0, minus(y1, size.lower)],
    ];
    return polygon(id, points, faceTone(accent, 'left'));
  },
  lower(id: string, { x0, y1, cut }: GemBox, accent: string, size: number): StyleNode {
    const bl = cut.bl ?? 0;
    const points = [
      [x0, minus(y1, size)],
      [plus(x0, size), y1],
      [plus(x0, bl), y1],
      [x0, minus(y1, bl)],
    ];
    return polygon(id, points, faceTone(accent, 'lowerLeft'));
  },
  right(
    id: string,
    { y0, x1, y1, cut }: GemBox,
    accent: string,
    size: { readonly right: number; readonly dark: number },
  ): StyleNode {
    const tr = cut.tr ?? 0;
    const points = [
      [minus(x1, tr), y0],
      [x1, plus(y0, tr)],
      [x1, minus(y1, size.dark)],
      [minus(x1, size.right), minus(y1, size.dark - size.right)],
      [minus(x1, size.right), plus(y0, tr)],
      [minus(x1, plus(tr, size.right)), y0],
    ];
    return polygon(id, points, faceTone(accent, 'right'));
  },
  dark(id: string, { x1, y1, cut }: GemBox, accent: string, size: number): StyleNode {
    const br = cut.br ?? 0;
    const points = [
      [x1, minus(y1, size)],
      [x1, minus(y1, br)],
      [minus(x1, br), y1],
      [minus(x1, size), y1],
    ];
    return polygon(id, points, faceTone(accent, 'lowerRight'));
  },
};

/** The width of each face at the edge of a stone, px. */
export interface GemSizes {
  readonly bright: number;
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly lower: number;
  readonly right: number;
  readonly dark: number;
}

export function gemStone(id: string, box: GemBox, accent: string, size: GemSizes): StyleNode[] {
  return [
    polygon(`${id}-table`, gemOutline(box), accent),
    gemFaces.top(`${id}-top`, box, accent, size.top, size.bright),
    gemFaces.bottom(`${id}-bottom`, box, accent, size.bottom),
    gemFaces.left(`${id}-left`, box, accent, size),
    gemFaces.right(`${id}-right`, box, accent, size),
    gemFaces.bright(`${id}-bright`, box, accent, size.bright),
    gemFaces.lower(`${id}-lower`, box, accent, size.lower),
    gemFaces.dark(`${id}-dark`, box, accent, size.dark),
  ];
}

/**
 * A stone with only its lit corner and one dark face round the right end and the lower edge, in two
 * polygons: for a row a list repeats, on a plate that is its table already.
 */
export function gemRow(
  id: string,
  box: GemBox,
  accent: string,
  size: {
    readonly bright: number;
    readonly bottom: number;
    readonly right: number;
    readonly dark: number;
  },
): StyleNode[] {
  const { x0, y0, x1, y1, cut } = box;
  const br = cut.br ?? 0;
  const { bottom, right, dark } = size;
  const points = [
    [minus(x1, right), y0],
    [x1, y0],
    [x1, minus(y1, br)],
    [minus(x1, br), y1],
    [x0, y1],
    [x0, minus(y1, bottom)],
    [minus(x1, dark), minus(y1, bottom)],
    [minus(x1, right), minus(y1, bottom + dark - right)],
  ];
  return [
    gemFaces.bright(`${id}-bright`, box, accent, size.bright),
    polygon(`${id}-dark`, points, faceTone(accent, 'right')),
  ];
}

export interface HuggingGem {
  readonly height: number;
  /** The width of each end of the stone, and the cut of its corners. */
  readonly cap: number;
  readonly cut: number;
  /** How far outside the stone the line of its setting runs. */
  readonly out: number;
  readonly accent: string;
  /** The padding of the middle, which is as wide as `body`. */
  readonly pad: number;
  /** How far from the left edge of the stone x = 0 of `body` stands. */
  readonly origin: number;
  readonly body: readonly StyleNode[];
  readonly size: GemSizes;
}

/**
 * A stone as wide as what stands on it, cut at the top left and bottom right: an end, a middle that
 * hugs `body` and an end. The setting is drawn outside and takes no room.
 */
export function huggingGem(id: string, spec: HuggingGem): StyleNode {
  const { height, cap, cut, out, accent, size, origin } = spec;
  const { bright, top, bottom, left, lower, right, dark } = size;
  const outerCut = Math.round((cut + out * 0.59) * 10) / 10;
  // A polygon of a given size takes that room in the layout, however far it draws.
  const sized = (node: StyleNode, width: number, high: number): StyleNode => ({
    ...node,
    width,
    height: high,
  });
  const end = (side: 'left' | 'right'): StyleNode => {
    const atLeft = side === 'left';
    const box = { x0: 0, y0: 0, x1: cap, y1: height, cut: atLeft ? { tl: cut } : { br: cut } };
    const edge = atLeft
      ? [
          [cap, -out],
          [outerCut - out, -out],
          [-out, outerCut - out],
          [-out, height + out],
          [cap, height + out],
        ]
      : [
          [0, -out],
          [cap + out, -out],
          [cap + out, height + out - outerCut],
          [cap + out - outerCut, height + out],
          [0, height + out],
        ];
    // The right end is drawn over the middle: its dark starts 1 px in, clear of the overlap,
    // where it would leave a dark seam.
    const back = atLeft ? edge : edge.map(([x, y]) => [x === 0 ? 1 : x!, y!]);
    const name = `${id}-${side}`;
    const nodes = [
      polygon(`${name}-back`, back, DARK),
      {
        type: 'polygon' as const,
        id: `${name}-frame`,
        points: edge,
        close: 'none',
        stroke: settingStroke(accent),
      },
      polygon(`${name}-table`, gemOutline(box), accent),
      ...(atLeft
        ? [
            gemFaces.top(`${name}-top`, box, accent, top, cut),
            gemFaces.bottom(`${name}-bottom`, box, accent, bottom),
            gemFaces.left(`${name}-face`, box, accent, { bright, left, lower }),
            gemFaces.lower(`${name}-lower`, box, accent, lower),
          ]
        : [
            gemFaces.top(`${name}-top`, box, accent, top, 0),
            gemFaces.bottom(`${name}-bottom`, box, accent, bottom),
            gemFaces.right(`${name}-face`, box, accent, { right, dark }),
            gemFaces.dark(`${name}-dark`, box, accent, dark),
          ]),
    ];
    return {
      type: 'group',
      id: name,
      width: cap,
      height,
      children: nodes.map((node) => sized(node, cap, height)),
    };
  };
  const strip = (name: string, y: number, high: number, fill: string): StyleNode => ({
    type: 'rect',
    id: `${id}-${name}`,
    y,
    width: '100%',
    height: high,
    fill,
  });
  const lit = gemFaces.bright(
    `${id}-bright`,
    { x0: -origin, y0: 0, x1: 0, y1: height, cut: { tl: cut } },
    accent,
    bright,
  );
  return {
    type: 'group',
    id,
    hug: true,
    layout: { direction: 'row', gap: -1 },
    children: [
      end('left'),
      {
        type: 'group',
        id: `${id}-body`,
        hug: true,
        padding: [0, spec.pad, 0, spec.pad],
        children: [
          strip('back', -out, height + 2 * out, DARK),
          strip('frame-top', -out - 0.75, 1.5, settingTone(accent)),
          strip('frame-bottom', height + out - 0.75, 1.5, settingTone(accent)),
          strip('table', 0, height, accent),
          strip('upper', 0, top, faceTone(accent, 'top')),
          strip('low', height - bottom, bottom, faceTone(accent, 'bottom')),
          sized(lit, 1, 1),
          { type: 'rect', id: `${id}-rule`, x: 0, y: 0, width: 0, height },
          ...spec.body,
        ],
      },
      end('right'),
    ],
  };
}

export interface GemBezel {
  /** The centre of the diamond, the same across and down. */
  readonly middle: number;
  /** Half diagonals: the outer line, the outer and inner edge of the bezel and the ridge between. */
  readonly line: number;
  readonly outer: number;
  readonly ridge: number;
  readonly inner: number;
  /** How wide a claw is at a tip, and how far it reaches in over what the bezel holds. */
  readonly claw: number;
  readonly reach: number;
  /** Where the lit stretch of the upper left side starts and ends, as shares of the side. */
  readonly glint: readonly [number, number];
}

export function gemBezel(
  id: string,
  spec: GemBezel,
  accent: string,
): { readonly under: StyleNode[]; readonly over: StyleNode[] } {
  const { middle, outer, ridge, inner, claw, reach, glint } = spec;
  const way = { top: [0, -1], right: [1, 0], bottom: [0, 1], left: [-1, 0] } as const;
  type Tip = keyof typeof way;
  const at = (tip: Tip, half: number): number[] => [
    middle + way[tip][0] * half,
    middle + way[tip][1] * half,
  ];
  const between = (from: number[], to: number[], share: number): number[] =>
    [0, 1].map((i) => Math.round((from[i]! + (to[i]! - from[i]!) * share) * 10) / 10);
  const diamond = (half: number): number[][] => [
    at('top', half),
    at('right', half),
    at('bottom', half),
    at('left', half),
  ];
  // The bezel is alike on its four sides. Each side is the upper left one turned about the
  // middle, so that all four share one picture (a picture is made per shape of points).
  const turned = (node: StyleNode, quarters: number, mirrored = false): StyleNode => ({
    ...node,
    ...(quarters === 0 ? {} : { rotate: quarters * 90 }),
    ...(mirrored ? { scale: [-1, 1] } : {}),
    ...(quarters === 0 && !mirrored ? {} : { origin: [middle, middle] }),
  });
  const side = (from: number, to: number): number[][] => [
    at('left', from),
    at('top', from),
    at('top', to),
    at('left', to),
  ];
  const sides: readonly (readonly [string, Facing, number])[] = [
    ['left-top', 'upperLeft', 0],
    ['top-right', 'upperRight', 1],
    ['left-bottom', 'lowerLeft', 3],
    ['bottom-right', 'lowerRight', 2],
  ];
  const faces = sides.flatMap(([where, facing, quarters]): StyleNode[] => {
    // The side that faces the lamp leans a little only, so that no more than its glint is bright.
    const lit = facing === 'upperLeft';
    const name = `${id}-${where}`;
    const face = (part: string, from: number, to: number, tone: string): StyleNode =>
      turned(polygon(`${name}-${part}`, side(from, to), tone), quarters);
    const nodes = [
      face('out', outer, ridge, faceTone(accent, facing, lit ? 14 : TILT)),
      face('in', ridge, inner, faceTone(accent, facing, lit ? 4 : 10)),
    ];
    if (!lit) return nodes;
    const along = (half: number, share: number): number[] =>
      between(at('left', half), at('top', half), share);
    const stretch = [
      along(outer, glint[0]),
      along(outer, glint[1]),
      along(ridge, glint[1] - 0.04),
      along(ridge, glint[0] - 0.04),
    ];
    return [...nodes, polygon(`${id}-glint`, stretch, faceTone(accent, facing))];
  });
  const seam = { stroke: { width: 2, colour: DARK, join: 'miter' } };
  // Every claw is the top one turned; its two halves are one shape and its mirror.
  const beside = (next: Tip): number[] => between(at('top', ridge), at(next, ridge), claw / ridge);
  const end = at('top', outer);
  const point = at('top', inner - reach);
  const half = [end, beside('left'), point];
  const whole = [end, beside('left'), point, beside('right')];
  const tips: readonly (readonly [Tip, number, Facing, Facing])[] = [
    ['top', 0, 'upperLeft', 'upperRight'],
    ['left', 3, 'upperLeft', 'lowerLeft'],
    ['right', 1, 'upperRight', 'lowerRight'],
    ['bottom', 2, 'lowerLeft', 'lowerRight'],
  ];
  const claws = tips.flatMap(([tip, quarters, first, second]): StyleNode[] => {
    const name = `${id}-claw-${tip}`;
    // Turned past a half, the half drawn to the left of the point is the claw's second.
    const swapped = quarters > 1;
    return [
      turned(polygon(`${name}-1`, half, faceTone(accent, first, 20)), quarters, swapped),
      turned(polygon(`${name}-2`, half, faceTone(accent, second, 20)), quarters, !swapped),
      turned({ type: 'polygon', id: name, points: whole, ...seam }, quarters),
    ];
  });
  return {
    under: [
      {
        type: 'polygon',
        id: `${id}-frame`,
        points: diamond(spec.line),
        stroke: { width: 2, colour: settingTone(accent), join: 'miter' },
      },
      ...faces,
    ],
    over: [{ type: 'polygon', id: `${id}-seat`, points: diamond(inner), ...seam }, ...claws],
  };
}
