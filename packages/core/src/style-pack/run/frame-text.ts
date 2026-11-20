/**
 * Resolves a `text` node of a frame: the template's text filled with the values, cut to the
 * limit, measured by the renderer and laid out in the node's alignment (with its wrapped lines,
 * if it wraps).
 */

import { STYLE_PACK_LIMITS } from '../limits.ts';
import type {
  FrameBase,
  FrameNode,
  Mutable,
  TextAlign,
  TextFrame,
  TextVAlign,
} from './frame-types.ts';
import type { CompiledNode, Raw } from './program.ts';
import { colourOf, keyword, numberText, shadowOf } from './raw-values.ts';
import type { EvalScope } from './scope.ts';
import { cutText } from './text-functions.ts';
import type { TextMeasurer, TextRun } from './text-measure.ts';
import { wrappedLines } from './text-lines.ts';
import type { Colour } from './values.ts';

const ALIGNS: readonly string[] = ['left', 'center', 'right'];
const VALIGNS: readonly string[] = ['top', 'middle', 'baseline', 'bottom'];

/** The text properties a node passes to the nodes under it. */
export interface Inherited {
  readonly colour: Colour;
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
  const run: Mutable<TextRun> = {
    text,
    font: inherited.font,
    size: inherited.size,
    weight: inherited.weight,
    letterSpacing: inherited.letterSpacing,
    tabular,
    shadowDistance: shadow === null ? 0 : Math.hypot(shadow.x, shadow.y),
    ...(wrap ? { wrapWidth: Math.max(1, base.width) } : {}),
  };
  if (inherited.italic) run.italic = true;
  const metrics = measurer.measure(run);
  const align = keyword<TextAlign>(values.get('align'), ALIGNS, 'left');
  const valign = keyword<TextVAlign>(values.get('valign'), VALIGNS, 'top');
  const maxWidth = values.get('maxWidth');
  const shrink =
    typeof maxWidth === 'number' && maxWidth > 0 && metrics.width > maxWidth
      ? maxWidth / metrics.width
      : 1;
  const frame: Mutable<TextFrame> = {
    ...base,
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
    lines: wrap ? wrappedLines(metrics, align, valign, base) : [],
    shadow,
    textWidth: metrics.width * shrink,
    ascent: metrics.ascent,
    descent: metrics.descent,
    shrink,
    tint: colourOf(values.get('tint')),
  };
  if (inherited.italic) frame.italic = true;
  return frame;
}
