/**
 * A stand-in for the canvas text measuring Pixi does (`CanvasTextMetrics`), for tests that run
 * without a browser: every character is half its font size wide, the ascent four fifths of it.
 * Rough, but the same every time, so that layouts made from measured text can be checked.
 */

/** The font size in a CSS font shorthand (`600 32px "Saira Semi Condensed"`), pixels. */
function fontSize(font: string): number {
  const match = /(\d+(?:\.\d+)?)px/.exec(font);
  return match ? Number(match[1]) : 10;
}

class MeasuringContext {
  font = '10px sans-serif';
  letterSpacing = '0px';

  measureText(text: string) {
    const size = fontSize(this.font);
    const width = [...text].length * size * 0.5;
    return {
      width,
      actualBoundingBoxAscent: size * 0.8,
      actualBoundingBoxDescent: size * 0.2,
      // Ink that fills the advance box exactly: no side bearings.
      actualBoundingBoxLeft: 0,
      actualBoundingBoxRight: width,
    };
  }
}

/** Makes Pixi measure text with {@link MeasuringContext} (as an `OffscreenCanvas`). */
export function fakeTextMeasuring(): void {
  const context = new MeasuringContext();
  (globalThis as { OffscreenCanvas?: unknown }).OffscreenCanvas = class {
    getContext() {
      return context;
    }
  };
  // Pixi checks the prototype for letter spacing support.
  (globalThis as { CanvasRenderingContext2D?: unknown }).CanvasRenderingContext2D ??=
    MeasuringContext;
}
