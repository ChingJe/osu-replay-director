/**
 * Checks of single style properties (the CSS subset of the format): each takes the value as
 * written in `style.json`, the path it is at and the scope its expressions are read in, and
 * reports what is wrong with the pack context. A property is a literal of its kind or an
 * expression (a text) that gives that kind.
 */

import { isPlainObject } from '../field-checks.ts';
import { FONT_IDS } from '../theme/theme.ts';
import { dict } from './catalogue.ts';
import type { ExprType } from './catalogue.ts';
import type { ExprScope } from './check-scope.ts';
import { fits } from './check-expression.ts';
import { GLOW_STRENGTHS, STYLE_PACK_LIMITS } from './limits.ts';
import { FOLLOW_ANCHORS } from './follow-names.ts';
import { PARAMETER_REFERENCE, PARAMETRIC_KEYWORDS } from './keyword-parameters.ts';
import type { PackContext } from './pack-context.ts';

/** A whole geometry value as a share of the parent's box: `"50%"`. */
const PERCENT = /^-?\d+(?:\.\d+)?%$/;

/** A property kind: the type an expression must give, and whether a literal of it is allowed. */
export type PropKind = 'number' | 'geometry' | 'boolean' | 'colour' | 'fill' | 'text';

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

/** Checks a number, boolean, colour, fill or text property written as a literal or an expression. */
export function checkValue(
  context: PackContext,
  path: string,
  value: unknown,
  kind: PropKind,
  scope: ExprScope,
): void {
  const wanted: ExprType = kind === 'geometry' ? 'number' : kind === 'fill' ? 'gradient' : kind;
  if (kind === 'number' || kind === 'geometry') {
    if (finite(value)) return;
    if (kind === 'geometry' && typeof value === 'string' && PERCENT.test(value)) return;
  } else if (kind === 'boolean') {
    if (typeof value === 'boolean') return;
  }
  if (typeof value !== 'string') {
    context.report(path, `must be ${articleFor(wanted)} or an expression`);
    return;
  }
  const type = context.expression(path, value, scope);
  if (type !== null && !fits(type, wanted)) {
    context.report(
      path,
      `is ${type}, where ${wanted === 'gradient' ? 'a colour or gradient' : wanted} is wanted`,
    );
  }
}

function articleFor(type: ExprType): string {
  if (type === 'number') return 'a number';
  if (type === 'boolean') return 'true or false';
  if (type === 'colour') return 'a colour';
  if (type === 'gradient') return 'a colour or gradient';
  return `a ${type}`;
}

/** `rotate`: a number of degrees, `"-8deg"`, or an expression. */
export function checkAngle(
  context: PackContext,
  path: string,
  value: unknown,
  scope: ExprScope,
): void {
  checkValue(context, path, value, 'number', scope);
}

/** `origin`: `[x, y]`, each a number (px), a percentage or an expression. */
export function checkOrigin(
  context: PackContext,
  path: string,
  value: unknown,
  scope: ExprScope,
): void {
  if (!Array.isArray(value) || value.length !== 2) {
    context.report(path, 'must be [x, y]');
    return;
  }
  value.forEach((entry, index) => {
    checkValue(context, `${path}[${index}]`, entry, 'geometry', scope);
  });
}

/** `scale`: a number, or `[sx, sy]`. */
export function checkScale(
  context: PackContext,
  path: string,
  value: unknown,
  scope: ExprScope,
): void {
  if (Array.isArray(value)) {
    if (value.length !== 2) {
      context.report(path, 'must be a number or [sx, sy]');
      return;
    }
    value.forEach((entry, index) => {
      checkValue(context, `${path}[${index}]`, entry, 'number', scope);
    });
    return;
  }
  checkValue(context, path, value, 'number', scope);
}

/** `translate`: `[x, y]`, each a number of pixels or an expression. */
export function checkTranslate(
  context: PackContext,
  path: string,
  value: unknown,
  scope: ExprScope,
): void {
  if (!Array.isArray(value) || value.length !== 2) {
    context.report(path, 'must be [x, y]');
    return;
  }
  value.forEach((entry, index) => {
    checkValue(context, `${path}[${index}]`, entry, 'number', scope);
  });
}

/** `radius`: a number, or `[top-left, top-right, bottom-right, bottom-left]`. */
export function checkRadius(
  context: PackContext,
  path: string,
  value: unknown,
  scope: ExprScope,
): void {
  if (Array.isArray(value)) {
    if (value.length !== 4) {
      context.report(path, 'must be a number or four corners');
      return;
    }
    value.forEach((entry, index) => {
      checkValue(context, `${path}[${index}]`, entry, 'number', scope);
    });
    return;
  }
  checkValue(context, path, value, 'number', scope);
}

/** `letterSpacing`: pixels, or `"0.14em"`. */
export function checkLetterSpacing(
  context: PackContext,
  path: string,
  value: unknown,
  scope: ExprScope,
): void {
  checkValue(context, path, value, 'number', scope);
}

/**
 * Checks `{ width, colour }`; the stroke of a box (`box`: a rectangle, ellipse or image) may also
 * have an `align`, the stroke of a polygon (`line`) a `cap` and a `join`, one that is animated
 * (`colourOnly`) has only a colour, and a `plain` one (a plate's) only a width and a colour.
 */
export function checkStroke(
  context: PackContext,
  path: string,
  value: unknown,
  scope: ExprScope,
  how: 'box' | 'line' | 'colourOnly' | 'plain' = 'box',
): void {
  if (!isPlainObject(value)) {
    context.report(path, 'must be an object');
    return;
  }
  const colourOnly = how === 'colourOnly';
  for (const key of Object.keys(value)) {
    const line = how === 'line' && (key === 'cap' || key === 'join');
    const aligned = how === 'box' && key === 'align';
    if (key !== 'colour' && !line && !aligned && (colourOnly || key !== 'width')) {
      context.report(`${path}.${key}`, 'is not a property of a stroke');
    }
  }
  if (how === 'line') {
    for (const key of ['cap', 'join'] as const) {
      if (Object.hasOwn(value, key)) checkKeyword(context, `${path}.${key}`, key, value[key]);
    }
  }
  if (how === 'box' && Object.hasOwn(value, 'align')) {
    checkKeyword(context, `${path}.align`, 'strokeAlign', value.align);
  }
  if (!colourOnly) {
    if (Object.hasOwn(value, 'width'))
      checkValue(context, `${path}.width`, value.width, 'number', scope);
    else context.report(`${path}.width`, 'is required');
  }
  if (Object.hasOwn(value, 'colour'))
    checkValue(context, `${path}.colour`, value.colour, 'colour', scope);
  else if (!colourOnly) context.report(`${path}.colour`, 'is required');
}

/** Checks `{ x, y, blur, colour }` (one layer); `blur` is at most 32 px. */
export function checkShadow(
  context: PackContext,
  path: string,
  value: unknown,
  scope: ExprScope,
): void {
  if (!isPlainObject(value)) {
    context.report(path, 'must be an object');
    return;
  }
  for (const key of Object.keys(value)) {
    if (!['x', 'y', 'blur', 'colour'].includes(key)) {
      context.report(`${path}.${key}`, 'is not a property of a shadow');
    }
  }
  for (const key of ['x', 'y', 'blur'] as const) {
    if (!Object.hasOwn(value, key)) continue;
    checkValue(context, `${path}.${key}`, value[key], 'number', scope);
    const entry = value[key];
    if (key === 'blur' && finite(entry) && (entry < 0 || entry > STYLE_PACK_LIMITS.shadowBlur)) {
      context.report(`${path}.blur`, `${entry} is outside 0–${STYLE_PACK_LIMITS.shadowBlur}`);
    }
  }
  if (Object.hasOwn(value, 'colour'))
    checkValue(context, `${path}.colour`, value.colour, 'colour', scope);
  else context.report(`${path}.colour`, 'is required');
}

/** The most a number written out may be and the least; an expression is held to the range when drawn. */
function checkRange(
  context: PackContext,
  path: string,
  value: unknown,
  min: number,
  max: number,
  unit = '',
): void {
  if (finite(value) && (value < min || value > max)) {
    context.report(path, `${value} is outside ${min}–${max}${unit}`);
  }
}

/** Checks the `outline` of a text: `{ width, colour }`, the width at most 32 px. */
export function checkOutline(
  context: PackContext,
  path: string,
  value: unknown,
  scope: ExprScope,
): void {
  if (!isPlainObject(value)) {
    context.report(path, 'must be an object');
    return;
  }
  for (const key of Object.keys(value)) {
    if (key !== 'width' && key !== 'colour') {
      context.report(`${path}.${key}`, 'is not a property of an outline');
    }
  }
  if (Object.hasOwn(value, 'width')) {
    checkValue(context, `${path}.width`, value.width, 'number', scope);
    checkRange(context, `${path}.width`, value.width, 0, STYLE_PACK_LIMITS.outlineWidth);
  } else context.report(`${path}.width`, 'is required');
  if (Object.hasOwn(value, 'colour'))
    checkValue(context, `${path}.colour`, value.colour, 'colour', scope);
  else context.report(`${path}.colour`, 'is required');
}

/** Checks the `glow` of a text: `{ blur, colour, strength? }`, the blur at most 64 px, the strength 1 to 3. */
export function checkGlow(
  context: PackContext,
  path: string,
  value: unknown,
  scope: ExprScope,
): void {
  if (!isPlainObject(value)) {
    context.report(path, 'must be an object');
    return;
  }
  for (const key of Object.keys(value)) {
    if (key !== 'blur' && key !== 'colour' && key !== 'strength') {
      context.report(`${path}.${key}`, 'is not a property of a glow');
    }
  }
  if (Object.hasOwn(value, 'blur')) {
    checkValue(context, `${path}.blur`, value.blur, 'number', scope);
    checkRange(context, `${path}.blur`, value.blur, 0, STYLE_PACK_LIMITS.glowBlur);
  } else context.report(`${path}.blur`, 'is required');
  if (Object.hasOwn(value, 'colour'))
    checkValue(context, `${path}.colour`, value.colour, 'colour', scope);
  else context.report(`${path}.colour`, 'is required');
  if (Object.hasOwn(value, 'strength')) {
    checkValue(context, `${path}.strength`, value.strength, 'number', scope);
    checkRange(context, `${path}.strength`, value.strength, GLOW_STRENGTHS.min, GLOW_STRENGTHS.max);
    if (finite(value.strength) && !Number.isInteger(value.strength)) {
      context.report(`${path}.strength`, `${value.strength} is not a whole number of layers`);
    }
  }
}

/** Checks the `blur` of an image: a number of reference px from 0 to 64, not animated. */
export function checkImageBlur(
  context: PackContext,
  path: string,
  value: unknown,
  scope: ExprScope,
): void {
  checkValue(context, path, value, 'number', scope);
  checkRange(context, path, value, 0, STYLE_PACK_LIMITS.imageBlur);
}

/** The properties of a text's plate. */
const PLATE_KEYS = ['fill', 'stroke', 'radius', 'padding', 'height', 'slant'];

/**
 * Checks the `plate` of a text: `{ fill, stroke?, radius?, padding?, height?, slant? }`. The plate's
 * size follows the text; a number written out for `radius`, `padding` or `slant` must not be below
 * 0 and one for `height` must be above 0. `slant` makes the plate a parallelogram, drawn as one
 * shape (a plate and two triangles leave a seam where they meet). The application's own packs use
 * it; it becomes a property of the public format (and of its schema and documentation) with the
 * next format version, so a pack of anyone else is refused it for now.
 */
export function checkPlate(
  context: PackContext,
  path: string,
  value: unknown,
  scope: ExprScope,
): void {
  if (!isPlainObject(value)) {
    context.report(path, 'must be an object');
    return;
  }
  for (const key of Object.keys(value)) {
    if (!PLATE_KEYS.includes(key)) context.report(`${path}.${key}`, 'is not a property of a plate');
  }
  if (Object.hasOwn(value, 'fill')) checkValue(context, `${path}.fill`, value.fill, 'fill', scope);
  else context.report(`${path}.fill`, 'is required');
  if (Object.hasOwn(value, 'stroke')) {
    checkStroke(context, `${path}.stroke`, value.stroke, scope, 'plain');
  }
  if (Object.hasOwn(value, 'radius')) {
    checkValue(context, `${path}.radius`, value.radius, 'number', scope);
    if (finite(value.radius) && value.radius < 0) {
      context.report(`${path}.radius`, `${value.radius} is below 0`);
    }
  }
  if (Object.hasOwn(value, 'padding'))
    checkPlatePadding(context, `${path}.padding`, value.padding, scope);
  if (Object.hasOwn(value, 'height')) {
    checkValue(context, `${path}.height`, value.height, 'number', scope);
    if (finite(value.height) && value.height <= 0) {
      context.report(`${path}.height`, 'must be larger than 0');
    }
  }
  if (Object.hasOwn(value, 'slant')) {
    if (!context.builtin) {
      context.report(`${path}.slant`, 'is not available to style packs yet');
      return;
    }
    // A stroke of a rectangular plate is drawn inside it; the outline of a parallelogram is drawn
    // as a path, centred on its edge. Until the two agree, the two are not used together.
    if (Object.hasOwn(value, 'stroke')) {
      context.report(`${path}.slant`, 'cannot be used with a stroke yet');
    }
    checkValue(context, `${path}.slant`, value.slant, 'number', scope);
    if (finite(value.slant) && value.slant < 0)
      context.report(`${path}.slant`, `${value.slant} is below 0`);
  }
}

/** The padding of a plate: `[x, y]`, the space either side of the text and above and below it. */
function checkPlatePadding(
  context: PackContext,
  path: string,
  padding: unknown,
  scope: ExprScope,
): void {
  if (!Array.isArray(padding) || padding.length !== 2) {
    context.report(path, 'must be [x, y]');
    return;
  }
  padding.forEach((side: unknown, index) => {
    checkValue(context, `${path}[${index}]`, side, 'number', scope);
    if (finite(side) && side < 0) context.report(`${path}[${index}]`, `${side} is below 0`);
  });
}

/** `font`: a role of the theme, a shipped font, one of the pack's fonts, or a font parameter. */
export function checkFont(
  context: PackContext,
  path: string,
  value: unknown,
  scope: ExprScope,
): void {
  if (typeof value !== 'string') {
    context.report(path, 'must be a font');
    return;
  }
  if ((FONT_IDS as readonly string[]).includes(value)) return;
  if (context.fontIds.has(value)) {
    context.usedFonts.add(value);
    return;
  }
  const type = context.expression(path, value, scope);
  if (type !== null && !fits(type, 'font')) {
    context.report(
      path,
      `is ${type}, where a font is wanted (a theme font, a shipped font, or a font of the pack)`,
    );
  }
}

/** The enum properties: keywords that cannot be expressions. */
const KEYWORDS: Readonly<Record<string, readonly string[]>> = dict<readonly string[]>({
  blend: ['normal', 'add', 'multiply', 'screen'],
  fit: ['fill', 'contain', 'cover', 'none'],
  align: ['left', 'center', 'right'],
  valign: ['top', 'middle', 'baseline', 'bottom'],
  close: ['none', 'path'],
  cap: ['butt', 'round', 'square'],
  join: ['miter', 'round', 'bevel'],
  shrink: ['x', 'both'],
  overflow: ['clip', 'ellipsis'],
  textEdge: ['font', 'cap'],
  strokeAlign: ['inside', 'center', 'outside', 'inward'],
  anchor: FOLLOW_ANCHORS,
});

/**
 * Checks a keyword property: one of its keywords, or (for the properties in
 * {@link PARAMETRIC_KEYWORDS}) `var(--key)` of an enum parameter each of whose choices is one of
 * the keywords, so that every value the property can take is known when the pack is installed.
 */
export function checkKeyword(
  context: PackContext,
  path: string,
  key: string,
  value: unknown,
): void {
  const allowed = KEYWORDS[key]!;
  if (typeof value === 'string' && PARAMETRIC_KEYWORDS.includes(key)) {
    const reference = PARAMETER_REFERENCE.exec(value);
    if (reference !== null) {
      const choices = context.enumChoices.get(reference[1]!);
      if (choices === undefined) {
        context.report(path, `"${reference[1]}" is not an enum parameter of the pack`);
      } else {
        const stray = choices.filter((choice) => !allowed.includes(choice));
        if (stray.length > 0) {
          context.report(
            path,
            `reads an enum parameter with choices that are not keywords of ${key}: ${stray.join(', ')} (allowed: ${allowed.join(', ')})`,
          );
        }
      }
      return;
    }
  }
  if (typeof value !== 'string' || !allowed.includes(value)) {
    context.report(
      path,
      PARAMETRIC_KEYWORDS.includes(key)
        ? `must be one of ${allowed.join(', ')}, or var(--key) of an enum parameter`
        : `must be one of ${allowed.join(', ')}`,
    );
  }
}
