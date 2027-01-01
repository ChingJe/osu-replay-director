/**
 * Resolves a `text` node of a frame: the template's text filled with the values, cut to the
 * limit, measured by the renderer and laid out in the node's alignment (with its wrapped lines,
 * if it wraps).
 */

import { LINE_HEIGHTS, STYLE_PACK_LIMITS } from '../../styles/style-pack-limits.ts';
import type {
  FrameBase,
  FrameNode,
  Mutable,
  TextAlign,
  TextFrame,
  TextVAlign,
} from './frame-types.ts';
import type { CompiledNode, Em, Raw } from './program.ts';
import { plateOf } from './frame-plate.ts';
import { isKept, outlineByTheme } from './theme-outline.ts';
import { shadowByTheme } from './theme-shadow.ts';
import {
  colourOrNull,
  glowOf,
  keyword,
  number,
  numberText,
  outlineOf,
  shadowOf,
} from './raw-values.ts';
import type { EvalScope } from './scope.ts';
import { cutText } from './text-functions.ts';
import type { TextMeasurer, TextMetrics, TextRun } from './text-measure.ts';
import { balancedWidth } from './text-balance.ts';
import { ALIGN_SHARE, capEdgeOf, lineBlock, lineUnion, wrappedLines } from './text-lines.ts';
import { endWithEllipsis, graphemes, largestFit } from './text-cut.ts';
import type { Colour, Gradient, Value } from './values.ts';

const ALIGNS: readonly string[] = ['left', 'center', 'right'];
const VALIGNS: readonly string[] = ['top', 'middle', 'baseline', 'bottom'];
const SHRINKS: readonly string[] = ['x', 'both'];
const OVERFLOWS: readonly string[] = ['clip', 'ellipsis'];
const TEXT_EDGES: readonly string[] = ['font', 'cap'];

/** The least a text shrinks to for its `maxHeight` when `minShrink` is lower: below it a text is unreadable. */
const MIN_HEIGHT_SHRINK = 0.05;
/** Halvings of the range of shrinks that are tried to find the one that fits a `maxHeight`. */
const HEIGHT_STEPS = 14;

/** What `maxWidth` does to a text `width` wide: the share it is shrunk to (1: not shrunk). */
function shrinkFor(width: number, maxWidth: number | null, minShrink: number): number {
  return maxWidth !== null && width > maxWidth ? Math.max(minShrink, maxWidth / width) : 1;
}

/** `metrics` as drawn when the text is shrunk by `shrink` in both directions. */
function shrunk(metrics: TextMetrics, shrink: number): TextMetrics {
  return shrink === 1
    ? metrics
    : {
        width: metrics.width * shrink,
        ascent: metrics.ascent * shrink,
        descent: metrics.descent * shrink,
        capHeight: metrics.capHeight * shrink,
        leftBearing: metrics.leftBearing * shrink,
        rightBearing: metrics.rightBearing * shrink,
        lines: metrics.lines.map((width) => width * shrink),
        lineHeight: metrics.lineHeight * shrink,
      };
}

/**
 * The letter spacing, in pixels, that `fitSpacing` says the room of a text of `size` px was left
 * for: a number of pixels or an amount in em; null when the text does not say.
 */
function fitSpacingOf(raw: Raw | undefined, size: number): number | null {
  if (typeof raw === 'object' && raw !== null && 'em' in raw) {
    return Number.isFinite((raw as Em).em) ? (raw as Em).em * size : null;
  }
  return typeof raw === 'number' && Number.isFinite(raw) ? raw : null;
}

/**
 * `text` cut to the longest start of it that, with an ellipsis, is no wider than `limit` once
 * shrunk to `minShrink`. When not even one character and the ellipsis fit, nothing is left: a
 * lone ellipsis would say less than an empty box.
 */
function endingAtFloor(
  text: string,
  widthOf: (text: string) => number,
  floor: { readonly limit: number; readonly minShrink: number },
): string {
  const letters = graphemes(text);
  const kept = largestFit(
    letters.length,
    (count) => widthOf(endWithEllipsis(letters, count)) * floor.minShrink <= floor.limit,
  );
  return letters.slice(0, kept).join('').trimEnd() === '' ? '' : endWithEllipsis(letters, kept);
}

/** The text properties a node passes to the nodes under it. */
export interface Inherited {
  readonly colour: Colour;
  /** `colour` before any animation: what tells the group of letters an outline is set for. */
  readonly ownColour: Colour;
  /** A gradient the text's colour is, set where a node wrote one; a plain colour clears it. */
  readonly gradient: Gradient | null;
  readonly font: string;
  readonly size: number;
  readonly weight: number;
  readonly italic: boolean;
  readonly letterSpacing: number;
}

export function textNode(
  node: CompiledNode,
  base: FrameBase,
  values: ReadonlyMap<string, Raw>,
  inherited: Inherited,
  scope: EvalScope,
  measurer: TextMeasurer,
  outlined: { theme: ReadonlyMap<string, Value>; tint: Colour | null } | null,
): FrameNode | null {
  let text = '';
  for (const part of node.template ?? []) {
    if (typeof part === 'string') {
      text += part;
      continue;
    }
    const value = part(scope);
    if (value === null) return null;
    text += typeof value === 'number' ? numberText(value) : String(value);
  }
  if (values.get('uppercase') === true) text = text.toUpperCase();
  const wrap = values.get('wrap') === true;
  text = cutText(text, wrap ? STYLE_PACK_LIMITS.wrappedTextChars : STYLE_PACK_LIMITS.textChars);
  const tabular = values.get('tabular') === true;
  const shadow = shadowOf(values.get('shadow'));
  // A text whose letters are spaced wider than its `fitSpacing` is laid out at `fitSpacing`, and
  // drawn with its own spacing made smaller to the width it had there (below). The lines of a text
  // that wraps break at the spacing they are drawn with, so it is never laid out at another.
  const fitSpacing = wrap ? null : fitSpacingOf(values.get('fitSpacing'), inherited.size);
  const fitting = fitSpacing !== null && inherited.letterSpacing > fitSpacing;
  // The text on one line; a text that wraps is measured again with the width it breaks at.
  const line: Mutable<TextRun> = {
    text,
    font: inherited.font,
    size: inherited.size,
    weight: inherited.weight,
    letterSpacing: fitting ? fitSpacing : inherited.letterSpacing,
    tabular,
    shadowDistance: shadow === null ? 0 : Math.hypot(shadow.x, shadow.y),
  };
  if (inherited.italic) line.italic = true;
  // The line height spaces the lines of a text that breaks into lines; a single line has none.
  const spacing = values.get('lineHeight');
  const lineHeight =
    wrap && typeof spacing === 'number' && Number.isFinite(spacing)
      ? Math.min(LINE_HEIGHTS.max, Math.max(LINE_HEIGHTS.min, spacing))
      : undefined;
  if (lineHeight !== undefined) line.lineHeight = lineHeight;
  const align = keyword<TextAlign>(values.get('align'), ALIGNS, 'left');
  const valign = keyword<TextVAlign>(values.get('valign'), VALIGNS, 'top');
  const maxWidth = values.get('maxWidth');
  const minShrink = Math.min(1, Math.max(0, number(values.get('minShrink'), 0)));
  const both = keyword<string>(values.get('shrink'), SHRINKS, 'x') === 'both';
  // A text that wraps breaks at its width; only one that shrinks in both directions has a maxWidth.
  const limit = typeof maxWidth === 'number' && maxWidth > 0 && (both || !wrap) ? maxWidth : null;
  const maxHeight = values.get('maxHeight');
  const heightLimit =
    typeof maxHeight === 'number' && maxHeight > 0 && wrap && both ? maxHeight : null;
  let metrics: TextMetrics;
  let shrink: number;
  if (wrap && both && (limit !== null || heightLimit !== null)) {
    // The width of the text on one line decides how much it shrinks; it then breaks at the width
    // it has room for once shrunk, so that the lines fill the box as they will be drawn.
    shrink = limit === null ? 1 : shrinkFor(measurer.measure(line).width, limit, minShrink);
    const broken = (by: number): TextMetrics =>
      measurer.measure({ ...line, wrapWidth: Math.max(1, base.width / by) });
    metrics = broken(shrink);
    if (heightLimit !== null && lineBlock(shrunk(metrics, shrink)) > heightLimit) {
      const fits = (by: number): boolean => lineBlock(shrunk(broken(by), by)) <= heightLimit;
      const floor = Math.max(minShrink, MIN_HEIGHT_SHRINK);
      if (shrink > floor && fits(floor)) {
        // The largest shrink at which the lines are no taller than the limit.
        let low = floor;
        let high = shrink;
        for (let step = 0; step < HEIGHT_STEPS; step++) {
          const middle = (low + high) / 2;
          if (fits(middle)) low = middle;
          else high = middle;
        }
        shrink = low;
      } else {
        // Not even the least shrink makes it fit: the text ends with an ellipsis where it does.
        shrink = Math.min(shrink, floor);
        const letters = graphemes(text);
        const kept = largestFit(letters.length, (count) => {
          line.text = endWithEllipsis(letters, count);
          return fits(shrink);
        });
        text = endWithEllipsis(letters, kept);
        line.text = text;
      }
      metrics = broken(shrink);
    }
  } else {
    metrics = measurer.measure(wrap ? { ...line, wrapWidth: Math.max(1, base.width) } : line);
    // The space at the end of a text is not seen: only what shows decides whether it is cut.
    const shown = text.trimEnd();
    if (
      !wrap &&
      limit !== null &&
      keyword<string>(values.get('overflow'), OVERFLOWS, 'clip') === 'ellipsis' &&
      (shown === text ? metrics.width : measurer.measure({ ...line, text: shown }).width) *
        minShrink >
        limit
    ) {
      // Still too wide at its floor: the text is cut to the start of it that fits there.
      text = endingAtFloor(text, (cut) => measurer.measure({ ...line, text: cut }).width, {
        limit,
        minShrink,
      });
      line.text = text;
      metrics = measurer.measure(line);
    }
    shrink = shrinkFor(metrics.width, limit, minShrink);
  }
  // The box of a balanced text is as much narrower as its lines broke at, round the same anchor.
  let laid = base;
  if (wrap && values.get('balance') === true && metrics.lines.length > 1) {
    const by = both ? shrink : 1;
    const room = Math.max(1, base.width / by);
    const wrapWidth = balancedWidth(measurer, line, room);
    if (wrapWidth < room) {
      metrics = measurer.measure({ ...line, wrapWidth });
      const width = wrapWidth * by;
      const moved = (base.width - width) * ALIGN_SHARE[align];
      laid = { ...base, x: base.x + moved, originX: base.originX - moved, width };
    }
  }
  // The same letters, laid out at the spacing the text has: as drawn they are as wide as they
  // were at `fitSpacing`, which is as much smaller in every measure.
  let fitScale = 1;
  if (fitting && !wrap && metrics.width > 0) {
    const spaced = measurer.measure({ ...line, letterSpacing: inherited.letterSpacing });
    if (spaced.width > metrics.width) {
      fitScale = metrics.width / spaced.width;
      metrics = { ...shrunk(spaced, fitScale), width: metrics.width };
    }
  }
  // Shrunk in both directions, the text is that much lower and its lines closer too.
  const drawn = both ? shrunk(metrics, shrink) : metrics;
  const frame: Mutable<TextFrame> = {
    ...laid,
    type: 'text',
    text,
    font: inherited.font,
    size: inherited.size,
    weight: inherited.weight,
    letterSpacing: inherited.letterSpacing,
    colour: inherited.colour,
    align,
    valign,
    uppercase: values.get('uppercase') === true,
    tabular,
    wrap,
    lines: wrap ? wrappedLines(drawn, align, valign, laid) : [],
    shadow,
    textWidth: metrics.width * shrink,
    ascent: drawn.ascent,
    descent: drawn.descent,
    shrink,
    tint: colourOrNull(values.get('tint')),
  };
  if (inherited.italic) frame.italic = true;
  if (both && shrink !== 1) frame.shrinkBoth = true;
  if (fitScale < 1) frame.fitScale = fitScale;
  // A text that wraps keeps the font's box: its lines are set by it (the validator refuses the
  // edge for such a text, so this only guards a frame made without it).
  if (!wrap && keyword<string>(values.get('textEdge'), TEXT_EDGES, 'font') === 'cap') {
    // Squeezed in width only, the glyphs are as much narrower, and so are their bearings.
    frame.capEdge = capEdgeOf(
      both
        ? drawn
        : {
            ...drawn,
            leftBearing: drawn.leftBearing * shrink,
            rightBearing: drawn.rightBearing * shrink,
          },
      valign,
    );
  }
  if (lineHeight !== undefined) frame.lineHeight = lineHeight;
  const bleed = number(values.get('bleed'), 0);
  if (bleed > 0) frame.bleed = Math.min(STYLE_PACK_LIMITS.textBleed, bleed);
  const outline = outlineOf(values.get('outline'));
  if (outline !== null) frame.outline = outline;
  const glow = glowOf(values.get('glow'));
  if (glow !== null) frame.glow = glow;
  // The plate and a gradient colour follow the text as drawn: a text squeezed in width only has
  // narrower lines. Only a text that has either works them out.
  const rawPlate = values.get('plate');
  const hasPlate = rawPlate !== undefined && text !== '';
  if (hasPlate || inherited.gradient !== null) {
    const asDrawn = both ? drawn : { ...drawn, lines: drawn.lines.map((width) => width * shrink) };
    if (hasPlate) {
      const plate = plateOf(rawPlate, asDrawn, align, valign, laid);
      if (plate !== null) frame.plate = plate;
    }
    if (inherited.gradient !== null) {
      frame.gradient = inherited.gradient;
      const box = lineUnion(wrappedLines(asDrawn, align, valign, laid));
      // The gradient follows the glyphs where the cap edge moved them.
      if (box !== null) {
        frame.colourBox = {
          ...box,
          x: box.x + (frame.capEdge?.shiftX ?? 0),
          y: box.y + (frame.capEdge?.shiftY ?? 0),
        };
      }
    }
  }
  if (outlined !== null) {
    const own = { colour: inherited.ownColour, tint: outlined.tint };
    const onChip = values.get('onChip') === true;
    const printed = values.get('shadowIsPrint') === true;
    outlineByTheme(frame, outlined.theme, own, { onChip, printed });
    shadowByTheme(frame, outlined.theme, { kept: isKept(frame, onChip), printed });
  }
  return frame;
}
