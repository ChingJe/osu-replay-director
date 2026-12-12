// The default time line with its cards, for the tests of the links of a card.
import { DEFAULT_PRESET_TRACKS } from '../../../test-support/default-preset-tracks.ts';
import { builtinSceneChoices } from '../src/style-packs/scene-styles.ts';
import { buildEditTimeline } from '../src/edit/build-timeline.ts';
import type { EditTimeline } from '../src/edit/edit-timeline.ts';
import { DEFAULT_TIMELINE_RULES } from '../src/edit/rules.ts';
import type { TimelineRules } from '../src/edit/rules.ts';
import { clipOf } from './edit-ops-fixtures.ts';
import { FACTS } from './edit-fixtures.ts';

/** The default time line, with the song's preview under the intro cards (so that they have music). */
export function cards(): EditTimeline {
  const rules = structuredClone(DEFAULT_TIMELINE_RULES) as TimelineRules;
  rules.intro.music = 'preview';
  return buildEditTimeline({
    cards: builtinSceneChoices(),
    rules,
    tracks: DEFAULT_PRESET_TRACKS,
    facts: FACTS,
  });
}

export const fades = (timeline: EditTimeline, id: string): [number, number] => {
  const clip = clipOf(timeline, id) as { fadeInMs: number; fadeOutMs: number };
  return [clip.fadeInMs, clip.fadeOutMs];
};

/** The track that holds the clip `id`. */
export function trackOf(timeline: EditTimeline, id: string) {
  return [...timeline.video, ...timeline.audio].find((track) =>
    track.clips.some((clip) => clip.id === id),
  )!;
}

/** The ids of every clip of the time line. */
export const everyClip = (timeline: EditTimeline): string[] =>
  [...timeline.video, ...timeline.audio].flatMap((track) => track.clips.map((clip) => clip.id));
