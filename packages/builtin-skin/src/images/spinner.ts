/** The spinner images (the newer style: glow, bottom, top, middle, middle2) and the RPM box. */

import { textShape } from '../glyphs.ts';
import { arcPoints, disc, ring, roundRect, strokes, Surface } from '../raster.ts';
import type { StyleName } from '../styles.ts';
import { BLACK, CAP, DEG, K, WEIGHT, WHITE, screenBlur, type Look } from './look.ts';
import { drawText, glowReach, ringOf, square, type AddImage } from './paint.ts';

/** Draws every spinner image of a style. */
export function drawSpinner(look: Look, style: StyleName, add: AddImage): void {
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
