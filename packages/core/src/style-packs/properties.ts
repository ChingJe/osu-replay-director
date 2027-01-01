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
import { GLOW_STRENGTHS, STYLE_PACK_LIMITS } from '../styles/style-pack-limits.ts';
import { FOLLOW_ANCHORS } from './follow-names.ts';
import { PARAMETER_REFERENCE, PARAMETRIC_KEYWORDS } from './keyword-parameters.ts';
import type { Expr } from './expression.ts';
import type { PackContext } from './pack-context.ts';
import { FORMAT_VERSION_3 } from './types.ts';

/** A whole geometry value as a share of the parent's box: `"50%"`. */
const PERCENT = /^-?\d+(?:\.\d+)?%$/;

export const isShare = (value: unknown): boolean =>
  typeof value === 'string' && PERCENT.test(value);

/** The properties of a node that may be written as a share of the parent’s box. */
export const SHARE_PROPERTIES = ['x', 'y', 'width', 'height'] as const;

/** What a whole share of a geometry property is of: the parent's box, or the node's own (`origin`). */
type ShareKind = 'place' | 'size' | 'origin';

/**
 * A property kind: the type an expression must give, and whether a literal of it is allowed.
 * `place` (x, y), `size` (width, height) and `origin` are a number of pixels or a whole share
 * (`"50%"`); `point` is a number of pixels of a polygon's point, where a share is not read.
 */
export type PropKind = 'number' | ShareKind | 'point' | 'boolean' | 'colour' | 'fill' | 'text';

/** The functions whose result is in the unit of their arguments (and `lerp`, of its first two). */
const SAME_UNIT: ReadonlySet<string> = new Set([
  'min',
  'max',
  'clamp',
  'abs',
  'round',
  'floor',
  'ceil',
]);

/** A share found where its number is read as pixels, and the variable it was found in. */
interface ShareAsPixels {
  readonly share: string;
  readonly variable: string | null;
}

/** Whether `expr` is a plain number (`2`, `-0.5`), with no unit and nothing read. */
function plainNumber(expr: Expr): boolean {
  if (expr.kind === 'unary') return expr.op === '-' && plainNumber(expr.arg);
  return expr.kind === 'num' && expr.unit === null;
}

/** The arguments of the call `expr` whose value can be its result. */
function resultArgs(expr: Extract<Expr, { kind: 'call' }>): readonly Expr[] {
  const { name, args } = expr;
  if (SAME_UNIT.has(name)) return args;
  if (name === 'lerp') return args.slice(0, 2);
  if (name === 'pick') return args.slice(1);
  // match(subject, key, result, ..., otherwise): the results and the last argument.
  if (name === 'match')
    return args.filter((_, at) => at > 0 && (at % 2 === 0 || at === args.length - 1));
  return [];
}

/**
 * A `%` number of `expr` that gives the result as pixels (`100%` in `100% - 8`, or in
 * `100% * 2 - 8`), as written; null when there is none. A variable is followed to its own
 * expression (`variables`), and the share is told with the innermost variable that holds it. A
 * share times or over a plain number is read as pixels only inside a sum: on its own
 * (`50% * 300`) it scales a number of pixels, as `box.width * 50%` does, and so does a share
 * that is a fraction (the `t` of `lerp`). Known limit: `300 * 50% - 8` (142 px) is flagged.
 */
function shareAsPixels(
  expr: Expr,
  variables: (name: string) => Expr | undefined,
): ShareAsPixels | null {
  const followed = new Set<string>();
  const find = (part: Expr, variable: string | null, inSum: boolean): ShareAsPixels | null => {
    switch (part.kind) {
      case 'num':
        return part.unit === '%'
          ? { share: `${Number((part.value * 100).toPrecision(12))}%`, variable }
          : null;
      case 'var': {
        // Each variable once in and once out of a sum: what it finds does not depend on the way in.
        const key = `${inSum}:${part.name}`;
        const own = followed.has(key) ? undefined : variables(part.name);
        followed.add(key);
        return own === undefined ? null : find(own, part.name, inSum);
      }
      case 'unary':
        return part.op === '-' ? find(part.arg, variable, inSum) : null;
      case 'binary':
        switch (part.op) {
          case '+':
          case '-':
            return find(part.left, variable, true) ?? find(part.right, variable, true);
          case '??':
            return find(part.left, variable, inSum) ?? find(part.right, variable, inSum);
          case '*':
            if (!inSum) return null;
            if (plainNumber(part.left)) return find(part.right, variable, inSum);
            return plainNumber(part.right) ? find(part.left, variable, inSum) : null;
          case '/':
            return inSum && plainNumber(part.right) ? find(part.left, variable, inSum) : null;
          default:
            return null;
        }
      case 'cond':
        return find(part.then, variable, inSum) ?? find(part.otherwise, variable, inSum);
      case 'call':
        for (const arg of resultArgs(part)) {
          const found = find(arg, variable, inSum);
          if (found !== null) return found;
        }
        return null;
      default:
        return null;
    }
  };
  return find(expr, null, false);
}

/** Why a share is not read where it is written, and what to write instead. */
function shareMessage(
  kind: ShareKind | 'point',
  property: string,
  { share, variable }: ShareAsPixels,
): string {
  const number = Number.parseFloat(share) / 100;
  const uses = `uses "${share}"${variable === null ? '' : ` (in var(--${variable}))`}`;
  switch (kind) {
    case 'point':
      return `${uses}, which is the number ${number} here: a polygon's points are pixels, not shares of a box. Write the pixels, or follow the pack's box with box.width and box.height ("box.width - 8")`;
    case 'origin':
      return `${uses} inside an expression, where it is the number ${number} and not a share of the node's own box: a share only works as the whole value. Write the origin in pixels`;
    case 'size':
      return `${uses} inside an expression, where it is the number ${number} and not a share of the parent's box: a share only works as the whole value. Write the size in pixels (at the root, box.width and box.height are the parent's: "box.width - 16"), or size a group in pixels and give its child "100%"`;
    case 'place':
      return `${uses} inside an expression, where it is the number ${number} and not a share of the parent's box: a share only works as the whole value. Put the share on a group and the pixels on a child (the group's ${property} "100%", the child's ${property} -8)`;
  }
}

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
  const shared = kind === 'place' || kind === 'size' || kind === 'origin';
  const wanted: ExprType =
    shared || kind === 'point' ? 'number' : kind === 'fill' ? 'gradient' : kind;
  if (wanted === 'number') {
    if (finite(value)) return;
    if (shared && isShare(value)) return;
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
    return;
  }
  if (type !== null && (shared || kind === 'point')) {
    const share = shareAsPixels(
      context.compiled.get(path) as Expr,
      (name) => context.compiled.get(`vars.${name}`) as Expr | undefined,
    );
    const property = path.slice(path.lastIndexOf('.') + 1);
    if (share !== null) {
      context.refuseSince(path, shareMessage(kind, property, share), FORMAT_VERSION_3);
    }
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
    checkValue(context, `${path}[${index}]`, entry, 'origin', scope);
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
 * shape (a plate and two triangles leave a seam where they meet); it is a property of format
 * version 3. Its stroke is a band inside the slanted outline, as a rectangle's is inside its own.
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
  if (Object.hasOwn(value, 'slant') && context.has(`${path}.slant`, FORMAT_VERSION_3)) {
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
  if ((FONT_IDS as readonly string[]).includes(value)) {
    context.hasFont(path, value);
    return;
  }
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
