/**
 * Checks the properties that belong to the content nodes of a style pack: the picture (`image`:
 * its source and look) and the text (`text`: its template, wrapping, shrinking and effects).
 */

import type { ExprScope } from './check-scope.ts';
import { PARAMETER_REFERENCE } from './keyword-parameters.ts';
import { LINE_HEIGHTS, STYLE_PACK_LIMITS } from '../styles/style-pack-limits.ts';
import type { PackContext } from './pack-context.ts';
import { FORMAT_VERSION_3, FORMAT_VERSION_5, FORMAT_VERSION_6 } from './types.ts';
import { checkEndBefore } from './validate-end-before.ts';
import {
  checkGlow,
  checkImageBlur,
  checkLetterSpacing,
  checkKeyword,
  checkOutline,
  checkPlate,
  checkRadius,
  checkShadow,
  checkStroke,
  checkValue,
} from './properties.ts';

export function checkImage(
  context: PackContext,
  node: Record<string, unknown>,
  path: string,
  scope: ExprScope,
): void {
  if (Object.hasOwn(node, 'fit')) checkKeyword(context, `${path}.fit`, 'fit', node.fit);
  if (Object.hasOwn(node, 'tint')) checkValue(context, `${path}.tint`, node.tint, 'colour', scope);
  if (Object.hasOwn(node, 'radius')) checkRadius(context, `${path}.radius`, node.radius, scope);
  if (Object.hasOwn(node, 'stroke')) checkStroke(context, `${path}.stroke`, node.stroke, scope);
  if (Object.hasOwn(node, 'blur')) checkImageBlur(context, `${path}.blur`, node.blur, scope);
  checkSource(context, node.src, `${path}.src`, scope);
}

/** What looks like an address or a file path rather than a name. */
const LOOKS_LIKE_ADDRESS = /(?:^[a-z][a-z0-9+.-]*:)|[/\\]|\.(?:png|jpe?g|webp|gif|svg|bmp)$/i;

/** The `src` of an image: one of the pack's images, an image parameter, or an image value. */
function checkSource(context: PackContext, src: unknown, path: string, scope: ExprScope): void {
  if (typeof src !== 'string') {
    context.report(path, 'must be an image of the pack, an image parameter or an image value');
    return;
  }
  if (context.assetIds.has(src)) {
    context.usedAssets.add(src);
    return;
  }
  if (LOOKS_LIKE_ADDRESS.test(src)) {
    context.report(path, 'only images inside the pack: no URLs or paths');
    return;
  }
  const type = context.expression(path, src, scope);
  if (type !== null && type !== 'image' && type !== 'null') {
    context.report(
      path,
      `is ${type}, where an image is wanted (an image of the pack, an image parameter or an image value)`,
    );
  }
}

export function checkText(
  context: PackContext,
  node: Record<string, unknown>,
  path: string,
  scope: ExprScope,
): void {
  // A text that wraps may be longer, for it fills several lines.
  const wraps = Object.hasOwn(node, 'wrap') && node.wrap !== false;
  if (typeof node.text !== 'string') context.report(`${path}.text`, 'must be a text template');
  else {
    const most = wraps ? STYLE_PACK_LIMITS.wrappedTextChars : STYLE_PACK_LIMITS.textChars;
    context.template(`${path}.text`, node.text, scope, most);
  }
  if (Object.hasOwn(node, 'wrap')) checkValue(context, `${path}.wrap`, node.wrap, 'boolean', scope);
  if (wraps) checkWrapBox(context, node, path);
  if (Object.hasOwn(node, 'balance') && context.has(`${path}.balance`, FORMAT_VERSION_6)) {
    checkValue(context, `${path}.balance`, node.balance, 'boolean', scope);
    if (!wraps) context.report(`${path}.balance`, 'cannot be used unless the text wraps');
  }
  for (const key of ['align', 'valign'] as const) {
    if (Object.hasOwn(node, key)) checkKeyword(context, `${path}.${key}`, key, node[key]);
  }
  for (const key of ['uppercase', 'tabular'] as const) {
    if (Object.hasOwn(node, key))
      checkValue(context, `${path}.${key}`, node[key], 'boolean', scope);
  }
  if (Object.hasOwn(node, 'maxWidth'))
    checkValue(context, `${path}.maxWidth`, node.maxWidth, 'number', scope);
  if (Object.hasOwn(node, 'maxHeight')) {
    checkValue(context, `${path}.maxHeight`, node.maxHeight, 'number', scope);
    if (!wraps || node.shrink === undefined || node.shrink === 'x') {
      context.report(
        `${path}.maxHeight`,
        'cannot be used unless the text wraps and shrink is both (or a parameter that can be): it is the height the lines of a wrapped text are shrunk to',
      );
    }
  }
  if (Object.hasOwn(node, 'shrink')) checkKeyword(context, `${path}.shrink`, 'shrink', node.shrink);
  if (Object.hasOwn(node, 'minShrink')) {
    checkValue(context, `${path}.minShrink`, node.minShrink, 'number', scope);
    const least = node.minShrink;
    if (typeof least === 'number' && (least < 0 || least > 1)) {
      context.report(`${path}.minShrink`, `${least} is outside 0–1`);
    }
  }
  if (Object.hasOwn(node, 'overflow')) checkOverflow(context, node, path, wraps);
  if (Object.hasOwn(node, 'textEdge')) checkTextEdge(context, node, path, wraps);
  if (Object.hasOwn(node, 'fitSpacing')) checkFitSpacing(context, node, path, wraps, scope);
  if (Object.hasOwn(node, 'endBefore')) checkEndBefore(context, node, path, scope);
  if (Object.hasOwn(node, 'bleed')) {
    checkValue(context, `${path}.bleed`, node.bleed, 'number', scope);
    const room = node.bleed;
    if (typeof room === 'number' && (room < 0 || room > STYLE_PACK_LIMITS.textBleed)) {
      context.report(`${path}.bleed`, `${room} is outside 0–${STYLE_PACK_LIMITS.textBleed}`);
    }
  }
  if (Object.hasOwn(node, 'lineHeight')) {
    checkValue(context, `${path}.lineHeight`, node.lineHeight, 'number', scope);
    const spacing = node.lineHeight;
    if (typeof spacing === 'number' && (spacing < LINE_HEIGHTS.min || spacing > LINE_HEIGHTS.max)) {
      context.report(
        `${path}.lineHeight`,
        `${spacing} is outside ${LINE_HEIGHTS.min}–${LINE_HEIGHTS.max}`,
      );
    }
  }
  if (Object.hasOwn(node, 'tint')) checkValue(context, `${path}.tint`, node.tint, 'colour', scope);
  if (Object.hasOwn(node, 'shadow')) checkShadow(context, `${path}.shadow`, node.shadow, scope);
  if (Object.hasOwn(node, 'plate')) checkPlate(context, `${path}.plate`, node.plate, scope);
  if (Object.hasOwn(node, 'outline')) checkOutline(context, `${path}.outline`, node.outline, scope);
  if (Object.hasOwn(node, 'glow')) checkGlow(context, `${path}.glow`, node.glow, scope);
  for (const name of ['onChip', 'shadowIsPrint'] as const) {
    if (Object.hasOwn(node, name) && context.has(`${path}.${name}`, FORMAT_VERSION_5)) {
      checkValue(context, `${path}.${name}`, node[name], 'boolean', scope);
    }
  }
}

/**
 * A text that wraps breaks at its width: it must have one. It is not shrunk to a `maxWidth`
 * either, unless it shrinks in both directions (`shrink: "both"`): it is then shrunk by the
 * width it would have on one line and breaks at what the shrunk text has room for.
 */
function checkWrapBox(context: PackContext, node: Record<string, unknown>, path: string): void {
  if (!Object.hasOwn(node, 'width')) context.report(`${path}.width`, 'is required when wrap is on');
  else if (typeof node.width === 'number' && node.width <= 0) {
    context.report(`${path}.width`, 'must be larger than 0 when wrap is on');
  }
  if (Object.hasOwn(node, 'maxWidth') && (node.shrink === undefined || node.shrink === 'x')) {
    context.report(
      `${path}.maxWidth`,
      'cannot be used with wrap unless shrink is both: a wrapped text breaks at its width',
    );
  }
}

/**
 * `fitSpacing`: the letter spacing a text's room was left for; the text is made smaller as a whole
 * where its spacing is wider. The lines of a text that wraps break at the spacing they are drawn
 * with, so such a text cannot have it. A property of format version 3.
 */
function checkFitSpacing(
  context: PackContext,
  node: Record<string, unknown>,
  path: string,
  wraps: boolean,
  scope: ExprScope,
): void {
  if (!context.has(`${path}.fitSpacing`, FORMAT_VERSION_3)) return;
  checkLetterSpacing(context, `${path}.fitSpacing`, node.fitSpacing, scope);
  if (wraps) {
    context.report(
      `${path}.fitSpacing`,
      'cannot be used when the text wraps: its lines break at the spacing it is drawn with',
    );
  }
}

/**
 * `textEdge: "cap"`: a one-line text is placed by its capital letters (their top to its baseline)
 * instead of the font's own box, which a capital label on a plate needs to look centred. A
 * property of format version 3.
 */
function checkTextEdge(
  context: PackContext,
  node: Record<string, unknown>,
  path: string,
  wraps: boolean,
): void {
  if (!context.has(`${path}.textEdge`, FORMAT_VERSION_3)) return;
  checkKeyword(context, `${path}.textEdge`, 'textEdge', node.textEdge);
  const edges = valuesOf(context, node.textEdge, 'font');
  if (!edges.includes('cap')) return;
  if (wraps) {
    context.report(
      `${path}.textEdge`,
      "cannot be cap when the text wraps: the lines of a wrapped text are set by the font's own box",
    );
  }
  // The plate is set by the font's own box, and only a middle or a baseline keeps the glyphs and
  // the plate where a label needs them: at the top or the bottom the glyphs would leave the plate.
  const aligns = valuesOf(context, node.valign, 'top');
  if (aligns.some((align) => align !== 'middle' && align !== 'baseline')) {
    context.report(
      `${path}.textEdge`,
      "cannot be cap unless valign is middle or baseline: a plate is set by the font's own box and would leave the glyphs",
    );
  }
}

/**
 * Every keyword a keyword property can take: its own, the choices of the enum parameter it reads,
 * or `fallback` when it is left out.
 */
function valuesOf(context: PackContext, value: unknown, fallback: string): readonly string[] {
  if (value === undefined) return [fallback];
  if (typeof value !== 'string') return [];
  const reference = PARAMETER_REFERENCE.exec(value);
  return reference === null ? [value] : (context.enumChoices.get(reference[1]!) ?? []);
}

/**
 * `overflow: "ellipsis"`: a one-line text that is still too wide at its `minShrink` ends with an
 * ellipsis. A property of format version 3. Where an enum parameter chooses, the text is held to
 * what an ellipsis needs as soon as one choice is the ellipsis, whatever the parameter says now.
 */
function checkOverflow(
  context: PackContext,
  node: Record<string, unknown>,
  path: string,
  wraps: boolean,
): void {
  if (!context.has(`${path}.overflow`, FORMAT_VERSION_3)) return;
  checkKeyword(context, `${path}.overflow`, 'overflow', node.overflow);
  if (!valuesOf(context, node.overflow, 'clip').includes('ellipsis')) return;
  if (wraps) {
    context.report(
      `${path}.overflow`,
      'cannot be used when the text wraps: a wrapped text already ends with an ellipsis where its maxHeight cuts it',
    );
  } else if (
    (!Object.hasOwn(node, 'maxWidth') && !Object.hasOwn(node, 'endBefore')) ||
    !Object.hasOwn(node, 'minShrink')
  ) {
    context.report(
      `${path}.overflow`,
      Object.hasOwn(node, 'endBefore')
        ? 'needs minShrink: the ellipsis ends a text that is too wide at its least shrink'
        : 'needs maxWidth and minShrink: the ellipsis ends a text that is too wide at its least shrink',
    );
  }
}
