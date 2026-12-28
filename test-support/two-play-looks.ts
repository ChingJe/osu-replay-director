// The looks that draw two plays, and what each moves to show who is ahead.
import type { LookId } from '../packages/core/src/theme/looks.ts';
import type {
  FrameNode,
  PolygonFrame,
  RectFrame,
  TextFrame,
} from '../packages/core/src/style-packs/run/frame-types.ts';
import type { Colour } from '../packages/core/src/style-packs/run/values.ts';
import { colourOfHex } from '../packages/core/src/style-packs/run/values.ts';

export type Side = 'left' | 'right';

export interface Shown {
  readonly node: FrameNode;
  readonly x: number;
}

export interface SideShape {
  /** How long or high the shape of the side is, px of the pack. */
  readonly size: number;
  /** Where its middle is across the pack. */
  readonly middle: number;
  /** Whether the side is shown as the one ahead. */
  readonly lit: boolean;
}

export interface TwoPlayLook {
  readonly look: LookId;
  readonly shape: 'horizontal' | 'vertical';
  /** The difference is written once, in one place, whoever leads. */
  readonly oneGap?: true;
  /** The size of the shape ahead and of the one behind at `lead`, 0 to 1. */
  readonly sizes: (lead: number) => readonly [number, number];
  readonly read: (all: readonly Shown[], side: Side, accent: string) => SideShape;
}

/** The pack of `look` for a video of `shape`, of one of the four types. */
export const packIdOf = (type: string, look: LookId, shape: TwoPlayLook['shape']): string =>
  `builtin:${type}.${type === 'comparison' ? look : `${look}-pair`}${shape === 'vertical' ? '-vertical' : ''}`;

const found = (all: readonly Shown[], id: string): Shown => {
  const one = all.find(({ node }) => node.id === id);
  if (one === undefined) throw new Error(`No ${id} in the frame`);
  return one;
};

export const sameColour = (a: Colour, hex: string): boolean => {
  const b = colourOfHex(hex)!;
  return a.r === b.r && a.g === b.g && a.b === b.b;
};

/** A bar of its own width, in the accent for the side ahead. */
const bar: TwoPlayLook['read'] = (all, side, accent) => {
  const { node, x } = found(all, `${side}-bar`);
  const { width, fill } = node as RectFrame;
  return { size: width, middle: x + width / 2, lit: sameColour(fill as Colour, accent) };
};

/** A rect as high as the side's share, under or over a fill of the accent. */
const block =
  (id: string): TwoPlayLook['read'] =>
  (all, side) => {
    const { node, x } = found(all, `${side}-${id}`);
    const fill = all.find((one) => one.node.id === `${side}-fill`);
    const { width, height } = node as RectFrame;
    return { size: height, middle: x + width / 2, lit: (fill?.node.opacity ?? 0) > 0.5 };
  };

/** A run of ink as long as the side's share, longer than `least` for the side ahead. */
const run =
  (least: number): TwoPlayLook['read'] =>
  (all, side) => {
    const { node, x } = found(all, `${side}-run`);
    const { width } = node as RectFrame;
    return { size: width, middle: x + width / 2, lit: width > least + 0.5 };
  };

/** The bar from the zero of a scale, which lies on the side of the play ahead. */
const reach =
  (id: (side: Side) => string, along: 'x' | 'y', zero: number): TwoPlayLook['read'] =>
  (all, side) => {
    const { node, x } = found(all, id(side));
    const { width, height, y } = node as RectFrame;
    const [from, size] = along === 'x' ? [x, width] : [y, height];
    const ahead = size > 0 && from + size / 2 < zero === (side === 'left');
    return { size: ahead ? size : 0, middle: x + width / 2, lit: ahead };
  };

/** The figure itself: how large it is written, and whether in the accent. */
const figure: TwoPlayLook['read'] = (all, side, accent) => {
  const { node, x } = found(all, `${side}-pp`);
  const { size, colour } = node as TextFrame;
  return { size, middle: x, lit: sameColour(colour, accent) };
};

/** The notches lit for the side among `ids`, and the slab of the pp filled with the accent. */
const notches =
  (ids: (side: Side) => readonly string[]): TwoPlayLook['read'] =>
  (all, side, accent) => {
    const lit = ids(side).filter((id) =>
      sameColour((found(all, id).node as PolygonFrame).fill as Colour, accent),
    );
    const fill = all.find((one) => one.node.id === `${side}-fill`);
    const { x } = found(all, `${side}-pp`);
    return { size: lit.length, middle: x, lit: (fill?.node.opacity ?? 0) > 0.5 };
  };

/** The half of a cut stone on the side, and whether its lit faces show. */
const stone: TwoPlayLook['read'] = (all, side) => {
  const { node, x } = found(all, `${side}-stone`);
  const across = (node as PolygonFrame).points.filter((_, i) => i % 2 === 0);
  const [from, to] = [Math.min(...across), Math.max(...across)];
  const lit = all.find((one) => one.node.id === `${side}-lit-half`);
  return { size: to - from, middle: x + (from + to) / 2, lit: (lit?.node.opacity ?? 0) > 0.5 };
};

const each = (count: number, id: (i: number) => string): string[] =>
  Array.from({ length: count }, (_, i) => id(i));

/** A share of `count` notches, at least one of them, and none without a lead. */
const lighting =
  (count: number) =>
  (lead: number): readonly [number, number] => [
    lead === 0 ? 0 : Math.max(1, Math.ceil(count * lead)),
    0,
  ];

const shortened =
  (full: number) =>
  (lead: number): readonly [number, number] => [full, full * (1 - 0.6 * lead)];

export const TWO_PLAY_LOOKS: readonly TwoPlayLook[] = [
  { look: 'arc', shape: 'horizontal', oneGap: true, sizes: shortened(800), read: bar },
  { look: 'arc', shape: 'vertical', sizes: shortened(680), read: bar },
  {
    look: 'block',
    shape: 'horizontal',
    sizes: (lead) => [104 + 40 * lead, 104 - 22 * lead],
    read: block('block'),
  },
  {
    look: 'block',
    shape: 'vertical',
    sizes: (lead) => [60 + 10 * lead, 60 - 10 * lead],
    read: block('fill'),
  },
  {
    look: 'hairline',
    shape: 'horizontal',
    oneGap: true,
    sizes: (lead) => [116 + 30 * lead, 116 - 16 * lead],
    read: figure,
  },
  {
    look: 'hairline',
    shape: 'vertical',
    sizes: (lead) => [55 + 7 * lead, 55 - 9 * lead],
    read: figure,
  },
  {
    look: 'arcade',
    shape: 'horizontal',
    oneGap: true,
    sizes: lighting(12),
    // The ring lights from its top: clockwise towards the right, the other way towards the left.
    read: notches((side) => each(12, (i) => `notch-${side === 'right' ? i : 23 - i}`)),
  },
  {
    look: 'arcade',
    shape: 'vertical',
    sizes: lighting(8),
    read: notches((side) => each(8, (i) => `${side}-notch-before-${i}`)),
  },
  {
    look: 'riso',
    shape: 'horizontal',
    oneGap: true,
    sizes: (lead) => [12 + 560 * lead, 12],
    read: run(12),
  },
  {
    look: 'riso',
    shape: 'vertical',
    sizes: (lead) => [340 + 340 * lead, 340],
    read: run(340),
  },
  {
    look: 'visor',
    shape: 'horizontal',
    oneGap: true,
    sizes: (lead) => [540 * lead, 0],
    read: reach(() => 'scale-reach', 'x', 936),
  },
  {
    look: 'visor',
    shape: 'vertical',
    oneGap: true,
    sizes: (lead) => [280 * lead, 0],
    read: reach(() => 'left-scale-reach', 'y', 296.7),
  },
  {
    look: 'facet',
    shape: 'horizontal',
    sizes: (lead) => [317 + 70 * Math.min(1, 8 * lead) + 98 * lead, 317],
    read: stone,
  },
  {
    look: 'facet',
    shape: 'vertical',
    sizes: (lead) => [340 + 320 * lead, 340],
    read: stone,
  },
];
