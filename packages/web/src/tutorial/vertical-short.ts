import type { StudioFacts } from '../studio/studio-facts.ts';
import { EXPORTED, EXPORT_STEPS } from './shared-steps.ts';
import { studioOf } from './tour.ts';
import type { Card, Facts, Tour } from './tour.ts';
import type { TargetName } from './targets.ts';

/** The least of the play the step leaves in the video, ms. */
const SHORTEST_MS = 5000;

type Edge = 'start' | 'end';

const TOOLS = {
  start: {
    icon: 'start-here',
    button: 'start-here',
    item: 'start-here-item',
    name: 'Start here',
    does: 'the video begins at this moment',
  },
  end: {
    icon: 'end-here',
    button: 'end-here',
    item: 'end-here-item',
    name: 'End here',
    does: 'the Results card moves to this moment',
  },
} as const;

/** The tool of the timeline's bar, or where it is in a window too narrow for it. */
function toolCard(edge: Edge, shown: (target: TargetName) => boolean): Card {
  const { icon, button, item, name, does } = TOOLS[edge];
  const text = `Press \`${name}\`: ${does}.`;
  if (shown(button)) return { text, icon, target: button };
  if (shown(item)) return { text, icon, target: item };
  return {
    text: `Press \`More tools\`, then \`${name}\`.`,
    icon: 'ellipsis',
    target: 'more-tools',
  };
}

const canStart = ({ canStart: can }: StudioFacts): boolean => can;
const canEnd = ({ canEnd: can, play, playhead }: StudioFacts): boolean =>
  can && play !== null && playhead >= play.start + SHORTEST_MS;

/** Whether the playhead was put where `fits` takes it; while the video plays it only passes. */
function placed(now: Facts, then: Facts, fits: (studio: StudioFacts) => boolean): boolean {
  const studio = studioOf(now);
  if (studio === null || now.screen === 'library' || now.playing) return false;
  return studio.playhead !== studioOf(then)?.playhead && fits(studio);
}

export const VERTICAL_SHORT: Tour = {
  id: 'vertical',
  name: 'Vertical short',
  opens: 'studio',
  finished: EXPORTED,
  steps: [
    {
      id: 'shape',
      screen: 'studio',
      line: 'Make a vertical version',
      done: (now) => studioOf(now)?.shape === 'vertical',
      card: () => ({
        text: 'Press `9:16` at the top for a vertical version. The 16:9 one stays.',
        target: 'shape-vertical',
        side: 'corner',
      }),
    },
    {
      id: 'areas',
      screen: 'studio',
      line: 'Open Safe areas',
      done: (now) => now.list === 'platform-areas' || (studioOf(now)?.platforms ?? 'off') !== 'off',
      card: () => ({
        text: 'Open `Safe areas` to see what the apps cover.',
        target: 'platforms',
      }),
    },
    {
      id: 'platform',
      screen: 'studio',
      line: 'Choose where you will post',
      done: (now) => (studioOf(now)?.platforms ?? 'off') !== 'off',
      card: (_now, shown) =>
        shown('platform-list')
          ? {
              text: 'Pick where you will post, or `All platforms`.',
              target: 'platform-list',
              side: 'corner',
            }
          : { text: 'Open `Safe areas` again.', target: 'platforms' },
    },
    {
      id: 'seek-start',
      screen: 'studio',
      line: 'Find where the video should start',
      done: (now, then) => placed(now, then, canStart),
      card(now) {
        const studio = studioOf(now);
        const late = studio?.play != null && studio.playhead > studio.play.start + SHORTEST_MS;
        return {
          text:
            studio === null || studio.playhead === 0 || studio.canStart
              ? 'The red parts get covered. Click the ruler where the video should start.'
              : late
                ? 'That is after the play. Click further left.'
                : 'That is before the play. Click further right.',
          target: 'ruler',
        };
      },
    },
    {
      id: 'start',
      screen: 'studio',
      line: 'Press Start here',
      done: (now, then) =>
        (studioOf(now)?.play?.from ?? 0) > (studioOf(then)?.play?.from ?? Infinity),
      card: (now, shown) =>
        studioOf(now)?.canStart === true
          ? toolCard('start', shown)
          : { text: 'Click the ruler where the video should start.', target: 'ruler' },
    },
    {
      id: 'seek-end',
      screen: 'studio',
      line: 'Find where the video should end',
      done: (now, then) => placed(now, then, canEnd),
      card(now) {
        const studio = studioOf(now);
        const late = studio?.play != null && studio.playhead > studio.play.start + SHORTEST_MS;
        return {
          text:
            late && !studio.canEnd
              ? 'The video already ends there. Click further left.'
              : 'Now click the ruler where the video should end.',
          target: 'ruler',
        };
      },
    },
    {
      id: 'end',
      screen: 'studio',
      line: 'Press End here',
      done: (now, then) =>
        (studioOf(now)?.play?.length ?? Infinity) < (studioOf(then)?.play?.length ?? 0) - 1,
      card(now, shown) {
        const studio = studioOf(now);
        return studio !== null && canEnd(studio)
          ? toolCard('end', shown)
          : { text: 'Click the ruler where the video should end.', target: 'ruler' };
      },
    },
    ...EXPORT_STEPS,
  ],
};
