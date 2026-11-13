/**
 * Saving the tracks of a time line into a layout preset (`layoutPresetTracksOf`), and the tree of what
 * can be saved that the save dialog lists (`savableTree`).
 *
 * What is saved: the element clips and the user's sound clips of the tracks the user ticked, their
 * groups, and the links between two saved clips. The structure tracks (see `structure-tracks.ts`)
 * are saved as places only. A track that leaves its group because it was not ticked is taken out
 * the way the time line's own edit takes it out, so the tracks that stay keep the picture they
 * had (the group's adjustment is baked into a track that is saved alone, and the group's pivot
 * is made up for). The result is the data of `LayoutPresetTracks`: clip times as anchors, group keys
 * relative to an anchor.
 *
 * This is in `edit/` and not in `layout-preset/` because the time line's own code uses it and
 * `layout-preset/` builds on `edit/`, never the other way round.
 */

import { copyData } from '../field-checks.ts';
import type { VideoLayout } from '../layout/layout.ts';
import { ELEMENT_TYPE_INFO } from '../styles/element-types.ts';
import { clipEnd, clipPlaces } from './clips.ts';
import { elementCategory } from './element-tracks.ts';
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
import { applyEdit } from './ops/apply-edit.ts';
import type { EditContext, TimelineEdit } from './ops/timeline-edit.ts';
import { anchorsOf, timelineStructure } from './preset-tracks.ts';
import { playfieldTimeAt } from './replay.ts';
import type {
  ClipAnchor,
  LayoutPresetAudioTrack,
  LayoutPresetElementClip,
  LayoutPresetGroup,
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

/** A clip the save dialog lists. */
export interface SavableClip {
  id: string;
  name: string;
  /** Video ms. */
  start: number;
  end: number;
  /** The layout element it shows or plays the file of; null for a sound file. */
  elementId: string | null;
  /** The clip linked to it (saved or not); the link is kept only when both are saved. */
  partner: { id: string; name: string } | null;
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
        /** Whether it scales or turns its tracks (so that its pivot matters to what they show). */
        turns: boolean;
      };
      tracks: SavableTrack[];
    }
  | { group: null; tracks: [SavableTrack] };

function elementName(layout: Readonly<VideoLayout>, elementId: string): string {
  const element = layout.elements.find((entry) => entry.id === elementId);
  return (
    element?.name ?? (element === undefined ? elementId : ELEMENT_TYPE_INFO[element.type].name)
  );
}

/** What the time line shows for a clip, for a list: its name, else what it is of. */
function clipLabel(clip: Readonly<VideoClip | AudioClip>, layout: Readonly<VideoLayout>): string {
  if (clip.name !== null && clip.name !== '') return clip.name;
  switch (clip.kind) {
    case 'element':
      return elementName(layout, clip.elementId);
    case 'media':
      return clip.source.kind === 'asset'
        ? clip.source.asset.name
        : `${elementName(layout, clip.source.elementId)} sound`;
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

/** The element a clip shows, or plays the file of; null for none. */
function elementOf(clip: Readonly<VideoClip | AudioClip>): string | null {
  if (clip.kind === 'element') return clip.elementId;
  if (clip.kind === 'media' && clip.source.kind === 'element') return clip.source.elementId;
  return null;
}

/**
 * What of `timeline` a layout preset can carry, as the save dialog's tree: the tracks a layout preset
 * replaces (see `replaceableTrack`) with their clips, those of a group under it, from the top of
 * the screen down, video then sound. Structure tracks are not listed.
 */
export function savableTree(
  timeline: Readonly<EditTimeline>,
  layout: Readonly<VideoLayout>,
): SavableEntry[] {
  const structure = structureTracks(timeline);
  const places = clipPlaces(timeline);
  const partners = new Map<string, string>();
  for (const link of timeline.links) {
    partners.set(link.video, link.audio);
    partners.set(link.audio, link.video);
  }
  const listed = (track: VideoTrack | AudioTrack, index: number): SavableTrack => ({
    id: track.id,
    kind: track.kind,
    name: track.name !== '' ? track.name : `${track.kind === 'video' ? 'V' : 'A'}${index + 1}`,
    clips: (track.clips as (VideoClip | AudioClip)[]).map((clip) => {
      const other = partners.get(clip.id);
      const partner = other === undefined ? undefined : places.get(other)?.clip;
      return {
        id: clip.id,
        name: clipLabel(clip, layout),
        start: clip.start,
        end: clipEnd(clip, timeline.clockRate),
        elementId: elementOf(clip),
        partner:
          other === undefined || partner === undefined
            ? null
            : { id: other, name: clipLabel(partner, layout) },
      };
    }),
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
      const turns =
        group.kind === 'video' &&
        [group.adjust.scale, group.adjust.rotation].some(
          (property, index) => property.keys.length > 0 || property.value !== (index === 0 ? 1 : 0),
        );
      entry = {
        group: { id: group.id, name: group.name, kind: group.kind, turns },
        tracks: [],
      };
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

export type SaveTracksResult = ({ ok: true } & SavedTracks) | { ok: false; reason: string };

export interface SaveTracksInput {
  timeline: Readonly<EditTimeline>;
  layout: Readonly<VideoLayout>;
  selection: TracksSelection;
  /** Whether the keyframes stay; else every property keeps its value where its clip starts. */
  keepKeyframes: boolean;
  /** As for `applyEdit`: the frame length, and the boxes of clips whose `rect` is null. */
  context: EditContext;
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
 * A group's adjustment for the layout preset: keyframes in ms from `from` (the video time of the
 * group's first saved clip), or without keys the value at `from`. Whether any key is left.
 */
function groupAdjust(
  group: Readonly<Group>,
  from: number,
  keep: boolean,
): { group: Group; keyed: boolean } {
  const copy = copyData(group);
  let keyed = false;
  const settle = <T>(
    animated: Animated<T>,
    valueAt: (a: Animated<T>, at: number) => T,
  ): Animated<T> => {
    if (animated.keys.length === 0) return animated;
    if (!keep) return { value: valueAt(animated, from), keys: [] };
    keyed = true;
    return { ...animated, keys: animated.keys.map((key) => ({ ...key, at: key.at - from })) };
  };
  if (copy.kind === 'video') {
    const { adjust } = copy;
    adjust.opacity = settle(adjust.opacity, numberAt);
    adjust.position = settle(adjust.position, vec2At);
    adjust.scale = settle(adjust.scale, numberAt);
    adjust.rotation = settle(adjust.rotation, numberAt);
  } else {
    copy.adjust.volumeDb = settle(copy.adjust.volumeDb, numberAt);
  }
  return { group: copy, keyed };
}

function fail(reason: string): { ok: false; reason: string } {
  return { ok: false, reason };
}

/**
 * Puts the places of the structure's video tracks that `video` lacks (`structure` says which)
 * where a new time line has them, bottom to top: the background first, the playfield over it, the
 * cards over the playfield and the elements of the skin, the game and the application, under the
 * user's own (text, pictures, videos, logos).
 */
function placeMissingRoles(
  video: LayoutPresetTracks['video'],
  structure: Readonly<StructureTracks>,
  layout: Readonly<VideoLayout>,
  placeOf: (role: LayoutPresetTrackPlace['role'], id: string | null) => LayoutPresetTrackPlace,
): void {
  const categories = new Map(layout.elements.map((el) => [el.id, elementCategory(el)]));
  const indexOfRole = (role: string): number =>
    video.findIndex((entry) => 'role' in entry && entry.role === role);
  /** Whether the entry is a saved track of the user's own elements. */
  const isOverlay = (entry: LayoutPresetTracks['video'][number]): boolean =>
    !('role' in entry) &&
    entry.clips.some(
      (clip) => clip.kind === 'element' && categories.get(clip.elementId) === 'overlays',
    );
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
    video.splice(at, 0, placeOf(role, null));
  }
}

/**
 * The tracks part of a layout preset from `input.timeline`: see the module's notes. Fails (with the
 * reason) when a track that leaves a group cannot be taken out the way an edit would (a group
 * animation too long to bake, a box not known for a clip).
 */
export function layoutPresetTracksOf(input: SaveTracksInput): SaveTracksResult {
  const { timeline, layout, selection, keepKeyframes, context } = input;
  const structure = structureTracks(timeline);
  const saved = new Set<string>();
  for (const track of [...timeline.video, ...timeline.audio]) {
    if (selection.tracks.has(track.id) && replaceableTrack(track, structure)) saved.add(track.id);
  }
  const wasSaved = (clip: { id: string }, track: { id: string }): boolean =>
    saved.has(track.id) && selection.clips.has(clip.id);

  // Take the tracks that are not saved out of their groups, the way an edit does, so that the
  // saved tracks keep their picture; the group of a single saved track goes with it.
  //
  // Only whole tracks are made up for. An automatic pivot is the centre of the boxes of the
  // clips on the picture at each frame, so a clip left out of a saved track moves the pivot in the
  // frames it was in, and what is left shifts there if the group scales or turns. Taking such a
  // clip out of the work copy first would need the compensation for every frame it covers; the
  // save dialog says so instead (a group that turns, with a clip left out).
  let work = copyData(timeline) as EditTimeline;
  const lockedGroups = new Map(timeline.groups.map((group) => [group.id, group.locked]));
  const lockedTracks = new Map(
    [...timeline.video, ...timeline.audio].map((track) => [track.id, track.locked]),
  );
  for (const group of work.groups) group.locked = false;
  for (const track of [...work.video, ...work.audio]) track.locked = false;
  const dissolved: SavedTracks['dissolved'] = [];
  try {
    for (const group of timeline.groups) {
      const members = (group.kind === 'video' ? work.video : work.audio).filter(
        (track) => track.group === group.id,
      );
      const staying = members.filter((track) => saved.has(track.id));
      if (staying.length === 0) continue;
      const list = (): readonly unknown[] => (group.kind === 'video' ? work.video : work.audio);
      for (const track of members.filter((entry) => !saved.has(entry.id))) {
        // To the end of the list: out of the group, and not into another.
        const edit: TimelineEdit = {
          op: 'moveTracks',
          tracks: [track.id],
          index: list().length - 1,
          group: null,
        };
        const result = applyEdit(work, layout, edit, context);
        if (!result.ok) return fail(`‘${group.name}’ cannot be saved: ${result.reason}`);
        work = result.timeline;
      }
      if (staying.length === 1) {
        const result = applyEdit(work, layout, { op: 'ungroup', group: group.id }, context);
        if (!result.ok) return fail(`‘${group.name}’ cannot be saved: ${result.reason}`);
        work = result.timeline;
      }
      if (staying.length === 1) dissolved.push({ id: group.id, name: group.name });
    }
  } catch (error) {
    if (error instanceof RangeError) return fail(`The tracks cannot be saved: ${error.message}`);
    throw error;
  }

  const rate = timeline.clockRate;
  const where = timelineStructure(timeline);
  const timingOf = (clip: VideoClip | AudioClip) =>
    anchorsOf(where, { start: clip.start, end: clipEnd(clip, rate) }, context.frameMs);
  const savedIds = new Set<string>();
  const firstStart = new Map<string, number>();

  const trackOf = <T extends VideoTrack | AudioTrack>(track: T) => {
    const original = [...timeline.video, ...timeline.audio].find((entry) => entry.id === track.id)!;
    const lockedByGroup =
      original.group !== null && track.group === null && lockedGroups.get(original.group) === true;
    return {
      id: track.id,
      name: track.name,
      group: track.group,
      locked: lockedTracks.get(track.id) === true || lockedByGroup,
    };
  };

  const placeOf = (
    role: LayoutPresetTrackPlace['role'],
    id: string | null,
  ): LayoutPresetTrackPlace => ({
    role,
    id: id ?? STRUCTURE_IDS[role],
  });
  const video: LayoutPresetTracks['video'] = [];
  for (const track of work.video) {
    const role = VIDEO_ROLES.find((entry) => structure[entry] === track.id);
    if (role !== undefined) {
      video.push(placeOf(role, track.id));
      continue;
    }
    if (!saved.has(track.id)) continue;
    const clips = track.clips.flatMap((clip): LayoutPresetElementClip[] => {
      if (clip.kind !== 'element' || !wasSaved(clip, track)) return [];
      savedIds.add(clip.id);
      firstStart.set(track.id, Math.min(firstStart.get(track.id) ?? Infinity, clip.start));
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
          timing: timingOf(clip),
        },
      ];
    });
    // The transitions between saved clips only.
    const keptIds = new Set(clips.map((clip) => clip.id));
    const out: LayoutPresetVideoTrack = {
      ...trackOf(track),
      kind: 'video',
      hidden: track.hidden,
      disabled: track.disabled,
      priority: track.priority,
      clips,
      transitions: track.transitions.filter((transition) =>
        clipsOf(transition.at).every((id) => keptIds.has(id)),
      ),
    };
    video.push(out);
  }
  // A structure track the time line lacks goes where a new time line has it, never at the bottom
  // (cards under the background would be hidden by it).
  placeMissingRoles(video, structure, layout, placeOf);

  const audio: LayoutPresetTracks['audio'] = [];
  for (const track of work.audio) {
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
      firstStart.set(track.id, Math.min(firstStart.get(track.id) ?? Infinity, clip.start));
      const { start: _start, duration: _duration, ...rest } = clip as MediaAudioClip;
      return [{ ...rest, timing: timingOf(clip) }];
    });
    const out: LayoutPresetAudioTrack = {
      ...trackOf(track),
      kind: 'audio',
      muted: track.muted,
      volumeDb: track.volumeDb,
      clips,
    };
    audio.push(out);
  }
  if (structure.cardMusic === null) audio.unshift(placeOf('cardMusic', null));
  if (structure.gameplayAudio === null) audio.unshift(placeOf('gameplayAudio', null));

  const kept = new Set([...video, ...audio].flatMap((entry) => ('group' in entry ? [entry] : [])));
  const groups: LayoutPresetGroup[] = [];
  for (const group of work.groups) {
    const members = [...kept].filter((track) => track.group === group.id);
    if (members.length === 0) continue;
    const starts = members.flatMap((track) => {
      const start = firstStart.get(track.id);
      return start === undefined ? [] : [start];
    });
    const from = starts.length === 0 ? 0 : Math.min(...starts);
    const { group: adjusted, keyed } = groupAdjust(group, from, keepKeyframes);
    adjusted.locked = lockedGroups.get(group.id) === true;
    const keysFrom: ClipAnchor | null = keyed
      ? anchorsOf(where, { start: from, end: from + context.frameMs }, context.frameMs).start
      : null;
    groups.push({ ...adjusted, keysFrom } as LayoutPresetGroup);
  }

  let droppedLinks = 0;
  const links = timeline.links.filter((link) => {
    const both = savedIds.has(link.video) && savedIds.has(link.audio);
    if (!both && (savedIds.has(link.video) || savedIds.has(link.audio))) droppedLinks++;
    return both;
  });

  const tracks: LayoutPresetTracks = copyData({ video, audio, groups, links });
  return { ok: true, tracks, dissolved, droppedLinks };
}
