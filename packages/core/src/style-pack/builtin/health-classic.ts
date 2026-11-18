import type { StylePackManifest } from '../types.ts';

/** The engine's health as a rounded bar in the theme's accent, over a faint track. */
export const HEALTH_CLASSIC: StylePackManifest = {
  format: 'osu-replay-director/style',
  formatVersion: 1,
  id: 'builtin:health.classic',
  type: 'health',
  name: 'Classic',
  version: '1.0.0',
  author: 'osu-replay-director',
  license: 'MIT',
  description: 'A rounded bar in the accent colour that shrinks with the health.',
  box: { width: 460, height: 14, resize: 'scale' },
  place: { x: 24, y: 24 },
  root: [
    {
      type: 'rect',
      id: 'track',
      // Nothing shows until the play's values are known (the length of the play is one of them),
      // as with the application's other information widgets.
      visible: 'progress.total != null',
      width: 'box.width',
      height: 'box.height',
      radius: 'box.height / 2',
      fill: 'alpha(#ffffff, 0.14)',
    },
    {
      // The fill moves by the half pixel, as the bar always has.
      type: 'rect',
      id: 'fill',
      visible: 'progress.total != null',
      width: 'round(clamp(hp, 0, 1) * box.width * 2) / 2',
      height: 'box.height',
      radius: 'box.height / 2',
      fill: 'theme.accent',
    },
  ],
};
