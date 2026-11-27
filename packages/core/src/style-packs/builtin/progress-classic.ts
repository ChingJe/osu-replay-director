import { builtinManifest, widgetText } from './shared.ts';

/** A clock as `m:ss` from milliseconds, whole seconds rounded down. */
const clock = (ms: string): string =>
  `{floor(${ms} / 60000)}:{pad(floor(mod(${ms}, 60000) / 1000), 2)}`;

/** The time played and the length of the play above a thin bar of how far it has come. */
export const PROGRESS_CLASSIC = builtinManifest({
  styleId: 'progress.classic',
  type: 'progress',
  name: 'Classic',
  description: 'The time played and the length of the play above a bar of its progress.',
  box: { width: 340, height: 28 },
  place: { x: 24, y: 78 },
  vars: {
    // The fill is drawn by the half pixel, and its corners shrink with it when it is short.
    fill: 'round(clamp(progress ?? 0, 0, 1) * box.width * 2) / 2',
  },
  root: [
    {
      type: 'group',
      id: 'known',
      visible: 'progress.elapsed != null',
      width: 'box.width',
      height: 'box.height',
      children: [
        widgetText({
          id: 'elapsed',
          text: clock('progress.elapsed'),
          x: 0,
          y: 10,
          size: 16,
          weight: 500,
          colour: '#cfd4de',
        }),
        {
          ...widgetText({
            id: 'total',
            text: clock('progress.total'),
            x: 0,
            y: 10,
            align: 'right',
            size: 16,
            weight: 500,
            colour: '#cfd4de',
          }),
          x: 'box.width - 2',
        },
        {
          type: 'rect',
          id: 'track',
          y: 22,
          width: 'box.width',
          height: 6,
          radius: 3,
          fill: 'alpha(#ffffff, 0.15)',
        },
        {
          type: 'rect',
          id: 'fill',
          visible: 'var(--fill) > 0',
          y: 22,
          width: 'var(--fill)',
          height: 6,
          radius: 'min(6, var(--fill)) / 2',
          fill: 'theme.accent',
        },
      ],
    },
  ],
});
