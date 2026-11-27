import { READY, builtinManifest } from './shared.ts';

/** The engine's health as a rounded bar in the theme's accent, over a faint track. */
export const HEALTH_CLASSIC = builtinManifest({
  styleId: 'health.classic',
  type: 'health',
  name: 'Classic',
  description: 'A rounded bar in the accent colour that shrinks with the health.',
  box: { width: 460, height: 14 },
  place: { x: 24, y: 24 },
  root: [
    {
      type: 'rect',
      id: 'track',
      visible: READY,
      width: 'box.width',
      height: 'box.height',
      radius: 'box.height / 2',
      fill: 'alpha(#ffffff, 0.14)',
    },
    {
      // The fill moves by the half pixel, as the bar always has.
      type: 'rect',
      id: 'fill',
      visible: READY,
      width: 'round(clamp(hp, 0, 1) * box.width * 2) / 2',
      height: 'box.height',
      radius: 'box.height / 2',
      fill: 'theme.accent',
    },
  ],
});
