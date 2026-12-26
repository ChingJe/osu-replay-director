/**
 * The values a style pack's expressions work with while a frame is evaluated: numbers, booleans,
 * texts, colours, gradients, pictures and lists, and `null` for data that is not there. Every
 * value is plain data; evaluating never keeps anything between frames.
 */

import type { OutlineGroup } from '../../theme/theme.ts';
import type { PictureFrame } from '../../styles/picture-frame.ts';

/** The colour of the theme that letters are drawn in (see `theme-outline.ts`). */
export type ColourRole = Exclude<OutlineGroup, 'others'>;

/** A colour: red, green and blue 0–255, alpha 0–1. */
export interface Colour {
  readonly kind: 'colour';
  readonly r: number;
  readonly g: number;
  readonly b: number;
  readonly a: number;
  /** Absent: a colour of its own, and every colour while no outline is set by role. */
  readonly role?: ColourRole;
}

export interface GradientStop {
  readonly colour: Colour;
  /** 0–1 along the gradient line; null where it follows from the stops around it. */
  readonly at: number | null;
}

/** A linear gradient; the angle is in degrees as in CSS (0 points up, 90 points right). */
interface LinearGradient {
  readonly kind: 'gradient';
  readonly radial?: undefined;
  readonly angle: number;
  readonly stops: readonly GradientStop[];
}

/**
 * A round gradient (CSS `radial-gradient(circle, …)`): its centre is the centre of the box it
 * fills and its radius reaches the box's farthest corner, so the stops' positions are shares of
 * that radius and may be above 1.
 */
export interface RadialGradient {
  readonly kind: 'gradient';
  readonly radial: true;
  readonly stops: readonly GradientStop[];
}

export type Gradient = LinearGradient | RadialGradient;

/**
 * A picture a pack can show: one of its own images (`pack`), a picture of the library by its
 * hash (`library`), a player's profile picture by the hash of the picture (`avatar`: in a
 * scene, the id is the player's and the scene's own picture is shown), another picture of the
 * osu! website (`picture`, by the hash of the downloaded picture: a profile cover, a badge, a
 * beatmap's cover), the beatmap's background (`beatmap`, whose id is `background`), or the icon
 * a skin has for a mod (`modIcon`, whose id is `<acronym>|<skin's library id>`; see `modIconRef`),
 * or the flag of a country (`flag`, whose id is the country's code).
 */
export interface ImageRef {
  readonly kind: 'image';
  readonly source: 'pack' | 'library' | 'avatar' | 'picture' | 'beatmap' | 'modIcon' | 'flag';
  readonly id: string;
  /**
   * How a picture the user chose sits in the frame the node draws it in (the picture covers the
   * frame, and is scaled and moved by this); absent: the node's `fit` decides.
   */
  readonly frame?: PictureFrame;
}

/** One entry of a list value (`hitError.marks`): its fields by name. */
export type Item = Readonly<Record<string, Value>>;

export type Value =
  number | boolean | string | Colour | Gradient | ImageRef | readonly Item[] | null;

export function isColour(value: unknown): value is Colour {
  return typeof value === 'object' && value !== null && (value as Colour).kind === 'colour';
}

export function isGradient(value: unknown): value is Gradient {
  return typeof value === 'object' && value !== null && (value as Gradient).kind === 'gradient';
}

export function isImage(value: unknown): value is ImageRef {
  return typeof value === 'object' && value !== null && (value as ImageRef).kind === 'image';
}

const HEX = /^#(?:[0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i;

/** The colour of `#rgb`, `#rrggbb` or `#rrggbbaa`; null for anything else. */
export function colourOfHex(hex: string): Colour | null {
  if (!HEX.test(hex)) return null;
  let digits = hex.slice(1);
  if (digits.length === 3) digits = [...digits].map((digit) => digit + digit).join('');
  const channel = (at: number): number => Number.parseInt(digits.slice(at, at + 2), 16);
  return {
    kind: 'colour',
    r: channel(0),
    g: channel(2),
    b: channel(4),
    a: digits.length === 8 ? channel(6) / 255 : 1,
  };
}

/** A `0xrrggbb` number as a (fully opaque) colour. */
export function colourOfNumber(value: number): Colour {
  return { kind: 'colour', r: (value >> 16) & 0xff, g: (value >> 8) & 0xff, b: value & 0xff, a: 1 };
}

/** `a` mixed with `b`, `t` of the way (0–1), on `0xrrggbb` numbers: each channel rounded. */
export function mixRgb(a: number, b: number, t: number): number {
  let mixed = 0;
  for (const shift of [16, 8, 0]) {
    const from = (a >> shift) & 0xff;
    const to = (b >> shift) & 0xff;
    mixed |= Math.round(from + (to - from) * t) << shift;
  }
  return mixed;
}

/** `colour` with its alpha multiplied by `factor` (kept between 0 and 1). */
export function withAlpha(colour: Colour, factor: number): Colour {
  return { ...colour, a: Math.min(1, Math.max(0, colour.a * factor)) };
}

/** A grey between text and muted is a secondary tone, as muted is; other mixes are no role's. */
function mixedRole(a: Colour, b: Colour, t: number): ColourRole | undefined {
  if (t === 0 || a.role === b.role) return a.role;
  if (t === 1) return b.role;
  const roles = [a.role, b.role];
  return roles.includes('text') && roles.includes('muted') ? 'muted' : undefined;
}

/** The colour `t` of the way from `a` to `b`, channel by channel (alpha too). */
export function mixColours(a: Colour, b: Colour, t: number): Colour {
  const k = Math.min(1, Math.max(0, t));
  const role = mixedRole(a, b, k);
  return {
    ...(role === undefined ? {} : { role }),
    kind: 'colour',
    r: a.r + (b.r - a.r) * k,
    g: a.g + (b.g - a.g) * k,
    b: a.b + (b.b - a.b) * k,
    a: a.a + (b.a - a.a) * k,
  };
}

/** One 0–255 sRGB channel as linear light, 0–1 (the WCAG 2.x definition). */
function linearChannel(channel: number): number {
  const c = Math.min(255, Math.max(0, channel)) / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/**
 * The relative luminance of a colour, 0 (black) to 1 (white), as WCAG 2.x defines it: the sRGB
 * channels made linear, weighted 0.2126 red, 0.7152 green, 0.0722 blue. The alpha is ignored.
 */
export function relativeLuminance(colour: Colour): number {
  return (
    0.2126 * linearChannel(colour.r) +
    0.7152 * linearChannel(colour.g) +
    0.0722 * linearChannel(colour.b)
  );
}

function byte(value: number): number {
  return Math.min(255, Math.max(0, Math.round(value)));
}

/** The colour as `0xrrggbb` (alpha dropped). */
export function colourNumber(colour: Colour): number {
  return (byte(colour.r) << 16) | (byte(colour.g) << 8) | byte(colour.b);
}

/** Whether two values are equal: colours by channel, everything else as JavaScript's `===`. */
export function sameValue(a: Value, b: Value): boolean {
  if (isColour(a) && isColour(b)) {
    return a.r === b.r && a.g === b.g && a.b === b.b && a.a === b.a;
  }
  if (isImage(a) && isImage(b)) {
    return (
      a.source === b.source &&
      a.id === b.id &&
      a.frame?.x === b.frame?.x &&
      a.frame?.y === b.frame?.y &&
      a.frame?.scale === b.frame?.scale
    );
  }
  return a === b;
}
