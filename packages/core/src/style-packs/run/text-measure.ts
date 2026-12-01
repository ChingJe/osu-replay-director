/** What the renderer measures of a text, so that a frame can lay it out. */

/** What the renderer measures: a run of text in a font, in pixels. */
export interface TextRun {
  readonly text: string;
  /** A role of the theme, a shipped font or a font of the pack, by id. */
  readonly font: string;
  readonly size: number;
  readonly weight: number;
  /** Drawn in italic (a face without an italic is slanted, as CSS does); absent: upright. */
  readonly italic?: boolean;
  readonly letterSpacing: number;
  readonly tabular: boolean;
  /**
   * How far the text's shadow is from it (0: no shadow). PixiJS counts that distance in the width
   * of a text it draws with a shadow, so the width measured is the one drawn.
   */
  readonly shadowDistance: number;
  /**
   * The width to break the text at, if it wraps: at spaces, and inside a word that is longer
   * than the width, between characters.
   */
  readonly wrapWidth?: number;
  /**
   * The distance from one line to the next, in sizes of the font (1.25: a quarter of the size
   * more than the size); absent: the font's own line height.
   */
  readonly lineHeight?: number;
}

export interface TextMetrics {
  /** The width the text is drawn with: its glyphs, and the distance of its shadow. */
  readonly width: number;
  readonly ascent: number;
  readonly descent: number;
  /** How high a capital letter stands above the baseline in the font. */
  readonly capHeight: number;
  /**
   * The room between the text's advance box and its ink at the left (the first glyph's side
   * bearing) and at the right (the last glyph's), negative where the ink reaches out of the box.
   */
  readonly leftBearing: number;
  readonly rightBearing: number;
  /** The width of each line of the text as drawn (one for a text that does not wrap). */
  readonly lines: readonly number[];
  /** The distance from one line to the next. */
  readonly lineHeight: number;
}

export interface TextMeasurer {
  measure(run: TextRun): TextMetrics;
}
