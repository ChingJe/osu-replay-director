// Small builders of edit time lines for the tests of `src/edit`.
import type { AssetRef } from '../src/asset-refs.ts';
import { DEFAULT_PLAYFIELD_LOOK } from '../src/edit/playfield-look.ts';
import { CLASSIC_THEME } from '../src/theme/theme.ts';
import { ELEMENT_TYPE_INFO } from '../src/styles/element-types.ts';
import type { LayoutRect } from '../src/styles/reference-frame.ts';
import type {
  AudioClip,
  AudioTrack,
  BackgroundClip,
  ClipTransform,
  EditTimeline,
  ElementClip,
  ElementClipType,
  FailClip,
  GameplayAudioClip,
  PlayfieldClip,
  MediaAudioClip,
  SceneClip,
  SongClip,
  VideoClip,
  VideoGroup,
  VideoTrack,
  VideoTransition,
} from '../src/edit/edit-timeline.ts';
import type { PlayFacts } from '../src/edit/play-facts.ts';

// biome-ignore lint/suspicious/noExplicitAny: the checks' tests damage data in ways its types forbid.
export type Damaged = Record<string, any>;

/** A play from 1 s to 61 s at rate 1, no fail; a 2-minute song with its preview at 30 s. */
export const FACTS: PlayFacts = Object.freeze({
  play: Object.freeze({ start: 1000, end: 61_000, failTime: null, clockRate: 1 }),
  previewTime: 30_000,
  songLength: 120_000,
  appears: {},
}) as PlayFacts;

export function facts(play: Partial<PlayFacts['play']>, rest: Partial<PlayFacts> = {}): PlayFacts {
  return { ...FACTS, ...rest, play: { ...FACTS.play, ...play } };
}

export function transform(rect: LayoutRect | null = null): ClipTransform {
  return {
    rect,
    position: { value: [0, 0], keys: [] },
    scale: { value: 1, keys: [] },
    rotation: { value: 0, keys: [] },
    opacity: { value: 1, keys: [] },
    crop: { value: [0, 0, 0, 0], keys: [] },
  };
}

const CLIP = { disabled: false, name: null, fadeInMs: 0, fadeOutMs: 0 } as const;

export function gameplay(
  id: string,
  start: number,
  inPoint: number,
  outPoint: number,
  extra: Partial<PlayfieldClip> = {},
): PlayfieldClip {
  return {
    id,
    kind: 'playfield',
    start,
    ...CLIP,
    inPoint,
    outPoint,
    transform: transform(),
    look: { ...DEFAULT_PLAYFIELD_LOOK },
    ...extra,
  };
}

export function background(
  id: string,
  start: number,
  duration: number,
  extra: Partial<BackgroundClip> = {},
): BackgroundClip {
  return {
    id,
    kind: 'background',
    start,
    ...CLIP,
    duration,
    dim: 0.7,
    blur: 0,
    colour: null,
    transform: transform(),
    ...extra,
  };
}

export function scene(
  id: string,
  start: number,
  duration: number,
  extra: Partial<SceneClip> = {},
): SceneClip {
  const base = {
    id,
    kind: 'scene',
    start,
    ...CLIP,
    scene: 'playerCard',
    styleId: 'builtin:playerCard.arc',
    options: {},
    theme: CLASSIC_THEME,
    duration,
    inPoint: 0,
  };
  const card = { ...base, transform: transform(), ...extra } as SceneClip;
  // A card of another scene is drawn in that scene's own default style unless a style is given.
  if (extra.styleId === undefined) card.styleId = `builtin:${card.scene}.arc`;
  return card;
}

export function fail(id: string, start: number, duration = 1500): FailClip {
  return {
    id,
    kind: 'fail',
    start,
    ...CLIP,
    style: 'freeze',
    theme: CLASSIC_THEME,
    duration,
    transform: transform(),
  };
}

export function element(
  id: string,
  type: ElementClipType,
  start: number,
  duration: number,
  extra: Partial<ElementClip> = {},
): ElementClip {
  return {
    id,
    kind: 'element',
    start,
    ...CLIP,
    type,
    styleId: ELEMENT_TYPE_INFO[type].defaultStyle,
    options: type === 'video' ? { file: CLIP_FILE.sha256 } : {},
    theme: CLASSIC_THEME,
    anchor: 'auto',
    duration,
    replay: null,
    media: { inPoint: 0, speed: 1 },
    transform: transform(),
    ...extra,
  };
}

/** The file the test sound clips play. */
export const CLIP_FILE: AssetRef = { sha256: 'c'.repeat(64), type: 'mp4', name: 'clip.mp4' };

const AUDIO = { ...CLIP, gainDb: 0, volume: [] } as const;

export function playAudio(
  id: string,
  start: number,
  inPoint: number,
  outPoint: number,
): GameplayAudioClip {
  return {
    id,
    kind: 'gameplayAudio',
    start,
    ...AUDIO,
    volume: [],
    stems: { musicDb: 0, hitsoundsDb: 0, effectsDb: 0 },
    ignoreBeatmapHitsounds: false,
    part: 'play',
    inPoint,
    outPoint,
  };
}

export function song(
  id: string,
  start: number,
  inPoint: number,
  duration: number,
  speed: SongClip['speed'] = 'normal',
): SongClip {
  return { id, kind: 'song', start, ...AUDIO, volume: [], inPoint, duration, speed };
}

export function media(
  id: string,
  start: number,
  duration: number,
  extra: Partial<MediaAudioClip> = {},
): MediaAudioClip {
  return {
    id,
    kind: 'media',
    start,
    ...AUDIO,
    volume: [],
    source: { kind: 'asset', asset: CLIP_FILE },
    inPoint: 0,
    duration,
    stream: 0,
    loop: false,
    speed: 1,
    keepPitch: true,
    ...extra,
  };
}

export function videoTrack(
  id: string,
  clips: VideoClip[],
  extra: Partial<VideoTrack> = {},
): VideoTrack {
  const base = { id, kind: 'video', name: '', group: null, locked: false };
  return {
    ...base,
    disabled: false,
    clips,
    transitions: [],
    ...extra,
  } as VideoTrack;
}

/** A transition: on a clip's `edge` (a clip id), or a join (two ids, `align`). */
export function transition(
  id: string,
  kind: VideoTransition['kind'],
  durationMs: number,
  at: VideoTransition['at'],
): VideoTransition {
  return { id, kind, durationMs, at };
}

export function audioTrack(
  id: string,
  clips: AudioClip[],
  extra: Partial<AudioTrack> = {},
): AudioTrack {
  const base = { id, kind: 'audio', name: '', group: null, locked: false, muted: false };
  return {
    ...base,
    volumeDb: 0,
    clips,
    ...extra,
  } as AudioTrack;
}

export function videoGroup(id: string, extra: Partial<VideoGroup> = {}): VideoGroup {
  return { id, kind: 'video', name: 'Group', collapsed: false, ...extra };
}

export function timeline(extra: Partial<EditTimeline> = {}): EditTimeline {
  return {
    clockRate: 1,
    playExtent: { start: FACTS.play.start, end: FACTS.play.end },
    video: [],
    audio: [],
    groups: [],
    links: [],
    master: { volumeDb: 0, normalize: true, targetLufs: -14 },
    ...extra,
  };
}
