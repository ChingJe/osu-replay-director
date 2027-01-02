import type { Card, Facts, Tour } from './tour.ts';

const choices = (facts: Facts): number => (facts.screen === 'library' ? facts.choices : 0);

const TO_BEATMAPS: Card = { text: 'Open `Beatmaps`.', target: 'beatmaps-tab' };

export const FIRST_VIDEO: Tour = {
  id: 'first',
  name: 'First video',
  steps: [
    {
      id: 'pick',
      screen: 'library',
      line: 'Pick a beatmap or a replay',
      done: (now, then) => now.screen !== 'library' || now.choices > choices(then),
      card(now) {
        const tab = now.screen === 'library' ? now.tab : null;
        if (tab === 'projects') return TO_BEATMAPS;
        return tab === 'replays'
          ? {
              text: 'Pick a replay.',
              target: 'replays',
              also: { target: 'beatmaps-tab', text: 'Or pick a beatmap here' },
            }
          : {
              text: 'Pick a beatmap.',
              target: 'beatmaps',
              also: { target: 'replays-tab', text: 'Or pick a replay here' },
            };
      },
    },
    {
      id: 'open',
      screen: 'library',
      line: 'Play the replay',
      done: (now) => now.screen !== 'library',
      card(now) {
        const tab = now.screen === 'library' ? now.tab : null;
        if (tab === 'projects') return TO_BEATMAPS;
        return tab === 'replays'
          ? {
              text: 'Press `Play` to open this replay.',
              icon: 'play',
              target: 'replay-play',
              also: { target: 'replay-studio', text: 'Or go straight to the studio' },
            }
          : {
              text: 'Press `Play` next to the replay.',
              icon: 'play',
              target: 'row-play',
              also: { target: 'play-best', text: 'Or play the best replay' },
            };
      },
    },
    {
      id: 'studio',
      screen: 'player',
      line: 'Open the studio',
      done: (now) => now.screen === 'studio',
      card: () => ({
        text: 'Press `Edit video` to open the studio.',
        icon: 'scissors',
        target: 'edit-video',
      }),
    },
    {
      id: 'layout',
      screen: 'studio',
      line: 'Choose a layout',
      done: (now) => now.screen === 'studio' && now.layout !== null,
      card: (_now, shown) =>
        shown('layouts')
          ? { text: 'Click one of the layouts in `Layouts`.', target: 'layouts' }
          : { text: 'Press `Layouts`.', target: 'layouts-tab' },
    },
    {
      id: 'watch',
      screen: 'studio',
      line: 'Watch it',
      done: (now) => now.screen === 'studio' && now.playing,
      card: () => ({
        text: 'The picture has the new layout. Press `Play` (or `Space`) to watch.',
        icon: 'play',
        target: 'play',
      }),
    },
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
  ],
};
