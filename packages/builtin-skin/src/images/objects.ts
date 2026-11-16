/**
 * The images drawn at the hit-circle scale: hit circles, slider parts,
 * follow points, combo numbers and judgements.
 */

import { disc, hex, ring, strokes, Surface } from '../raster.ts';
import type { StyleName } from '../styles.ts';
import {
  CAP,
  JUDGEMENT,
  NUMBER_SCALE,
  R,
  WEIGHT,
  WHITE,
  circleBlur,
  radiusBlur,
  type Look,
  type TextPaint,
} from './look.ts';
import { drawText, even, glowReach, square, type AddImage } from './paint.ts';

/**
 * Draws the hit circles, slider parts, follow point and combo numbers.
 * Returns the combo numbers' `[Fonts]` overlap in skin (1x) pixels.
 */
export function drawHitObjects(look: Look, style: StyleName, add: AddImage): number {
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
  // Fully transparent slider end circles: without them the game falls back to
  // drawing `hitcircle` on slider tails and repeats (osu! wiki,
  // "Skinning/osu!"). Blank images are the usual skinning way to hide them,
  // which leaves only the reverse arrow on repeats.
  add('sliderendcircle@2x.png', new Surface(8, 8));
  add('sliderendcircleoverlay@2x.png', new Surface(8, 8));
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
  return Math.round((hitCircleSpare - numberGap) / 2);
}

/** Draws the judgements: 300, 100 and 50 as numbers, a miss as a cross. */
export function drawJudgements(look: Look, add: AddImage): void {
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
  drawSliderMissMarks(add);
}

/** The small cross a missed slider tail, tick, repeat or head leaves, in image pixels. */
const MISS_MARK_REACH = 9;
const MISS_MARK_PEN = 5.8;
/** The red rim of a missed tick's cross, inside the stroke's width on each side of the white core. */
const MISS_MARK_RIM = 1.1;

/**
 * `sliderendmiss` (a missed tail: a plain white cross) and `slidertickmiss` (a missed tick, repeat
 * or head: the same cross with a red rim). Every style shares them: they are small marks, not part
 * of a style's lettering.
 */
function drawSliderMissMarks(add: AddImage): void {
  const rim = hex('#ff7979');
  for (const [name, rimmed] of [
    ['sliderendmiss', false],
    ['slidertickmiss', true],
  ] as const) {
    const s = square(MISS_MARK_REACH + MISS_MARK_PEN / 2 + 2, () => {});
    const h = MISS_MARK_REACH;
    const cross = (width: number) =>
      strokes(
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
        width,
      );
    if (rimmed) s.fill(cross(MISS_MARK_PEN), rim);
    s.fill(cross(rimmed ? MISS_MARK_PEN - 2 * MISS_MARK_RIM : MISS_MARK_PEN), WHITE);
    add(`${name}@2x.png`, s);
  }
}
