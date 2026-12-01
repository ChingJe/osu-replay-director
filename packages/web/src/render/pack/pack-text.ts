/**
 * Measures the text of a style pack with the fonts the page has, and names the CSS families a
 * pack's `font` values stand for: a role of the theme, a shipped font, or one of the pack's own
 * fonts (by the family `PackResources` added it under; one that failed to load falls back to the
 * theme's body font).
 */

import { CanvasTextMetrics, TextStyle, fontStringFromTextStyle } from 'pixi.js';
import type { ComponentTheme, FontRole, TextMeasurer, TextMetrics, TextRun } from '@ord/core';
import { FONT_IDS, FONT_ROLES } from '@ord/core';
import type { FontId } from '@ord/core';
import { HUD_FONT_FAMILY, videoFontFamily } from '../hud/font.ts';
import type { PackResources } from './pack-resources.ts';

/** The CSS font list for the pack's `font` value `font`. */
export function packFontFamily(
  font: string,
  theme: Readonly<ComponentTheme>,
  resources: PackResources,
): string[] {
  if ((FONT_ROLES as readonly string[]).includes(font)) {
    return videoFontFamily(theme.fonts[font as FontRole]);
  }
  if ((FONT_IDS as readonly string[]).includes(font)) return videoFontFamily(font as FontId);
  const own = resources.fonts.get(font);
  return own === undefined
    ? videoFontFamily(theme.fonts.body)
    : [own.family, HUD_FONT_FAMILY, 'sans-serif'];
}

/** How many measured texts are kept before the cache starts over. */
const CACHE_LIMIT = 4000;
/** How many text styles are kept. */
const STYLE_LIMIT = 256;

/** What a font draws of a text's two ends and of a capital letter, without its width and lines. */
type Ink = Pick<TextMetrics, 'capHeight' | 'leftBearing' | 'rightBearing'>;

/**
 * Measures the ink of `text` in `style`: the height of a capital letter (that of an `H`) and the
 * room the first and the last glyph leave between their ink and the text's advance box. Pixi's
 * own measures are the font's ascent and descent, which are of the tallest and the deepest
 * glyphs of any text and say little of where a label's capitals are.
 */
function inkOf(text: string, style: TextStyle, capHeights: Map<string, number>): Ink {
  const context = CanvasTextMetrics._context;
  const font = fontStringFromTextStyle(style);
  context.font = font;
  // Pixi sets the letter spacing for each measure it makes; a glyph alone has none.
  context.letterSpacing = '0px';
  let capHeight = capHeights.get(font);
  if (capHeight === undefined) {
    capHeight = context.measureText('H').actualBoundingBoxAscent ?? 0;
    capHeights.set(font, capHeight);
  }
  const letters = text === '' ? [] : CanvasTextMetrics.graphemeSegmenter(text);
  if (letters.length === 0) return { capHeight, leftBearing: 0, rightBearing: 0 };
  const first = context.measureText(letters[0]!);
  const last = context.measureText(letters[letters.length - 1]!);
  return {
    capHeight,
    leftBearing: -(first.actualBoundingBoxLeft ?? 0),
    rightBearing: last.width - (last.actualBoundingBoxRight ?? last.width),
  };
}

export class PackTextMeasurer implements TextMeasurer {
  readonly #theme: Readonly<ComponentTheme>;
  readonly #resources: PackResources;
  readonly #cache = new Map<string, TextMetrics>();
  readonly #styles = new Map<string, TextStyle>();
  /** The height of a capital letter of each font, by its CSS font string. */
  readonly #capHeights = new Map<string, number>();

  constructor(theme: Readonly<ComponentTheme>, resources: PackResources) {
    this.#theme = theme;
    this.#resources = resources;
  }

  /**
   * The Pixi text style a run is drawn and measured in (without a fill). With a `shadowDistance`
   * the style has a shadow that far away, which is what makes PixiJS count the distance in the
   * width it measures; the shadow's look is the view's to set.
   */
  style(
    run: Pick<TextRun, 'font' | 'size' | 'weight' | 'italic' | 'letterSpacing'> & {
      readonly shadowDistance?: number;
      readonly wrapWidth?: number;
      readonly lineHeight?: number;
    },
  ): TextStyle {
    const distance = run.shadowDistance ?? 0;
    const wrapWidth = run.wrapWidth ?? 0;
    const italic = run.italic === true;
    const lineHeight = run.lineHeight ?? 0;
    const key = `${run.font}|${run.size}|${run.weight}|${italic}|${run.letterSpacing}|${distance}|${wrapWidth}|${lineHeight}`;
    let style = this.#styles.get(key);
    if (style === undefined) {
      style = new TextStyle({
        fontFamily: packFontFamily(run.font, this.#theme, this.#resources),
        fontSize: run.size,
        fontWeight: String(run.weight) as TextStyle['fontWeight'],
        fontStyle: italic ? 'italic' : 'normal',
        letterSpacing: run.letterSpacing,
        // The line height is in sizes of the font; without one the font's own is used.
        ...(lineHeight > 0 ? { lineHeight: lineHeight * run.size } : {}),
        // Lines break at spaces, and inside a word that is longer than the line.
        ...(wrapWidth > 0 ? { wordWrap: true, breakWords: true, wordWrapWidth: wrapWidth } : {}),
        dropShadow:
          distance > 0 ? { color: 0x000000, alpha: 0, blur: 0, distance, angle: 0 } : false,
      });
      // Sizes and spacings may animate: the styles kept are bounded, like the measured texts.
      if (this.#styles.size >= STYLE_LIMIT) this.#styles.clear();
      this.#styles.set(key, style);
    }
    return style;
  }

  measure(run: TextRun): TextMetrics {
    // Tabular digits: every digit is measured as a zero, so a changing number keeps its width.
    // Not in a text that breaks into lines: the lines are drawn from the real text, so they
    // must be broken from it too, or the measured lines would not be the drawn ones.
    const zeroed = run.tabular === true && (run.wrapWidth ?? 0) <= 0;
    const text = zeroed ? run.text.replace(/[0-9]/g, '0') : run.text;
    const key = `${run.font}|${run.size}|${run.weight}|${run.italic === true}|${run.letterSpacing}|${run.shadowDistance}|${run.wrapWidth ?? 0}|${run.lineHeight ?? 0}|${text}`;
    let metrics = this.#cache.get(key);
    if (metrics === undefined) {
      const style = this.style(run);
      const measured = CanvasTextMetrics.measureText(text, style);
      // The lines of a wrapped text are set by the font's box, not by its ink.
      const wraps = (run.wrapWidth ?? 0) > 0;
      const ink = inkOf(wraps ? '' : text, style, this.#capHeights);
      metrics = {
        width: measured.width,
        ascent: measured.fontProperties.ascent,
        descent: measured.fontProperties.descent,
        ...ink,
        lines: measured.lineWidths,
        lineHeight: measured.lineHeight,
      };
      if (this.#cache.size >= CACHE_LIMIT) this.#cache.clear();
      this.#cache.set(key, metrics);
    }
    return metrics;
  }
}
