import { builtinManifest, widgetText } from './shared.ts';

/** The score: a small `SCORE` label in the accent over eight digits, right-aligned. */
export const SCORE_CLASSIC = builtinManifest({
  styleId: 'score.classic',
  type: 'score',
  name: 'Classic',
  description: 'The score as eight digits under a small label.',
  box: { width: 340, height: 70 },
  place: { x: 1560, y: 14 },
  root: [
    widgetText({
      id: 'label',
      text: 'SCORE',
      x: 340,
      y: 9,
      align: 'right',
      size: 13,
      weight: 700,
      letterSpacing: '0.14em',
      colour: 'theme.accent',
    }),
    widgetText({
      id: 'value',
      text: '{pad(max(0, score), 8)}',
      x: 340,
      y: 43,
      align: 'right',
      size: 48,
      weight: 600,
      letterSpacing: '0.04em',
    }),
  ],
});
