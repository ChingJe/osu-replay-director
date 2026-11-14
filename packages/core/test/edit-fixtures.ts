// Small builders of edit time lines for the tests of `src/edit`.
import { defaultLayout } from '../src/layout/layout.ts';
import type { PlacedElement, VideoLayout } from '../src/layout/layout.ts';
import type { LayoutRect } from '../src/layout/resolution.ts';
import type {
  AudioClip,
  AudioTrack,
  BackgroundClip,
  ClipTransform,
  EditTimeline,
  ElementClip,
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
import type { SavableEntry, TracksSelection } from '../src/edit/preset-tracks-save.ts';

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
    duration,
    inPoint: 0,
  };
  return { ...base, transform: transform(), ...extra } as SceneClip;
}

export function fail(id: string, start: number, duration = 1500): FailClip {
  return { id, kind: 'fail', start, ...CLIP, style: 'freeze', duration, transform: transform() };
}

export function element(
  id: string,
  elementId: string,
  start: number,
  duration: number,
  extra: Partial<ElementClip> = {},
): ElementClip {
  return {
    id,
    kind: 'element',
    start,
    ...CLIP,
    elementId,
    duration,
    replay: null,
    media: { inPoint: 0 },
    transform: transform(),
    ...extra,
  };
}

const AUDIO = { ...CLIP, gainDb: 0, volume: [] } as const;

export function playAudio(
  id: string,
  start: number,
  inPoint: number,
  outPoint: number,
): GameplayAudioClip {
  const stems = { musicDb: 0, hitsoundsDb: 0, effectsDb: 0 };
  return {
    id,
    kind: 'gameplayAudio',
    start,
    ...AUDIO,
    volume: [],
    stems,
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
    source: { kind: 'element', elementId: 'custom-video' },
    inPoint: 0,
    duration,
    stream: 0,
    loop: false,
    ...extra,
  };
}

export function videoTrack(
  id: string,
  clips: VideoClip[],
  extra: Partial<VideoTrack> = {},
): VideoTrack {
  const base = { id, kind: 'video', name: '', group: null, locked: false, hidden: false };
  return {
    ...base,
    disabled: false,
    priority: null,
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
  return { ...base, volumeDb: 0, clips, ...extra } as AudioTrack;
}

export function videoGroup(id: string, extra: Partial<VideoGroup> = {}): VideoGroup {
  return {
    id,
    kind: 'video',
    name: 'Group',
    collapsed: false,
    locked: false,
    hidden: false,
    disabled: false,
    priority: null,
    adjust: {
      pivot: null,
      opacity: { value: 1, keys: [] },
      position: { value: [0, 0], keys: [] },
      scale: { value: 1, keys: [] },
      rotation: { value: 0, keys: [] },
    },
    ...extra,
  };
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

/** An element the user adds, at its defaults. */
export function addedElement(
  id: string,
  type: 'text' | 'image' | 'video' | 'logo',
  extra: Partial<PlacedElement> = {},
): PlacedElement {
  const style = { text: 'plain', image: 'plain', video: 'plain', logo: 'ring' }[type];
  return {
    id,
    type,
    styleId: `builtin:${type}.${style}`,
    options: {},
    rect: { x: 100, y: 100, width: 320, height: 180 },
    anchor: 'auto',
    rotation: 0,
    opacity: 1,
    locked: false,
    name: null,
    visible: true,
    scenes: ['gameplay'],
    ...extra,
  };
}

/** The default layout and a video element `custom-video` (with sound) and a text `custom-text`. */
export function layoutWithMedia(): VideoLayout {
  const layout = defaultLayout();
  layout.elements.push(
    addedElement('custom-video', 'video', { options: { audio: 'mix' } }),
    addedElement('custom-text', 'text'),
  );
  return layout;
}

/** The selection of every track and clip in `entries` (what the save dialog starts with). */
export function fullSelection(entries: readonly SavableEntry[]): TracksSelection {
  const tracks = new Set<string>();
  const clips = new Set<string>();
  for (const entry of entries) {
    for (const track of entry.tracks) {
      tracks.add(track.id);
      for (const clip of track.clips) clips.add(clip.id);
    }
  }
  return { tracks, clips };
}
