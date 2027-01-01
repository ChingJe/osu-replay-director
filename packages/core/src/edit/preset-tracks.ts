/**
 * The tracks part of a layout preset: the groups, the element and sound tracks, their clips and
 * the links between them, saved so that they can be laid on another play. Clips belonging to one
 * play (gameplay, cards, failure effects, gameplay audio, songs) are not saved: the time line rules
 * lay them out again. So a saved clip's times are **anchors**: points of the time line's structure
 * (the play, a card, the video's start or end) plus an offset, found again on another play.
 *
 * This is in `edit/` and not in `layout-presets/` because the time line's own code uses it and
 * `layout-presets/` builds on `edit/`, never the other way round.
 */

import type { SceneKind } from '../scene-kinds.ts';
import { clipEnd, TIME_EPSILON } from './clips.ts';
import { structureTracks } from './structure-tracks.ts';
import type {
  AudioTrack,
  ClipTransform,
  EditTimeline,
  ElementClip,
  Group,
  Link,
  MediaAudioClip,
  OtherPlay,
  VideoTrack,
} from './edit-timeline.ts';
import { playOf } from './plays.ts';
import type { PlayNumber } from './plays.ts';

/** A point of the time line: a point of its structure plus `offset` ms (either way). */
export type ClipAnchor =
  /**
   * The first playfield clip's start; the end of the last one, without (`playEnd`) and with the
   * failure effect after it. Of two plays the first start and the last end; with `play`, its own.
   */
  | { to: 'gameplayStart' | 'gameplayEnd' | 'playEnd'; play?: PlayNumber; offset: number }
  /** The start or end of the first card of `scene` on any video track. */
  | { to: 'sceneStart' | 'sceneEnd'; scene: SceneKind; offset: number }
  /** The video's start (0), or the end of the structure's last clip. */
  | { to: 'videoStart' | 'videoEnd'; offset: number };

/** Where a saved clip is: its start, and its end as an anchor (stretching with the structure) or a length. */
export interface LayoutPresetClipTiming {
  start: ClipAnchor;
  end: ClipAnchor | { duration: number };
}

/**
 * A saved element clip: as on the time line, its start and length given by `timing`. What it
 * reads of the replay is saved as an offset: how far its in-point is from the replay time the
 * playfield shows where the clip starts (0 for a HUD that is level with the playfield, the usual
 * case), so that a HUD the user put out of step stays out of step on another replay. Null: it
 * shows the result.
 */
export type LayoutPresetElementClip = Omit<
  ElementClip,
  'start' | 'duration' | 'replay' | 'player' | 'beatmap' | 'rows'
> & {
  replay: { offset: number } | null;
  timing: LayoutPresetClipTiming;
  /**
   * The name of the skin whose mod icons the clip draws; absent: text badges. A layout preset
   * names the skin and never keeps its library id (the library of another computer has other
   * ids); `withSkinIds` turns the name into the id of the skin of this library before the clips
   * are laid, which is the only time a saved clip has a `skinId`.
   */
  skinName?: string;
};
/** A saved sound clip of the user (a file, or a video's sound), timed by `timing`. */
export type LayoutPresetMediaClip = Omit<MediaAudioClip, 'start' | 'duration'> & {
  timing: LayoutPresetClipTiming;
};

/**
 * Where one of the tracks every new time line has is, among the saved ones: the background, the
 * playfield, the cards, the gameplay audio, the cards' music. Their clips are not saved; `id` is
 * the id the track had.
 */
export interface LayoutPresetTrackPlace {
  role: 'background' | 'playfield' | 'cards' | 'gameplayAudio' | 'cardMusic';
  id: string;
  /** Only on a place of the playfield or of the gameplay audio: the play whose it is; absent: the first. */
  play?: OtherPlay;
  /**
   * Only on the playfield's place: the transform (place, scale, keyframes…) of the playfield's
   * clips, from the first playfield clip of the track it was saved from.
   */
  transform?: ClipTransform;
}

/** A saved video track: its transitions are the ones between its saved clips (by their saved ids). */
export type LayoutPresetVideoTrack = Omit<VideoTrack, 'clips'> & {
  clips: LayoutPresetElementClip[];
};
export type LayoutPresetAudioTrack = Omit<AudioTrack, 'clips'> & { clips: LayoutPresetMediaClip[] };

/**
 * The tracks part, video tracks bottom to top, with each place of the structure exactly once (of two
 * plays, the playfield's and the gameplay audio's once for each).
 */
export interface LayoutPresetTracks {
  video: (LayoutPresetVideoTrack | LayoutPresetTrackPlace)[];
  audio: (LayoutPresetAudioTrack | LayoutPresetTrackPlace)[];
  groups: Group[];
  links: Link[];
}

/** The place of the playfield of `play` in saved `tracks`. */
export function playfieldPlaceOf(
  tracks: Readonly<LayoutPresetTracks>,
  play: PlayNumber,
): LayoutPresetTrackPlace | undefined {
  return tracks.video.find(
    (entry): entry is LayoutPresetTrackPlace =>
      'role' in entry && entry.role === 'playfield' && (entry.play ?? 1) === play,
  );
}

/** The element clips of saved `tracks`, track by track. */
export function savedElementClips(tracks: Readonly<LayoutPresetTracks>): LayoutPresetElementClip[] {
  return tracks.video.flatMap((track) => ('clips' in track ? track.clips : []));
}

/** From the first playfield clip's start to the end of the last one (`playEnd`), and of the failure effect after it. */
interface PlaySpan {
  start: number;
  end: number;
  playEnd: number;
}

/** The points anchors refer to, on one time line; null where the structure is missing. */
export interface TimelineStructure {
  /** Of two plays, from the first start to the last end. */
  gameplay: PlaySpan | null;
  /** Each of two plays alone; absent for one. */
  plays?: Readonly<Record<PlayNumber, PlaySpan | null>>;
  /** The first card of each kind on any video track. */
  scenes: Partial<Record<SceneKind, { start: number; end: number }>>;
  /** The end of the last clip of the background, playfield and cards tracks (0 without one). */
  videoEnd: number;
}

/**
 * The structure of `timeline`: a play is what the playfield tracks have of it; a card is the
 * earliest of its kind on any video track; the video ends where the last clip of the structure
 * tracks does. Disabled clips count: they keep their place.
 */
export function timelineStructure(timeline: Readonly<EditTimeline>): TimelineStructure {
  const scenes: TimelineStructure['scenes'] = {};
  let videoEnd = 0;
  const spans = new Map<PlayNumber, PlaySpan>();
  const ids = structureTracks(timeline);
  const playfields = [ids.playfield, ids.secondPlayfield];
  for (const track of timeline.video) {
    const own = [ids.background, ...playfields, ids.cards].includes(track.id);
    for (const clip of track.clips) {
      const end = clipEnd(clip, timeline.clockRate);
      if (own) videoEnd = Math.max(videoEnd, end);
      if (clip.kind === 'scene') {
        const known = scenes[clip.scene];
        if (known === undefined || clip.start < known.start) {
          scenes[clip.scene] = { start: clip.start, end };
        }
      } else if (playfields.includes(track.id)) {
        const play = playOf(clip);
        const span = spans.get(play);
        if (clip.kind === 'playfield') {
          spans.set(play, { start: span?.start ?? clip.start, end, playEnd: end });
        } else if (clip.kind === 'fail' && span !== undefined) span.end = end;
      }
    }
  }
  const [first = null, second = null] = ([1, 2] as const).map((play) => spans.get(play) ?? null);
  return {
    gameplay: together(first, second),
    ...(timeline.others === undefined ? {} : { plays: { 1: first, 2: second } }),
    scenes,
    videoEnd,
  };
}

function together(a: PlaySpan | null, b: PlaySpan | null): PlaySpan | null {
  if (a === null || b === null) return a ?? b;
  return {
    start: Math.min(a.start, b.start),
    end: Math.max(a.end, b.end),
    playEnd: Math.max(a.playEnd, b.playEnd),
  };
}

/** The structures a start can be in, in time order: the gameplay and the cards. */
function spans(structure: Readonly<TimelineStructure>) {
  const list: {
    start: number;
    end: number;
    anchor: (edge: 'start' | 'end', offset: number) => ClipAnchor;
  }[] = [];
  if (structure.gameplay !== null) {
    list.push({
      start: structure.gameplay.start,
      end: structure.gameplay.end,
      anchor: (edge, offset) => ({
        to: edge === 'start' ? 'gameplayStart' : 'gameplayEnd',
        offset,
      }),
    });
  }
  const scenes = Object.entries(structure.scenes) as [SceneKind, { start: number; end: number }][];
  for (const [scene, span] of scenes) {
    list.push({
      ...span,
      anchor: (edge, offset) => ({
        to: edge === 'start' ? 'sceneStart' : 'sceneEnd',
        scene,
        offset,
      }),
    });
  }
  return list.sort((a, b) => a.start - b.start);
}

/** A start in `inside`, else after the last of `candidates` that ended before it. */
function startAmong(
  candidates: ReturnType<typeof spans>,
  inside: ReturnType<typeof spans>[number] | undefined,
  start: number,
): ClipAnchor {
  if (inside !== undefined) return inside.anchor('start', start - inside.start);
  let before: ReturnType<typeof spans>[number] | null = null;
  for (const span of candidates) {
    if (span.end <= start && (before === null || span.end > before.end)) before = span;
  }
  return before === null
    ? { to: 'videoStart', offset: start }
    : before.anchor('end', start - before.end);
}

/**
 * Where a clip of `play` starts that does so with its play alone, or after it while the other goes
 * on; null for one timed as the clips of both are, as most are: plays side by side share the clock
 * of the beatmap, and the pieces of a clip that was cut must still meet on another play.
 */
function startOfOnePlay(
  { gameplay, plays }: Readonly<TimelineStructure>,
  play: PlayNumber | null,
  start: number,
  frameMs: number,
): ClipAnchor | null {
  const own = play === null ? null : plays?.[play];
  if (play === null || own == null || gameplay === null) return null;
  const alone = (point: 'start' | 'playEnd'): boolean =>
    Math.abs(own[point] - gameplay[point]) > frameMs;
  if (alone('start') && Math.abs(start - own.start) <= frameMs) {
    return { to: 'gameplayStart', play, offset: start - own.start };
  }
  if (!alone('playEnd') || start < own.playEnd - TIME_EPSILON || start >= gameplay.playEnd) {
    return null;
  }
  const [to, from] =
    start < own.end - TIME_EPSILON
      ? (['playEnd', own.playEnd] as const)
      : (['gameplayEnd', own.end] as const);
  return { to, play, offset: start - from };
}

/**
 * Where `clip` is in `structure`. `play`: the one it is of in a video of two; null for one of both
 * or of none. A point that is both plays' is taken as both's, so that what lasts as long as the
 * video of two does so on other plays.
 */
export function anchorsOf(
  structure: Readonly<TimelineStructure>,
  clip: { start: number; duration: number },
  frameMs: number,
  play: PlayNumber | null = null,
): LayoutPresetClipTiming {
  const endsAt = clip.start + clip.duration;
  const candidates = spans(structure);
  const insideAt = candidates.findIndex(
    (span) => clip.start >= span.start && clip.start < span.end,
  );
  const start =
    startOfOnePlay(structure, play, clip.start, frameMs) ??
    startAmong(candidates, candidates[insideAt], clip.start);
  const ends: { time: number; anchor: (offset: number) => ClipAnchor }[] = [];
  const both = [structure.gameplay, {}] as const;
  const one = play === null ? [] : ([[structure.plays?.[play], { play }]] as const);
  for (const [span, its] of [both, ...one]) {
    if (span == null) continue;
    ends.push({ time: span.playEnd, anchor: (offset) => ({ to: 'playEnd', ...its, offset }) });
    ends.push({ time: span.end, anchor: (offset) => ({ to: 'gameplayEnd', ...its, offset }) });
  }
  for (const span of insideAt >= 0 ? candidates.slice(insideAt) : candidates) {
    if (insideAt < 0 && span.start < clip.start) continue;
    ends.push({ time: span.end, anchor: (offset) => span.anchor('end', offset) });
  }
  ends.push({ time: structure.videoEnd, anchor: (offset) => ({ to: 'videoEnd', offset }) });
  for (const end of ends) {
    if (Math.abs(endsAt - end.time) <= frameMs) {
      return { start, end: end.anchor(endsAt - end.time) };
    }
  }
  // The clip's own length, not `endsAt - clip.start`: that can be short of it by the last bit, and then
  // a clip of the least length, or one its fades fill, is not one a layout preset can have.
  return { start, end: { duration: clip.duration } };
}

/** The video time of `anchor` on a time line of `structure`; null when its structure is missing. */
function anchorTime(
  structure: Readonly<TimelineStructure>,
  anchor: Readonly<ClipAnchor>,
): number | null {
  switch (anchor.to) {
    case 'videoStart':
      return anchor.offset;
    case 'videoEnd':
      return structure.videoEnd + anchor.offset;
    case 'gameplayStart':
    case 'gameplayEnd':
    case 'playEnd': {
      const span = anchor.play === undefined ? structure.gameplay : structure.plays?.[anchor.play];
      if (span == null) return null;
      const at =
        anchor.to === 'gameplayStart'
          ? span.start
          : anchor.to === 'playEnd'
            ? span.playEnd
            : span.end;
      return at + anchor.offset;
    }
    case 'sceneStart':
    case 'sceneEnd': {
      const span = structure.scenes[anchor.scene];
      if (span === undefined) return null;
      return (anchor.to === 'sceneStart' ? span.start : span.end) + anchor.offset;
    }
  }
}

/**
 * Where a saved clip goes on a time line of `structure`: its start and end, video ms; null when a
 * structure it is anchored to is missing (the time line has no such card, say). The end can come
 * out before the start, or the start before 0, when the structure is shorter: placing it is the
 * caller's.
 */
export function resolveAnchors(
  structure: Readonly<TimelineStructure>,
  timing: Readonly<LayoutPresetClipTiming>,
): { start: number; end: number } | null {
  const start = anchorTime(structure, timing.start);
  if (start === null) return null;
  const end =
    'duration' in timing.end ? start + timing.end.duration : anchorTime(structure, timing.end);
  return end === null ? null : { start, end };
}
