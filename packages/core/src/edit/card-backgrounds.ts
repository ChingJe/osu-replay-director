/**
 * The background clip under each card: a new time line has one under each scene, so a layout
 * preset's card styles can start them with their dimming and blur (see `applyLayoutPresetScenes`).
 */

import { sameData } from '../same-data.ts';
import { VERTICAL_RESULTS_BEHIND, behindField } from '../scenes/card-behind.ts';
import type { CardBehind } from '../scenes/card-behind.ts';
import type { BackgroundLook } from './build-timeline.ts';
import { clipEnd, TIME_EPSILON } from './clips.ts';
import type { EditTimeline, SceneClip, VideoClip } from './edit-timeline.ts';
import type { FrameShape } from '../styles/reference-frame.ts';
import { structureTracks } from './structure-tracks.ts';

/**
 * The background clip under each card of `timeline`, by the card's id: the one on the background
 * track that starts and ends with the card. A card without one is not in the map.
 */
export function backgroundsOfCards(timeline: Readonly<EditTimeline>): Map<string, string> {
  const structure = structureTracks(timeline);
  const pictures = timeline.video.find((track) => track.id === structure.background);
  const found = new Map<string, string>();
  if (pictures === undefined) return found;
  for (const track of timeline.video) {
    for (const card of track.clips) {
      if (card.kind !== 'scene') continue;
      const end = clipEnd(card, timeline.clockRate);
      const twin = pictures.clips.find(
        (clip) =>
          clip.kind === 'background' &&
          Math.abs(clip.start - card.start) <= TIME_EPSILON &&
          Math.abs(clipEnd(clip, timeline.clockRate) - end) <= TIME_EPSILON,
      );
      if (twin !== undefined) found.set(card.id, twin.id);
    }
  }
  return found;
}

/** Whether a clip is drawn, or heard: a track of sound has no switch of its own here. */
export const shown = (
  track: { readonly kind: 'video' | 'audio'; readonly disabled?: boolean },
  clip: { readonly disabled: boolean },
): boolean => !clip.disabled && !(track.kind === 'video' && track.disabled === true);

/** Whether a play that is shown runs on a track below `card`'s at some time of it. */
function playRunsUnder(timeline: Readonly<EditTimeline>, card: Readonly<SceneClip>): boolean {
  const rate = timeline.clockRate;
  const above = timeline.video.findIndex((track) => track.clips.some(({ id }) => id === card.id));
  return timeline.video
    .slice(0, above)
    .some((track) =>
      track.clips.some(
        (clip) =>
          clip.kind === 'playfield' &&
          shown(track, clip) &&
          clip.start < clipEnd(card, rate) - TIME_EPSILON &&
          clipEnd(clip, rate) > card.start + TIME_EPSILON,
      ),
    );
}

/**
 * The cards whose own background clip darkens the picture under them, with that clip's id: no play
 * runs under the card, and it is not set to darken by itself. Any other card does it itself.
 */
export function darkeningBackgrounds(timeline: Readonly<EditTimeline>): Map<string, string> {
  const own = backgroundsOfCards(timeline);
  for (const { clips } of timeline.video) {
    for (const clip of clips) {
      if (clip.kind !== 'scene') continue;
      if (clip.behind !== undefined || playRunsUnder(timeline, clip)) own.delete(clip.id);
    }
  }
  return own;
}

/**
 * Lays what a look says of the picture under `card` (`behind`) on what darkens it: the background
 * clip of its own (`own`) when that `darkens` it, else the card, which keeps what it has when the
 * look says nothing. The background starts as the card's style (`style`) says otherwise.
 */
export function layBehind(
  card: SceneClip,
  {
    own,
    darkens,
    shape,
  }: {
    readonly own: VideoClip | undefined;
    readonly darkens: boolean;
    readonly shape: FrameShape;
  },
  behind: Readonly<CardBehind> | undefined,
  style: () => Readonly<BackgroundLook>,
): void {
  if (darkens || behind !== undefined) delete card.behind;
  if (!darkens) Object.assign(card, behindField(behind));
  if (own?.kind !== 'background') return;
  // What new vertical results start with is made for a play under them: over a still picture it
  // would leave the background clip undimmed.
  const forPlay =
    shape === 'vertical' && card.scene === 'results' && sameData(behind, VERTICAL_RESULTS_BEHIND);
  const { dim, blur, colour } = { ...style(), ...(darkens && !forPlay ? behind : undefined) };
  Object.assign(own, { dim, blur, colour });
}
