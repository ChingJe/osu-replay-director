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
  readonly colour?: string;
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
    shadow: WIDGET_TEXT_SHADOW,
  };
}

/** The variables of the styles whose text stands on its own: the theme's shadow, if it has one. */
export const FREE_TEXT_VARS = {
  shadow: 'alpha(#000000, var(--grow) * min(1, theme.shadow * 2))',
  // The shadow's distance in px: 1 when the theme has a text shadow, else 0. It is counted in the
  // size PixiJS gives a text, so the styles offset their texts by it (see `SHADOW_DISTANCE`).
  grow: 'theme.shadow > 0 ? 1 : 0',
} as const;

/** The shadow of a text that stands on its own (see `FREE_TEXT_VARS`). */
export const FREE_TEXT_SHADOW = { y: 'var(--grow)', blur: 4, colour: 'var(--shadow)' } as const;

/**
 * The theme's plate behind a box: its surface and a one-pixel rule, the rule alone, or none.
 * `when` (an expression) switches the whole plate off.
 */
export function plateNodes(when?: string): StyleNode[] {
  const on = when === undefined ? '' : `${when} and `;
  return [
    {
      type: 'rect',
      id: 'plate-fill',
      visible: `${on}theme.plate == 'solid'`,
      x: 0.5,
      y: 0.5,
      width: 'box.width - 1',
      height: 'box.height - 1',
      radius: 3,
      fill: 'theme.surface',
    },
    {
      // Radius 3.5 so that the rule, drawn half a pixel inside the box, runs on a 3 px corner.
      type: 'rect',
      id: 'plate-rule',
      visible: `${on}theme.plate != 'none'`,
      width: 'box.width',
      height: 'box.height',
      radius: 3.5,
      stroke: { width: 1, colour: 'theme.border' },
    },
  ];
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
    box: { ...spec.box, resize: 'scale' },
  };
}
