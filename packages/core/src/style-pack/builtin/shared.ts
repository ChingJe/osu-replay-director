import type { StyleNode, StylePackManifest } from '../types.ts';

/**
 * The soft shadow under the application's own widgets' text: `text-shadow: 0 2px 6px` in black at
 * 70 %.
 */
export const WIDGET_TEXT_SHADOW = { y: 2, blur: 6, colour: 'alpha(#000000, 0.7)' } as const;

/**
 * The distance of the widgets' text shadow. PixiJS adds a shadow's distance to the width and
 * height of a text and places the text by its anchor times that size, while the pack format
 * places a text by its own box; `widgetText` offsets positions by this distance so that the text
 * lands where an anchored text would.
 */
const SHADOW_DISTANCE = 2;

/** A text of the application's own widgets: Inter, white, in the soft shadow. */
interface WidgetTextSpec {
  readonly id: string;
  readonly text: string;
  /** Where the old drawing anchored the text (its left, middle or right, and its middle). */
  readonly x: number;
  readonly y: number;
  readonly align?: 'left' | 'center' | 'right';
  readonly size: number;
  readonly weight: number;
  /** The text's colour (white when left out). */
  readonly colour?: string;
  /** A colour the drawn text is multiplied by: white text tinted, as the drawing it replaces did. */
  readonly tint?: string;
  readonly letterSpacing?: string;
  readonly visible?: string;
}

const ANCHOR = { left: 0, center: 0.5, right: 1 } as const;

/**
 * A line of widget text at the point the drawing it replaces anchored it at: the anchor counted
 * the shadow's distance in the text's size, which is taken off again.
 */
export function widgetText(spec: WidgetTextSpec): StyleNode {
  const align = spec.align ?? 'left';
  return {
    type: 'text',
    id: spec.id,
    ...(spec.visible === undefined ? {} : { visible: spec.visible }),
    text: spec.text,
    x: spec.x - SHADOW_DISTANCE * ANCHOR[align],
    y: spec.y - SHADOW_DISTANCE / 2,
    align,
    valign: 'middle',
    font: 'inter',
    size: spec.size,
    weight: spec.weight,
    ...(spec.letterSpacing === undefined ? {} : { letterSpacing: spec.letterSpacing }),
    colour: spec.colour ?? '#ffffff',
    ...(spec.tint === undefined ? {} : { tint: spec.tint }),
    shadow: WIDGET_TEXT_SHADOW,
  };
}

/** The muted tones a stand-in profile picture is drawn in, one for each name by its hash. */
export const PLACEHOLDER_TONES = [
  '#4f6a8a',
  '#5a7a62',
  '#76608a',
  '#8a5a68',
  '#5a8580',
  '#8a845a',
  '#8a6a4f',
] as const;

/** The variables of the styles whose text stands on its own: the theme's shadow, if it has one. */
export const FREE_TEXT_VARS = {
  shadow: 'alpha(#000000, var(--grow) * min(1, theme.shadow * 2))',
  // The shadow's distance in px: 1 when the theme has a text shadow, else 0. It is counted in the
  // size PixiJS gives a text, so the styles offset their texts by it (see `SHADOW_DISTANCE`).
  grow: 'theme.shadow > 0 ? 1 : 0',
} as const;

/** The shadow of a text that stands on its own (see `FREE_TEXT_VARS`). */
export const FREE_TEXT_SHADOW = { y: 'var(--grow)', blur: 4, colour: 'var(--shadow)' } as const;

/** `value` moved by `by`: a number as a number, an expression as an expression. */
function offset(value: number | string, by: number): number | string {
  if (typeof value === 'number') return value + by;
  return by < 0 ? `${value} - ${-by}` : `${value} + ${by}`;
}

/** A box of a pack: where it is and how large, as numbers or expressions. */
interface PlateBox {
  readonly x?: number | string;
  readonly y?: number | string;
  readonly width: number | string;
  readonly height: number | string;
}

/**
 * The theme's plate behind a box (the pack's own when `box` is left out): its surface and a
 * one-pixel rule, the rule alone, or none. `when` (an expression) switches the whole plate off;
 * `prefix` names its two nodes.
 */
export function plateNodes(when?: string, box?: PlateBox, prefix = 'plate'): StyleNode[] {
  const on = when === undefined ? '' : `${when} and `;
  const at = { x: box?.x ?? 0, y: box?.y ?? 0 };
  const width = box?.width ?? 'box.width';
  const height = box?.height ?? 'box.height';
  return [
    {
      type: 'rect',
      id: `${prefix}-fill`,
      visible: `${on}theme.plate == 'solid'`,
      x: offset(at.x, 0.5),
      y: offset(at.y, 0.5),
      width: offset(width, -1),
      height: offset(height, -1),
      radius: 3,
      fill: 'theme.surface',
    },
    {
      // Radius 3.5 so that the rule, drawn half a pixel inside the box, runs on a 3 px corner.
      type: 'rect',
      id: `${prefix}-rule`,
      visible: `${on}theme.plate != 'none'`,
      ...(box?.x === undefined ? {} : { x: box.x }),
      ...(box?.y === undefined ? {} : { y: box.y }),
      width,
      height,
      radius: 3.5,
      stroke: { width: 1, colour: 'theme.border' },
    },
  ];
}

/**
 * Corner marks round the box: at each corner two strokes `length` long and `stroke` thick, in
 * `colour`. The box is `width` by `height` from the origin of the group they are put in.
 */
export function cornerMarks(
  spec: {
    readonly width: number | string;
    readonly height: number | string;
    readonly length: number;
    readonly stroke: number;
    readonly colour: string;
  },
  prefix = 'corner',
): StyleNode[] {
  const { length, stroke, colour } = spec;
  const nodes: StyleNode[] = [];
  for (const [side, sx] of [
    ['left', 0],
    ['right', 1],
  ] as const) {
    for (const [edge, sy] of [
      ['top', 0],
      ['bottom', 1],
    ] as const) {
      nodes.push(
        {
          type: 'rect',
          id: `${prefix}-${edge}-${side}-h`,
          x: sx === 0 ? 0 : offset(spec.width, -length),
          y: sy === 0 ? 0 : offset(spec.height, -stroke),
          width: length,
          height: stroke,
          fill: colour,
        },
        {
          type: 'rect',
          id: `${prefix}-${edge}-${side}-v`,
          x: sx === 0 ? 0 : offset(spec.width, -stroke),
          y: sy === 0 ? 0 : offset(spec.height, -length),
          width: stroke,
          height: length,
          fill: colour,
        },
      );
    }
  }
  return nodes;
}

/** A small label in the theme's body font and label style, `size` px high. */
export function themeLabel(spec: {
  readonly id: string;
  readonly text: string;
  readonly y: number | string;
  readonly size: number;
  readonly colour?: string;
}): StyleNode {
  return {
    type: 'text',
    id: spec.id,
    text: spec.text,
    y: spec.y,
    valign: 'middle',
    font: 'theme.body',
    size: spec.size,
    weight: 600,
    letterSpacing: `theme.letterSpacing * ${spec.size}`,
    colour: spec.colour ?? 'theme.muted',
    uppercase: 'theme.uppercase',
  };
}

/** The points of a five-pointed star of `radius` around (0, 0), the first at the top. */
export function starPoints(radius: number): [number, number][] {
  const points: [number, number][] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? radius : radius * 0.45;
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    points.push([r * Math.cos(angle), r * Math.sin(angle)]);
  }
  return points;
}

/** The part of a manifest every built-in style shares. */
type BuiltinSpec = Pick<StylePackManifest, 'type' | 'name' | 'description' | 'box' | 'place'> &
  Partial<Pick<StylePackManifest, 'params' | 'vars'>> & {
    /** The style's id without the namespace (`score.classic`). */
    readonly styleId: string;
    readonly root: StyleNode[];
  };

/** A built-in pack from what is particular to it. */
export function builtinManifest(spec: BuiltinSpec): StylePackManifest {
  const { styleId: nameId, ...rest } = spec;
  return {
    format: 'osu-replay-director/style',
    formatVersion: 1,
    id: `builtin:${nameId}`,
    version: '1.0.0',
    author: 'osu-replay-director',
    license: 'MIT',
    ...rest,
    box: { resize: 'scale', ...spec.box },
  };
}
