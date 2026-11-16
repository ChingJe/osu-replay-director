/**
 * The images drawn at the screen scale for the HUD: the score and combo
 * font, the health bar, the skip button, the break results and the
 * countdown.
 */

import { textShape } from '../glyphs.ts';
import { ring, roundRect, strokes, Surface, union } from '../raster.ts';
import { BLACK, FAIL, PASS, WEIGHT, CAP, type Look, type TextPaint } from './look.ts';
import { drawText, glowReach, ringOf, square, type AddImage } from './paint.ts';

/**
 * Draws the score and combo font and the small `scoreentry` digits. Returns its `[Fonts]` overlap in skin
 * (1x) pixels.
 */
export function drawScoreFont(look: Look, add: AddImage): number {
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

  // The small digits of the key overlay's counts and the leaderboard's entries.
  const entryCap = 28;
  for (let d = 0; d < 10; d++) {
    add(
      `scoreentry-${d}@2x.png`,
      drawText(String(d), entryCap, scorePaint, { gap: 0.14 * entryCap, digitCell: 0.6 }).surface,
    );
  }
  return Math.round((scoreSpare - scoreGap) / 2);
}

/** Draws the health bar, skip button, break results and countdown. */
export function drawHud(look: Look, add: AddImage): void {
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
