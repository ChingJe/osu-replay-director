/**
 * The background clip under each card: a new time line has one under each scene, so a layout
 * preset's card styles can start them with their dimming and blur (see `applyLayoutPresetScenes`).
 */

import { behindField } from '../scenes/card-behind.ts';
import type { CardBehind } from '../scenes/card-behind.ts';
import type { BackgroundLook } from './build-timeline.ts';
import { clipEnd, TIME_EPSILON } from './clips.ts';
import type { EditTimeline, SceneClip, VideoClip } from './edit-timeline.ts';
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

/**
 * Lays what a look says of the picture under `card` (`behind`) on the time line. One of the two
 * darkens it: the background clip of its own (`own`) when it has one, which starts as the card's
 * style (`style`) says where the look says nothing, else the card, which then keeps what it has.
 */
export function layBehind(
  card: SceneClip,
  own: VideoClip | undefined,
  behind: Readonly<CardBehind> | undefined,
  style: () => Readonly<BackgroundLook>,
): void {
  const darkens = own?.kind === 'background' ? own : null;
  if (darkens !== null || behind !== undefined) delete card.behind;
  if (darkens === null) {
    Object.assign(card, behindField(behind));
    return;
  }
  const { dim, blur, colour } = { ...style(), ...behind };
  Object.assign(darkens, { dim, blur, colour });
}
