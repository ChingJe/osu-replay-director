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
import { clipEnd } from './clips.ts';
import { structureTracks } from './structure-tracks.ts';
import type {
  AudioTrack,
  ClipTransform,
  EditTimeline,
  ElementClip,
  Group,
  Link,
  MediaAudioClip,
  VideoTrack,
} from './edit-timeline.ts';

/** A point of the time line: a point of its structure plus `offset` ms (either way). */
export type ClipAnchor =
  /**
   * The start of the playfield track's first playfield clip; the end of its last playfield clip
   * or failure effect (`gameplayEnd`), or of its last playfield clip alone (`playEnd`: where a
   * failed play stops, before the failure effect; the same as `gameplayEnd` for a passed play).
   */
  | { to: 'gameplayStart' | 'gameplayEnd' | 'playEnd'; offset: number }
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
  'start' | 'duration' | 'replay' | 'player' | 'rows'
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
 * The tracks part: video tracks bottom to top with the places of the background, the playfield
 * and the cards (each exactly once), audio tracks with the gameplay audio's and the cards' music's
 * places (each exactly once), the groups,
 * and the links whose two clips are both saved (sorted by id).
 */
export interface LayoutPresetTracks {
  video: (LayoutPresetVideoTrack | LayoutPresetTrackPlace)[];
  audio: (LayoutPresetAudioTrack | LayoutPresetTrackPlace)[];
  groups: Group[];
  links: Link[];
}

/** The element clips of saved `tracks`, track by track. */
export function savedElementClips(tracks: Readonly<LayoutPresetTracks>): LayoutPresetElementClip[] {
  return tracks.video.flatMap((track) => ('clips' in track ? track.clips : []));
}

/** The points anchors refer to, on one time line; null where the structure is missing. */
export interface TimelineStructure {
  /**
   * The play: from the first playfield clip's start to the end of the last playfield clip or
   * failure effect (`end`); `playEnd` is the end of the last playfield clip alone.
   */
  gameplay: { start: number; end: number; playEnd: number } | null;
  /** The first card of each kind on any video track. */
  scenes: Partial<Record<SceneKind, { start: number; end: number }>>;
  /** The end of the last clip of the background, playfield and cards tracks (0 without one). */
  videoEnd: number;
}

/**
 * The structure of `timeline`: the play is the playfield track's first playfield clip to its last
 * playfield clip or failure effect; a card is the earliest of its kind on any video track; the
 * video ends where the last clip of the structure tracks does (disabled clips count: they keep
 * their place).
 */
export function timelineStructure(timeline: Readonly<EditTimeline>): TimelineStructure {
  const structure: TimelineStructure = { gameplay: null, scenes: {}, videoEnd: 0 };
  const ids = structureTracks(timeline);
  for (const track of timeline.video) {
    const own = [ids.background, ids.playfield, ids.cards].includes(track.id);
    for (const clip of track.clips) {
      const end = clipEnd(clip, timeline.clockRate);
      if (own) structure.videoEnd = Math.max(structure.videoEnd, end);
      if (clip.kind === 'scene') {
        const known = structure.scenes[clip.scene];
        if (known === undefined || clip.start < known.start) {
          structure.scenes[clip.scene] = { start: clip.start, end };
        }
      } else if (track.id === ids.playfield) {
        if (clip.kind === 'playfield') {
          structure.gameplay ??= { start: clip.start, end, playEnd: end };
          structure.gameplay.end = end;
          structure.gameplay.playEnd = end;
        } else if (clip.kind === 'fail' && structure.gameplay !== null) {
          structure.gameplay.end = end;
        }
      }
    }
  }
  return structure;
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

/**
 * The anchors of a clip at `start` of `duration` (video ms) on a time line of `structure`. Its start
 * is anchored to the start of the structure it is in (the gameplay, from its start to the end of
 * the play or its failure effect; or a card); in no structure, to the end of the last one before it
 * (the start of the video when none is). Its end is anchored to the first of these that is within
 * a frame (`frameMs`) of it: where the play stops (`playEnd`), the end of the gameplay, the end of
 * the structure its start is in and of each card after it, in time order, and the end of the
 * video; when none is, the end is kept as a length.
 */
export function anchorsOf(
  structure: Readonly<TimelineStructure>,
  clip: { start: number; duration: number },
  frameMs: number,
): LayoutPresetClipTiming {
  const endsAt = clip.start + clip.duration;
  const candidates = spans(structure);
  const insideAt = candidates.findIndex(
    (span) => clip.start >= span.start && clip.start < span.end,
  );
  let before: (typeof candidates)[number] | null = null;
  if (insideAt < 0) {
    for (const span of candidates) {
      if (span.end <= clip.start && (before === null || span.end > before.end)) before = span;
    }
  }
  let start: ClipAnchor;
  if (insideAt >= 0) {
    const inside = candidates[insideAt]!;
    start = inside.anchor('start', clip.start - inside.start);
  } else if (before === null) {
    start = { to: 'videoStart', offset: clip.start };
  } else {
    start = before.anchor('end', clip.start - before.end);
  }
  const ends: { time: number; anchor: (offset: number) => ClipAnchor }[] = [];
  if (structure.gameplay !== null) {
    ends.push({
      time: structure.gameplay.playEnd,
      anchor: (offset) => ({ to: 'playEnd', offset }),
    });
    ends.push({
      time: structure.gameplay.end,
      anchor: (offset) => ({ to: 'gameplayEnd', offset }),
    });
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
      const span = structure.gameplay;
      if (span === null) return null;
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
