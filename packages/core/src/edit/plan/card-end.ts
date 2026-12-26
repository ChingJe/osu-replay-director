/**
 * Where a card ends. A card cut in two goes on in its later piece, which starts where the earlier
 * one stops, in time and in the card, and is shown on some track.
 */

import { TIME_EPSILON } from '../clips.ts';
import type { SceneClip, VideoClip, VideoTrack } from '../edit-timeline.ts';
import { playOf } from '../plays.ts';

const near = (a: number, b: number): boolean => Math.abs(a - b) <= TIME_EPSILON;

/** The length of the whole card `clip` is a piece of, ms of the card's own time. */
export function cardLengthOf(tracks: readonly VideoTrack[], clip: Readonly<SceneClip>): number {
  const pieces = tracks
    .filter((track) => !track.disabled)
    .flatMap((track) => track.clips as readonly VideoClip[])
    .filter(
      (other): other is SceneClip =>
        other.kind === 'scene' &&
        !other.disabled &&
        other.scene === clip.scene &&
        playOf(other) === playOf(clip),
    );
  let last = clip;
  for (;;) {
    const next = pieces.find(
      (other) =>
        near(other.start, last.start + last.duration) &&
        near(other.inPoint, last.inPoint + last.duration),
    );
    if (next === undefined) return last.inPoint + last.duration;
    last = next;
  }
}
