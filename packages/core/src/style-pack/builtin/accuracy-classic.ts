import { builtinManifest, widgetText } from './shared.ts';

/** The accuracy as a percentage, right-aligned. */
export const ACCURACY_CLASSIC = builtinManifest({
  styleId: 'accuracy.classic',
  type: 'accuracy',
  name: 'Classic',
  description: 'The accuracy as a percentage.',
  box: { width: 200, height: 44 },
  place: { x: 1700, y: 86 },
  root: [
    widgetText({
      id: 'value',
      text: '{accuracy.text}%',
      x: 200,
      y: 22,
      align: 'right',
      size: 34,
      weight: 600,
    }),
  ],
});
