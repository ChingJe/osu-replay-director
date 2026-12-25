import { STYLE_PACK_FORMAT_VERSION } from '../types.ts';
import type { StyleNode, StylePackManifest, StyleParam } from '../types.ts';

/**
 * The soft shadow under the built-in info packs' text: `text-shadow: 0 2px 6px` in black at
 * 70 %.
 */
export const WIDGET_TEXT_SHADOW = { y: 2, blur: 6, colour: 'alpha(#000000, 0.7)' } as const;

/**
 * How tall a font's box is at most, as a share of its size. The lines of a text are set a line
 * height apart (1.05) but the first line is as high as the font's box, which is taller than that
 * in every font the cards use; the limit leaves room for it.
 */
export const FONT_BOX = 1.35;

/** A colour that draws nothing: black at no opacity. */
export const CLEAR = 'alpha(#000000, 0)';

/**
 * The distance of the info packs' text shadow. PixiJS adds a shadow's distance to the width and
 * height of a text and places the text by its anchor times that size, while the pack format
 * places a text by its own box; `widgetText` offsets positions by this distance so that the text
 * lands where an anchored text would.
 */
const SHADOW_DISTANCE = 2;

/**
 * The least a one-line text of a card or a thumbnail shrinks to before it is cut (a share of its
 * size). Below 0.7 a long title is a smear: past it the end is cut and marked with an ellipsis,
 * so that what is shown stays readable at the size a card is looked at.
 */
export const ONE_LINE_FLOOR = 0.7;

/**
 * The least a count of key presses is shrunk to before what is beside it gives way: the least
 * share the text box checks accept, so that it stays readable. Keep it equal to `MIN_SHRINK` of
 * the text box checks.
 */
export const READABLE_SHRINK = 0.55;

/** The `fitSpacing` of a text that keeps the room it has at a letter spacing of `em` em. */
export function fitSpacingIn(em: number): string {
  return `${Number(em.toFixed(4))}em`;
}

/**
 * The letter spacing, in em, the labels of the standalone styles that read the theme's spacing
 * were made for: the spacing of the theme the layout presets draw them with (the Showcase's).
 */
export const STANDALONE_FIT_SPACING = 0.08;

/**
 * The properties of a text that fits one line in `room` (px): shrunk evenly down to `floor`,
 * and, where it is still too wide, cut and ended with an ellipsis. For titles, versions and
 * the like; a player's name is never cut, it is made smaller to fit.
 */
export function oneLine(
  room: number | string,
  floor: number = ONE_LINE_FLOOR,
): {
  readonly maxWidth: number | string;
  readonly shrink: 'both';
  readonly minShrink: number;
  readonly overflow: 'ellipsis';
} {
  return { maxWidth: room, shrink: 'both', minShrink: floor, overflow: 'ellipsis' };
}

/** A text of the built-in info packs: Inter, white, in the soft shadow. */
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

/** How strong the theme's shadow is, 0 to 1: its `shadow` entry doubled. */
const SHADOW_STRENGTH = 'min(1, theme.shadow * 2)';

/** The variables of the styles whose text stands on its own: the theme's shadow, if it has one. */
export const FREE_TEXT_VARS = {
  shadow: `alpha(#000000, var(--grow) * ${SHADOW_STRENGTH})`,
  // The shadow's distance in px: 1 when the theme has a text shadow, else 0. It is counted in the
  // size PixiJS gives a text, so the styles offset their texts by it (see `SHADOW_DISTANCE`).
  grow: 'theme.shadow > 0 ? 1 : 0',
} as const;

/**
 * The shadow colour of `FREE_TEXT_VARS` without the `grow` factor: the colour is the same
 * whatever the distance, which a style that takes its distance from elsewhere (`combo.small`
 * shares `FREE_TEXT_VARS.grow`) writes next to its own `grow`.
 */
export const SHADOW_COLOUR_WITHOUT_GROW = `alpha(#000000, ${SHADOW_STRENGTH})`;

/** The shadow of a text that stands on its own (see `FREE_TEXT_VARS`). */
export const FREE_TEXT_SHADOW = { y: 'var(--grow)', blur: 4, colour: 'var(--shadow)' } as const;

/**
 * Nothing shows until the play's values are known (the length of the play is one of them), as
 * with the other built-in info packs.
 */
export const READY = 'progress.total != null';

/** The `y` of a line of text centred in the box, less the shadow's distance that its height counts. */
export const TEXT_CENTRE_Y = 'box.height / 2 - var(--grow) / 2';

/**
 * The `y` of a 13 px label that shares the baseline of a larger number of `size` px in the same
 * row: both are centred on the box's middle, so the smaller one sits a little lower.
 */
export const SMALL_TEXT_BASELINE = 'box.height / 2 + (var(--size) - 13) * 0.22 - var(--grow) / 2';

/** The colour of a number that stands back from the main one: half way between text and muted. */
export const SECONDARY_TEXT = 'mix(theme.text, theme.muted, 0.5)';

/** The speed of the play, after its mods. */
export const SPEED_TEXT = '{fixed(rate, 2)}×';

/** The speed of a leaderboard row's mods. */
export const ROW_SPEED_TEXT = '{fixed(item.speed, 2)}×';

/** Whether the play runs at a rate other than the one its speed mod is known by. */
export const OWN_SPEED = '(rate ?? 1) != (rate.normal ?? rate ?? 1)';

/** Whether the mod of the item sets the speed of the play, to one of its own. */
export const SETS_SPEED = `${OWN_SPEED} and (item.acronym == 'DT' or item.acronym == 'NC' or item.acronym == 'HT' or item.acronym == 'DC')`;

/** `node` under ids of its own (`mod-text` is `own-text`), for a pack that draws it a second time. */
function secondOf(node: StyleNode): StyleNode {
  return {
    ...node,
    id: String(node.id).replace(/^mod/u, 'own'),
    ...(Array.isArray(node.children) ? { children: node.children.map(secondOf) } : {}),
  };
}

/** More would put a style over the shapes a frame may have: this row is counted besides the usual one. */
const MOST_BESIDE_SPEED = 12;

/**
 * The repeat `list` of a play's mods as two of them: as it is, and for a play whose speed is
 * written (`shown`) one that has `speed` right after the mod that sets it, `gap` px from it. The
 * marks of the second are as wide as they are drawn, so the row must stand in a group that hugs it.
 */
export function withSpeed(
  list: StyleNode & { readonly item: StyleNode },
  spec: {
    readonly shown: string;
    /** The mark of the second, when it is not that of `list`. */
    readonly item?: StyleNode;
    readonly gap: number;
    readonly height: number;
    readonly speed: StyleNode;
  },
): StyleNode[] {
  return [
    { ...list, visible: `not (${spec.shown})` },
    {
      ...list,
      id: String(list.id).replace(/^mod/u, 'own'),
      max: MOST_BESIDE_SPEED,
      visible: spec.shown,
      item: {
        type: 'group',
        id: `${String(list.item.id).replace(/^mod/u, 'one')}`,
        hug: true,
        height: spec.height,
        layout: { direction: 'row', gap: spec.gap },
        children: [secondOf(spec.item ?? list.item), { ...spec.speed, visible: SETS_SPEED }],
      },
    },
  ];
}

/** The accuracy as the HUD writes it. */
export const ACCURACY_TEXT = '{accuracy.text}%';

/** The pp with thousands separators, a dash while there is no value. */
export const PP_TEXT = "{pp == null ? '—' : thousands(pp)}";

/**
 * The variables of a hit error meter that draw the 100 and 300 windows as a share of the 50
 * window's half width `half` (an expression): `w100` and `w300`.
 */
export function hitWindowVars(half: string): { readonly w100: string; readonly w300: string } {
  return {
    w100: `${half} * min(1, hitWindow.ok / hitWindow.meh)`,
    w300: `${half} * min(1, hitWindow.great / hitWindow.meh)`,
  };
}

/** Where a hit of `offset` ms lands on a bar whose half width is the 50 window, from -1 to 1. */
export function windowShare(offset: string): string {
  return `clamp(${offset} / hitWindow.meh, -1, 1)`;
}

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
  /** Drawn smaller, not wider, at a letter spacing wider than the standalone styles were made for. */
  readonly fitsSpacing?: boolean;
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
    ...(spec.fitsSpacing === true ? { fitSpacing: fitSpacingIn(STANDALONE_FIT_SPACING) } : {}),
    colour: spec.colour ?? 'theme.muted',
    uppercase: 'theme.uppercase',
  };
}

/**
 * The numbers of an info box in a row that ends at the right `padding`: wider than `room`, they are
 * drawn smaller as a whole, about the right edge and the middle, so that they stay clear of the label.
 */
export function boxNumbers(padding: number, room: number, children: StyleNode[]): StyleNode {
  return {
    type: 'group',
    id: 'numbers',
    width: `box.width - ${padding}`,
    layout: { direction: 'row', align: 'end' },
    children: [
      {
        type: 'group',
        id: 'line',
        hug: true,
        origin: ['100%', '50%'],
        fitWidth: room,
        layout: { direction: 'row' },
        children,
      },
    ],
  };
}

/**
 * The points of a five-pointed star of `radius` around (0, 0), the first at the top, its inner
 * corners at `inner` from the middle.
 */
export function starPoints(radius: number, inner: number = radius * 0.45): [number, number][] {
  const points: [number, number][] = [];
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? radius : inner;
    const angle = -Math.PI / 2 + (i * Math.PI) / 5;
    points.push([r * Math.cos(angle), r * Math.sin(angle)]);
  }
  return points;
}

/**
 * The points of a cubic Bezier curve from `p0` to `p3` (with control points `p1` and `p2`),
 * `segments` straight pieces long: `segments + 1` points, the first and last being the end points.
 * A pack's polygon takes points, not curves, so a curved line is sampled here, when the pack is
 * written; the points are rounded to a hundredth of a pixel.
 */
export function cubicPoints(
  p0: readonly [number, number],
  p1: readonly [number, number],
  p2: readonly [number, number],
  p3: readonly [number, number],
  segments: number,
): [number, number][] {
  const points: [number, number][] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const u = 1 - t;
    const a = u * u * u;
    const b = 3 * u * u * t;
    const c = 3 * u * t * t;
    const d = t * t * t;
    points.push([
      Math.round((a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0]) * 100) / 100,
      Math.round((a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]) * 100) / 100,
    ]);
  }
  return points;
}

/**
 * The three nodes of a picture of a player or a row: a tone to stand in while there is no
 * profile picture (`avatar`, an expression, is null), the player's initial (`initial`, a text
 * node the caller makes, which shows only then) and the picture itself, cut to fill the square.
 */
export function standInPicture(spec: {
  readonly avatar: string;
  readonly side: number | string;
  readonly radius: number;
  /** The tone of the stand-in, an expression or a colour. */
  readonly fill: string;
  readonly initial: StyleNode;
  /** The id of the picture node; `avatar` when left out. */
  readonly pictureId?: string;
}): StyleNode[] {
  return [
    {
      type: 'rect',
      id: 'stand-in',
      // Under a picture the tone would show through its transparent pixels.
      visible: `${spec.avatar} == null`,
      width: spec.side,
      height: spec.side,
      radius: spec.radius,
      fill: spec.fill,
    },
    onChip(spec.initial),
    {
      type: 'image',
      id: spec.pictureId ?? 'avatar',
      src: spec.avatar,
      fit: 'cover',
      width: spec.side,
      height: spec.side,
      radius: spec.radius,
    },
  ];
}

/**
 * `node` with every text in it said to stand on a colour of the style's own (`onChip`), at the
 * times `where` says; a text that says so itself keeps what it says.
 */
export function onChip(node: StyleNode, where: string | boolean = true): StyleNode {
  if (node.type === 'text') return node.onChip === undefined ? { ...node, onChip: where } : node;
  const { children, item } = node as { children?: readonly StyleNode[]; item?: StyleNode };
  return {
    ...node,
    ...(children === undefined ? {} : { children: children.map((child) => onChip(child, where)) }),
    ...(item === undefined ? {} : { item: onChip(item, where) }),
  };
}

/** The part of a manifest every built-in style shares. */
type BuiltinSpec = Pick<StylePackManifest, 'type' | 'name' | 'description' | 'box' | 'place'> &
  Partial<
    Pick<
      StylePackManifest,
      'orientation' | 'params' | 'vars' | 'notice' | 'keyframes' | 'scene' | 'follow'
    >
  > & {
    /** The style's id without the namespace (`score.classic`). */
    readonly styleId: string;
    readonly root: StyleNode[];
  };

/**
 * A built-in pack from what is particular to it. Every one says the newest format version, like
 * a pack written today: the application's packs are held to the checks a pack of anyone is, and
 * the version is not shown, kept in a project or read when a pack is drawn.
 */
export function builtinManifest(spec: BuiltinSpec): StylePackManifest {
  const { styleId: nameId, ...rest } = spec;
  return {
    format: 'osu-replay-director/style',
    formatVersion: STYLE_PACK_FORMAT_VERSION,
    id: `builtin:${nameId}`,
    version: '1.0.0',
    author: 'osu-replay-director',
    license: 'MIT',
    ...rest,
    box: { resize: 'scale', ...spec.box },
  };
}

/** The accent colour of a card or thumbnail: the theme's, unless the user chooses another. */
export const ACCENT_PARAM: StyleParam = {
  key: 'accent',
  kind: 'colour',
  label: 'Accent',
  default: 'accent',
  help: 'Theme accent is the accent colour of this clip’s theme. Custom keeps its own colour.',
};

/** The `Show mods` option of a style, with what `help` says of where the mods are. */
export const showModsParam = (help: string): StyleParam => ({
  key: 'showMods',
  kind: 'boolean',
  label: 'Show mods',
  default: true,
  help,
});

/**
 * Whether a style that can write mods (each row's, or the play's) writes them: the acronyms, or the
 * icons of the skin the clip chose for them. A look stored before the option existed drew no mods,
 * and is upgraded to it off (see `stored-looks/added-options.ts`).
 */
export const SHOW_MODS_PARAM = showModsParam(
  'Writes the mods (or draws the icons of the skin chosen under Mod icons). A row with no mods leaves no gap.',
);

export const CREDIT_PARAM: StyleParam = {
  key: 'credit',
  kind: 'boolean',
  label: 'Credit',
  default: true,
  help: 'A small "made with osu-replay-director" line in the corner.',
};

/** `value` less `by` px: a number or an expression. */
export function less(value: number | string, by: number): number | string {
  return typeof value === 'number' ? value - by : `(${value}) - ${by}`;
}
