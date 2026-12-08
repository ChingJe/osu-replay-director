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
import { checkPlayfieldLook } from './check-playfield-look.ts';
import { DEFAULT_SKIN_ID } from '../library/ids.ts';
import type {
  BackgroundClip,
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
 * those drawn (enabled, on a track that is), or among all when `drawnOnly` is false. These
 * selectors run for every frame the player draws, so they walk the time line without making
 * lists.
 */
function earliestPlayfield(
  timeline: Pick<EditTimeline, 'video'>,
  drawnOnly: boolean,
): PlayfieldClip | null {
  let first: PlayfieldClip | null = null;
  for (const track of timeline.video) {
    if (drawnOnly && track.disabled) continue;
    for (const clip of track.clips) {
      if (clip.kind !== 'playfield' || (drawnOnly && clip.disabled)) continue;
      if (first === null || clip.start < first.start) first = clip;
    }
  }
  return first;
}

/**
 * The look the video is loaded and heard with as a whole: that of the playfield clip that starts
 * first among those drawn (else among all), the skin that shows the video's pieces that belong to
 * no playfield (a failure effect, a HUD element, the skin's own sounds); `DEFAULT_PLAYFIELD_LOOK`
 * when the time line has no playfield clip.
 */
export function primaryPlayfieldLook(
  timeline: Pick<EditTimeline, 'video'>,
): Readonly<PlayfieldLook> {
  const first = earliestPlayfield(timeline, true) ?? earliestPlayfield(timeline, false);
  return first?.look ?? DEFAULT_PLAYFIELD_LOOK;
}

/**
 * The playfield clip that draws the play at beatmap time `time`: among the drawn clips whose range
 * `[inPoint, outPoint)` holds it, the one on the topmost track (the one drawn over the others);
 * null where none does (a part cut out, or after the last clip).
 */
export function playfieldClipAt(
  timeline: Pick<EditTimeline, 'video'>,
  time: number,
): PlayfieldClip | null {
  let found: PlayfieldClip | null = null;
  // Tracks run bottom to top, so a later match is drawn over an earlier one.
  for (const track of timeline.video) {
    if (track.disabled) continue;
    for (const clip of track.clips) {
      if (clip.kind !== 'playfield' || clip.disabled) continue;
      if (time >= clip.inPoint && time < clip.outPoint) found = clip;
    }
  }
  return found;
}

/**
 * How the video draws the play at beatmap time `time`: the look of the clip that plays it
 * (`playfieldClipAt`), else, where no clip does, `primaryPlayfieldLook`. This is what a viewer
 * that draws the project (the player) draws a moment of the replay with.
 */
export function playfieldLookAt(
  timeline: Pick<EditTimeline, 'video'>,
  time: number,
): Readonly<PlayfieldLook> {
  return playfieldClipAt(timeline, time)?.look ?? primaryPlayfieldLook(timeline);
}

/**
 * The look the play of the failure effect is drawn with: that of the failure effect clip that
 * starts first among those drawn, which is its own and not the playfield clips'. Null for a time
 * line with no failure effect (the play is drawn as it is where it fails), and for an effect an
 * earlier version stored with no look.
 */
export function failureLook(timeline: Pick<EditTimeline, 'video'>): Readonly<PlayfieldLook> | null {
  const effects = timeline.video.flatMap((track) =>
    track.disabled
      ? []
      : track.clips.filter((clip): clip is FailClip => clip.kind === 'fail' && !clip.disabled),
  );
  return earliest(effects)?.look ?? null;
}

/** What the game sound plays with at a moment: the skin's samples (null: the playback's own skin) and whether the beatmap folder's are left out. */
export interface GameSoundChoice {
  readonly skinId: string | null;
  readonly ignoreBeatmapHitsounds: boolean;
}

/**
 * What the game sound plays with at beatmap time `time`: the choice of the game sound clip that
 * plays it (of `part`: `play` for the hit sounds and the combo break, `fail` for the failsound);
 * among several, the one on the topmost track. Where none does (a part cut out, the moment
 * of a failure the play clip ended before), that of the clip of that part that starts first, else
 * of any game sound clip that starts first, else no skin of its own and the beatmap's samples.
 * `clips` are the game sound clips that are mixed (`skinEnvironmentsOf(...).soundClips`: enabled,
 * on tracks that are not muted, track by track from the lowest): a clip that is not mixed does not
 * hide one that is. The live playback (the playback screen) asks for every frame, so it uses
 * `gameSoundClipAt`, which makes no object.
 *
 * @internal The tests are its only users; `gameSoundClipAt` is what the playback reads.
 */
export function gameSoundAt(
  clips: readonly GameplayAudioClip[],
  time: number,
  part: 'play' | 'fail' = 'play',
): GameSoundChoice {
  const clip = gameSoundClipAt(clips, time, part);
  return clip === null
    ? { skinId: null, ignoreBeatmapHitsounds: false }
    : { skinId: clip.skinId ?? null, ignoreBeatmapHitsounds: clip.ignoreBeatmapHitsounds };
}

/**
 * The game sound clip whose choice `gameSoundAt` gives at beatmap time `time` (see there for
 * which); null when there is none. The live playback asks for every frame, so this makes no list
 * and no object.
 */
export function gameSoundClipAt(
  clips: readonly GameplayAudioClip[],
  time: number,
  part: 'play' | 'fail' = 'play',
): GameplayAudioClip | null {
  if (part === 'play') {
    let found: GameplayAudioClip | null = null;
    // Tracks run bottom to top, so a later match is over an earlier one.
    for (const clip of clips) {
      if (clip.part === 'play' && time >= clip.inPoint && time < clip.outPoint) found = clip;
    }
    if (found !== null) return found;
  }
  const ofPart = earliestOf(clips, part);
  return ofPart ?? earliestOf(clips, null);
}

/** The clip of `clips` that starts first (of two that start together, the one met first), among those of `part` when it is given. */
function earliestOf(
  clips: readonly GameplayAudioClip[],
  part: 'play' | 'fail' | null,
): GameplayAudioClip | null {
  let first: GameplayAudioClip | null = null;
  for (const clip of clips) {
    if (part !== null && clip.part !== part) continue;
    if (first === null || clip.start < first.start) first = clip;
  }
  return first;
}

/** How dark and how blurred the video's background is at a moment of the play. */
export interface BackgroundDimming {
  /** 0–1: how dark the picture is under black. */
  readonly dim: number;
  /** In pixels of the 1080 high reference frame; 0 draws the picture sharp. */
  readonly blur: number;
}

/** The background of a video that has none: nothing is drawn behind the play, which is black. */
export const NO_BACKGROUND: BackgroundDimming = Object.freeze({ dim: 1, blur: 0 });

/**
 * The background clip behind the play at beatmap time `time`: the one that covers the moment the
 * play is shown at (the topmost one), else the one that starts first among those drawn; null for
 * a video with no background clip. Makes no list and no object (the player asks for every frame).
 */
export function backgroundClipAt(
  timeline: Pick<EditTimeline, 'video' | 'clockRate'>,
  time: number,
): BackgroundClip | null {
  const play = playfieldClipAt(timeline, time);
  const at = play === null ? null : play.start + (time - play.inPoint) / timeline.clockRate;
  let covering: BackgroundClip | null = null;
  let first: BackgroundClip | null = null;
  // Tracks run bottom to top, so a later match is drawn over an earlier one.
  for (const track of timeline.video) {
    if (track.disabled) continue;
    for (const clip of track.clips) {
      if (clip.kind !== 'background' || clip.disabled) continue;
      if (at !== null && at >= clip.start && at < clip.start + clip.duration) covering = clip;
      if (first === null || clip.start < first.start) first = clip;
    }
  }
  return covering ?? first;
}

/**
 * The background the video draws behind the play at beatmap time `time`: the dimming and blur of
 * the background clip that covers the moment the play is shown at (the topmost one), else of the
 * background clip that starts first; a video with no background clip draws none, so it is black.
 *
 * @internal The tests are its only users; the player reads `backgroundClipAt`, which makes no
 * object.
 */
export function backgroundLookAt(
  timeline: Pick<EditTimeline, 'video' | 'clockRate'>,
  time: number,
): BackgroundDimming {
  const clip = backgroundClipAt(timeline, time);
  return clip === null ? NO_BACKGROUND : { dim: clip.dim, blur: clip.blur };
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
 * among those drawn (else among all: the clip `primaryPlayfieldLook` names) and the first game
 * sound clip's hit sound choice (by start), else of `fallback`.
 */
export function newPlayfieldSeed(
  timeline: Pick<EditTimeline, 'video' | 'audio'>,
  fallback: Readonly<PlayfieldSeed>,
): PlayfieldSeed {
  const play = earliestPlayfield(timeline, true) ?? earliestPlayfield(timeline, false);
  const sound = earliest(gameSoundClipsOf(timeline));
  return {
    look: copyData(play?.look ?? fallback.look) as PlayfieldLook,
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
): PlayfieldSeed {
  try {
    const seed = newPlayfieldSeed(timeline as Pick<EditTimeline, 'video' | 'audio'>, fallback);
    checkPlayfieldLook(seed.look, 'look');
    if (typeof seed.ignoreBeatmapHitsounds === 'boolean') return seed;
  } catch {
    // A time line that is not shaped like one has no seed to give.
  }
  return copyData(fallback) as PlayfieldSeed;
}

/**
 * `timeline` with a copy of `seed.look` in every playfield clip and failure effect,
 * `seed.look.skinId` in every game sound clip and `seed.ignoreBeatmapHitsounds` in every game
 * sound clip too: what applying a layout preset's skin does, once; no clip follows the values
 * afterwards. (The skin elements take theirs from the layout preset's own clips, or from the
 * same look when it has none: see `applyLayoutPresetTracks`.)
 */
export function withPlayfieldSeed(
  timeline: Readonly<EditTimeline>,
  seed: Readonly<PlayfieldSeed>,
): EditTimeline {
  const result = copyData(timeline) as EditTimeline;
  for (const track of result.video) {
    for (const clip of track.clips) {
      if (clip.kind === 'playfield' || clip.kind === 'fail') {
        clip.look = copyData(seed.look) as PlayfieldLook;
      }
    }
  }
  for (const clip of gameSoundClipsOf(result)) {
    clip.ignoreBeatmapHitsounds = seed.ignoreBeatmapHitsounds;
    clip.skinId = seed.look.skinId;
  }
  return result;
}
