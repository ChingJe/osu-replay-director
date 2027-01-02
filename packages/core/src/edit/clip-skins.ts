/**
 * Which clips have a skin of their own, and what an old time line gives the ones that did not
 * keep one. Every clip that draws with a skin keeps its own, a copy made when the clip was put in
 * (as a card starts with the look of the first card of its kind): a playfield clip and a failure
 * effect (`look.skinId`), a game sound clip (`skinId`: the skin whose hit sounds and effects it
 * plays), the storyboard's sounds (`skinId`: the skin a sample the beatmap lacks is taken from),
 * an element clip whose style draws the skin's images and a storyboard clip of a storyboard that
 * asks for the skin's pictures (`skinId` and `ignoreBeatmapSkin`). No clip follows another one's
 * skin.
 *
 * A time line an earlier version stored has none of those values on the failure effects, game
 * sound clips and skin elements: they were drawn and heard with the skin of the playfield clip
 * that starts first, so `withClipSkins` gives them that, once, as the time line is read.
 */

import { copyData } from '../field-checks.ts';
import { BUILTIN_STYLES } from '../style-packs/builtin-styles.ts';
import { clipDrawsSkin } from '../styles/skin-reads.ts';
import type { StyleRegistry } from '../styles/registry.ts';
import { clipEnd } from './clips.ts';
import type {
  AudioClip,
  EditTimeline,
  ElementClip,
  FailClip,
  GameplayAudioClip,
  PlayfieldClip,
  PlayfieldLook,
  StoryboardAudioClip,
  StoryboardClip,
  VideoClip,
} from './edit-timeline.ts';
import {
  DEFAULT_PLAYFIELD_LOOK,
  playfieldClipsOf,
  primaryPlayfieldLook,
  skinEnvironmentKey,
  skinEnvironmentOf,
} from './playfield-look.ts';
import type { SkinEnvironment } from './playfield-look.ts';
import { playOf } from './plays.ts';
import type { PlayNumber } from './plays.ts';
import type { FrameShape } from '../styles/reference-frame.ts';
import { styledOwnerOf } from './styled-owner.ts';
import { shapeOf } from './frame-shape.ts';

/** A clip that has a `Skin` of its own. */
export type SkinClip =
  PlayfieldClip | FailClip | GameplayAudioClip | StoryboardAudioClip | ElementClip | StoryboardClip;

/** A sound clip that has a skin: what it plays is the skin's samples, never its images. */
type SkinSoundClip = GameplayAudioClip | StoryboardAudioClip;

function isSkinSound(clip: Readonly<VideoClip | AudioClip>): clip is SkinSoundClip {
  return clip.kind === 'gameplayAudio' || clip.kind === 'storyboardAudio';
}

/** The skin choices a clip has: its skin, and whether it leaves the beatmap's skin elements out (null: it has no such choice). */
export interface ClipSkin {
  readonly skinId: string;
  readonly ignoreBeatmapSkin: boolean | null;
}

/** Whether `clip` has a `Skin` of its own, drawn in `styles`. */
export function clipHasSkin(
  clip: Readonly<VideoClip | AudioClip>,
  shape: FrameShape,
  styles: StyleRegistry = BUILTIN_STYLES,
): clip is SkinClip {
  if (clip.kind === 'element') return clipDrawsSkin(styles, styledOwnerOf(clip, shape));
  // Only the clips of a storyboard that asks for the skin's pictures keep one.
  if (clip.kind === 'storyboard') return clip.skinId !== undefined;
  return clip.kind === 'playfield' || clip.kind === 'fail' || isSkinSound(clip);
}

/**
 * The skin `clip` has; null for a clip that has none (a style that draws no skin, any other kind)
 * and for one whose skin an earlier version did not store (`withClipSkins` gives it one).
 */
export function clipSkinOf(
  clip: Readonly<VideoClip | AudioClip>,
  shape: FrameShape,
  styles: StyleRegistry = BUILTIN_STYLES,
): ClipSkin | null {
  if (!clipHasSkin(clip, shape, styles)) return null;
  switch (clip.kind) {
    case 'playfield':
    case 'fail': {
      const { look } = clip;
      return look === undefined
        ? null
        : { skinId: look.skinId, ignoreBeatmapSkin: look.ignoreBeatmapSkin };
    }
    case 'gameplayAudio':
    case 'storyboardAudio':
      return clip.skinId === undefined ? null : { skinId: clip.skinId, ignoreBeatmapSkin: null };
    default:
      return clip.skinId === undefined
        ? null
        : { skinId: clip.skinId, ignoreBeatmapSkin: clip.ignoreBeatmapSkin ?? false };
  }
}

/**
 * The skin `clip` has, or, for one whose skin an earlier version did not store (a time line that
 * was not read through `withClipSkins`), `fallback`'s: the one rule for what a clip's skin is.
 */
export function clipSkinOrFallback(
  clip: Readonly<SkinClip>,
  fallback: Readonly<PlayfieldLook>,
  shape: FrameShape,
  styles: StyleRegistry = BUILTIN_STYLES,
): ClipSkin {
  return (
    clipSkinOf(clip, shape, styles) ?? {
      skinId: fallback.skinId,
      ignoreBeatmapSkin: isSkinSound(clip) ? null : fallback.ignoreBeatmapSkin,
    }
  );
}

/** Every clip of `timeline` that has a `Skin`, video clips then sound clips, track by track. */
export function skinClipsOf(
  timeline: Pick<EditTimeline, 'video' | 'audio' | 'shape'>,
  styles: StyleRegistry = BUILTIN_STYLES,
): SkinClip[] {
  const shape = shapeOf(timeline);
  return [
    ...timeline.video.flatMap((track) =>
      track.clips.filter((clip): clip is PlayfieldClip | FailClip | ElementClip | StoryboardClip =>
        clipHasSkin(clip, shape, styles),
      ),
    ),
    ...timeline.audio.flatMap((track) => track.clips.filter(isSkinSound)),
  ];
}

/**
 * The playfield clip of `play` under a clip put in at video time `at`: the one drawn there (the
 * topmost of several), else the first drawn one to start, else the first of all; null without any.
 */
function coveredPlayfield(
  timeline: Pick<EditTimeline, 'video' | 'clockRate'>,
  at: number,
  play: PlayNumber,
): PlayfieldClip | null {
  const own = playfieldClipsOf(timeline).filter((clip) => playOf(clip) === play);
  const drawn = new Set(timeline.video.flatMap((track) => (track.disabled ? [] : track.clips)));
  const plays = own.filter((clip) => !clip.disabled && drawn.has(clip));
  let found: PlayfieldClip | null = null;
  for (const clip of plays) {
    if (at >= clip.start && at < clipEnd(clip, timeline.clockRate)) found = clip;
  }
  if (found !== null) return found;
  const first = (list: readonly PlayfieldClip[]): PlayfieldClip | null =>
    list.reduce<PlayfieldClip | null>(
      (best, clip) => (best === null || clip.start < best.start ? clip : best),
      null,
    );
  return first(plays) ?? first(own);
}

/**
 * The skin choices a skin element of `play` put in at video time `at` takes: those of the playfield
 * clip it covers, or `fallback` (what a new project starts with) when there is none.
 */
export function newElementSkin(
  timeline: Pick<EditTimeline, 'video' | 'clockRate'>,
  at: number,
  play: PlayNumber,
  fallback: Readonly<PlayfieldLook> = DEFAULT_PLAYFIELD_LOOK,
): { skinId: string; ignoreBeatmapSkin: boolean } {
  const { skinId, ignoreBeatmapSkin } = coveredPlayfield(timeline, at, play)?.look ?? fallback;
  return { skinId, ignoreBeatmapSkin };
}

/**
 * `timeline` with a skin on each storyboard clip that lacks one when the beatmap's storyboard asks
 * for the skin's pictures (`skinSprites`): the skin and `Ignore beatmap skin` of the playfield clip
 * that starts first, which a project saved before storyboard clips kept a skin drew them with. Done
 * once, as a project opens, and written with the next save. `timeline` itself when nothing is
 * missing or the storyboard does not ask; it is not changed.
 */
export function withStoryboardSkins(
  timeline: Readonly<EditTimeline>,
  skinSprites: boolean,
): EditTimeline {
  const lacks = (clip: Readonly<VideoClip>): boolean =>
    clip.kind === 'storyboard' && clip.skinId === undefined;
  if (!skinSprites || !timeline.video.some((track) => track.clips.some(lacks))) {
    return timeline as EditTimeline;
  }
  const { skinId, ignoreBeatmapSkin } = primaryPlayfieldLook(timeline);
  const result = copyData(timeline) as EditTimeline;
  for (const track of result.video) {
    for (const clip of track.clips) {
      if (clip.kind !== 'storyboard' || clip.skinId !== undefined) continue;
      clip.skinId = skinId;
      clip.ignoreBeatmapSkin = ignoreBeatmapSkin;
    }
  }
  return result;
}

/**
 * `timeline` with the skins the failure effects, game sound clips and skin elements an earlier
 * version stored had: the look, skin and skin choices of the playfield clip that starts first
 * (`primaryPlayfieldLook`), which is what they were drawn and played with. A skin element is one
 * that has no `ignoreBeatmapSkin`, whatever `skinId` it keeps (a clip that came to a skin style
 * from a style with mod icons has only the skin of the icons). `timeline` itself when nothing is
 * missing; it is not changed.
 */
export function withClipSkins(
  timeline: Readonly<EditTimeline>,
  styles: StyleRegistry = BUILTIN_STYLES,
): EditTimeline {
  const needs = (clip: Readonly<VideoClip | AudioClip>): boolean => {
    switch (clip.kind) {
      case 'fail':
        return clip.look === undefined;
      case 'gameplayAudio':
        return clip.skinId === undefined;
      case 'element':
        return (
          clip.ignoreBeatmapSkin === undefined &&
          clipDrawsSkin(styles, styledOwnerOf(clip, shapeOf(timeline)))
        );
      default:
        return false;
    }
  };
  const lacking =
    timeline.video.some((track) => track.clips.some(needs)) ||
    timeline.audio.some((track) =>
      track.clips.some((clip) => clip.kind === 'gameplayAudio' && needs(clip)),
    );
  if (!lacking) return timeline as EditTimeline;
  const look = primaryPlayfieldLook(timeline);
  const result = copyData(timeline) as EditTimeline;
  for (const track of result.video) {
    for (const clip of track.clips) {
      if (!needs(clip)) continue;
      if (clip.kind === 'fail') clip.look = copyData(look) as PlayfieldLook;
      else if (clip.kind === 'element') {
        clip.skinId = look.skinId;
        clip.ignoreBeatmapSkin = look.ignoreBeatmapSkin;
      }
    }
  }
  for (const track of result.audio) {
    for (const clip of track.clips) {
      if (clip.kind === 'gameplayAudio' && needs(clip)) clip.skinId = look.skinId;
    }
  }
  return result;
}

/** The skin environments a time line's clips use, and which each clip uses (`skinEnvironmentsOf`). */
export interface SkinEnvironments {
  /**
   * Every distinct environment the clips use, the first met first: what the limit of
   * `MAX_SKIN_ENVIRONMENTS` counts.
   */
  readonly all: readonly SkinEnvironment[];
  /**
   * The ones of `all` that need a whole playfield renderer (the skin's textures, hit object views
   * and the rest): those of the playfield clips and the failure effects, and no other. A skin
   * element's skin that one of these has is theirs too.
   */
  readonly drawn: readonly SkinEnvironment[];
  /**
   * The ones of `all` only skin elements use (no playfield clip or failure effect has them): a
   * renderer needs the skin's HUD pictures and settings for these, not a playfield. Never in
   * `drawn`. The rest of `all` is only game sound clips', which need the skin's samples and
   * nothing that is drawn, and storyboard clips', whose storyboard looks its pictures up itself.
   */
  readonly elementsOnly: readonly SkinEnvironment[];
  /**
   * The skins whose samples game sound has to have: the distinct skins of the game sound clips and
   * of the storyboard's sounds `all` counts (enabled clips of tracks that are not muted), the
   * first met first. A clip that is not counted is not mixed either, so its skin is not loaded.
   */
  readonly sounds: readonly string[];
  /**
   * The environment `clip` uses (an element of `all`, or, for a clip that is disabled or on a
   * track that is, the one it would use); null for a clip that has no skin.
   */
  of(clip: Readonly<VideoClip | AudioClip>): SkinEnvironment | null;
}

/**
 * The skin environments the clips of `timeline` that draw or play with a skin use, the first met
 * first: a playfield clip's and a failure effect's own, a skin element's and a storyboard clip's
 * skin with its own `Ignore beatmap skin`, a game sound clip's and the storyboard's sounds' skin.
 * A skin element or sound clip that a playfield's or a failure effect's environment already has
 * the skin of (and the switch) adds none: it takes that one. Disabled clips and the clips of
 * disabled tracks (and muted ones, for sound) are left out. This is the one place that says which environment a clip uses: the limit
 * counts `all`, and the preview, the export and the playback screen load `drawn` (renderers) and
 * `elementsOnly` (the pictures of skin elements) and give each clip the one of `of(clip)`, so what
 * is counted is what is loaded.
 */
export function skinEnvironmentsOf(
  timeline: Pick<EditTimeline, 'video' | 'audio'>,
  shape: FrameShape,
  styles: StyleRegistry = BUILTIN_STYLES,
): SkinEnvironments {
  const found = new Map<string, SkinEnvironment>();
  const add = (environment: SkinEnvironment): void => {
    const key = skinEnvironmentKey(environment);
    if (!found.has(key)) found.set(key, environment);
  };
  /** The first environment met that has the skin (and the switch, when asked). */
  const takenBy = (skinId: string, ignoreBeatmapSkin?: boolean): SkinEnvironment | undefined =>
    [...found.values()].find(
      (environment) =>
        environment.skinId === skinId &&
        (ignoreBeatmapSkin === undefined || environment.ignoreBeatmapSkin === ignoreBeatmapSkin),
    );
  const elementEnvironment = (skinId: string, ignoreBeatmapSkin: boolean): SkinEnvironment =>
    takenBy(skinId, ignoreBeatmapSkin) ?? {
      skinId,
      ignoreBeatmapSkin,
      ignoreBeatmapColours: false,
    };
  const soundEnvironment = (skinId: string): SkinEnvironment =>
    takenBy(skinId) ?? { skinId, ignoreBeatmapSkin: false, ignoreBeatmapColours: false };
  const drawn = timeline.video
    .flatMap((track) => (track.disabled ? [] : track.clips))
    .filter((clip) => !clip.disabled)
    .sort((a, b) => a.start - b.start);
  for (const clip of drawn) {
    if (clip.kind === 'playfield') add(skinEnvironmentOf(clip.look));
    else if (clip.kind === 'fail' && clip.look !== undefined) add(skinEnvironmentOf(clip.look));
  }
  const drawing = [...found.values()];
  for (const clip of drawn) {
    if (clip.kind !== 'element' || clip.skinId === undefined || !clipHasSkin(clip, shape, styles)) {
      continue;
    }
    add(elementEnvironment(clip.skinId, clip.ignoreBeatmapSkin ?? false));
  }
  const elementsOnly = [...found.values()].filter((environment) => !drawing.includes(environment));
  // A storyboard clip's skin counts as an element's does, but the storyboard looks its pictures up
  // itself: no renderer and no skin element pictures are loaded for it.
  for (const clip of drawn) {
    if (clip.kind !== 'storyboard' || clip.skinId === undefined) continue;
    add(elementEnvironment(clip.skinId, clip.ignoreBeatmapSkin ?? false));
  }
  const sounds = timeline.audio
    .flatMap((track) => (track.muted ? [] : track.clips))
    .filter((clip): clip is SkinSoundClip => isSkinSound(clip) && !clip.disabled);
  const soundSkins = new Set<string>();
  for (const clip of [...sounds].sort((a, b) => a.start - b.start)) {
    if (clip.skinId === undefined) continue;
    add(soundEnvironment(clip.skinId));
    soundSkins.add(clip.skinId);
  }
  return {
    all: [...found.values()],
    drawn: drawing,
    elementsOnly,
    sounds: [...soundSkins],
    of(clip) {
      if (!clipHasSkin(clip, shape, styles)) return null;
      switch (clip.kind) {
        case 'playfield':
        case 'fail':
          return clip.look === undefined ? null : skinEnvironmentOf(clip.look);
        case 'gameplayAudio':
        case 'storyboardAudio':
          return clip.skinId === undefined ? null : soundEnvironment(clip.skinId);
        default:
          return clip.skinId === undefined
            ? null
            : elementEnvironment(clip.skinId, clip.ignoreBeatmapSkin ?? false);
      }
    },
  };
}

/** The distinct skin environments the clips of `timeline` use: `skinEnvironmentsOf(...).all`, what the limit counts. */
export function usedSkinEnvironments(
  timeline: Pick<EditTimeline, 'video' | 'audio'>,
  shape: FrameShape,
  styles: StyleRegistry = BUILTIN_STYLES,
): SkinEnvironment[] {
  return [...skinEnvironmentsOf(timeline, shape, styles).all];
}

/**
 * The skins the game sound clips and the storyboard's sounds of `timeline` play
 * (`skinEnvironmentsOf(...).sounds`): the ones the
 * limit counted, so that what is loaded is what was counted. Only the skin's samples are needed for
 * these, not its images.
 */
export function gameSoundSkinIds(
  timeline: Pick<EditTimeline, 'video' | 'audio'>,
  shape: FrameShape,
  styles: StyleRegistry = BUILTIN_STYLES,
): string[] {
  return [...skinEnvironmentsOf(timeline, shape, styles).sounds];
}
