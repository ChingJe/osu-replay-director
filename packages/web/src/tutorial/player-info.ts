import { allSelected, changed, oneSelected } from './elements.ts';
import type { Card, Facts, Step, Tour } from './tour.ts';
import type { TargetName } from './targets.ts';

type Shown = (target: TargetName) => boolean;

const selectCard =
  (text: string) =>
  (shown: Shown): Card => ({
    text,
    target: shown('player-card') ? 'player-card' : 'timeline',
  });
const again = selectCard('Click the player card again.');

/** `card` while the inspector shows a player, or how to have it show one. */
const withPlayer =
  (target: TargetName, card: (now: Facts) => Omit<Card, 'target'>): Step['card'] =>
  (now, shown) =>
    shown(target) ? { ...card(now), target } : again(shown);

const choose = withPlayer('picture-choose', (now) => ({
  text: now.choosingFile
    ? 'In the window that opened, choose `Mountains` or `Waves`.'
    : 'Press `Choose…` next to `Picture`.',
}));

export const PLAYER_INFO: Tour = {
  id: 'player',
  name: 'Player info',
  opens: 'studio',
  finished: [
    'Your own videos take the player from the replay. Change only what should be different.',
  ],
  steps: [
    {
      id: 'card',
      screen: 'studio',
      line: 'Click the player card',
      done: (now) => oneSelected(now, ({ player }) => player !== null),
      card: (_now, shown) =>
        selectCard('Click the player card at the start of the timeline.')(shown),
    },
    {
      id: 'select',
      screen: 'studio',
      line: 'Select everything that shows the player',
      done: (now) => allSelected(now, ({ player }) => player !== null),
      card: withPlayer('player-select', () => ({
        icon: 'mouse-pointer',
        text: 'Press the `pointer` icon next to `Player` to select every clip that shows the player.',
      })),
    },
    {
      id: 'list',
      screen: 'studio',
      line: 'Open the players looked up before',
      done: (now) => now.list === 'player-fill',
      card: withPlayer('player-fill', () => ({
        icon: 'user',
        text: 'Press the `person` icon next to `Player` to see who you looked up before.',
      })),
    },
    {
      id: 'fill',
      screen: 'studio',
      line: 'Fill in Sample Player',
      done: (now, then) => changed(now, then, ({ player }) => player?.name),
      card: (now, shown) =>
        now.list === 'player-fill'
          ? { text: 'Pick `Sample Player`.', target: 'known-players' }
          : withPlayer('player-fill', () => ({
              icon: 'user',
              text: 'Press the `person` icon next to `Player` again.',
            }))(now, shown),
    },
    {
      id: 'name',
      screen: 'studio',
      line: 'Change the name',
      done: (now, then) => changed(now, then, ({ player }) => player?.name),
      card: withPlayer('player-name', () => ({
        text: 'Type another name in `Name` and press `Enter`.',
      })),
    },
    {
      id: 'choose',
      screen: 'studio',
      line: 'Open the window to choose a picture',
      done: (now, then) => now.choosingFile || changed(now, then, ({ player }) => player?.picture),
      card: choose,
    },
    {
      id: 'picture',
      screen: 'studio',
      line: 'Choose a sample picture',
      done: (now, then) => changed(now, then, ({ player }) => player?.picture),
      card: choose,
    },
    {
      id: 'frame',
      screen: 'studio',
      line: 'Move the picture in its frame',
      done: (now, then) => changed(now, then, ({ player }) => player?.place),
      card: withPlayer('picture-frame', () => ({
        text: 'Drag the picture left or right in its frame.',
      })),
    },
    {
      id: 'zoom',
      screen: 'studio',
      line: 'Zoom the picture',
      done: (now, then) => changed(now, then, ({ player }) => player?.zoom),
      card: withPlayer('picture-frame', () => ({
        text: 'Turn the mouse wheel over the picture to zoom in.',
      })),
    },
  ],
};
