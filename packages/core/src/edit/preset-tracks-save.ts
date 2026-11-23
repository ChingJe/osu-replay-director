/**
 * Saving the tracks of a time line into a layout preset (`layoutPresetTracksOf`), and the tree of what
 * can be saved that the save dialog lists (`savableTree`).
 *
 * What is saved: the element clips and the user's sound clips of the tracks the user ticked, their
 * groups, and the links between two saved clips. The structure tracks (see `structure-tracks.ts`)
 * are saved as places only. A group is a plain folder: it keeps the tracks that are saved, and a
 * group left with one saved track is saved as a plain track. The result is the data of
 * `LayoutPresetTracks`: clip times as anchors.
 *
 * This is in `edit/` and not in `layout-preset/` because the time line's own code uses it and
 * `layout-preset/` builds on `edit/`, never the other way round.
 */

import { copyData } from '../field-checks.ts';
import { ELEMENT_TYPE_INFO } from '../styles/element-types.ts';
import { SEEN_AT_TIMES } from './appearance.ts';
import { clipEnd, clipPlaces } from './clips.ts';
import { elementCategory } from './element-look.ts';
import { restingTransform } from './element-tracks.ts';
import type {
  Animated,
  AudioClip,
  AudioTrack,
  ClipTransform,
  EditTimeline,
  ElementClip,
  Group,
  MediaAudioClip,
  VideoClip,
  VideoTrack,
} from './edit-timeline.ts';
import { cropAt, numberAt, vec2At } from './keyframes.ts';
import { linkOf } from './links.ts';
import type { EditContext } from './ops/timeline-edit.ts';
import { anchorsOf, timelineStructure } from './preset-tracks.ts';
import { playfieldTimeAt } from './replay.ts';
import type {
  LayoutPresetAudioTrack,
  LayoutPresetElementClip,
  LayoutPresetMediaClip,
  LayoutPresetTrackPlace,
  LayoutPresetTracks,
  LayoutPresetVideoTrack,
} from './preset-tracks.ts';
import { clipsOf } from './settle-transitions.ts';
import { replaceableTrack, STRUCTURE_IDS, structureTracks } from './structure-tracks.ts';
import type { StructureTracks } from './structure-tracks.ts';

/** The video tracks that are places in a layout preset, bottom to top of a new time line. */
const VIDEO_ROLES = ['background', 'playfield', 'cards'] as const;

/** The tracks and clips the user ticked to save, by id. A clip is saved when its track is too. */
export interface TracksSelection {
  tracks: ReadonlySet<string>;
  clips: ReadonlySet<string>;
}

/** Every track and clip of `timeline` ticked: what is saved when nothing is left out. */
export function everythingSelected(timeline: Readonly<EditTimeline>): TracksSelection {
  const tracks = [...timeline.video, ...timeline.audio];
  return {
    tracks: new Set(tracks.map((track) => track.id)),
    clips: new Set(tracks.flatMap((track) => track.clips.map((clip) => clip.id))),
  };
}

/** A clip the save dialog lists. */
export interface SavableClip {
  id: string;
  name: string;
  /** Video ms. */
  start: number;
  end: number;
  /** The other clips of its link (saved or not); the link is kept only for the ones saved, and only when two clips or more of it are. */
  partners: { id: string; name: string }[];
}

export interface SavableTrack {
  id: string;
  kind: 'video' | 'audio';
  /** The track's name, else its label (`V3`, `A2`). */
  name: string;
  clips: SavableClip[];
}

/** One line of the save dialog's tree: a group with its tracks, or a track in none. */
export type SavableEntry =
  | {
      group: {
        id: string;
        name: string;
        kind: 'video' | 'audio';
      };
      tracks: SavableTrack[];
    }
  | { group: null; tracks: [SavableTrack] };

/** What the time line shows for a clip, for a list: its name, else what it is of. */
function clipLabel(clip: Readonly<VideoClip | AudioClip>): string {
  if (clip.name !== null && clip.name !== '') return clip.name;
  switch (clip.kind) {
    case 'element':
      return ELEMENT_TYPE_INFO[clip.type].name;
    case 'media':
      return clip.source.asset.name;
    case 'background':
      return 'Background';
    case 'playfield':
      return 'Playfield';
    case 'scene':
      return 'Card';
    case 'fail':
      return 'Failure';
    case 'gameplayAudio':
      return 'Game audio';
    case 'song':
      return 'Song';
  }
}

/**
 * What of `timeline` a layout preset can carry, as the save dialog's tree: the tracks a layout preset
 * replaces (see `replaceableTrack`) with their clips, those of a group under it, from the top of
 * the screen down, video then sound. Structure tracks are not listed.
 */
export function savableTree(timeline: Readonly<EditTimeline>): SavableEntry[] {
  const structure = structureTracks(timeline);
  const places = clipPlaces(timeline);
  const listed = (track: VideoTrack | AudioTrack, index: number): SavableTrack => ({
    id: track.id,
    kind: track.kind,
    name: track.name !== '' ? track.name : `${track.kind === 'video' ? 'V' : 'A'}${index + 1}`,
    clips: (track.clips as (VideoClip | AudioClip)[]).map((clip) => ({
      id: clip.id,
      name: clipLabel(clip),
      start: clip.start,
      end: clipEnd(clip, timeline.clockRate),
      partners: (linkOf(timeline, clip.id)?.clips ?? []).flatMap((id) => {
        const partner = id === clip.id ? undefined : places.get(id)?.clip;
        return partner === undefined ? [] : [{ id, name: clipLabel(partner) }];
      }),
    })),
  });
  const entries: SavableEntry[] = [];
  const screen = [
    ...timeline.video.map((track, index) => ({ track, index })).reverse(),
    ...timeline.audio.map((track, index) => ({ track, index })),
  ];
  const groups = new Map<string, SavableEntry & { group: object }>();
  for (const { track, index } of screen) {
    if (!replaceableTrack(track, structure)) continue;
    const item = listed(track, index);
    const group =
      track.group === null ? undefined : timeline.groups.find((g) => g.id === track.group);
    if (group === undefined) {
      entries.push({ group: null, tracks: [item] });
      continue;
    }
    let entry = groups.get(group.id);
    if (entry === undefined) {
      entry = { group: { id: group.id, name: group.name, kind: group.kind }, tracks: [] };
      groups.set(group.id, entry);
      entries.push(entry);
    }
    entry.tracks.push(item);
  }
  return entries;
}

/** What saving the tracks gave, and what the save dialog tells of it. */
export interface SavedTracks {
  tracks: LayoutPresetTracks;
  /** The groups that are saved as plain tracks, having only one track saved. */
  dissolved: { id: string; name: string }[];
  /** How many links the layout preset does not keep, a saved clip's partner not being saved. */
  droppedLinks: number;
}

export interface SaveTracksInput {
  timeline: Readonly<EditTimeline>;
  selection: TracksSelection;
  /** Whether the keyframes stay; else every property keeps its value where its clip starts. */
  keepKeyframes: boolean;
  /** The project's frame length is the one anchors are rounded to. */
  context: Pick<EditContext, 'frameMs'>;
}

/** `animated` without keys, at the value it has at `at` (in its keys' time). */
function settled<T>(
  animated: Animated<T>,
  valueAt: (a: Animated<T>, at: number) => T,
): Animated<T> {
  return { value: valueAt(animated, 0), keys: [] };
}

function settledTransform(transform: Readonly<ClipTransform>): ClipTransform {
  return {
    rect: transform.rect === null ? null : { ...transform.rect },
    position: settled(transform.position, vec2At),
    scale: settled(transform.scale, numberAt),
    rotation: settled(transform.rotation, numberAt),
    opacity: settled(transform.opacity, numberAt),
    crop: settled(transform.crop, cropAt),
  };
}

/**
 * Puts the places of the structure's video tracks that `video` lacks (`structure` says which)
 * where a new time line has them, bottom to top: the background first, the playfield over it, the
 * cards over the playfield and the elements of the skin, the game and the application, under the
 * user's own (text, pictures, videos).
 */
function placeMissingRoles(
  video: LayoutPresetTracks['video'],
  structure: Readonly<StructureTracks>,
  placeOf: (role: LayoutPresetTrackPlace['role'], id: string | null) => LayoutPresetTrackPlace,
): void {
  const indexOfRole = (role: string): number =>
    video.findIndex((entry) => 'role' in entry && entry.role === role);
  /** Whether the entry is a saved track of the user's own elements. */
  const isOverlay = (entry: LayoutPresetTracks['video'][number]): boolean =>
    !('role' in entry) && entry.clips.some((clip) => elementCategory(clip) === 'overlays');
  for (const role of VIDEO_ROLES) {
    if (structure[role] !== null) continue;
    let at = 0;
    if (role !== 'background') {
      const below = indexOfRole(role === 'cards' ? 'playfield' : 'background');
      const fallback = indexOfRole('background');
      at = (below >= 0 ? below : fallback) + 1;
      if (role === 'cards') {
        while (at < video.length && !('role' in video[at]!) && !isOverlay(video[at]!)) at++;
      }
    }
    const missing = placeOf(role, null);
    if (role === 'playfield') missing.transform = restingTransform();
    video.splice(at, 0, missing);
  }
}

/** The tracks part of a layout preset from `input.timeline`: see the module's notes. */
export function layoutPresetTracksOf(input: SaveTracksInput): SavedTracks {
  const { timeline, selection, keepKeyframes, context } = input;
  const structure = structureTracks(timeline);
  const saved = new Set<string>();
  for (const track of [...timeline.video, ...timeline.audio]) {
    if (selection.tracks.has(track.id) && replaceableTrack(track, structure)) saved.add(track.id);
  }
  const wasSaved = (clip: { id: string }, track: { id: string }): boolean =>
    saved.has(track.id) && selection.clips.has(clip.id);

  // The group each saved track is saved in: its own, unless it is the only saved track of the
  // group, which is then saved as a plain track.
  const groupOf = new Map<string, string | null>();
  const dissolved: SavedTracks['dissolved'] = [];
  for (const group of timeline.groups) {
    const members = (group.kind === 'video' ? timeline.video : timeline.audio).filter(
      (track) => track.group === group.id && saved.has(track.id),
    );
    if (members.length === 1) dissolved.push({ id: group.id, name: group.name });
    for (const track of members) groupOf.set(track.id, members.length === 1 ? null : group.id);
  }

  const rate = timeline.clockRate;
  const where = timelineStructure(timeline);
  const timingOf = (clip: VideoClip | AudioClip) =>
    anchorsOf(where, { start: clip.start, end: clipEnd(clip, rate) }, context.frameMs);
  const savedIds = new Set<string>();

  const trackOf = <T extends VideoTrack | AudioTrack>(track: T) => ({
    id: track.id,
    name: track.name,
    group: groupOf.get(track.id) ?? null,
    locked: track.locked,
  });

  const placeOf = (
    role: LayoutPresetTrackPlace['role'],
    id: string | null,
  ): LayoutPresetTrackPlace => ({
    role,
    id: id ?? STRUCTURE_IDS[role],
  });
  const video: LayoutPresetTracks['video'] = [];
  for (const track of timeline.video) {
    const role = VIDEO_ROLES.find((entry) => structure[entry] === track.id);
    if (role !== undefined) {
      const place = placeOf(role, track.id);
      // The playfield's place carries the look of its clips: their first one's transform.
      const first =
        role === 'playfield' ? track.clips.find((c) => c.kind === 'playfield') : undefined;
      if (first !== undefined) {
        place.transform = keepKeyframes ? first.transform : settledTransform(first.transform);
      }
      video.push(place);
      continue;
    }
    if (!saved.has(track.id)) continue;
    // What is seen only at times (the skip button, the countdown) is saved as the fact that the
    // track has it: one clip over the whole play, cut to the times of the play it is laid on.
    const wholePlay = new Set<string>();
    const clips = track.clips.flatMap((clip): LayoutPresetElementClip[] => {
      if (clip.kind !== 'element' || !wasSaved(clip, track)) return [];
      const seenAtTimes = SEEN_AT_TIMES.includes(clip.type) && clip.replay !== null;
      if (seenAtTimes && where.gameplay !== null) {
        if (wholePlay.has(clip.type)) return [];
        wholePlay.add(clip.type);
      }
      savedIds.add(clip.id);
      const { start: _start, duration: _duration, ...rest } = clip as ElementClip;
      return [
        {
          ...rest,
          replay:
            clip.replay === null
              ? null
              : {
                  offset:
                    clip.replay.inPoint -
                    (playfieldTimeAt(timeline, clip.start) ?? timeline.playExtent.start),
                },
          transform: keepKeyframes ? clip.transform : settledTransform(clip.transform),
          timing:
            seenAtTimes && where.gameplay !== null
              ? {
                  start: { to: 'gameplayStart', offset: 0 },
                  end: { to: 'playEnd', offset: 0 },
                }
              : timingOf(clip),
        },
      ];
    });
    // The transitions between saved clips only.
    const keptIds = new Set(clips.map((clip) => clip.id));
    const out: LayoutPresetVideoTrack = {
      ...trackOf(track),
      kind: 'video',
      disabled: track.disabled,
      clips,
      transitions: track.transitions.filter((transition) =>
        clipsOf(transition.at).every((id) => keptIds.has(id)),
      ),
    };
    video.push(out);
  }
  // A structure track the time line lacks goes where a new time line has it, never at the bottom
  // (cards under the background would be hidden by it).
  placeMissingRoles(video, structure, placeOf);

  const audio: LayoutPresetTracks['audio'] = [];
  for (const track of timeline.audio) {
    if (track.id === structure.gameplayAudio) {
      audio.push(placeOf('gameplayAudio', track.id));
      continue;
    }
    if (track.id === structure.cardMusic) {
      audio.push(placeOf('cardMusic', track.id));
      continue;
    }
    if (!saved.has(track.id)) continue;
    const clips = track.clips.flatMap((clip): LayoutPresetMediaClip[] => {
      if (clip.kind !== 'media' || !wasSaved(clip, track)) return [];
      savedIds.add(clip.id);
      const { start: _start, duration: _duration, ...rest } = clip as MediaAudioClip;
      return [{ ...rest, timing: timingOf(clip) }];
    });
    const out: LayoutPresetAudioTrack = {
      ...trackOf(track),
      kind: 'audio',
      muted: track.muted,
      volumeDb: track.volumeDb,
      stems: { ...track.stems },
      clips,
    };
    audio.push(out);
  }
  if (structure.cardMusic === null) audio.unshift(placeOf('cardMusic', null));
  if (structure.gameplayAudio === null) audio.unshift(placeOf('gameplayAudio', null));

  const kept = new Set([...video, ...audio].flatMap((entry) => ('group' in entry ? [entry] : [])));
  const groups: Group[] = [];
  for (const group of timeline.groups) {
    if ([...kept].some((track) => track.group === group.id)) groups.push(copyData(group));
  }

  // A link is saved with the clips of it that are saved, when that is two or more.
  let droppedLinks = 0;
  const links = timeline.links.flatMap((link) => {
    const saved = link.clips.filter((id) => savedIds.has(id));
    if (saved.length === 1) droppedLinks++;
    return saved.length >= 2 ? [{ ...link, clips: saved }] : [];
  });

  const tracks: LayoutPresetTracks = copyData({ video, audio, groups, links });
  return { tracks, dissolved, droppedLinks };
}
