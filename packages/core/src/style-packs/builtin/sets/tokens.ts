/**
 * The pieces every set of styles writes the same way: a manifest, a line of text, a label, a
 * leaning plate. A set is one look for all its elements: one pack of each element
 * type, named after the set (`score.arc`, `combo.arc`), drawn in the boxes of `geometry.ts` so
 * that the packs of different sets can be mixed on one layout. What the sets differ in is the
 * tokens of `token-types.ts`; each element type has one generator (`sets/<type>.ts`) that takes
 * the set's tokens and gives that set's manifest.
 */

import type { LookStyleVariant } from '../../../theme/looks.ts';
import type { StyledType } from '../../../styles/element-types.ts';
import type { StyleNode, StylePackManifest, StyleParam } from '../../types.ts';
import type { SetElementType } from './geometry.ts';
import { builtinManifest, fitSpacingIn } from '../shared.ts';
import { withEdges } from '../line-edges.ts';
import type { LineEdge, LinePlate } from '../line-edges.ts';
import { fitRoot, fitVars } from './fit.ts';
import type { PlateInk, PlatePalette, SetTokens } from './token-types.ts';

/**
 * The pp as it is written while it glides to each new value. The pp element and the live row of
 * the leaderboard both read it, so that the two always show the same number.
 */
export const PP_GLIDE = ppGlide('pp');

export function ppGlide(name: string): string {
  return `transition(${name}, 400ms, out-quint)`;
}

type PackSpec = Parameters<typeof builtinManifest>[0];

/** The option of a set with an ink: the colour its packs write in, the theme's text colour to start with. */
const INK_PARAM: StyleParam = { key: 'ink', kind: 'colour', label: 'Ink', default: 'text' };

/** The colour the set writes its main text in: the ink, or the theme's text colour. */
export function inkText(tokens: SetTokens): string {
  return tokens.ink === null ? 'theme.text' : 'var(--ink)';
}

/** The colour of the set's secondary text: a share of the ink, or the theme's muted colour. */
export function inkMuted(tokens: SetTokens): string {
  return tokens.ink === null ? 'theme.muted' : `alpha(var(--ink), ${tokens.ink.muted})`;
}

/**
 * The ink to write on a plate of colour `plate` (a colour expression): the dark ink when the
 * plate is light, the light ink when it is dark, so a plate in a colour the user chose stays
 * readable. `which` is the main ink or the quieter one of the secondary text.
 */
export function plateInk(plate: string, ink: PlateInk, which: 'ink' | 'muted' = 'ink'): string {
  return `(luma(${plate}) > ${ink.threshold} ? ${ink.dark[which]} : ${ink.light[which]})`;
}

/** The least opacity of a plate whose texts change colour for it: a fainter one shows the gameplay. */
const SOLID_PLATE = 0.85;

/** What decides whether a text keeps its colour on a plate. */
interface Readable {
  /** The contrast the colour needs, under 4.5 only where a look's own theme has less. */
  readonly least?: number;
  /** The share of the colour left in the ink written instead. */
  readonly keep?: number;
  /** An expression that is true where the colour stays whatever its contrast. */
  readonly stays?: string;
}

/** The contrast of two colours (WCAG 2, 1 to 21). */
export function contrastOf(one: string, other: string): string {
  const [a, b] = [`luma(${one})`, `luma(${other})`];
  return `(max(${a}, ${b}) + 0.05) / (min(${a}, ${b}) + 0.05)`;
}

/** Black or white, whichever `plate` takes, with a share `keep` of `colour` (less on mid-tones). */
function inkWith(plate: string, colour: string, keep: number): string {
  const under = `luma(${plate})`;
  const ink = `(${under} > 0.179 ? #000000 : #ffffff)`;
  return keep === 0 ? ink : `mix(${ink}, ${colour}, ${keep} * min(1, abs(${under} - 0.179) * 6))`;
}

/**
 * `colour` as a text on `plate` is written in: itself where its contrast (WCAG 2, 1 to 21) is `least`
 * or more, else black or white, whichever the plate takes, with a share `keep` of the colour in it:
 * less on a plate between light and dark, where only the plain ink reads.
 */
export function readableOn(plate: string, colour: string, how: Readable = {}): string {
  return readableWith(plate, colour, how, inkWith(plate, colour, how.keep ?? 0));
}

function readableWith(
  plate: string,
  colour: string,
  { least = 4.5, stays }: Readable,
  other: string,
): string {
  const kept = `${stays === undefined ? '' : `${stays} or `}${contrastOf(plate, colour)} >= ${least}`;
  return `(${kept} ? ${colour} : ${other})`;
}

function onSurface({ stays, ...how }: Readable): Readable {
  const faint = `theme.surfaceAlpha < ${SOLID_PLATE}`;
  return { ...how, stays: stays === undefined ? faint : `${stays} or ${faint}` };
}

/** `readableOn` for the theme's surface, which can be drawn too faint to change a colour for. */
export function readableOnSurface(colour: string, how: Readable = {}): string {
  return readableOn('theme.surface', colour, onSurface(how));
}

/**
 * `readableOn` as variables of a pack, the colour in `name`. A tint that keeps `keep` of the
 * colour can still fall short of `least` (the tint pulls the ink towards the plate): then it keeps
 * half that share, and where that falls short too, none.
 */
export function readableVars(
  name: string,
  plate: string,
  colour: string,
  how: Readable = {},
): Record<string, string> {
  const { least = 4.5, keep = 0 } = how;
  if (keep === 0) return { [name]: readableOn(plate, colour, how) };
  const [tint, half] = [`${name}Tint`, `${name}Half`];
  const reads = (variable: string): string =>
    `${contrastOf(plate, `var(--${variable})`)} >= ${least}`;
  const other = `(var(--${tint}Reads) ? var(--${tint}) : var(--${half}Reads) ? var(--${half}) : ${inkWith(plate, colour, 0)})`;
  return {
    [tint]: inkWith(plate, colour, keep),
    [`${tint}Reads`]: reads(tint),
    [half]: inkWith(plate, colour, keep / 2),
    [`${half}Reads`]: reads(half),
    [name]: readableWith(plate, colour, how, other),
  };
}

function readableVarsOnSurface(
  name: string,
  colour: string,
  how: Readable = {},
): Record<string, string> {
  return readableVars(name, 'theme.surface', colour, onSurface(how));
}

/**
 * The colours of the texts on the rows of a leaderboard that are plates in the theme's surface, as
 * variables (`ink`, `muted`, `miss` and the tints they fall back to). A colour the person picked is
 * written as picked, whatever its contrast.
 */
export function rowInks(miss: {
  readonly colour: string;
  readonly stays?: string;
}): Record<string, string> & { readonly ink: string } {
  return {
    ink: readableOnSurface('theme.text', { stays: 'theme.edited.text' }),
    ...readableVarsOnSurface('muted', 'theme.muted', { stays: 'theme.edited.muted', keep: 0.3 }),
    ...readableVarsOnSurface('miss', miss.colour, {
      keep: 0.5,
      ...(miss.stays === undefined ? {} : { stays: miss.stays }),
    }),
  };
}

/**
 * How far lower a small text of `small` px goes than the middle line it shares with a larger
 * text of `large` px, so that the two stand on one baseline.
 */
export function baselineDrop(large: number, small: number): number {
  return (large - small) * 0.22;
}

/** The font and slant of the words a set writes in its display face, if it has one. */
export function displayFace(tokens: SetTokens): { font?: 'theme.display'; italic?: true } {
  return tokens.displayFace ? { font: 'theme.display', italic: true } : {};
}

/** The colours of the set's small plates; a set that has none cannot draw a part that needs them. */
export function platePalette(tokens: SetTokens): PlatePalette {
  const { plates } = tokens.palette;
  if (plates === null) throw new Error(`The ${tokens.id} set has no plates to colour`);
  return plates;
}

/**
 * An optional style of a set: the part of its id after the set's (`track` in `combo.arc-track`)
 * and its name after the set's in the style menu (`Arc: Combo track`).
 */
export interface SetVariant {
  readonly id: LookStyleVariant;
  readonly name: string;
  /** The edges of a style for vertical videos or for two plays, which draws them itself. */
  readonly edge?: LineEdge | LinePlate | undefined;
}

/** The optional styles whose edges are those of the variant alone, drawn whatever the theme says. */
const OWN_EDGES: readonly LookStyleVariant[] = ['vertical', 'pair', 'pair-vertical'];

/** The id (without the namespace) and the name of the pack of `type` of a set, or of one of its optional styles. */
export function setPackIdentity(
  tokens: SetTokens,
  type: StyledType,
  variant?: SetVariant,
): { readonly styleId: string; readonly name: string } {
  return variant === undefined
    ? { styleId: `${type}.${tokens.id}`, name: tokens.name }
    : { styleId: `${type}.${tokens.id}-${variant.id}`, name: `${tokens.name}: ${variant.name}` };
}

/**
 * A manifest of the set: the pack's id and name come from the set (and the optional style
 * `variant`, if it is one), the rest from `spec`. A set with an ink gives each of its packs the
 * `ink` option, before the pack's own. The set's edges for the element go under its lines, except
 * in a graph; a style for vertical videos has those of `variant` instead. A pack that fills its box
 * is drawn at the scale of the box's height (see `fit.ts`).
 */
export function setManifest(
  tokens: SetTokens,
  type: StyledType,
  spec: Omit<PackSpec, 'styleId' | 'name' | 'type'>,
  variant?: SetVariant,
): StylePackManifest {
  const own = OWN_EDGES.some((id) => id === variant?.id);
  // A graph is many shapes side by side, which edges would turn into a dark block.
  const graph = type === 'strainGraph' || variant?.id === 'histogram';
  const edged = graph ? undefined : tokens.edges?.[type as SetElementType];
  const edge = own ? variant?.edge : edged;
  const params = [...(tokens.ink === null ? [] : [INK_PARAM]), ...(spec.params ?? [])];
  const use = { ink: inkText(tokens), own };
  const root = edge === undefined ? spec.root : withEdges(spec.root, edge, use);
  const fills = spec.box.resize === 'fill';
  return builtinManifest({
    ...spec,
    ...(spec.params === undefined && params.length === 0 ? {} : { params }),
    root,
    ...(fills
      ? {
          vars: { ...fitVars(type as SetElementType), ...spec.vars },
          root: fitRoot(type as SetElementType, root),
        }
      : {}),
    type,
    ...setPackIdentity(tokens, type, variant),
  });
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
  readonly endBefore?: StyleNode['endBefore'];
  /** `both`: a text wider than `maxWidth` shrinks evenly (as high as it is wide), not only in width. */
  readonly shrink?: 'x' | 'both';
  /** The least a text shrinks to for `maxWidth` (0–1); the text overflows below it. */
  readonly minShrink?: number;
  /** `ellipsis`: a text still wider at its least size is cut and ended with an ellipsis. */
  readonly overflow?: 'ellipsis';
  readonly letterSpacing?: number | string;
  /** An expression that gives whether the shadow shows; always when left out; `false`: none (text on a light plate). */
  readonly shadow?: string | false;
}

/** The hard shadow of a set's text (undefined for a set without one). */
function setShadow(tokens: SetTokens, when?: string | false): StyleNode['shadow'] {
  if (tokens.shadow === null || when === false) return undefined;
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
    colour: spec.colour ?? inkText(tokens),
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
  if (spec.endBefore !== undefined) node.endBefore = spec.endBefore;
  if (spec.shrink !== undefined) node.shrink = spec.shrink;
  if (spec.minShrink !== undefined) node.minShrink = spec.minShrink;
  if (spec.overflow !== undefined) node.overflow = spec.overflow;
  if (spec.letterSpacing !== undefined) node.letterSpacing = spec.letterSpacing;
  if (shadow !== undefined) node.shadow = shadow;
  if (tokens.outline !== null) node.outline = { ...tokens.outline };
  return node;
}

/**
 * How much wider than its letters a text of a set is measured: the length of its shadow's offset
 * (a shadow that is switched off is still measured, only drawn clear).
 */
export function shadowWidth(tokens: SetTokens): number {
  const { shadow } = tokens;
  return shadow === null ? 0 : Math.hypot(shadow.x, shadow.y);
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
    readonly shrink?: 'x' | 'both';
    readonly minShrink?: number;
    readonly overflow?: 'ellipsis';
    /**
     * Drawn smaller, not wider, at a letter spacing wider than the set was made for
     * (`SetTokens.fitSpacing`): for a label that would run into what stands beside it.
     */
    readonly fitsSpacing?: boolean;
    /** The letter spacing, as a share of the theme's (all of it by default). */
    readonly tracking?: number;
  },
): StyleNode {
  const size = spec.size ?? tokens.ramp.label;
  const tracking = spec.tracking ?? 1;
  return {
    ...setText(tokens, {
      ...spec,
      font: 'theme.body',
      size,
      weight: spec.weight ?? tokens.labelWeight,
      colour: spec.colour ?? inkMuted(tokens),
      // Rounded: a spacing a hair wider than `fitSpacing` would be drawn smaller.
      letterSpacing: `theme.letterSpacing * ${Number((size * tracking).toFixed(4))}`,
    }),
    uppercase: 'theme.uppercase',
    ...(spec.fitsSpacing === true
      ? { fitSpacing: fitSpacingIn(tokens.fitSpacing * tracking) }
      : {}),
  };
}

/**
 * A plate that leans, as the polygon of its four corners in a box `width` by `height`: the top
 * edge is shortened by the set's slant on the `left` or `right` side (the plate is a
 * parallelogram), so that a pair of plates on either side of a centre lean towards it. A set
 * whose slant (or `lean`) is 0 has a plain rectangle.
 */
export function slantedPlate(
  tokens: SetTokens,
  spec: {
    readonly id: string;
    readonly side: 'left' | 'right';
    readonly width: number | string;
    readonly height: number | string;
    readonly fill: string;
    /** How far it leans in px; the set's slant when left out. */
    readonly lean?: number;
  },
): StyleNode {
  const lean = spec.lean ?? tokens.slant;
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
