/**
 * How long a card is timed by. A card cut in two goes on in its later piece, which starts where the
 * earlier one stops, in time and in the card, and is shown on some track.
 */

import { manifestOf } from '../../style-packs/theme-reads.ts';
import { paramValues } from '../../style-packs/run/param-values.ts';
import { resolveSceneChoice } from '../../style-packs/scene-styles.ts';
import { sceneTimingOf } from '../../style-packs/scene-timing.ts';
import { BUILTIN_STYLES } from '../../style-packs/builtin-styles.ts';
import type { FrameShape } from '../../styles/reference-frame.ts';
import type { StyleRegistry } from '../../styles/registry.ts';
import { TIME_EPSILON } from '../clips.ts';
import type { EditTimeline, SceneClip, VideoClip, VideoTrack } from '../edit-timeline.ts';
import { shapeOf } from '../frame-shape.ts';

const near = (a: number, b: number): boolean => Math.abs(a - b) <= TIME_EPSILON;

/** Whether the card of `earlier` goes on in `later`: from where it stops, in time and in the card. */
export const goesOnIn = (earlier: Readonly<SceneClip>, later: Readonly<SceneClip>): boolean =>
  earlier.scene === later.scene &&
  near(later.start, earlier.start + earlier.duration) &&
  near(later.inPoint, earlier.inPoint + earlier.duration);

/** The length of the whole card `clip` is a piece of, ms of the card's own time. */
function wholeLength(tracks: readonly VideoTrack[], clip: Readonly<SceneClip>): number {
  const pieces = tracks
    .filter((track) => !track.disabled)
    .flatMap((track) => track.clips as readonly VideoClip[])
    .filter(
      (other): other is SceneClip =>
        other.kind === 'scene' && !other.disabled && other.scene === clip.scene,
    );
  let last = clip;
  for (;;) {
    const next = pieces.find((other) => goesOnIn(last, other));
    if (next === undefined) return last.inPoint + last.duration;
    last = next;
  }
}

/** Whether the program fades the card of `clip` out, in the style it is drawn in. */
function fades(clip: Readonly<SceneClip>, styles: StyleRegistry, shape: FrameShape): boolean {
  const { choice } = resolveSceneChoice(clip.scene, clip, styles, shape);
  const manifest = manifestOf(styles.get(choice.styleId)!);
  if (manifest?.scene === undefined) return true;
  const params = paramValues(manifest, choice.options, choice.theme);
  return sceneTimingOf({ ...manifest, scene: manifest.scene }, params).fade;
}

/**
 * The length the card of `clip` is timed by, ms of the card's own time. The program's fade stays
 * at the end of each piece: videos made with it have it there.
 */
export function cardTimedLength(
  timeline: Readonly<Pick<EditTimeline, 'video' | 'shape'>>,
  clip: Readonly<SceneClip>,
  styles: StyleRegistry = BUILTIN_STYLES,
): number {
  const own = clip.inPoint + clip.duration;
  const whole = wholeLength(timeline.video, clip);
  return whole > own && !fades(clip, styles, shapeOf(timeline)) ? whole : own;
}
