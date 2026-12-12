/**
 * What a node's evaluated properties (`Raw`) are read as when a frame is drawn: a number with a
 * fallback, a keyword, a colour or paint, corner radii, a stroke and a shadow. A value of the
 * wrong kind reads as the fallback or as none.
 */

import { GLOW_STRENGTHS, STYLE_PACK_LIMITS } from '../../styles/style-pack-limits.ts';
import type {
  FrameGlow,
  FrameOutline,
  FrameShadow,
  FrameStroke,
  LineStroke,
  Mutable,
  Paint,
  Radii,
  StrokeAlign,
  StrokeCap,
  StrokeJoin,
} from './frame-types.ts';
import type { Raw } from './program.ts';
import { isColour, isGradient, isImage } from './values.ts';
import type { Colour } from './values.ts';

export function hasNull(raw: Raw): boolean {
  if (raw === null || raw === undefined) return raw === null;
  if (Array.isArray(raw)) return raw.some(hasNull);
  if (typeof raw === 'object' && !isColour(raw) && !isImage(raw) && !isGradient(raw)) {
    return Object.values(raw as Record<string, Raw>).some(hasNull);
  }
  return false;
}

export function number(raw: Raw, fallback: number): number {
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : fallback;
}

export function keyword<T extends string>(raw: Raw, allowed: readonly string[], fallback: T): T {
  return typeof raw === 'string' && allowed.includes(raw) ? (raw as T) : fallback;
}

export function colourOrNull(raw: Raw): Colour | null {
  return isColour(raw) ? raw : null;
}

export function paintOf(raw: Raw): Paint | null {
  return isColour(raw) || isGradient(raw) ? raw : null;
}

export function radiiOf(raw: Raw, width: number, height: number): Radii {
  const limit = Math.max(0, Math.min(width, height) / 2);
  const corner = (value: Raw): number => Math.min(limit, Math.max(0, number(value, 0)));
  if (Array.isArray(raw) && raw.length === 4) {
    return [corner(raw[0]), corner(raw[1]), corner(raw[2]), corner(raw[3])];
  }
  const all = corner(raw);
  return [all, all, all, all];
}

const STROKE_ALIGNS: readonly string[] = ['inside', 'center', 'outside', 'inward'];

/** The stroke of a box: its `align` is left out where it is the default, `inside`. */
export function strokeOf(raw: Raw): FrameStroke | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { width, colour, align } = raw as Record<string, Raw>;
  const paint = colourOrNull(colour);
  const w = number(width, 0);
  if (paint === null || w <= 0) return null;
  const stroke: Mutable<FrameStroke> = { width: w, colour: paint };
  const aligned = keyword<StrokeAlign>(align, STROKE_ALIGNS, 'inside');
  if (aligned !== 'inside') stroke.align = aligned;
  return stroke;
}

const CAPS: readonly string[] = ['butt', 'round', 'square'];
const JOINS: readonly string[] = ['miter', 'round', 'bevel'];

/** The stroke of a polygon: the plain stroke with its `cap` and `join` where they are not the default. */
export function lineStrokeOf(raw: Raw): LineStroke | null {
  const stroke = strokeOf(raw);
  if (stroke === null) return null;
  const { cap, join } = raw as Record<string, Raw>;
  const capped = keyword<StrokeCap>(cap, CAPS, 'butt');
  const joined = keyword<StrokeJoin>(join, JOINS, 'miter');
  const line: Mutable<LineStroke> = { width: stroke.width, colour: stroke.colour };
  if (capped !== 'butt') line.cap = capped;
  if (joined !== 'miter') line.join = joined;
  return line;
}

export function shadowOf(raw: Raw): FrameShadow | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { x, y, blur, colour } = raw as Record<string, Raw>;
  const paint = colourOrNull(colour);
  return paint === null
    ? null
    : {
        x: number(x, 0),
        y: number(y, 0),
        blur: Math.min(STYLE_PACK_LIMITS.shadowBlur, Math.max(0, number(blur, 0))),
        colour: paint,
      };
}

/** The outline of a text; null where its width is not above 0 or its colour is not a colour. */
export function outlineOf(raw: Raw): FrameOutline | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { width, colour } = raw as Record<string, Raw>;
  const paint = colourOrNull(colour);
  const w = Math.min(STYLE_PACK_LIMITS.outlineWidth, number(width, 0));
  return paint === null || !(w > 0) ? null : { width: w, colour: paint };
}

/**
 * The glow of a text; null where its blur is not above 0 or its colour is not a colour. The
 * strength is a whole number of layers, 1 to 3 (2 when it is left out).
 */
export function glowOf(raw: Raw): FrameGlow | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { blur, colour, strength } = raw as Record<string, Raw>;
  const paint = colourOrNull(colour);
  const b = Math.min(STYLE_PACK_LIMITS.glowBlur, number(blur, 0));
  if (paint === null || !(b > 0)) return null;
  const layers = Math.round(number(strength, GLOW_STRENGTHS.default));
  return {
    blur: b,
    colour: paint,
    strength: Math.min(GLOW_STRENGTHS.max, Math.max(GLOW_STRENGTHS.min, layers)),
  };
}

/** A number written in a template, as a viewer reads it. */
export function numberText(value: number): string {
  return Number.isInteger(value) ? String(value) : String(Number(value.toFixed(6)));
}
