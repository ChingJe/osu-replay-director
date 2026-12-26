/** The flag of the player's country as the built-in styles draw it: at its own shape, in a frame of the look. */

import type { LookId } from '../../theme/looks.ts';
import type { StyleNode, StyleParam } from '../types.ts';
import { brackets } from './bracket-draw.ts';
import { CUT_COLOURS } from './cut-draw.ts';
import { RISO_INKS } from './riso-inks.ts';

/** True in a frame that draws the flag; a code with no flag is written whatever the option says. */
export const flagShown = (of: 'player' | 'token'): string =>
  `var(--countryAs) == 'flag' and ${of}.flag != null`;

export const codeShown = (of: 'player' | 'token'): string =>
  `var(--countryAs) != 'flag' or ${of}.flag == null`;

export const countryAsParam = (shown: 'flag' | 'code', enabledIf?: string): StyleParam => ({
  key: 'countryAs',
  kind: 'enum',
  label: 'Shown as',
  default: shown,
  choices: [
    { value: 'flag', label: 'Flag' },
    { value: 'code', label: 'Code' },
  ],
  under: 'country',
  ...(enabledIf === undefined ? {} : { enabledIf }),
});

/**
 * What stands round a flag: a thin line in a colour, Block's black edge and bar, Hairline's spaced
 * rule, Arcade's slanted plate, Riso's paper and slipped second ink, or Visor's corner brackets.
 */
export type FlagFrame =
  { readonly line: string } | 'block' | 'rule' | 'slant' | 'print' | 'corners';

export const FLAG_FRAMES: Readonly<Record<LookId, FlagFrame>> = Object.freeze({
  arc: { line: 'alpha(theme.text, 0.34)' },
  block: 'block',
  hairline: 'rule',
  arcade: 'slant',
  riso: 'print',
  visor: 'corners',
  facet: { line: CUT_COLOURS.outline },
});

export interface FlagSpec {
  readonly frame: FlagFrame;
  /** The flag's height, px. */
  readonly height: number;
  /** 1 as in play; 2 on a card, where the frame's lines are twice as far apart. */
  readonly scale: 1 | 2;
  readonly of: 'player' | 'token';
  /** The colour of the frame's accent: the theme's, or the option of a card or thumbnail. */
  readonly accent: string;
  /** The colour of Hairline's rule; the theme's text colour when left out. */
  readonly ink?: string;
  readonly visible?: string;
  /** Before the ids of the nodes, where a pack draws two. */
  readonly prefix?: string;
}

export interface FlagUnit {
  /** A group of the flag and its frame, `width` by `height`. */
  readonly node: StyleNode;
  /** An expression: the flags differ in shape. */
  readonly width: string;
  readonly height: number;
  /** How far under the unit's top the flag stands. */
  readonly top: number;
}

/** The parts of a frame under and over the flag, and the room it takes on each side. */
interface Framing {
  readonly sides: {
    readonly left: number;
    readonly right: number;
    readonly top: number;
    readonly bottom: number;
  };
  readonly under: StyleNode[];
  readonly over: StyleNode[];
}

export function flagUnit(spec: FlagSpec): FlagUnit {
  const { height: h, of, prefix = '' } = spec;
  const id = (name: string): string => `${prefix}${name}`;
  const wide = (more: number): string => `${h} * ${of}.flag.ratio${more === 0 ? '' : ` + ${more}`}`;
  const { sides, under, over } = framing(spec, id, wide);
  const { left, right, top, bottom } = sides;
  const width = wide(left + right);
  const height = h + top + bottom;
  return {
    width,
    height,
    top,
    node: {
      type: 'group',
      id: id('flag-unit'),
      ...(spec.visible === undefined ? {} : { visible: spec.visible }),
      width,
      height,
      children: [
        ...under,
        {
          type: 'image',
          id: id('flag'),
          src: `${of}.flag`,
          x: left,
          y: top,
          width: wide(0),
          height: h,
          fit: 'fill',
        },
        ...over,
      ],
    },
  };
}

/** A line just outside the flag. */
export function flagEdge(
  of: 'player' | 'token',
  box: { id: string; x: number | string; y: number; height: number },
  colour: string,
): StyleNode {
  return {
    type: 'rect',
    id: box.id,
    // Nepal's flag is no rectangle: a line round its box would be round empty space.
    visible: `${of}.flag.ratio >= 1`,
    x: box.x,
    y: box.y,
    width: `${box.height} * ${of}.flag.ratio`,
    height: box.height,
    stroke: { width: 1, colour, align: 'outside' },
  };
}

function framing(
  spec: FlagSpec,
  id: (name: string) => string,
  wide: (more: number) => string,
): Framing {
  const { frame, height: h, scale: s, of, accent, ink = 'theme.text' } = spec;
  const even = (side: number) => ({ left: side, right: side, top: side, bottom: side });
  const edge = (at: { x: number; y: number }, colour: string): StyleNode =>
    flagEdge(of, { id: id('flag-edge'), ...at, height: h }, colour);
  if (typeof frame === 'object') {
    return { sides: even(1), under: [], over: [edge({ x: 1, y: 1 }, frame.line)] };
  }
  switch (frame) {
    case 'block': {
      const margin = 2 * s + 1;
      const bar = s === 1 ? 2 : 5;
      const box = { width: wide(2 * margin), height: h + 2 * margin };
      return {
        sides: { ...even(margin), bottom: margin + bar },
        under: [
          { type: 'rect', id: id('flag-block'), ...box, fill: 'theme.surfaceSolid' },
          {
            type: 'rect',
            id: id('flag-bar'),
            y: box.height,
            width: box.width,
            height: bar,
            fill: accent,
          },
        ],
        over: [edge({ x: margin, y: margin }, 'theme.muted')],
      };
    }
    case 'rule': {
      const gap = 2 * s + 1;
      return {
        sides: even(gap),
        under: [],
        over: [
          {
            type: 'rect',
            id: id('flag-rule'),
            x: 0.5,
            y: 0.5,
            width: wide(2 * gap - 1),
            height: h + 2 * gap - 1,
            stroke: { width: 1, colour: `alpha(${ink}, 0.55)`, align: 'center' },
          },
        ],
      };
    }
    case 'slant': {
      const pad = 3 * s;
      const tall = h + 2 * pad;
      const lean = Math.round((tall * 7) / 30);
      const edgeWide = 2 * s;
      const total = wide(2 * lean + edgeWide);
      return {
        sides: { left: lean + edgeWide, right: lean, top: pad, bottom: pad },
        under: [
          {
            type: 'polygon',
            id: id('flag-slant'),
            points: [
              [lean, 0],
              [total, 0],
              [wide(lean + edgeWide), tall],
              [0, tall],
            ],
            fill: 'theme.surfaceSolid',
          },
          {
            type: 'polygon',
            id: id('flag-slant-edge'),
            points: [
              [lean, 0],
              [lean + edgeWide, 0],
              [edgeWide, tall],
              [0, tall],
            ],
            fill: accent,
          },
        ],
        over: [edge({ x: lean + edgeWide, y: pad }, 'alpha(theme.muted, 0.6)')],
      };
    }
    case 'print': {
      const margin = 2 * s;
      const off = s === 1 ? 3 : 6;
      const paper = { width: wide(2 * margin), height: h + 2 * margin };
      return {
        sides: { left: margin, top: margin, right: margin + off, bottom: margin + off },
        under: [
          {
            type: 'rect',
            id: id('flag-second'),
            x: off,
            y: off,
            ...paper,
            fill: RISO_INKS.secondInk,
          },
          { type: 'rect', id: id('flag-paper'), ...paper, fill: 'theme.surfaceSolid' },
        ],
        over: [edge({ x: margin, y: margin }, RISO_INKS.ink)],
      };
    }
    case 'corners': {
      const gap = s === 1 ? 3 : 6;
      const line = s === 1 ? 1.5 : 2;
      const side = gap + line;
      return {
        sides: even(side),
        under: [],
        over: [
          brackets(id('flag-corners'), {
            width: wide(2 * side),
            height: h + 2 * side,
            arm: s === 1 ? 5 : 11,
            stroke: line,
            colour: accent,
          }),
          edge({ x: side, y: side }, `alpha(${accent}, 0.4)`),
        ],
      };
    }
  }
}
