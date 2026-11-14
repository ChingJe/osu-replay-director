/**
 * The clips a time line is made of that come from the play itself (cards, the playfield, the
 * failure effect, the beatmap background, the song and the game sound), made in one place for a
 * new time line (`buildEditTimeline`) and for putting them back (`placeMedia`), so that the two
 * cannot drift apart.
 */

import type { PlacedElement } from '../layout/layout.ts';
import type { SceneKind } from '../scene-kinds.ts';
import type {
  BackgroundClip,
  FailClip,
  GameplayAudioClip,
  PlayfieldClip,
  SceneClip,
  SongClip,
} from './edit-timeline.ts';
import { AUDIO_DEFAULTS, CLIP_DEFAULTS, restingTransform } from './element-tracks.ts';
import type { FailureStyle, PlayFacts } from './play-facts.ts';
import type { TimelineMixRules } from './rules.ts';

/** A clip as made, before it has an id. */
type WithoutId<C> = C extends unknown ? Omit<C, 'id'> : never;

/**
 * Where the song's preview starts, ms of the song: the beatmap's preview point, or 40 % into the
 * song without one (osu! files write -1, any negative, for none, as `null` does).
 */
export function previewPoint(facts: Pick<PlayFacts, 'previewTime' | 'songLength'>): number {
  return facts.previewTime !== null && facts.previewTime >= 0
    ? facts.previewTime
    : 0.4 * facts.songLength;
}

export function sceneClip(scene: SceneKind, start: number, duration: number): WithoutId<SceneClip> {
  return {
    kind: 'scene',
    start,
    ...CLIP_DEFAULTS,
    scene,
    duration,
    inPoint: 0,
    transform: restingTransform(null, 0, 1),
  };
}

/** A playfield clip of the beatmap range `[inPoint, outPoint)`, in the box of the layout's playfield element. */
export function playfieldClip(
  start: number,
  inPoint: number,
  outPoint: number,
  playfield: Readonly<PlacedElement> | undefined,
): WithoutId<PlayfieldClip> {
  return {
    kind: 'playfield',
    start,
    ...CLIP_DEFAULTS,
    inPoint,
    outPoint,
    transform: restingTransform(
      playfield?.rect ?? null,
      playfield?.rotation ?? 0,
      playfield?.opacity ?? 1,
    ),
  };
}

export function failClip(
  start: number,
  style: FailureStyle,
  duration: number,
): WithoutId<FailClip> {
  return {
    kind: 'fail',
    start,
    ...CLIP_DEFAULTS,
    style,
    duration,
    transform: restingTransform(null, 0, 1),
  };
}

export function backgroundClip(
  start: number,
  duration: number,
  look: { dim: number; blur: number; colour: string | null },
): WithoutId<BackgroundClip> {
  return {
    kind: 'background',
    start,
    ...CLIP_DEFAULTS,
    duration,
    dim: look.dim,
    blur: look.blur,
    colour: look.colour,
    transform: restingTransform(null, 0, 1),
  };
}

export function gameplayAudioClip(
  start: number,
  part: { part: 'play'; inPoint: number; outPoint: number } | { part: 'fail'; duration: number },
  stems: Readonly<TimelineMixRules['gameplay']['stems']>,
): WithoutId<GameplayAudioClip> {
  return {
    kind: 'gameplayAudio',
    start,
    ...AUDIO_DEFAULTS,
    volume: [],
    stems: { ...stems },
    ...part,
  };
}

export function songClip(
  start: number,
  inPoint: number,
  duration: number,
  speed: SongClip['speed'],
): WithoutId<SongClip> {
  return { kind: 'song', start, ...AUDIO_DEFAULTS, volume: [], inPoint, duration, speed };
}
