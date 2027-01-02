import type { StudioFacts } from '../studio/studio-facts.ts';
import { studioOf } from './tour.ts';
import type { Card, Facts, Tour } from './tour.ts';

/** More than times differ by rounding, ms. */
const CLEARLY_MS = 1;

const PRESS_RAZOR: Card = {
  text: 'Press `Razor`, which cuts clips.',
  icon: 'scissors',
  target: 'razor',
};
const PRESS_SELECT: Card = {
  text: 'Press `Select` to get the pointer back.',
  icon: 'mouse-pointer',
  target: 'select-tool',
};

const piecesSelected = ({ pieces, selected }: StudioFacts): StudioFacts['pieces'] =>
  pieces.filter(({ id }) => selected.includes(id));

function middleSelected(facts: Facts): boolean {
  const studio = studioOf(facts);
  if (studio === null) return false;
  const [one, ...more] = piecesSelected(studio);
  return more.length === 0 && one !== undefined && studio.pieces.slice(1, -1).includes(one);
}

const cutMore = (now: Facts, then: Facts): boolean =>
  (studioOf(now)?.cuts ?? 0) > (studioOf(then)?.cuts ?? Infinity);

/** `text`, with the razor chosen and every cut so far through all the tracks. */
function cutCard(now: Facts, text: string): Card {
  const studio = studioOf(now);
  if (studio !== null && !studio.razor) return PRESS_RAZOR;
  return studio !== null && studio.pieces.length - 1 > studio.cuts
    ? {
        text: 'That cut one track only. Press `Ctrl+Z`, then hold `Shift` as you click.',
        target: 'playfield',
      }
    : { text, target: 'playfield' };
}

/** How much later the play ends than it did, ms. */
const endsLater = (now: Facts, then: Facts): number =>
  (studioOf(now)?.play?.end ?? 0) - (studioOf(then)?.play?.end ?? 0);

const hasGap = ({ pieces }: StudioFacts): boolean =>
  pieces.slice(1).some(({ start }, i) => start > pieces[i]!.end + CLEARLY_MS);

function lengthsChanged(now: Facts, then: Facts): number {
  const before = new Map(studioOf(then)?.pieces.map((one) => [one.id, one.end - one.start]));
  const pieces = studioOf(now)?.pieces ?? [];
  return pieces.filter(
    ({ id, start, end }) => Math.abs(end - start - (before.get(id) ?? NaN)) > CLEARLY_MS,
  ).length;
}

const SELECT_TWO = 'Press in the empty space before `Playfield` and drag over its first two parts.';

export const TIMELINE_EDITING: Tour = {
  id: 'timeline',
  name: 'Timeline editing',
  opens: 'studio',
  finished: ['The replay file is never changed: you cut only what this video shows of it.'],
  steps: [
    {
      id: 'razor',
      screen: 'studio',
      line: 'Take the razor',
      done: (now) => studioOf(now)?.razor === true,
      card: () => PRESS_RAZOR,
    },
    {
      id: 'cut-start',
      screen: 'studio',
      line: 'Cut where a part begins',
      done: cutMore,
      card: (now) => cutCard(now, 'Hold `Shift` and click `Playfield` to cut every track there.'),
    },
    {
      id: 'cut-end',
      screen: 'studio',
      line: 'Cut where it ends',
      done: cutMore,
      card: (now) => cutCard(now, 'Hold `Shift` and click a little further right.'),
    },
    {
      id: 'select',
      screen: 'studio',
      line: 'Go back to the pointer',
      done: (now) => studioOf(now)?.razor === false,
      card: () => PRESS_SELECT,
    },
    {
      id: 'middle',
      screen: 'studio',
      line: 'Select the middle part',
      done: middleSelected,
      card(now) {
        const studio = studioOf(now);
        if (studio?.razor === true) return PRESS_SELECT;
        return {
          text:
            studio === null || studio.selected.length === 0
              ? 'Click the middle part of `Playfield`.'
              : 'That is another clip. Click `Playfield` between the two cuts.',
          target: 'playfield',
        };
      },
    },
    {
      id: 'ripple',
      screen: 'studio',
      line: 'Take it out and close the gap',
      done: (now, then) => endsLater(now, then) < -CLEARLY_MS,
      card(now, shown) {
        if (shown('ripple-item')) {
          return {
            text: 'Press `Ripple delete`: what comes after moves up.',
            icon: 'trash-2',
            target: 'ripple-item',
          };
        }
        const studio = studioOf(now);
        return studio !== null && hasGap(studio)
          ? { text: 'That left a gap. Press `Ctrl+Z` to get the part back.', target: 'undo' }
          : { text: 'Right-click the middle part.', target: 'playfield' };
      },
    },
    {
      id: 'undo',
      screen: 'studio',
      line: 'Get it back with Ctrl+Z',
      needsHistory: true,
      done: (now, then) => endsLater(now, then) > CLEARLY_MS,
      card: () => ({ text: 'Press `Ctrl+Z` to get it back.', target: 'undo' }),
    },
    {
      id: 'two',
      screen: 'studio',
      line: 'Select two parts',
      done(now) {
        const studio = studioOf(now);
        return studio !== null && piecesSelected(studio).length > 1;
      },
      card: () => ({ text: SELECT_TWO, target: 'playfield' }),
    },
    {
      id: 'trim',
      screen: 'studio',
      line: 'Trim both at once',
      done: (now, then) => lengthsChanged(now, then) > 1,
      card(now) {
        const studio = studioOf(now);
        return studio !== null && piecesSelected(studio).length > 1
          ? {
              text: 'Drag a bottom corner of one of them: both get shorter.',
              target: 'playfield',
            }
          : { text: SELECT_TWO, target: 'playfield' };
      },
    },
  ],
};
