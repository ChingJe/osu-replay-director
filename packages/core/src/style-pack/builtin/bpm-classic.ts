import { builtinManifest, widgetText } from './shared.ts';

/** The tempo as heard, rounded, with a `BPM` unit in the accent. */
export const BPM_CLASSIC = builtinManifest({
  styleId: 'bpm.classic',
  type: 'bpm',
  name: 'Classic',
  description: 'The tempo of the beatmap with its unit.',
  box: { width: 130, height: 36 },
  place: { x: 164, y: 206 },
  vars: {
    digits:
      '1 + (beatmap.bpm >= 9.5 ? 1 : 0) + (beatmap.bpm >= 99.5 ? 1 : 0) + (beatmap.bpm >= 999.5 ? 1 : 0) + (beatmap.bpm >= 9999.5 ? 1 : 0)',
  },
  root: [
    {
      type: 'group',
      id: 'known',
      visible: 'beatmap.bpm != null',
      width: 'box.width',
      height: 'box.height',
      children: [
        widgetText({
          id: 'value',
          text: '{round(beatmap.bpm ?? 0)}',
          x: 0,
          y: 18,
          size: 26,
          weight: 600,
        }),
        {
          // The unit follows the digits, each 0.64453125 of the size wide, so that it does not
          // move as they change.
          ...widgetText({
            id: 'unit',
            text: 'BPM',
            x: 0,
            y: 19,
            size: 16,
            weight: 600,
            letterSpacing: '0.08em',
            colour: 'theme.accent',
          }),
          x: 'var(--digits) * 0.64453125 * 26 + 6',
        },
      ],
    },
  ],
});
