/**
 * The outline a theme gives the texts of a style (`theme.outline`, a share of the letter height,
 * and `theme.outlineColour`, both also per group of letter colour), in place of the style's own,
 * and what the width and colour of all letters do to the edges under its thin lines.
 */

import type { OutlineGroup } from '../../theme/theme.ts';
import type {
  EllipseFrame,
  Mutable,
  Paint,
  PolygonFrame,
  RectFrame,
  TextFrame,
  TextPlate,
} from './frame-types.ts';
import { colourOfHex, isColour, relativeLuminance } from './values.ts';
import type { Colour, Value } from './values.ts';

/** The least contrast (WCAG 2) of the surface with a text for it to be the outline's colour. */
const LEAST_CONTRAST = 2;

const contrast = (one: Colour, other: Colour): number => {
  const [low, high] = [relativeLuminance(one), relativeLuminance(other)].sort((a, b) => a - b);
  return (high! + 0.05) / (low! + 0.05);
};

/** The surface colour, or black or white where that is too close to one of the letters' colours. */
function automatic(surface: Colour, letters: readonly Colour[]): Colour {
  const least = (colour: Colour): number =>
    Math.min(...letters.map((letter) => contrast(colour, letter)));
  if (least(surface) >= LEAST_CONTRAST) return surface;
  const black = colourOfHex('#000000')!;
  const white = colourOfHex('#ffffff')!;
  return least(black) >= least(white) ? black : white;
}

/** The colour of the edge, none chosen, round letters of the colours `inks` (all `#rrggbb`). */
export function automaticOutlineColour(surface: string, inks: readonly string[]): string {
  const under = colourOfHex(surface)!;
  const chosen = automatic(
    under,
    inks.map((ink) => colourOfHex(ink)!),
  );
  return chosen === under ? surface : chosen.r === 0 ? '#000000' : '#ffffff';
}

/**
 * The outline of letters of `group`, of the colours `letters`, `size` px high and drawn `scale`
 * times that, with the width in the letters' own px; null when `theme` sets no width or 0.
 */
export function themeOutline(
  theme: ReadonlyMap<string, Value>,
  group: OutlineGroup,
  letters: readonly Colour[],
  size: number,
  scale = 1,
): { width: number; colour: Colour } | null {
  const share = theme.get(`theme.outline.${group}`);
  if (typeof share !== 'number' || share <= 0) return null;
  const chosen = theme.get(`theme.outlineColour.${group}`) ?? null;
  const colour = isColour(chosen)
    ? chosen
    : automatic(theme.get('theme.surfaceSolid') as Colour, letters);
  return { width: Math.max(share * size, 1 / scale), colour };
}

const isWhite = ({ r, g, b }: Colour): boolean => r === 255 && g === 255 && b === 255;

/** What a text an outline was looked up for fell into. */
export interface LetterTag {
  readonly group: OutlineGroup;
  /** On a chip or a plate of the style's own, which keeps the style's edge at any width but 0. */
  readonly kept: boolean;
  /** Its `shadow` is a second print of the letters, not a shadow (`shadowIsPrint`). */
  readonly printed: boolean;
}

/** The theme value that asks for each text to carry what it fell into. */
export const TAG_LETTERS = 'theme.tagLetters';

// A property of the frame, so that it goes with the copies the layout makes of it.
const TAG = Symbol('letters');

export const letterTag = (frame: TextFrame): LetterTag | undefined =>
  (frame as TextFrame & { [TAG]?: LetterTag })[TAG];

/** The colours a style gives a text, before any animation of them. */
export interface LetterColours {
  readonly colour: Colour;
  readonly tint: Colour | null;
}

/** The group of letters of the colours `own`, by the colour of the theme they are drawn in. */
function groupOf({ colour, tint }: LetterColours, gradient: boolean): OutlineGroup {
  if (gradient) return 'others';
  if (tint === null || isWhite(tint)) return colour.role ?? 'others';
  // White letters under a tint are how a style draws a text whose colour changes.
  return isWhite(colour) && colour.role === undefined ? (tint.role ?? 'others') : 'others';
}

/** The colours the glyphs of `frame` show in the colours `colours`, its tint included. */
function lettersOf(frame: TextFrame, { colour, tint }: LetterColours): Colour[] {
  const own = frame.gradient?.stops.map((stop) => stop.colour) ?? [colour];
  if (tint === null) return own;
  return own.map(({ r, g, b, a }) => ({
    kind: 'colour',
    r: (r * tint.r) / 255,
    g: (g * tint.g) / 255,
    b: (b * tint.b) / 255,
    a: a * tint.a,
  }));
}

const isSeen = ({ fill, stroke }: TextPlate): boolean =>
  !isColour(fill) || fill.a > 0 || (stroke !== null && stroke.colour.a > 0);

/** Whether the letters of `frame` stand on a chip or a plate the style colours itself. */
export const isKept = (frame: TextFrame, onChip: boolean): boolean =>
  onChip || (frame.plate !== undefined && isSeen(frame.plate));

/** What the style says of a text that is no property of its frame. */
export interface LetterSays {
  readonly onChip: boolean;
  readonly printed: boolean;
}

/**
 * Gives `frame` the outline of `theme`, by the colours `ownColours` its style gives it, so that the
 * edge stays while an animation changes them. A text on something the style colours itself
 * (`onChip`, or a plate of its own that can be seen) keeps what the style wrote; a width of 0 takes
 * any away, and a colour without a width recolours the style's own.
 */
export function outlineByTheme(
  frame: Mutable<TextFrame>,
  theme: ReadonlyMap<string, Value>,
  ownColours: LetterColours,
  { onChip, printed }: LetterSays,
): void {
  const group = groupOf(ownColours, frame.gradient !== undefined);
  const kept = isKept(frame, onChip);
  if (theme.get(TAG_LETTERS) === true) Object.assign(frame, { [TAG]: { group, kept, printed } });
  const share = theme.get(`theme.outline.${group}`);
  const chosen = theme.get(`theme.outlineColour.${group}`) ?? null;
  const own = frame.outline;
  if (share === undefined && (own === undefined || !isColour(chosen))) return;
  if (typeof share === 'number' && share <= 0) {
    delete frame.outline;
    return;
  }
  if (kept) return;
  if (share === undefined) {
    frame.outline = { width: own!.width, colour: { ...(chosen as Colour), a: own!.colour.a } };
  } else {
    const letters = lettersOf(frame, ownColours);
    const scale = (frame.shrinkBoth === true ? frame.shrink : 1) * (frame.fitScale ?? 1);
    const { width, colour } = themeOutline(theme, group, letters, frame.size, scale)!;
    const alpha = Math.max(...lettersOf(frame, frame).map((letter) => letter.a));
    frame.outline = { width, colour: { ...colour, a: alpha } };
  }
  const layered = frame.glow !== undefined || frame.gradient !== undefined || frame.tint !== null;
  if (!layered) frame.outline.joined = true;
}

/** A shape that is the edge under a line or a mark (`outlineEdge` of a node). */
export type EdgeFrame = RectFrame | EllipseFrame | PolygonFrame;

// A property of the frame, so that it goes with the copies the layout makes of it.
const EDGE = Symbol('edge');

/** Whether `frame` is an edge, which takes no room in what a group is fitted to. */
export const isEdge = (frame: object): boolean => EDGE in frame;

/**
 * Whether an edge is drawn: a width of all letters decides where the theme sets one (0 takes it
 * off), else the style's own `auto`.
 */
export function edgeDrawn(theme: ReadonlyMap<string, Value> | null, auto: boolean): boolean {
  const share = theme?.get('theme.outline');
  return typeof share === 'number' ? share > 0 : auto;
}

function recoloured(paint: Paint, { r, g, b }: Colour): Paint {
  if (isColour(paint)) return { ...paint, r, g, b };
  return {
    ...paint,
    stops: paint.stops.map((stop) => ({ ...stop, colour: { ...stop.colour, r, g, b } })),
  };
}

/**
 * Marks `frame` as an edge and gives it the colour of the theme's: the outline colour where one is
 * set, else, once a width is set, the colour an edge of letters in `ink` would take. Each paint
 * keeps its own opacity.
 */
export function edgeByTheme(
  frame: Mutable<EdgeFrame>,
  theme: ReadonlyMap<string, Value> | null,
  ink: Colour | null,
): void {
  Object.assign(frame, { [EDGE]: true });
  if (theme === null) return;
  const chosen = theme.get('theme.outlineColour') ?? null;
  let colour: Colour;
  if (isColour(chosen)) colour = chosen;
  else if (theme.has('theme.outline')) {
    colour = automatic(theme.get('theme.surfaceSolid') as Colour, [
      ink ?? (theme.get('theme.text') as Colour),
    ]);
  } else return;
  if (frame.fill !== null) frame.fill = recoloured(frame.fill, colour);
  if (frame.stroke !== null) {
    const { r, g, b } = colour;
    frame.stroke = { ...frame.stroke, colour: { ...frame.stroke.colour, r, g, b } };
  }
}
