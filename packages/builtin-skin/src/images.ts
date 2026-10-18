/**
 * Draws every image of a built-in skin style.
 *
 * Sizes follow the osu! skinning conventions. All images are `@2x`:
 *
 * - Elements drawn at the hit-circle scale (circles, approach circle, slider
 *   ball, follow circle, judgements, follow points, combo numbers) use a
 *   circle radius of 64 skin pixels, i.e. {@link R} = 128 image pixels.
 * - Elements drawn at the screen scale (cursor, spinner, HUD) use skin pixels
 *   of a 768-pixel-high screen, where one osu! pixel is 1.6 skin pixels, i.e.
 *   {@link K} = 3.2 image pixels.
 *
 * Elements the game tints with the combo colour (hit circle, approach circle,
 * lighting, and the slider ball when `AllowSliderBallTint` is on) are drawn
 * in white so that the tint gives the combo colour.
 */

import { textShape, textWidth } from './glyphs.ts';
import {
  arcPoints,
  disc,
  hex,
  ring,
  roundRect,
  strokes,
  Surface,
  union,
  withAlpha,
  type Colour,
  type PaintOptions,
  type Sdf,
} from './raster.ts';
import { PALETTES, STYLES, type StyleName } from './styles.ts';

/** Hit-circle radius in image pixels (64 skin pixels at @2x). */
export const R = 128;
/** Image pixels per osu! pixel for screen-scaled elements (1.6 skin pixels at @2x). */
export const K = 3.2;
/** The game draws combo numbers at this fraction of the circle scale. */
const NUMBER_SCALE = 0.8;

const DEG = Math.PI / 180;
const WHITE = hex('#ffffff');
const BLACK = hex('#000000');

/** Judgement colours. */
const JUDGEMENT = {
  300: hex('#7cc4ff'),
  100: hex('#7ef08a'),
  50: hex('#ffd27c'),
  0: hex('#ff5a6a'),
} as const;
const PASS = hex('#7ef08a');
const FAIL = hex('#ff5a6a');

/** Pen width of a font weight, as a fraction of the em size. */
const WEIGHT = { 300: 0.055, 400: 0.075, 500: 0.095, 800: 0.15 } as const;
type Weight = keyof typeof WEIGHT;
/** Cap height of digits, as a fraction of the em size. */
const CAP = 0.7;

/** How text of a style is painted. */
interface TextPaint {
  colour: Colour;
  weight: Weight;
  /** A canvas-style glow under the text; blur in image pixels at 128-pixel cap height. */
  glow?: { colour: Colour; blur: number };
}

/** Everything that differs between the styles. */
interface Look {
  /** Main foreground colour. */
  ink: Colour;
  /** Accent colour for glows (Neon) or the cursor. */
  accent: Colour;
  hitCircle(s: Surface): void;
  overlay(s: Surface): void;
  approach(s: Surface): void;
  sliderBall(s: Surface): void;
  followCircle(s: Surface): void;
  /** Pen width of reverse arrows and ticks, in image pixels. */
  pen: number;
  /** Glow for small decorations, or none. */
  glow?: (blur: number) => PaintOptions['glow'];
  numberWeight: Weight;
  /** Combo number size relative to the circle radius. */
  numberSize: number;
  /** Colour and glow of combo numbers. */
  numberGlow?: Colour;
  judgementWeight: Weight;
  /** Judgement em size relative to the circle radius: digits, and the miss cross. */
  judgementSize: number;
  missSize: number;
  judgementGlow: boolean;
  cursor(s: Surface): void;
  trail: Colour;
  text: TextPaint;
  spinner: SpinnerLook;
}

interface SpinnerLook {
  /** Line width of the main ring, in osu! pixels. */
  width: number;
  bottomAlpha: number;
  /** Fill of the disc inside the ring (Flat). */
  discAlpha?: number;
  approachWidth: number;
  approachAlpha: number;
}

/** Converts a canvas blur measured at the demo's 1.5 canvas pixels per osu! pixel. */
const screenBlur = (canvasBlur: number): number => (canvasBlur / 1.5) * K;
/** The demo's circle radius (CS 4), for converting fixed canvas blurs to circle images. */
const DEMO_RADIUS = 54.4 - 4.48 * 4;
const circleBlur = (canvasBlur: number): number => (canvasBlur / 1.5) * (R / DEMO_RADIUS);
/** A blur given as a multiple of the circle radius in the demo. */
const radiusBlur = (k: number): number => (k * R) / 1.5;

function looks(style: StyleName): Look {
  const palette = PALETTES[STYLES[style].palette].colours;
  switch (style) {
    case 'clean': {
      const ink = hex('#f2f4f8');
      return {
        ink,
        accent: hex('#d4f04a'),
        hitCircle(s) {
          s.fill(disc(s.cx, s.cy, R), hex('#16181d'));
          s.fill(ring(s.cx, s.cy, R * 0.78, R * 0.05), WHITE, { alpha: 0.9 });
        },
        overlay(s) {
          s.fill(ring(s.cx, s.cy, R * 0.93, R * 0.14), ink);
        },
        approach(s) {
          s.fill(ring(s.cx, s.cy, R, R * 0.07), WHITE);
        },
        sliderBall(s) {
          s.fill(disc(s.cx, s.cy, R * 0.8), ink);
          s.fill(disc(s.cx, s.cy, R * 0.55), hex('#16181d'));
        },
        followCircle(s) {
          s.fill(ring(s.cx, s.cy, R * 2.1, R * 0.08), hex('#f2f4f8aa'));
        },
        pen: R * 0.1,
        numberWeight: 500,
        numberSize: 1,
        judgementWeight: 800,
        judgementSize: 0.75,
        missSize: 1.1,
        judgementGlow: false,
        cursor(s) {
          s.fill(disc(s.cx, s.cy, 11 * K), hex('#d4f04a'));
          s.fill(disc(s.cx, s.cy, 3.5 * K), WHITE);
        },
        trail: hex('#d4f04a'),
        text: { colour: ink, weight: 500 },
        spinner: { width: 6, bottomAlpha: 0x55 / 255, approachWidth: 3, approachAlpha: 1 },
      };
    }
    case 'flat':
      return {
        ink: WHITE,
        accent: hex('#ff4f9a'),
        hitCircle(s) {
          s.fill(disc(s.cx, s.cy, R), WHITE);
          s.fill(disc(s.cx, s.cy + R * 0.08, R * 0.8), BLACK, { alpha: 0.18 });
        },
        overlay(s) {
          s.fill(ring(s.cx, s.cy, R * 0.95, R * 0.1), WHITE);
        },
        approach(s) {
          s.fill(ring(s.cx, s.cy, R, R * 0.12), WHITE);
        },
        sliderBall(s) {
          s.fill(disc(s.cx, s.cy, R * 0.7), WHITE, { alpha: 0.3 });
          s.fill(ring(s.cx, s.cy, R * 0.8, R * 0.2), WHITE);
        },
        followCircle(s) {
          s.fill(ring(s.cx, s.cy, R * 2, R * 0.12), hex('#ffffffaa'));
        },
        pen: R * 0.13,
        numberWeight: 800,
        numberSize: 1,
        judgementWeight: 800,
        judgementSize: 0.75,
        missSize: 1.1,
        judgementGlow: false,
        cursor(s) {
          s.fill(disc(s.cx, s.cy, 12 * K), WHITE);
          s.fill(disc(s.cx, s.cy, 8 * K), hex('#ff4f9a'));
        },
        trail: hex('#ff4f9a'),
        text: { colour: WHITE, weight: 800 },
        spinner: {
          width: 10,
          bottomAlpha: 0.35,
          discAlpha: 0.12,
          approachWidth: 5,
          approachAlpha: 0.8,
        },
      };
    case 'neon': {
      const accent = hex(palette[0]!);
      const glow = (blur: number): PaintOptions['glow'] => ({ colour: accent, blur });
      return {
        ink: WHITE,
        accent,
        hitCircle(s) {
          s.fill(disc(s.cx, s.cy, R), WHITE, { alpha: 0.08 });
          s.fill(ring(s.cx, s.cy, R * 0.9, R * 0.1), WHITE, {
            glow: { colour: WHITE, blur: radiusBlur(0.5) },
          });
        },
        overlay() {
          // Nothing: the whole circle is tinted.
        },
        approach(s) {
          s.fill(ring(s.cx, s.cy, R, R * 0.05), WHITE, {
            glow: { colour: WHITE, blur: radiusBlur(0.4) },
          });
        },
        sliderBall(s) {
          s.fill(disc(s.cx, s.cy, R * 0.6), WHITE, {
            glow: { colour: WHITE, blur: radiusBlur(1) },
          });
        },
        followCircle(s) {
          s.fill(ring(s.cx, s.cy, R * 2, R * 0.05), accent, { alpha: 0.7 });
        },
        pen: R * 0.07,
        glow: (blur) => glow(blur),
        numberWeight: 300,
        numberSize: 1,
        numberGlow: withAlpha(WHITE, 0.7),
        judgementWeight: 800,
        judgementSize: 0.75,
        missSize: 1.1,
        judgementGlow: true,
        cursor(s) {
          s.fill(disc(s.cx, s.cy, 7 * K), hex('#c8f3ff'), {
            glow: { colour: accent, blur: screenBlur(18) },
          });
        },
        trail: accent,
        text: { colour: WHITE, weight: 300, glow: { colour: accent, blur: 40 } },
        spinner: { width: 4, bottomAlpha: 0.4, approachWidth: 2, approachAlpha: 0.9 },
      };
    }
    case 'line': {
      const ink = hex('#e9ecf2');
      return {
        ink,
        accent: WHITE,
        hitCircle(s) {
          s.fill(ring(s.cx, s.cy, R * 0.8, R * 0.04), WHITE, { alpha: 0.9 });
        },
        overlay(s) {
          s.fill(ring(s.cx, s.cy, R * 0.96, R * 0.06), ink);
        },
        approach(s) {
          s.fill(ring(s.cx, s.cy, R, R * 0.03), WHITE, { alpha: 0.8 });
        },
        sliderBall(s) {
          s.fill(ring(s.cx, s.cy, R * 0.7, R * 0.06), ink);
        },
        followCircle(s) {
          s.fill(ring(s.cx, s.cy, R * 2, R * 0.06), hex('#e9ecf266'));
        },
        pen: R * 0.05,
        numberWeight: 400,
        numberSize: 0.8,
        judgementWeight: 300,
        judgementSize: 0.6,
        missSize: 1,
        judgementGlow: false,
        cursor(s) {
          s.fill(ring(s.cx, s.cy, 8 * K, 2 * K), WHITE);
          s.fill(disc(s.cx, s.cy, 2 * K), WHITE);
        },
        trail: WHITE,
        text: { colour: ink, weight: 300 },
        spinner: { width: 1.5, bottomAlpha: 0.4, approachWidth: 1.5, approachAlpha: 0.6 },
      };
    }
  }
}

// ---------------------------------------------------------------- helpers

/** Rounds up to an even number so that the centre falls on a pixel corner. */
const even = (n: number): number => 2 * Math.ceil(n / 2);

/** How far a glow reaches beyond its shape. */
const glowReach = (blur: number): number => Math.ceil(blur * 1.5);

function square(radius: number, draw: (s: Surface) => void): Surface {
  const s = new Surface(even(radius * 2 + 4), even(radius * 2 + 4));
  draw(s);
  return s;
}

interface GlyphImage {
  surface: Surface;
  /** Image width minus the ink advance a glyph should take, for `skin.ini` overlaps. */
  spare: number;
}

/**
 * Draws one line of text centred in its own image.
 *
 * @param capHeight Cap height in image pixels.
 * @param gap Ink gap between glyphs in image pixels.
 */
function drawText(
  text: string,
  capHeight: number,
  paint: TextPaint,
  options: { gap?: number; digitCell?: number; padding?: number; shadow?: boolean } = {},
): GlyphImage {
  const em = capHeight / CAP;
  const pen = WEIGHT[paint.weight] * em;
  const gap = options.gap ?? 0.12 * capHeight;
  const layout = {
    height: capHeight,
    pen,
    gap,
    ...(options.digitCell !== undefined ? { digitCell: options.digitCell } : {}),
  };
  const inkWidth = textWidth(text, layout) + pen;
  const glowBlur = paint.glow ? (paint.glow.blur * capHeight) / 128 : 0;
  const shadowBlur = options.shadow ? capHeight * 0.12 : 0;
  const pad = Math.max(2, glowReach(glowBlur), glowReach(shadowBlur)) + (options.padding ?? 0);
  // Commas hang below the baseline.
  const descent = text.includes(',') ? 0.2 * capHeight : 0;
  const width = even(inkWidth + pad * 2);
  const height = even(capHeight + pen + descent * 2 + pad * 2);
  const s = new Surface(width, height);
  const { shape } = textShape(text, {
    ...layout,
    x: (width - inkWidth) / 2 + pen / 2,
    y: (height - capHeight) / 2,
  });
  if (shadowBlur > 0)
    s.fill(shape, BLACK, { alpha: 0.5, glow: { colour: BLACK, blur: shadowBlur } });
  s.fill(
    shape,
    paint.colour,
    paint.glow ? { glow: { colour: paint.glow.colour, blur: glowBlur } } : {},
  );
  return { surface: s, spare: width - inkWidth };
}

// ---------------------------------------------------------------- elements

export interface SkinImages {
  /** Image files by file name. */
  images: Map<string, Surface>;
  /** `[Fonts]` overlaps in skin (1x) pixels. */
  hitCircleOverlap: number;
  scoreOverlap: number;
}

/** Draws every image of one style. */
export function drawStyle(style: StyleName): SkinImages {
  const look = looks(style);
  const images = new Map<string, Surface>();
  const add = (name: string, surface: Surface): void => {
    if (images.has(name)) throw new Error(`Duplicate image ${name}`);
    images.set(name, surface);
  };

  // Hit circles. The neon glow reaches past the circle.
  const circleRadius = R + (style === 'neon' ? glowReach(radiusBlur(0.5)) : 2);
  add(
    'hitcircle@2x.png',
    square(circleRadius, (s) => look.hitCircle(s)),
  );
  add(
    'hitcircleoverlay@2x.png',
    square(circleRadius, (s) => look.overlay(s)),
  );
  add(
    'approachcircle@2x.png',
    square(R + (style === 'neon' ? glowReach(radiusBlur(0.4)) : 10), (s) => look.approach(s)),
  );
  add(
    'lighting@2x.png',
    square(R * 1.6, (s) =>
      s.fill(disc(s.cx, s.cy, R * 0.45), WHITE, {
        alpha: 0.6,
        glow: { colour: WHITE, blur: R * 0.6 },
      }),
    ),
  );

  // Sliders.
  add(
    'sliderb0@2x.png',
    square(style === 'neon' ? R * 0.6 + glowReach(radiusBlur(1)) : R * 0.92, (s) =>
      look.sliderBall(s),
    ),
  );
  add(
    'sliderfollowcircle@2x.png',
    square(R * 2.2, (s) => look.followCircle(s)),
  );
  const decoGlow = look.glow?.(circleBlur(10));
  const decoReach = decoGlow ? glowReach(decoGlow.blur) : 2;
  add(
    'reversearrow@2x.png',
    square(R * 0.45 + decoReach, (s) => {
      const arrow = strokes(
        [
          [
            [s.cx - R * 0.17, s.cy - R * 0.3],
            [s.cx + R * 0.15, s.cy],
            [s.cx - R * 0.17, s.cy + R * 0.3],
          ],
        ],
        look.pen,
      );
      s.fill(arrow, look.ink, decoGlow ? { glow: decoGlow } : {});
    }),
  );
  add(
    'sliderscorepoint@2x.png',
    square(R * 0.12 + decoReach, (s) => {
      if (style === 'line') s.fill(ring(s.cx, s.cy, R * 0.09, R * 0.025), look.ink);
      else
        s.fill(
          disc(s.cx, s.cy, R * (style === 'flat' ? 0.12 : style === 'neon' ? 0.08 : 0.1)),
          look.ink,
          decoGlow ? { glow: decoGlow } : {},
        );
    }),
  );
  {
    // Follow point: a short dash pointing along +x.
    const length = R * 0.3;
    const width = style === 'flat' ? R * 0.1 : style === 'line' ? R * 0.025 : R * 0.055;
    const reach = decoReach;
    const s = new Surface(even(length + width + reach * 2 + 4), even(width + reach * 2 + 4));
    const dash =
      style === 'flat'
        ? disc(s.cx, s.cy, width / 2)
        : strokes(
            [
              [
                [s.cx - length / 2, s.cy],
                [s.cx + length / 2, s.cy],
              ],
            ],
            width,
          );
    s.fill(dash, look.ink, {
      alpha: style === 'line' ? 0.6 : 0.8,
      ...(decoGlow ? { glow: decoGlow } : {}),
    });
    add('followpoint@2x.png', s);
  }

  // Combo numbers.
  const numberEm = (R * look.numberSize) / NUMBER_SCALE;
  const numberGap = 0.04 * numberEm;
  const numberPaint: TextPaint = {
    colour: look.ink,
    weight: look.numberWeight,
    ...(look.numberGlow
      ? {
          glow: {
            colour: look.numberGlow,
            blur: (radiusBlur(0.4) / NUMBER_SCALE) * (128 / (numberEm * CAP)),
          },
        }
      : {}),
  };
  let hitCircleSpare = 0;
  for (let d = 0; d <= 9; d++) {
    const glyph = drawText(String(d), numberEm * CAP, numberPaint, {
      gap: numberGap,
      digitCell: 0.6,
    });
    hitCircleSpare = Math.max(hitCircleSpare, glyph.spare);
    add(`default-${d}@2x.png`, glyph.surface);
  }

  // Score and combo font (the HUD).
  const scoreCap = 76;
  const scorePaint: TextPaint = { ...look.text };
  const scoreGap = 0.14 * scoreCap;
  let scoreSpare = 0;
  const scoreGlyphs: [string, string][] = [
    ...Array.from({ length: 10 }, (_, d): [string, string] => [String(d), String(d)]),
    [',', 'comma'],
    ['.', 'dot'],
    ['%', 'percent'],
    ['x', 'x'],
  ];
  // Every score glyph gets the same spare width so that one overlap fits all.
  const scoreImages = scoreGlyphs.map(([char, suffix]) => {
    const glyph = drawText(char, scoreCap, scorePaint, {
      gap: scoreGap,
      digitCell: 0.6,
      shadow: !look.text.glow,
    });
    scoreSpare = Math.max(scoreSpare, glyph.spare);
    return [suffix, glyph.surface] as const;
  });
  for (const [suffix, surface] of scoreImages) add(`score-${suffix}@2x.png`, surface);

  // Judgements. Whether 300s are shown is a player setting, so they are drawn here.
  for (const value of [300, 100, 50] as const) {
    const em = R * look.judgementSize;
    const paint: TextPaint = {
      colour: JUDGEMENT[value],
      weight: look.judgementWeight,
      ...(look.judgementGlow
        ? { glow: { colour: JUDGEMENT[value], blur: circleBlur(14) * (128 / (em * CAP)) } }
        : {}),
    };
    const image = drawText(String(value), em * CAP, paint, { gap: 0.05 * em, padding: 4 }).surface;
    add(`hit${value}@2x.png`, image);
    if (value === 300) {
      add('hit300g@2x.png', image);
      add('hit300k@2x.png', image);
    }
    if (value === 100) add('hit100k@2x.png', image);
  }
  {
    const em = R * look.missSize;
    const size = em * 0.5;
    const pen = WEIGHT[look.judgementWeight] * em * 0.85;
    const blur = look.judgementGlow ? circleBlur(14) : 0;
    const s = square(size / 2 + pen + glowReach(blur) + 4, () => {});
    const h = size / 2;
    const cross = strokes(
      [
        [
          [s.cx - h, s.cy - h],
          [s.cx + h, s.cy + h],
        ],
        [
          [s.cx + h, s.cy - h],
          [s.cx - h, s.cy + h],
        ],
      ],
      pen,
    );
    s.fill(cross, JUDGEMENT[0], blur > 0 ? { glow: { colour: JUDGEMENT[0], blur } } : {});
    add('hit0@2x.png', s);
  }

  // Cursor.
  const cursorReach = style === 'neon' ? 7 * K + glowReach(screenBlur(18)) : 13 * K;
  add(
    'cursor@2x.png',
    square(cursorReach, (s) => look.cursor(s)),
  );
  add(
    'cursortrail@2x.png',
    square(6 * K + 2, (s) => s.fill(disc(s.cx, s.cy, 6 * K), look.trail, { alpha: 0.6 })),
  );

  // Spinner (the newer style: glow, bottom, top, middle, middle2).
  drawSpinner(look, style, add);

  // HUD.
  drawHud(look, add);

  return {
    images,
    hitCircleOverlap: Math.round((hitCircleSpare - numberGap) / 2),
    scoreOverlap: Math.round((scoreSpare - scoreGap) / 2),
  };
}

function drawSpinner(look: Look, style: StyleName, add: (name: string, s: Surface) => void): void {
  const sp = look.spinner;
  const radius = 150 * K;
  const width = sp.width * K;
  const glowBlur = screenBlur(20);
  const extent = radius + width + glowReach(glowBlur) + 4;
  const glow = look.glow?.(glowBlur);

  add(
    'spinner-bottom@2x.png',
    square(extent, (s) => {
      if (sp.discAlpha !== undefined)
        s.fill(disc(s.cx, s.cy, radius), look.ink, { alpha: sp.discAlpha });
      s.fill(ring(s.cx, s.cy, radius, width), style === 'neon' ? look.accent : look.ink, {
        alpha: sp.bottomAlpha,
      });
    }),
  );
  add(
    'spinner-top@2x.png',
    square(extent, (s) => {
      // A 60-degree arc that turns with the spinner.
      const arc = strokes([arcPoints(s.cx, s.cy, radius, -120 * DEG, -60 * DEG)], width);
      s.fill(arc, style === 'neon' ? look.accent : look.ink, glow ? { glow } : {});
    }),
  );
  add(
    'spinner-glow@2x.png',
    square(extent, (s) => {
      s.fill(ring(s.cx, s.cy, radius, width), WHITE, { glow: { colour: WHITE, blur: glowBlur } });
    }),
  );
  add(
    'spinner-middle@2x.png',
    square(14 * K + (glow ? glowReach(glow.blur) : 0), (s) => {
      const r = (style === 'flat' ? 10 : style === 'line' ? 2.5 : 4.5) * K;
      s.fill(disc(s.cx, s.cy, r), WHITE, glow ? { glow } : {});
    }),
  );
  add(
    'spinner-middle2@2x.png',
    square(16 * K, (s) => {
      s.fill(ring(s.cx, s.cy, 12 * K, Math.max(1, sp.width / 3) * K), look.ink, { alpha: 0.5 });
    }),
  );
  const approachRadius = 158 * K;
  add(
    'spinner-approachcircle@2x.png',
    square(approachRadius + sp.approachWidth * K + (glow ? glowReach(glow.blur) : 4), (s) => {
      s.fill(
        ring(s.cx, s.cy, approachRadius, sp.approachWidth * K),
        style === 'neon' ? look.accent : look.ink,
        {
          alpha: sp.approachAlpha,
          ...(glow ? { glow } : {}),
        },
      );
    }),
  );

  add('spinner-spin@2x.png', drawText('SPIN', 56, look.text, { gap: 0.3 * 56 }).surface);
  add('spinner-clear@2x.png', drawText('CLEAR', 96, look.text, { gap: 0.25 * 96 }).surface);

  // RPM box: 280x50 skin pixels; the game writes the number at its right end.
  const s = new Surface(560, 100);
  const box = roundRect(4, 4, 552, 92, 46);
  s.fill(box, BLACK, { alpha: 0.5 });
  s.fill(ringOf(box, 3), look.ink, { alpha: 0.35 });
  const label = textShape('RPM', {
    height: 36,
    pen: WEIGHT[look.text.weight === 800 ? 800 : 500] * (36 / CAP),
    gap: 8,
    x: 40,
    y: 32,
  });
  s.fill(label.shape, look.ink, { alpha: 0.8 });
  add('spinner-rpm@2x.png', s);
}

/** The outline of a shape, `width` pixels wide, centred on its edge. */
function ringOf(shape: Sdf, width: number): Sdf {
  return (x, y) => Math.abs(shape(x, y)) - width / 2;
}

function drawHud(look: Look, add: (name: string, s: Surface) => void): void {
  // Health bar. The fill is placed at (4.8, 16) skin pixels inside the background.
  {
    const s = new Surface(1040, 72);
    const track = roundRect(2, 24, 1036, 32, 16);
    s.fill(track, BLACK, { alpha: 0.45 });
    s.fill(ringOf(track, 2), look.ink, { alpha: 0.25 });
    add('scorebar-bg@2x.png', s);
  }
  {
    const s = new Surface(1016, 16);
    s.fill(roundRect(0, 0, 1016, 16, 8), look.glow ? look.accent : look.ink);
    add('scorebar-colour@2x.png', s);
  }

  // Skip button, anchored at the bottom right of the screen.
  {
    const s = new Surface(400, 160);
    const pill = roundRect(16, 16, 352, 112, 56);
    s.fill(pill, BLACK, { alpha: 0.55 });
    s.fill(ringOf(pill, 4), look.ink, { alpha: 0.85 });
    const pen = WEIGHT[look.text.weight] * (44 / CAP);
    const label = textShape('SKIP', { height: 44, pen: Math.max(pen, 5), gap: 14, x: 64, y: 50 });
    s.fill(label.shape, look.ink);
    const chevrons = strokes(
      [
        [
          [262, 52],
          [282, 72],
          [262, 92],
        ],
        [
          [290, 52],
          [310, 72],
          [290, 92],
        ],
      ],
      Math.max(pen, 5),
    );
    s.fill(chevrons, look.ink, { alpha: 0.85 });
    add('play-skip@2x.png', s);
  }

  // Break results.
  for (const [name, colour, pass] of [
    ['section-pass', PASS, true],
    ['section-fail', FAIL, false],
  ] as const) {
    const blur = look.glow ? 40 : 0;
    const s = square(140 + glowReach(blur) + 8, () => {});
    const pen = Math.max(5, look.pen * 1.1);
    const mark = pass
      ? strokes(
          [
            [
              [s.cx - 60, s.cy + 4],
              [s.cx - 18, s.cy + 46],
              [s.cx + 62, s.cy - 44],
            ],
          ],
          pen * 1.3,
        )
      : strokes(
          [
            [
              [s.cx - 48, s.cy - 48],
              [s.cx + 48, s.cy + 48],
            ],
            [
              [s.cx + 48, s.cy - 48],
              [s.cx - 48, s.cy + 48],
            ],
          ],
          pen * 1.3,
        );
    const shape = union(ring(s.cx, s.cy, 132, pen), mark);
    s.fill(shape, colour, blur > 0 ? { glow: { colour, blur } } : {});
    add(`${name}@2x.png`, s);
  }

  // Countdown.
  add(
    'ready@2x.png',
    drawText('READY', 128, look.text, { gap: 0.22 * 128, shadow: !look.text.glow }).surface,
  );
  for (const n of [3, 2, 1])
    add(
      `count${n}@2x.png`,
      drawText(String(n), 280, look.text, { shadow: !look.text.glow }).surface,
    );
  add(
    'go@2x.png',
    drawText('GO', 280, look.text, { gap: 0.2 * 280, shadow: !look.text.glow }).surface,
  );
}
