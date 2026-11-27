import { PP_TEXT, READY, builtinManifest, widgetText } from './shared.ts';

/**
 * The pp so far with a `PP` unit, right-aligned, and (as an option) the pp the play would have as
 * a full combo from here on (`pp.fcNow`) below it.
 */
export const PP_CLASSIC = builtinManifest({
  styleId: 'pp.classic',
  type: 'pp',
  name: 'Classic',
  description:
    'The pp so far, with the pp the play would have as a full combo from here on below it.',
  box: { width: 190, height: 40 },
  place: { x: 1710, y: 134 },
  params: [{ key: 'showFc', kind: 'boolean', label: 'Show FC pp', default: true }],
  root: [
    {
      type: 'group',
      id: 'known',
      visible: READY,
      width: 'box.width',
      height: 'box.height',
      children: [
        widgetText({
          id: 'value',
          text: PP_TEXT,
          x: 160,
          y: 20,
          align: 'right',
          size: 26,
          weight: 600,
        }),
        widgetText({
          id: 'unit',
          text: 'PP',
          x: 190,
          y: 21,
          align: 'right',
          size: 16,
          weight: 600,
          letterSpacing: '0.08em',
          colour: 'theme.accent',
        }),
        widgetText({
          id: 'fc',
          text: 'FC {thousands(pp.fcNow ?? 0)}',
          visible:
            'var(--showFc) and pp != null and pp.fcNow != null and thousands(pp.fcNow) != thousands(pp)',
          x: 190,
          y: 50,
          align: 'right',
          size: 15,
          weight: 600,
          colour: '#cfd4de',
        }),
      ],
    },
  ],
});
