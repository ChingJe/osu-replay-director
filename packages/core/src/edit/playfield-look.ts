/**
 * How the playfield clips of a time line draw the play (`PlayfieldLook`) and how the game sound
 * clips choose their hit sounds. Every clip owns its values; a clip put in later starts with a
 * copy of those of the first one there is, as a new card starts with the look of the first card
 * of its kind, so that what is put in looks like what is there.
 *
 * The **skin environment** of a look is what decides which images and colours a renderer has to
 * load: the skin, and whether the beatmap's own skin elements and colours are left out. The other
 * fields of a look (the cursor, the 300s) only change how a play is drawn with what is loaded.
 */

import { copyData } from '../field-checks.ts';
import type { ClipLayer, Layer } from './frame-plan.ts';
import { checkPlayfieldLook } from './check-playfield-look.ts';
import { playOf } from './plays.ts';
import type { PlayNumber } from './plays.ts';
import { DEFAULT_SKIN_ID } from '../library/ids.ts';
import type {
  EditTimeline,
  FailClip,
  GameplayAudioClip,
  PlayfieldClip,
  PlayfieldLook,
} from './edit-timeline.ts';

/**
 * Different skin environments drawn at once on a time line at most: each is a set of skin images
 * on the graphics card, as the playbacks of the replay are limited (`MAX_SIMULTANEOUS_PLAYS`).
 */
export const MAX_SKIN_ENVIRONMENTS = 4;

/**
 * The look of a video that has no playfield clip (nothing is drawn with it but the pieces that
 * belong to no playfield): the default skin, the cursor as it is, 300s hidden as osu! has them.
 */
export const DEFAULT_PLAYFIELD_LOOK: Readonly<PlayfieldLook> = Object.freeze({
  skinId: DEFAULT_SKIN_ID,
  cursorSize: 1,
  automaticCursorSize: false,
  hideHit300: true,
  ignoreBeatmapColours: false,
  ignoreBeatmapSkin: false,
});

/** What decides the images and colours a play is drawn with (see the module comment). */
export interface SkinEnvironment {
  skinId: string;
  ignoreBeatmapSkin: boolean;
  ignoreBeatmapColours: boolean;
}

/** The skin environment of `look`. */
export function skinEnvironmentOf(look: Readonly<PlayfieldLook>): SkinEnvironment {
  return {
    skinId: look.skinId,
    ignoreBeatmapSkin: look.ignoreBeatmapSkin,
    ignoreBeatmapColours: look.ignoreBeatmapColours,
  };
}

/** A string naming `environment`: equal for looks that need the same images and colours. */
export function skinEnvironmentKey(environment: Readonly<SkinEnvironment>): string {
  return JSON.stringify([
    environment.skinId,
    environment.ignoreBeatmapSkin,
    environment.ignoreBeatmapColours,
  ]);
}

/** Every playfield clip of `timeline`, track by track from the lowest, enabled or not. */
export function playfieldClipsOf(timeline: Pick<EditTimeline, 'video'>): PlayfieldClip[] {
  return timeline.video.flatMap((track) =>
    track.clips.filter((clip): clip is PlayfieldClip => clip.kind === 'playfield'),
  );
}

/** Every game sound clip of `timeline`, track by track, enabled or not. */
export function gameSoundClipsOf(timeline: Pick<EditTimeline, 'audio'>): GameplayAudioClip[] {
  return timeline.audio.flatMap((track) =>
    track.clips.filter((clip): clip is GameplayAudioClip => clip.kind === 'gameplayAudio'),
  );
}

/** The clips of `clips` that start first (of two that start together, the one met first). */
function earliest<T extends { start: number }>(clips: readonly T[]): T | null {
  let first: T | null = null;
  for (const clip of clips) if (first === null || clip.start < first.start) first = clip;
  return first;
}

/**
 * The playfield clip that starts first (of two that start together, the one met first): among
 * those drawn (enabled, on a track that is), or among all when `drawnOnly` is false; of `play` alone
 * when it is given.
 */
function earliestPlayfield(
  timeline: Pick<EditTimeline, 'video'>,
  drawnOnly: boolean,
  play?: PlayNumber,
): PlayfieldClip | null {
  let first: PlayfieldClip | null = null;
  for (const track of timeline.video) {
    if (drawnOnly && track.disabled) continue;
    for (const clip of track.clips) {
      if (clip.kind !== 'playfield' || (drawnOnly && clip.disabled)) continue;
      if (play !== undefined && playOf(clip) !== play) continue;
      if (first === null || clip.start < first.start) first = clip;
    }
  }
  return first;
}

/**
 * The look the video is loaded and heard with as a whole: that of the playfield clip that starts
 * first among those drawn (else among all), the skin that shows the video's pieces that belong to
 * no playfield (a failure effect, a HUD element, the skin's own sounds); `DEFAULT_PLAYFIELD_LOOK`
 * when the time line has no playfield clip. With `play`, the look that play is loaded with.
 */
export function primaryPlayfieldLook(
  timeline: Pick<EditTimeline, 'video'>,
  play?: PlayNumber,
): Readonly<PlayfieldLook> {
  const first = earliestPlayfield(timeline, true, play) ?? earliestPlayfield(timeline, false, play);
  return first?.look ?? DEFAULT_PLAYFIELD_LOOK;
}

/**
 * How the picture of a frame draws the play: the look of the last (front-most) play layer of its
 * `layers` (of a dissolve, the clip it goes to), else, with no play layer, `primaryPlayfieldLook`.
 * The layers are what the plan chose by the frame's own time, so this is the picture's rule
 * itself: touching clips, transition windows and motion-blur subframes included.
 */
export function drawnPlayfieldLook(
  timeline: Pick<EditTimeline, 'video'>,
  layers: readonly Layer[],
  play?: PlayNumber,
): Readonly<PlayfieldLook> {
  let found: Readonly<PlayfieldLook> | null = null;
  const take = (layer: ClipLayer): void => {
    if (layer.kind === 'play' && (play === undefined || playOf(layer) === play)) found = layer.look;
  };
  for (const layer of layers) {
    if (layer.kind === 'dissolve') {
      take(layer.from);
      take(layer.to);
    } else if (layer.kind !== 'cover' && layer.kind !== 'behind') take(layer);
  }
  return found ?? primaryPlayfieldLook(timeline, play);
}

/**
 * The failure effect a video shows of `play`: of its failure effect clips drawn (enabled, on an enabled
 * track), the one that starts first. Null for a time line with none.
 */
export function failureClip(
  timeline: Pick<EditTimeline, 'video'>,
  play: PlayNumber,
): Readonly<FailClip> | null {
  const effects = timeline.video.flatMap((track) =>
    track.disabled
      ? []
      : track.clips.filter(
          (clip): clip is FailClip =>
            clip.kind === 'fail' && !clip.disabled && playOf(clip) === play,
        ),
  );
  return earliest(effects);
}

/** What a playfield clip and a game sound clip start with when they are put in. */
export interface PlayfieldSeed {
  look: PlayfieldLook;
  ignoreBeatmapHitsounds: boolean;
}

/** The seed of a video nothing says otherwise for: `DEFAULT_PLAYFIELD_LOOK` and the beatmap's own hit sounds. */
export const DEFAULT_PLAYFIELD_SEED: Readonly<PlayfieldSeed> = Object.freeze({
  look: DEFAULT_PLAYFIELD_LOOK as PlayfieldLook,
  ignoreBeatmapHitsounds: false,
});

/**
 * The seed a clip put in later takes: a copy of the look of the playfield clip that starts first
 * among those drawn (else among all: the clip `primaryPlayfieldLook` names; of `play` alone when it
 * is given) and the first game sound clip's hit sound choice (by start), else of `fallback`.
 */
export function newPlayfieldSeed(
  timeline: Pick<EditTimeline, 'video' | 'audio'>,
  fallback: Readonly<PlayfieldSeed>,
  play?: PlayNumber,
): PlayfieldSeed {
  const playfield =
    earliestPlayfield(timeline, true, play) ?? earliestPlayfield(timeline, false, play);
  const sounds = gameSoundClipsOf(timeline);
  const own = play === undefined ? [] : sounds.filter((clip) => playOf(clip) === play);
  const sound = earliest(own) ?? earliest(sounds);
  return {
    look: copyData(playfield?.look ?? fallback.look) as PlayfieldLook,
    ignoreBeatmapHitsounds: sound?.ignoreBeatmapHitsounds ?? fallback.ignoreBeatmapHitsounds,
  };
}

/**
 * `newPlayfieldSeed` of a stored time line that may not be one (it failed its check, or is not
 * shaped like a time line at all): `fallback` when it has no clip to take the seed from or what it
 * has is not a look.
 */
export function storedPlayfieldSeed(
  timeline: unknown,
  fallback: Readonly<PlayfieldSeed>,
  play?: PlayNumber,
): PlayfieldSeed {
  try {
    const stored = timeline as Pick<EditTimeline, 'video' | 'audio'>;
    const seed = newPlayfieldSeed(stored, fallback, play);
    checkPlayfieldLook(seed.look, 'look');
    if (typeof seed.ignoreBeatmapHitsounds === 'boolean') return seed;
  } catch {
    // A time line that is not shaped like one has no seed to give.
  }
  return copyData(fallback) as PlayfieldSeed;
}

/**
 * `timeline` with a copy of `seed` in every playfield, failure effect and game sound clip (of `play`
 * alone when it is given), once: no clip follows the values afterwards.
 */
export function withPlayfieldSeed(
  timeline: Readonly<EditTimeline>,
  seed: Readonly<PlayfieldSeed>,
  play?: PlayNumber,
): EditTimeline {
  const takes = (clip: Parameters<typeof playOf>[0]) => play === undefined || playOf(clip) === play;
  const result = copyData(timeline) as EditTimeline;
  for (const track of result.video) {
    for (const clip of track.clips) {
      if ((clip.kind === 'playfield' || clip.kind === 'fail') && takes(clip)) {
        clip.look = copyData(seed.look) as PlayfieldLook;
      }
    }
  }
  for (const clip of gameSoundClipsOf(result).filter(takes)) {
    clip.ignoreBeatmapHitsounds = seed.ignoreBeatmapHitsounds;
    clip.skinId = seed.look.skinId;
  }
  return result;
}
