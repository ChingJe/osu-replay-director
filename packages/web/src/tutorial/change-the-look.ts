import type { StudioFacts } from '../studio/studio-facts.ts';
import { LAYOUT_STEP } from './shared-steps.ts';
import { studioOf } from './tour.ts';
import type { Card, Facts, Tour } from './tour.ts';

type Look = StudioFacts['elements'][number];

/** Whether `what` of an element is not as it was. */
function changed(now: Facts, then: Facts, what: keyof Look): boolean {
  const before = new Map(studioOf(then)?.elements.map((one) => [one.id, one]));
  const elements = studioOf(now)?.elements ?? [];
  return elements.some((one) => before.has(one.id) && before.get(one.id)![what] !== one[what]);
}

const isElement = (studio: StudioFacts, clip: string | undefined): boolean =>
  studio.elements.some(({ id }) => id === clip);

function oneSelected(facts: Facts): boolean {
  const studio = studioOf(facts);
  return studio !== null && studio.selected.length === 1 && isElement(studio, studio.selected[0]);
}

function allSelected(facts: Facts): boolean {
  const studio = studioOf(facts);
  if (studio === null || studio.selected.length < 2) return false;
  const selected = new Set(studio.selected);
  return studio.elements.every(({ id }) => selected.has(id));
}

const SELECT_ALL: Card = {
  text: 'Press `Ctrl+A` to select everything.',
  target: 'timeline',
};

export const CHANGE_THE_LOOK: Tour = {
  id: 'look',
  name: 'Change the look',
  opens: 'studio',
  finished: [
    'This was practice: the layout preset goes with it.',
    'In your own projects, it is under `Mine` in `Layouts`, ready for the next video.',
  ],
  steps: [
    LAYOUT_STEP,
    {
      id: 'element',
      screen: 'studio',
      line: 'Select an element',
      done: oneSelected,
      card(now) {
        const nothing = studioOf(now)?.selected.length === 0;
        return {
          text: nothing
            ? 'Click one of the numbers or bars in the picture.'
            : 'That is not an element. Click one of the numbers or bars.',
          target: 'monitor',
        };
      },
    },
    {
      id: 'style',
      screen: 'studio',
      line: 'Change its style',
      done: (now, then) => changed(now, then, 'style'),
      card(now, shown) {
        if (!oneSelected(now)) {
          return { text: 'Click one of the numbers or bars in the picture.', target: 'monitor' };
        }
        if (shown('style-fold')) return { text: 'Open `Style`.', target: 'style-fold' };
        return shown('styles')
          ? { text: 'Pick another style.', target: 'styles' }
          : { text: 'This one has a single style. Click another.', target: 'monitor' };
      },
    },
    {
      id: 'move',
      screen: 'studio',
      line: 'Move it in the picture',
      done: (now, then) => changed(now, then, 'position'),
      card: () => ({ text: 'Drag it to another place in the picture.', target: 'monitor' }),
    },
    {
      id: 'all',
      screen: 'studio',
      line: 'Select everything with Ctrl+A',
      done: allSelected,
      card: () => SELECT_ALL,
    },
    {
      id: 'accent',
      screen: 'studio',
      line: 'Change the main colour',
      done: (now, then) => changed(now, then, 'accent'),
      card: (now) =>
        allSelected(now)
          ? {
              text: 'Click the colour next to `Theme` and pick another. Click outside to close it.',
              target: 'theme-accent',
            }
          : SELECT_ALL,
    },
    {
      id: 'save',
      screen: 'studio',
      line: 'Save it as a layout preset',
      done: (now) => now.dialog === 'layout-preset-save',
      card: (_now, shown) =>
        shown('save-preset')
          ? {
              text: 'Press `Save current as layout preset…` to keep it.',
              icon: 'download',
              target: 'save-preset',
            }
          : { text: 'Press `Layouts`.', target: 'layouts-tab', side: 'below' },
    },
    {
      id: 'name',
      screen: 'studio',
      dialog: 'layout-preset-save',
      line: 'Name it',
      done: (now, then) =>
        now.screen === 'studio' && then.screen === 'studio' && now.layout !== then.layout,
      card(now, shown) {
        if (now.dialog !== null) {
          return shown('preset-confirm')
            ? { text: 'Press `Save`.', target: 'preset-confirm' }
            : { text: 'Give it a name.', target: 'preset-name' };
        }
        return shown('save-preset')
          ? {
              text: 'Press `Save current as layout preset…` again.',
              icon: 'download',
              target: 'save-preset',
            }
          : { text: 'Press `Layouts`.', target: 'layouts-tab', side: 'below' };
      },
    },
  ],
};
