/**
 * The look of each built-in skin style: the scales every image is drawn
 * at, the shared colours and font weights, and everything that differs
 * between the styles.
 */

import {
  disc,
  hex,
  ring,
  fadeColour,
  type Colour,
  type PaintOptions,
  type Surface,
} from '../raster.ts';
import { PALETTES, STYLES, type StyleName } from '../styles.ts';

/** Hit-circle radius in image pixels (64 skin pixels at @2x). */
export const R = 128;
/** Image pixels per osu! pixel for screen-scaled elements (1.6 skin pixels at @2x). */
export const K = 3.2;
/** The game draws combo numbers at this fraction of the circle scale. */
export const NUMBER_SCALE = 0.8;

export const DEG = Math.PI / 180;
export const WHITE = hex('#ffffff');
export const BLACK = hex('#000000');

/** Judgement colours. */
export const JUDGEMENT = {
  300: hex('#7cc4ff'),
  100: hex('#7ef08a'),
  50: hex('#ffd27c'),
  0: hex('#ff5a6a'),
} as const;
export const PASS = hex('#7ef08a');
export const FAIL = hex('#ff5a6a');

/** Pen width of a font weight, as a fraction of the em size. */
export const WEIGHT = { 300: 0.055, 400: 0.075, 500: 0.095, 800: 0.15 } as const;
export type Weight = keyof typeof WEIGHT;
/** Cap height of digits, as a fraction of the em size. */
export const CAP = 0.7;

/** How text of a style is painted. */
export interface TextPaint {
  colour: Colour;
  weight: Weight;
  /** A canvas-style glow under the text; blur in image pixels at 128-pixel cap height. */
  glow?: { colour: Colour; blur: number };
}

/** Everything that differs between the styles. */
export interface Look {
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

/**
 * The blurs below were tuned on a canvas drawn at 1.5 canvas pixels per osu! pixel, with circles
 * of CS 4. Converts such a canvas blur to the screen.
 */
export const screenBlur = (canvasBlur: number): number => (canvasBlur / 1.5) * K;
/** The circle radius the blurs were tuned at (CS 4), for converting them to circle images. */
const TUNED_RADIUS = 54.4 - 4.48 * 4;
export const circleBlur = (canvasBlur: number): number => (canvasBlur / 1.5) * (R / TUNED_RADIUS);
/** A blur given as a multiple of the circle radius on that canvas. */
export const radiusBlur = (k: number): number => (k * R) / 1.5;

export function looks(style: StyleName): Look {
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
        numberGlow: fadeColour(WHITE, 0.7),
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
