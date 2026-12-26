// The looks that draw two plays, and what each moves to show who is ahead.
import type { LookId } from '../packages/core/src/theme/looks.ts';
import type {
  FrameNode,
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

const sameColour = (a: Colour, hex: string): boolean => {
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

/** The figure itself: how large it is written, and whether in the accent. */
const figure: TwoPlayLook['read'] = (all, side, accent) => {
  const { node, x } = found(all, `${side}-pp`);
  const { size, colour } = node as TextFrame;
  return { size, middle: x, lit: sameColour(colour, accent) };
};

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
    sizes: (lead) => [96 + 70 * lead, 96 - 34 * lead],
    read: figure,
  },
  {
    look: 'hairline',
    shape: 'vertical',
    sizes: (lead) => [55 + 7 * lead, 55 - 9 * lead],
    read: figure,
  },
];
