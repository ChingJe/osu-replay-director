/**
 * The clips a time line is made of that come from the play itself (cards, the playfield, the
 * failure effect, the beatmap background, the song and the game sound), made in one place for a
 * new time line (`buildEditTimeline`) and for putting them back (`placeMedia`), so that the two
 * cannot drift apart.
 */

import { copyData } from '../field-checks.ts';
import { behindField } from '../scenes/card-behind.ts';
import type { SceneKind } from '../scene-kinds.ts';
import type { SceneChoice } from '../style-packs/scene-styles.ts';
import type { ComponentTheme } from '../theme/theme.ts';
import type {
  BackgroundClip,
  StoryboardClip,
  FailClip,
  GameplayAudioClip,
  GameStems,
  PlayfieldClip,
  PlayfieldLook,
  SceneClip,
  SongClip,
  StoryboardAudioClip,
} from './edit-timeline.ts';
import { AUDIO_DEFAULTS, CLIP_DEFAULTS, restingTransform } from './element-tracks.ts';
import type { FailureStyle, PlayFacts } from './play-facts.ts';
import type { StoryboardPart } from '../storyboard/parts.ts';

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

/** A card of `scene` in `look` (copied: the clip shares nothing with it). */
export function sceneClip(
  scene: SceneKind,
  look: Readonly<SceneChoice>,
  start: number,
  duration: number,
): WithoutId<SceneClip> {
  return {
    kind: 'scene',
    start,
    ...CLIP_DEFAULTS,
    scene,
    styleId: look.styleId,
    options: copyData(look.options),
    theme: copyData(look.theme),
    ...(look.skinId === undefined ? {} : { skinId: look.skinId }),
    ...(look.hiddenMods === undefined || look.hiddenMods.length === 0
      ? {}
      : { hiddenMods: [...look.hiddenMods] }),
    ...behindField(look.behind),
    duration,
    inPoint: 0,
    transform: restingTransform(),
  };
}

/**
 * A playfield clip of the beatmap range `[inPoint, outPoint)`, in the playfield's own place and
 * drawn with a copy of `look`.
 */
export function playfieldClip(
  start: number,
  inPoint: number,
  outPoint: number,
  look: Readonly<PlayfieldLook>,
): WithoutId<PlayfieldClip> {
  return {
    kind: 'playfield',
    start,
    ...CLIP_DEFAULTS,
    inPoint,
    outPoint,
    look: copyData(look) as PlayfieldLook,
    transform: restingTransform(),
  };
}

/**
 * The failure effect in `style`, drawn with a copy of `theme`; it holds the play still as the
 * playfield clip it follows draws it, so it starts with a copy of that clip's `look`.
 */
export function failClip(
  start: number,
  style: FailureStyle,
  duration: number,
  theme: Readonly<ComponentTheme>,
  look: Readonly<PlayfieldLook>,
): WithoutId<FailClip> {
  return {
    kind: 'fail',
    start,
    ...CLIP_DEFAULTS,
    style,
    theme: copyData(theme),
    look: copyData(look) as PlayfieldLook,
    duration,
    transform: restingTransform(),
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
    transform: restingTransform(),
  };
}

/**
 * A storyboard clip of `part`; the part behind the objects is not written (its clips never had
 * one). `skin` only for a storyboard that asks for the skin's pictures.
 */
export function storyboardClip(
  start: number,
  duration: number,
  inPoint: number,
  dim: number,
  part: StoryboardPart = 'back',
  skin: { skinId: string; ignoreBeatmapSkin: boolean } | null = null,
): WithoutId<StoryboardClip> {
  return {
    kind: 'storyboard',
    start,
    ...CLIP_DEFAULTS,
    duration,
    inPoint,
    dim,
    frame: 'beatmap',
    transform: restingTransform(),
    ...(part === 'front' ? { part } : {}),
    ...(skin === null ? {} : { skinId: skin.skinId, ignoreBeatmapSkin: skin.ignoreBeatmapSkin }),
  };
}

export function gameplayAudioClip(
  start: number,
  part: { part: 'play'; inPoint: number; outPoint: number } | { part: 'fail'; duration: number },
  stems: Readonly<GameStems>,
  ignoreBeatmapHitsounds: boolean,
  skinId: string,
): WithoutId<GameplayAudioClip> {
  return {
    kind: 'gameplayAudio',
    start,
    ...AUDIO_DEFAULTS,
    volume: [],
    stems: { ...stems },
    ignoreBeatmapHitsounds,
    skinId,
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

/** The storyboard's sounds from the beatmap time `inPoint`, falling back to the skin `skinId`. */
export function storyboardAudioClip(
  start: number,
  duration: number,
  inPoint: number,
  skinId: string,
): WithoutId<StoryboardAudioClip> {
  return {
    kind: 'storyboardAudio',
    start,
    ...AUDIO_DEFAULTS,
    volume: [],
    duration,
    inPoint,
    skinId,
  };
}
