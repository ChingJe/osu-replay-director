/**
 * The small parts the thumbnails of the sets are made of: a text of the set's face, a plate that is
 * as wide as what is written on it (rectangular, rounded, outlined or leaning), the pictures
 * under everything and the row of a caption whose words are in two colours.
 */

import type { FontRole } from '../../../theme/theme.ts';
import type { StyleNode } from '../../types.ts';
import { cutChip } from '../cut-draw.ts';
import { inkRect } from '../paper-draw.ts';
import { glyphY } from './font-lifts.ts';
import type { LookBorder, LookPlate, LookShadow, SetLook } from './thumbnail-set-looks.ts';

/** The theme's font of each role, as a pack names it. */
const THEME_FONTS: Readonly<Record<FontRole, string>> = {
  display: 'theme.display',
  body: 'theme.body',
  numbers: 'theme.numbers',
};

/**
 * What a text of a set may say beyond its place and size; the rest comes from the set. The font
 * is a role of the thumbnail's theme: `numbers` for the figures, `body` for the labels and
 * `display` for the title and the name.
 */
export interface SetText {
  id: string;
  text: string;
  x: number | string;
  y: number | string;
  size: number | string;
  weight: number;
  colour: string;
  align?: 'left' | 'center' | 'right';
  /** Letter spacing in sizes of the text. */
  spacing?: number;
  role: FontRole;
  italic?: boolean;
  upper?: boolean;
  shadow?: LookShadow | null;
  /** The dark edge round the text, `look.outline`. */
  outline?: LookBorder | null;
  visible?: string;
  /**
   * The height of the line the text is centred in (default: its size, a line height of 1; null:
   * the text has no box height of its own). A plate that hugs a text is as high as that line.
   */
  line?: number | string | null;
  /** Anything else a text node takes (a width and a limit, for a text that must fit). */
  extra?: Record<string, unknown>;
}

/** `value` as the operand of an expression. */
function operand(value: number | string): string {
  return typeof value === 'number' ? String(value) : `(${value})`;
}

/** The shadow of a text as the format writes it. */
function shadowOf(shadow: LookShadow): Record<string, unknown> {
  return { x: shadow.x, y: shadow.y, blur: shadow.blur, colour: shadow.colour };
}

/**
 * A line of text whose vertical middle is at `y`: the text sits in a box `line` high (the size
 * unless said otherwise), so that what hugs it measures the line and not the font's own height.
 * Where it sits also depends on the font it is drawn in (see `font-lifts.ts`).
 */
export function setText(spec: SetText): StyleNode {
  const size = typeof spec.size === 'number' ? spec.size : null;
  const line = spec.line === undefined ? spec.size : spec.line;
  const all = [spec.y, line, spec.size];
  const whole = all.every((value) => typeof value === 'number');
  const boxed =
    line === null
      ? {}
      : {
          y: whole
            ? Math.round((spec.y as number) * 100 - (line as number) * 50) / 100
            : `${operand(spec.y)} - ${operand(line)} / 2`,
          height: line,
        };
  const node: StyleNode = {
    type: 'text',
    id: spec.id,
    ...(spec.visible === undefined ? {} : { visible: spec.visible }),
    text: spec.text,
    x: spec.x,
    y: spec.y,
    align: spec.align ?? 'left',
    valign: 'middle',
    font: THEME_FONTS[spec.role],
    size: spec.size,
    weight: spec.weight,
    ...(spec.italic === true ? { italic: true } : {}),
    ...(spec.spacing === undefined || spec.spacing === 0 || size === null
      ? {}
      : { letterSpacing: Math.round(spec.spacing * size * 100) / 100 }),
    ...(spec.upper === true ? { uppercase: true } : {}),
    colour: spec.colour,
    ...(spec.shadow === undefined || spec.shadow === null ? {} : { shadow: shadowOf(spec.shadow) }),
    ...(spec.outline === undefined || spec.outline === null
      ? {}
      : { outline: { width: spec.outline.width, colour: spec.outline.colour } }),
    ...boxed,
    ...spec.extra,
  };
  return line === null
    ? node
    : { ...node, y: glyphY(spec.role, whole, node.y as number | string, spec.size) };
}

/** Where a plate's text and rule sit: a plate `height` high holds its text in the middle. */
export interface ThumbnailPlateSpec {
  id: string;
  visible?: string;
  plate: LookPlate;
  /** The room at each side of the text (a number for a plate with cut corners), and the plate's height. */
  padX: number | string;
  height: number | string;
  /** Padding above and below the height (Block's result plate hangs from its text). */
  padTop?: number;
  padBottom?: number;
  /** A fill that replaces the plate's own (an expression). */
  fill?: string;
  /** The second ink of a plate of paper: a rectangle of `fill` `off` px right and down of the plate, drawn under it. */
  ink?: { id: string; off: number; fill: string };
  /** What is on the plate; its texts start at x 0 and are centred on `height / 2`. */
  children: StyleNode[];
}

/** A rectangle of the plate's fill and border that fills the box of the group it is in. */
function backdrop(id: string, plate: LookPlate, fill: string | null): StyleNode | null {
  if (fill === null && plate.border === null) return null;
  return {
    type: 'rect',
    id: `${id}-plate`,
    width: '100%',
    height: '100%',
    ...(plate.radius > 0 ? { radius: plate.radius } : {}),
    ...(fill === null ? {} : { fill }),
    ...(plate.border === null
      ? {}
      : { stroke: { width: plate.border.width, colour: plate.border.colour, align: 'inside' } }),
  };
}

/** A triangle at the end of a leaning plate: `side` is the end it closes. */
function cap(
  id: string,
  side: 'left' | 'right',
  lean: number,
  height: number | string,
  fill: string,
) {
  const points =
    side === 'left'
      ? [
          [lean, 0],
          [lean, height],
          [0, height],
        ]
      : [
          [0, 0],
          [lean, 0],
          [0, height],
        ];
  return { type: 'polygon', id, width: lean, height, points, fill } as StyleNode;
}

/** What a leaning plate's body is padded by at each side: its pad less the lean the triangles take. */
function leanPad(padX: number | string, lean: number): number | string {
  return typeof padX === 'number' ? Math.max(0, padX - lean) : `max(0, (${padX}) - ${lean})`;
}

/**
 * A plate as wide as its children plus `padX` each side: a group that hugs them, with the
 * plate's rectangle behind. A leaning plate is the same body between two triangles in a row,
 * since a polygon cannot take the width of what is on it. The group's origin is where the
 * children start, so a plate that is placed (not laid out) is placed by its text.
 */
export function plateOf(spec: ThumbnailPlateSpec): StyleNode {
  const { plate } = spec;
  const fill = spec.fill ?? plate.fill;
  const spacer: StyleNode = {
    type: 'rect',
    id: `${spec.id}-rule`,
    x: 0,
    y: 0,
    width: 0,
    height: spec.height,
  };
  if (plate.cut !== undefined && plate.cut > 0) {
    if (typeof spec.padX !== 'number') {
      throw new RangeError(`The plate ${spec.id} has cut corners, so its padding must be a number`);
    }
    return cutChip(spec.id, {
      height: spec.height,
      cut: plate.cut,
      pad: spec.padX,
      fill: fill ?? '#111111',
      ...(spec.visible === undefined ? {} : { visible: spec.visible }),
      children: spec.children,
    });
  }
  if (plate.lean === 0) {
    const behind = backdrop(spec.id, plate, fill);
    const ink = spec.ink;
    return {
      type: 'group',
      id: spec.id,
      ...(spec.visible === undefined ? {} : { visible: spec.visible }),
      hug: true,
      padding: [spec.padTop ?? 0, spec.padX, spec.padBottom ?? 0, spec.padX],
      children: [
        ...(ink === undefined
          ? []
          : [inkRect(ink.id, { width: '100%', height: '100%' }, ink.fill, ink.off)]),
        ...(behind === null ? [] : [behind]),
        spacer,
        ...spec.children,
      ],
    };
  }
  // A leaning plate has the fill of a plate; its height is a number or an expression of the
  // thumbnail's options.
  const { height } = spec;
  const colour = fill ?? '#111111';
  return {
    type: 'group',
    id: `${spec.id}-lean`,
    ...(spec.visible === undefined ? {} : { visible: spec.visible }),
    hug: true,
    layout: { direction: 'row', gap: 0 },
    children: [
      cap(`${spec.id}-left`, 'left', plate.lean, height, colour),
      {
        type: 'group',
        id: spec.id,
        hug: true,
        padding: [0, leanPad(spec.padX, plate.lean), 0, leanPad(spec.padX, plate.lean)],
        children: [
          { type: 'rect', id: `${spec.id}-plate`, width: '100%', height: '100%', fill: colour },
          spacer,
          ...spec.children,
        ],
      },
      cap(`${spec.id}-right`, 'right', plate.lean, height, colour),
    ],
  };
}

/** A row `width` wide that puts `child` at its start, middle or end (a plate's width is its text's). */
export function inRow(spec: {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  align: 'start' | 'center' | 'end';
  child: StyleNode;
}): StyleNode {
  return {
    type: 'group',
    id: spec.id,
    x: spec.x,
    y: spec.y,
    width: spec.width,
    height: spec.height,
    layout: { direction: 'row', gap: 0, align: spec.align },
    children: [spec.child],
  };
}

/**
 * The two halves of the picture: the upper one dimmed a little with a shade along its edges, the
 * lower one blurred and dark, under the text. Both are drawn from a 16:9 picture the size of the
 * canvas, the upper one showing the part above the middle and the lower one the part below.
 */
export function halves(look: SetLook): StyleNode[] {
  const darker = (share: number): string =>
    `alpha(#000000, ${Math.round((1 - share) * 100) / 100})`;
  return [
    {
      type: 'rect',
      id: 'fallback',
      width: 1280,
      height: 720,
      fill: 'linear-gradient(180deg, #1d2333, #0b0e16)',
    },
    {
      type: 'group',
      id: 'upper',
      x: 0,
      y: 0,
      width: 1280,
      height: 268,
      clip: true,
      children: [
        {
          type: 'image',
          id: 'upper-picture',
          src: 'beatmap.background',
          fit: 'cover',
          x: 0,
          y: -135.6,
          width: 1280,
          height: 720,
        },
        { type: 'rect', id: 'upper-dim', width: 1280, height: 268, fill: darker(look.topBright) },
        {
          type: 'rect',
          id: 'upper-shade',
          width: 1280,
          height: 268,
          fill:
            look.bracket?.shade ??
            'linear-gradient(180deg, #0000008c 0%, #00000040 55%, #00000059 100%)',
        },
      ],
    },
    {
      type: 'group',
      id: 'lower',
      x: 0,
      y: 268,
      width: 1280,
      height: 452,
      clip: true,
      children: [
        {
          type: 'image',
          id: 'lower-picture',
          src: 'beatmap.background',
          fit: 'cover',
          x: -30,
          y: -199.25,
          width: 1340,
          height: 753.75,
          blur: 14,
        },
        { type: 'rect', id: 'lower-dim', width: 1280, height: 452, fill: darker(look.lowBright) },
      ],
    },
  ];
}
