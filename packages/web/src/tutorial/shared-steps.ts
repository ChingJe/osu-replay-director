import type { Step } from './tour.ts';

export const LAYOUT_STEP: Step = {
  id: 'layout',
  screen: 'studio',
  line: 'Choose a layout',
  done: (now) => now.screen === 'studio' && now.layout !== null,
  card: (_now, shown) =>
    shown('layouts')
      ? { text: 'Pick a layout.', target: 'layouts' }
      : { text: 'Press `Layouts`.', target: 'layouts-tab', side: 'below' },
};

/** The last steps of the tutorials that end with a video. */
export const EXPORT_STEPS: readonly Step[] = [
  {
    id: 'export-window',
    screen: 'studio',
    line: 'Open the export window',
    done: (now) => now.dialog === 'export',
    card: () => ({
      text: 'Press `Export…`, top right.',
      icon: 'film',
      target: 'export-open',
    }),
  },
  {
    id: 'export',
    screen: 'studio',
    dialog: 'export',
    line: 'Export the video',
    done: (now, then) => now.exports > then.exports,
    card: (now) =>
      now.dialog === 'export'
        ? {
            text: 'The defaults are fine. Press `Export`.',
            icon: 'film',
            target: 'export-start',
          }
        : {
            text: 'Press `Export…` to open the window again.',
            icon: 'film',
            target: 'export-open',
          },
  },
];

export const EXPORTED: readonly string[] = [
  'This was practice: no video was made.',
  'With your own replay, the video goes to the export folder. The queue shows how far it is.',
];
