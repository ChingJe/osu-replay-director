/**
 * What the built-in sets of styles ("Arc" and the sets that follow it) differ in, and the pieces
 * every set writes the same way. A set is one look for all twelve information elements: one pack
 * of each element type, named after the set (`score.arc`, `combo.arc`), drawn in the boxes of
 * `geometry.ts` so that the packs of different sets can be mixed on one layout. Each element
 * type has one generator (`sets/<type>.ts`) that takes the set's tokens and gives that set's
 * manifest.
 */

import type { StyledType } from '../../../styles/element-types.ts';
import type { StyleNode, StylePackManifest } from '../../types.ts';
import type { ComponentTheme } from '../../../theme/theme.ts';
import { builtinManifest } from '../shared.ts';

/** The three sizes of text of the bottom row: a label, a secondary number, a primary number. */
export interface TypeRamp {
  readonly label: number;
  readonly secondary: number;
  readonly primary: number;
}

/**
 * The colours a set uses besides the theme's: the greys of its small plates and pictures and the
 * marks of the hit error bar. They are the set's own because a theme has no role for them.
 */
export interface SetPalette {
  /** The raised small plates: the country tag, the mods tag. */
  readonly raised: string;
  /** The tone a profile picture stands in with while it has none, and its initial's ink. */
  readonly standIn: string;
  readonly standInInk: string;
  /** The ink of small text on a raised plate or a stand-in (country code, a row's initial). */
  readonly smallInk: string;
  /** What is written in when it is not a judgement: the slider breaks, the mods. */
  readonly neutral: string;
  /** The thin line between two counts. */
  readonly divider: string;
  /** A hit on the error bar, and the tick of the mean error. */
  readonly mark: string;
  readonly mean: string;
  /** The health's track: a role of the theme or a `#rrggbb`. */
  readonly track: string;
  /** A block of the keys' trail that has been let go, and a key's bar at rest. */
  readonly spent: string;
  readonly rest: string;
  /** The ink on a plate in the accent or in the text colour. */
  readonly onLight: string;
}

/** The numbers of the top row (stars, bpm, score, accuracy), in px of the 1920 by 1080 frame. */
export interface TopRowTokens {
  /** The size of the numbers, and the middle line they are centred on. */
  readonly size: number;
  readonly middle: number;
  /** The star before the star rating: the centre's x and the radius; then where the number starts. */
  readonly star: { readonly x: number; readonly radius: number };
  readonly starNumberX: number;
  /** The gap between the accuracy and the grade after it. */
  readonly gradeGap: number;
  readonly shape: TopRowPlain | TopRowBlocks;
}

/** Numbers that stand on nothing. */
export interface TopRowPlain {
  readonly kind: 'plain';
}

/**
 * Each number on a block that fills its box (the stars in the accent, the accuracy in the text
 * colour with the grade on a block of its own after it, the rest on the surface): the accuracy's
 * block is `accuracyWidth` wide and the grade is written in `gradeInk`.
 */
export interface TopRowBlocks {
  readonly kind: 'blocks';
  readonly accuracyWidth: number;
  readonly gradeInk: string;
}

/** The places in the hit error module, in px of its box (the bar is the module's centre). */
export interface HitErrorTokens {
  /** The padding of the panel, and the middle lines of its header and of the count row. */
  readonly padding: number;
  readonly headerY: number;
  readonly countY: number;
  /** The bar's top and height with the panel on. */
  readonly panelBar: { readonly y: number; readonly height: number };
  /** The bar's top and height with the panel off, and the middle line of the unstable rate above it. */
  readonly freeBar: { readonly y: number; readonly height: number; readonly unstableRateY: number };
  /** What colour the number of a count is: its judgement's, or the text colour. */
  readonly countInk: 'judgement' | 'text';
}

/** The places in a keys row, in px of its box: the trail, the speed, the key's bar and the count. */
export interface KeysTokens {
  /** A row's height and the gap between the two rows. */
  readonly row: { readonly height: number; readonly gap: number };
  /**
   * The trail's width, its blocks' inset from the row's top and bottom, the smallest block and
   * the corner radius of a block.
   */
  readonly trail: {
    readonly width: number;
    readonly inset: number;
    readonly minimum: number;
    readonly radius: number;
  };
  /** The size of the speed text and where it ends. */
  readonly speedSize: number;
  readonly speedRight: number;
  /** The key's bar. */
  readonly bar: { readonly x: number; readonly width: number };
  /** The count column: where it starts, how wide it is, the count's size and how far the count lies above the row's middle and the key's name below it. */
  readonly count: {
    readonly x: number;
    readonly width: number;
    readonly size: number;
    readonly lift: number;
    readonly drop: number;
    /** How far the count's right edge is from the column's. */
    readonly inset: number;
  };
  readonly shape: KeysPlain | KeysBlocks;
}

/** A row whose speed and count stand on nothing. */
export interface KeysPlain {
  readonly kind: 'plain';
}

/** A row whose speed and count stand on blocks of `fill`: the count's is its column, the speed's is `speed`. */
export interface KeysBlocks {
  readonly kind: 'blocks';
  readonly fill: string;
  readonly speed: { readonly x: number; readonly width: number };
}

/** The places in the player element, in px of its box. */
export interface PlayerInfoTokens {
  /** The picture's side and place (its middle is the box's middle line), its radius. */
  readonly avatar: {
    readonly x: number;
    readonly y: number;
    readonly side: number;
    readonly radius: number;
  };
  /** The size of the initial that stands in for the picture. */
  readonly initialSize: number;
  /** The gap between the picture and the ranks either side of it. */
  readonly rankGap: number;
  /** The middle line of the name, and its size. */
  readonly nameY: number;
  readonly nameSize: number;
  readonly nameWeight: number;
  readonly shape: PlayerPlain | PlayerBlocks;
}

/**
 * A player drawn on nothing: the ranks stand on `rankY`, the country rank with the country code
 * in a `tag` (its size, its radius and the size of the code).
 */
export interface PlayerPlain {
  readonly kind: 'plain';
  readonly rankY: number;
  readonly tag: {
    readonly width: number;
    readonly height: number;
    readonly radius: number;
    readonly codeSize: number;
  };
}

/**
 * The picture has a frame (`pad` px of the surface round it) with a bar of the accent under it,
 * the name stands on a block, and each rank on a raised block beside the frame with its small
 * label (the country code, "GLOBAL").
 */
export interface PlayerBlocks {
  readonly kind: 'blocks';
  readonly pad: number;
  readonly bar: number;
  readonly name: { readonly width: number; readonly height: number };
  readonly rank: {
    readonly width: number;
    readonly y: number;
    readonly height: number;
    /** The gap between the number and its label, and the padding at either end of the block. */
    readonly gap: number;
    readonly pad: number;
    /** What the labels may take of the block (the number is squeezed to the rest). */
    readonly labels: { readonly country: number; readonly global: number };
  };
}

/**
 * The places in a leaderboard row as drawn at full size, in px. Right-hand columns are counted
 * from the content's right edge, so that a row that is shrunk to fit many rows still fills the
 * width.
 */
export interface LeaderboardTokens {
  /** A row's height, the width of its content and where it starts (the row's left edge is 0). */
  readonly row: { readonly height: number; readonly width: number; readonly left: number };
  /** The footer's height. */
  readonly footer: number;
  readonly avatar: { readonly x: number; readonly side: number; readonly radius: number };
  /** Where the name and the score start with and without a picture. */
  readonly nameX: { readonly withAvatar: number; readonly without: number };
  /** The middle lines of a row's two text lines. */
  readonly upper: number;
  readonly lower: number;
  /** How far the right-hand columns' right edges are from the content's right edge. */
  readonly fromRight: {
    readonly pp: number;
    readonly miss: number;
    readonly combo: number;
    readonly mods: number;
  };
  /** The mods tag's size. */
  readonly mods: { readonly width: number; readonly height: number };
  /** The rank: its centre's x, its size, its middle line with and without a picture. */
  readonly rank: {
    readonly x: number;
    readonly size: number;
    readonly withAvatarY: number;
    readonly withoutY: number;
  };
  /** The grade's place with a picture (on its corner) and without (under the rank). */
  readonly grade: {
    readonly withAvatar: { readonly x: number; readonly y: number };
    readonly without: { readonly x: number; readonly y: number };
  };
  /** Whether the footer's words are slanted. */
  readonly footerItalic: boolean;
  readonly shape: LeaderboardPlain | LeaderboardBlocks;
}

/**
 * Plain rows: the play's row has a bar (`mark` wide, `markHeight` high) to the left of its
 * content, and the rows of everyone else are drawn `dimmed` strong (0–1).
 */
export interface LeaderboardPlain {
  readonly kind: 'plain';
  readonly mark: number;
  readonly markHeight: number;
  readonly dimmed: number;
}

/**
 * Each row is blocks: a cell for the rank, `rank` wide, and the body; the blocks are `height`
 * high in a row that is taller, and the play's row turns them over (the cell takes the accent,
 * the body the text colour, the ink goes dark: `liveMuted` for the secondary text).
 */
export interface LeaderboardBlocks {
  readonly kind: 'blocks';
  readonly rank: number;
  readonly height: number;
  readonly liveMuted: string;
}

/** The combo and pp elements: what the combo's unit is and what a break does. */
export interface CounterTokens {
  /** The mark after the highest combo; in its own text, in the accent, when `markInAccent`. */
  readonly comboMark: string;
  readonly markInAccent: boolean;
  /** What a combo break flashes red: the combo's number, or the plate under it. */
  readonly breakFlash: 'text' | 'plate';
}

/** The health element: its bars' default colours, and how they are drawn (`shape`). */
export interface HealthTokens {
  /** The colour of the bar: a role of the theme. */
  readonly fill: 'accent' | 'text';
  /** The colour below the threshold, and the threshold in per cent. */
  readonly danger: string;
  readonly dangerAt: number;
  readonly shape: HealthCurve | HealthFrame;
}

/** Two lines along a curve with round ends, as thick as the option says. */
export interface HealthCurve {
  readonly kind: 'curve';
  /** The default thickness of the bar, in px. */
  readonly thickness: number;
  /**
   * The left bar's centre line, in px of the box, from its outer end to the gap in the middle:
   * the outer end, a cubic curve (its four points, cut into `segments`) and the inner end. The
   * right bar is its mirror image.
   */
  readonly line: {
    readonly outer: [number, number];
    readonly step: readonly [
      [number, number],
      [number, number],
      [number, number],
      [number, number],
    ];
    readonly segments: number;
    readonly inner: [number, number];
  };
}

/** Two straight bars in frames (the track), with the gap in the middle an option. */
export interface HealthFrame {
  readonly kind: 'frame';
  /** The frames' top and height, the distance of the outer end from the box's edge, and the fill's inset. */
  readonly y: number;
  readonly height: number;
  readonly edge: number;
  readonly inset: number;
  /** The default gap in the middle. */
  readonly gap: number;
}

/** The strain graph: drawn as areas or as bars, as `shape` says. */
export interface StrainGraphTokens {
  readonly shape: StrainAreas | StrainBars;
}

/** Aim and speed as two filled areas, the part not played yet dimmed, with a legend under them. */
export interface StrainAreas {
  readonly kind: 'areas';
  /** The default colours of the two skills. */
  readonly aim: string;
  readonly speed: string;
  /** The colour drawn over the part of the graph not played yet. */
  readonly dim: string;
  /** The line that marks where the play is. */
  readonly playhead: string;
  /** The height of the strip under the graph that holds the legend, in px. */
  readonly legendHeight: number;
}

/**
 * The strain cut into bars on the surface: `count` of them (the option's default), `inset` px in
 * from the edges, `gap` apart, with a `title` strip above (the legend), the bars not played yet
 * in `unplayed` and a line `playhead` wide in the accent where the play is.
 */
export interface StrainBars {
  readonly kind: 'bars';
  readonly count: number;
  readonly inset: { readonly x: number; readonly y: number };
  readonly gap: number;
  readonly title: number;
  readonly playhead: number;
  readonly unplayed: string;
}

export interface SetTokens {
  /** The set's id in the ids of its packs (`arc` in `score.arc`). */
  readonly id: string;
  /** The set's name, which is the name of each of its packs. */
  readonly name: string;
  /** What the set's layout preset says about itself. */
  readonly description: string;
  /** The component theme the set comes with (its `baseId` is the set's id). */
  readonly theme: Readonly<ComponentTheme>;
  /**
   * The hard shadow under the set's text, offset right and down and not blurred; null for a set
   * whose text stands without one. The theme's own text shadow is off in the set's theme.
   */
  readonly shadow: { readonly x: number; readonly y: number } | null;
  /** How far the sides of the set's slanted plates lean, in px. */
  readonly slant: number;
  /** How thick the rule along a plate's top edge is, in px. */
  readonly rule: number;
  readonly ramp: TypeRamp;
  /** The weight of the set's numbers (the counters, the top row, the hit error's counts). */
  readonly numberWeight: number;
  readonly palette: SetPalette;
  readonly topRow: TopRowTokens;
  readonly hitError: HitErrorTokens;
  readonly keys: KeysTokens;
  readonly playerInfo: PlayerInfoTokens;
  readonly leaderboard: LeaderboardTokens;
  readonly health: HealthTokens;
  readonly strainGraph: StrainGraphTokens;
  readonly counters: CounterTokens;
  /** The units written after the tempo and the pp, with the space before them if there is one. */
  readonly units: { readonly bpm: string; readonly pp: string };
  /** The separator of the score's thousands, which its option starts with. */
  readonly scoreSeparator: 'space' | 'comma';
  /** Whether names are set in capitals. */
  readonly capitals: boolean;
}

/**
 * The pp as it is written while it glides to each new value. The pp element and the live row of
 * the leaderboard both read it, so that the two always show the same number.
 */
export const PP_GLIDE = 'transition(pp, 400ms, out-quint)';

type PackSpec = Parameters<typeof builtinManifest>[0];

/** A manifest of the set: the pack's id and name come from the set, the rest from `spec`. */
export function setManifest(
  tokens: SetTokens,
  type: StyledType,
  spec: Omit<PackSpec, 'styleId' | 'name' | 'type'>,
): StylePackManifest {
  return builtinManifest({ ...spec, type, styleId: `${type}.${tokens.id}`, name: tokens.name });
}

/** A text of a set: the set's hard shadow under it (switched by `shadow`, an expression, if given). */
interface SetTextSpec {
  readonly id: string;
  readonly text: string;
  readonly x?: number | string;
  readonly y: number | string;
  readonly align?: 'left' | 'center' | 'right';
  readonly size: number | string;
  readonly weight: number;
  readonly font?: 'theme.numbers' | 'theme.body' | 'theme.display';
  readonly colour?: string;
  readonly tint?: string;
  readonly visible?: string;
  readonly opacity?: number | string;
  readonly tabular?: boolean;
  readonly italic?: boolean;
  readonly uppercase?: boolean;
  readonly maxWidth?: number | string;
  readonly letterSpacing?: number | string;
  /** An expression that gives whether the shadow shows; always when left out. */
  readonly shadow?: string;
}

/** The hard shadow of a set's text (undefined for a set without one). */
function setShadow(tokens: SetTokens, when?: string): StyleNode['shadow'] {
  if (tokens.shadow === null) return undefined;
  return {
    x: tokens.shadow.x,
    y: tokens.shadow.y,
    blur: 0,
    colour: when === undefined ? '#000000' : `alpha(#000000, ${when} ? 1 : 0)`,
  };
}

/** A line of text vertically centred on `y`, in the set's font and shadow. */
export function setText(tokens: SetTokens, spec: SetTextSpec): StyleNode {
  const shadow = setShadow(tokens, spec.shadow);
  const node: StyleNode = {
    type: 'text',
    id: spec.id,
    text: spec.text,
    y: spec.y,
    valign: 'middle',
    font: spec.font ?? 'theme.numbers',
    size: spec.size,
    weight: spec.weight,
    colour: spec.colour ?? 'theme.text',
  };
  if (spec.visible !== undefined) node.visible = spec.visible;
  if (spec.x !== undefined) node.x = spec.x;
  if (spec.align !== undefined) node.align = spec.align;
  if (spec.tint !== undefined) node.tint = spec.tint;
  if (spec.opacity !== undefined) node.opacity = spec.opacity;
  if (spec.tabular === true) node.tabular = true;
  if (spec.italic === true) node.italic = true;
  if (spec.uppercase === true) node.uppercase = true;
  if (spec.maxWidth !== undefined) node.maxWidth = spec.maxWidth;
  if (spec.letterSpacing !== undefined) node.letterSpacing = spec.letterSpacing;
  if (shadow !== undefined) node.shadow = shadow;
  return node;
}

/** A small label: the theme's body font and label style, `size` px high, in the muted colour. */
export function setLabel(
  tokens: SetTokens,
  spec: {
    readonly id: string;
    readonly text: string;
    readonly x?: number | string;
    readonly y: number | string;
    readonly align?: 'left' | 'center' | 'right';
    readonly size?: number;
    readonly colour?: string;
    readonly visible?: string;
    readonly weight?: number;
    readonly italic?: boolean;
    readonly maxWidth?: number | string;
  },
): StyleNode {
  const size = spec.size ?? tokens.ramp.label;
  return {
    ...setText(tokens, {
      ...spec,
      font: 'theme.body',
      size,
      weight: spec.weight ?? 800,
      colour: spec.colour ?? 'theme.muted',
      letterSpacing: `theme.letterSpacing * ${size}`,
    }),
    uppercase: 'theme.uppercase',
  };
}

/**
 * A plate that leans, as the polygon of its four corners in a box `width` by `height`: the top
 * edge is shortened by the set's slant on the `left` or `right` side (the plate is a
 * parallelogram), so that a pair of plates on either side of a centre lean towards it. A set
 * whose slant is 0 has a plain rectangle.
 */
export function slantedPlate(
  tokens: SetTokens,
  spec: {
    readonly id: string;
    readonly side: 'left' | 'right';
    readonly width: number | string;
    readonly height: number | string;
    readonly fill: string;
  },
): StyleNode {
  const lean = tokens.slant;
  const width = spec.width;
  const height = spec.height;
  if (lean === 0) return { type: 'rect', id: spec.id, width, height, fill: spec.fill };
  const at = (value: number | string, by: number): number | string =>
    typeof value === 'number' ? value + by : by === 0 ? value : `${value} - ${-by}`;
  const points =
    spec.side === 'left'
      ? [
          [lean, 0],
          [width, 0],
          [at(width, -lean), height],
          [0, height],
        ]
      : [
          [0, 0],
          [at(width, -lean), 0],
          [width, height],
          [lean, height],
        ];
  return { type: 'polygon', id: spec.id, points, fill: spec.fill };
}
