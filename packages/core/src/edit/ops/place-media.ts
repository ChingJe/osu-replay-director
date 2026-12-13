/**
 * Putting media on the time line (`placeMedia`): the project's own (see `project-media.ts`) and
 * the user's pictures, videos and sound files (see `file-media.ts`). The clips of an item are put
 * on a track by the rules of a video editor's project panel, never over a clip and never pushing
 * one:
 * - dropped on a track of the right kind that is free for them, they go there, at the time of the
 *   drop;
 * - otherwise (a button pressed, or the pointed track is busy, locked or of the wrong kind) on the
 *   first track from the top that already holds clips of the same sort (see `MediaSort`) and is
 *   free for them at that time;
 * - otherwise on a new track: for a picture, above the topmost track of its sort; for a sound,
 *   after the last one. A new track is never put in a group.
 *
 * The pictures of an item go together, and so do the clips of each of its sound tracks (so each
 * sound track of a video has a track of its own). Several files in a row are one item whose files
 * follow each other: their pictures go together on one track, and so do the clips of each of
 * their sound tracks. Placing is one step: the new tracks and the clips arrive together; the
 * clips of one file are linked to each other.
 */

import { TIME_EPSILON, clipEnd } from '../clips.ts';
import { linkOf } from '../links.ts';
import { BEATMAP_VIDEO_TRACK, isBeatmapVideoTrack } from '../beatmap-video.ts';
import type { AudioClip, VideoClip, VideoTrack } from '../edit-timeline.ts';
import { newClipTheme } from '../clip-theme.ts';
import { newPlayfieldSeed } from '../playfield-look.ts';
import { elementCategory, elementClipFile, linkedSoundsOf } from '../element-look.ts';
import type { ComponentTheme } from '../../theme/theme.ts';
import { fileMediaClips, fileSoundClips } from '../file-media.ts';
import type { FileItem, MediaItem, PlaceNotes, SoundPick } from '../file-media.ts';
import type { AssetRef } from '../../asset-refs.ts';
import { EDIT_LIMITS, MAX_VIDEO_MS, MIN_CLIP_MS } from '../limits.ts';
import { ELEMENT_TYPE_INFO } from '../../styles/element-types.ts';
import { STRUCTURE_IDS } from '../structure-tracks.ts';
import {
  PROJECT_MEDIA_NAMES,
  mediaSortOf,
  projectMediaClips,
  projectMediaLane,
} from '../project-media.ts';
import type { MediaSort, ProjectMediaParams } from '../project-media.ts';
import { pushClip } from './clips.ts';
import { clipName, newId, placeOf, quoted, refuse, sortLinks, snap, trackLabel } from './draft.ts';
import type { AnyTrack, Draft } from './draft.ts';
import type { Outcome } from './outcome.ts';
import type { NewClip } from './timeline-edit.ts';
import { addTrack } from './tracks.ts';

/**
 * What a new track of a sort is called; `null`: the track is named after what is on it (a
 * picture track by its element) or not at all (a sound track).
 */
const TRACK_NAMES: Readonly<Record<MediaSort, string | null>> = {
  card: 'Cards',
  playfield: 'Playfield',
  background: 'Background',
  storyboard: 'Storyboard',
  storyboardFront: 'Storyboard (front)',
  storyboardSound: 'Storyboard sounds',
  beatmapVideo: BEATMAP_VIDEO_TRACK,
  song: 'Card music',
  gameplay: 'Gameplay audio',
  overlay: null,
  sound: null,
};

/** A clip not made yet, with an id so that it can be read like one. */
function standIn(clip: NewClip): VideoClip | AudioClip {
  return { ...clip, id: '' } as VideoClip | AudioClip;
}

/** Whether `track` has no clip over `[from, to)` (touching is free). */
function freeAt(draft: Draft, track: AnyTrack, from: number, to: number): boolean {
  const rate = draft.tl.clockRate;
  return track.clips.every(
    (clip) => clip.start >= to - TIME_EPSILON || clipEnd(clip, rate) <= from + TIME_EPSILON,
  );
}

/** The track a new time line keeps for each sort; the user's own sorts have none. */
const STRUCTURE_TRACKS: Readonly<Partial<Record<MediaSort, string>>> = {
  card: STRUCTURE_IDS.cards,
  playfield: STRUCTURE_IDS.playfield,
  background: STRUCTURE_IDS.background,
  song: STRUCTURE_IDS.cardMusic,
  gameplay: STRUCTURE_IDS.gameplayAudio,
};

/**
 * Whether `track` holds a clip of `sort`; so does the empty track a new time line has for it (the
 * Cards track after its last card was deleted, say), which is where such a clip belongs.
 */
function holds(track: Readonly<AnyTrack>, sort: MediaSort): boolean {
  // The beatmap's video track is told by its flag; no other sort is put on it (its clip is of
  // an element, like the user's pictures, but it stays under the play).
  const beatmapVideo = isBeatmapVideoTrack(track);
  if (sort === 'beatmapVideo') return beatmapVideo;
  if (beatmapVideo) return false;
  const clips = track.clips as readonly (VideoClip | AudioClip)[];
  return clips.length === 0
    ? track.id === STRUCTURE_TRACKS[sort]
    : clips.some((clip) => mediaSortOf(clip) === sort);
}

/** `index` moved out of a group: a new track cannot go between two tracks of one group. */
function outsideGroups(list: readonly AnyTrack[], index: number): number {
  let at = index;
  for (;;) {
    const before = at > 0 ? list[at - 1]! : null;
    const after = at < list.length ? list[at]! : null;
    if (
      before === null ||
      after === null ||
      before.group === null ||
      before.group !== after.group
    ) {
      return at;
    }
    while (at < list.length && list[at]!.group === before.group) at++;
  }
}

/** The index of the topmost video track holding a playfield clip; -1 without one. */
function topPlayIndex(list: readonly VideoTrack[]): number {
  return list.findLastIndex((track) => track.clips.some((clip) => clip.kind === 'playfield'));
}

/**
 * Where a new picture track of `sort` goes in the video track list (bottom first). Above the
 * topmost track of its sort, but the storyboard's front part always right above the topmost
 * play. Without one: cards go over the play and the elements of the game and of the application
 * but under the user's own (where a new project has them); the play over the background; the
 * background at the bottom; the user's own on top.
 */
function newVideoIndex(draft: Draft, sort: MediaSort): number {
  const list = draft.tl.video;
  const top = (match: (track: VideoTrack) => boolean): number => {
    for (let i = list.length - 1; i >= 0; i--) if (match(list[i]!)) return i;
    return -1;
  };
  // The storyboard's front part is placed by the play, not by the front tracks there are (below).
  const same = sort === 'storyboardFront' ? -1 : top((track) => holds(track, sort));
  if (same >= 0 && sort !== 'beatmapVideo') return outsideGroups(list, same + 1);
  if (sort === 'background') return 0;
  // Right above the background, under the play.
  if (sort === 'beatmapVideo') {
    return outsideGroups(list, top((track) => holds(track, 'background')) + 1);
  }
  // The user's own pictures go on top, where a new project has its overlays.
  if (sort === 'overlay') return outsideGroups(list, list.length);
  // Over the beatmap's video, under the play.
  if (sort === 'storyboard') {
    return outsideGroups(
      list,
      Math.max(
        top((track) => holds(track, 'background')),
        top((track) => holds(track, 'beatmapVideo')),
      ) + 1,
    );
  }
  // Right above the topmost play, under the elements drawn over it. Without a play, over what
  // a play would be over.
  if (sort === 'storyboardFront') {
    const play = topPlayIndex(list);
    if (play >= 0) return outsideGroups(list, play + 1);
    return outsideGroups(
      list,
      Math.max(
        top((track) => holds(track, 'storyboard')),
        top((track) => holds(track, 'background')),
        top((track) => holds(track, 'beatmapVideo')),
      ) + 1,
    );
  }
  if (sort === 'playfield') {
    return outsideGroups(
      list,
      Math.max(
        top((track) => holds(track, 'background')),
        top((track) => holds(track, 'storyboard')),
      ) + 1,
    );
  }
  const own = (clip: Readonly<VideoClip & { kind: 'element' }>): boolean =>
    elementCategory(clip) !== 'overlays';
  // Over the background and the play and what is drawn from the replay, never under the background.
  const under = Math.max(
    top((track) => holds(track, 'background')),
    top((track) =>
      track.clips.some(
        (clip) => clip.kind === 'playfield' || (clip.kind === 'element' && own(clip)),
      ),
    ),
  );
  return outsideGroups(list, under + 1);
}

/** Where a new sound track of `sort` goes: after the last of its sort (audio is listed top first). */
function newAudioIndex(draft: Draft, sort: MediaSort): number {
  const list = draft.tl.audio;
  let last = -1;
  list.forEach((track, index) => {
    if (holds(track, sort)) last = index;
  });
  return outsideGroups(list, last < 0 ? list.length : last + 1);
}

/** The sort of a clip to place. */
function sortOf(clip: NewClip): MediaSort {
  const sort = mediaSortOf(standIn(clip));
  // Only the clips of media are placed, and every one of those has a sort.
  if (sort === null) refuse('That clip is no media');
  return sort;
}

/** One set of clips that go on one track: the pictures of an item, or the clips of one sound track. */
interface PlaceGroup {
  readonly lane: 'video' | 'audio';
  readonly clips: readonly NewClip[];
  /** Which file of the item each clip is of (always 0 but for a row of files). */
  readonly owners: readonly number[];
  /** The sound track of a sound group (from 0); null for pictures. */
  readonly stream: number | null;
  /** The sort the clips are of when the item says it, not their kind (the beatmap's video). */
  readonly sort?: MediaSort;
  /** Never put on the track the item is dropped on (the storyboard's front part keeps above the play). */
  readonly unpointed?: boolean;
  /** Left out when no track will do and there is no room for a new one (the storyboard's sounds). */
  readonly optional?: boolean;
}

/**
 * The track the clips of `group` go on when one of the tracks will do: `pointed` if it is free
 * for them, else the first from the top that holds the same sort and is free. Null when none will.
 */
function existingTrack(draft: Draft, group: PlaceGroup, pointed: string | null): AnyTrack | null {
  const rate = draft.tl.clockRate;
  const from = Math.min(...group.clips.map((clip) => clip.start));
  const to = Math.max(...group.clips.map((clip) => clipEnd(standIn(clip), rate)));
  const list: readonly AnyTrack[] = group.lane === 'video' ? draft.tl.video : draft.tl.audio;
  // Like a video editor's, the search skips only locked tracks: a hidden or muted track is as good.
  const fits = (track: AnyTrack): boolean => !track.locked && freeAt(draft, track, from, to);
  const target = pointed === null ? undefined : list.find((track) => track.id === pointed);
  if (target !== undefined && fits(target)) return target;
  const sort = group.sort ?? sortOf(group.clips[0]!);
  // A front storyboard track is taken again only while it is above the topmost play.
  const play = sort === 'storyboardFront' ? topPlayIndex(draft.tl.video) : -1;
  const placed = (track: AnyTrack): boolean =>
    play < 0 || draft.tl.video.indexOf(track as VideoTrack) > play;
  const order = group.lane === 'video' ? [...list].reverse() : [...list];
  return order.find((track) => holds(track, sort) && fits(track) && placed(track)) ?? null;
}

/** What a picture or video clip is called: its type's name (Picture, Video). */
function nameOf(clip: NewClip): string {
  return clip.kind === 'element' ? ELEMENT_TYPE_INFO[clip.type].name : clipName(standIn(clip));
}

/** A new track for the clips of `group`, named as its sort says (or after its element). */
function newTrack(draft: Draft, group: PlaceGroup): AnyTrack {
  const sort = group.sort ?? sortOf(group.clips[0]!);
  const index = group.lane === 'video' ? newVideoIndex(draft, sort) : newAudioIndex(draft, sort);
  const made = addTrack(draft, { op: 'addTrack', kind: group.lane, index, group: null });
  const id = made.select![0]!;
  const track = (group.lane === 'video' ? draft.tl.video : draft.tl.audio).find(
    (t) => t.id === id,
  )!;
  const fixed = TRACK_NAMES[sort];
  if (sort === 'beatmapVideo' && track.kind === 'video') track.beatmapVideo = true;
  if (fixed !== null) track.name = fixed;
  else if (group.lane === 'video') track.name = nameOf(group.clips[0]!);
  return track;
}

/** What an item is placed as: the groups of its clips, and which lane the item is dropped as. */
interface Made {
  groups: PlaceGroup[];
  primary: 'video' | 'audio';
  trimmedAtMax: boolean;
}

/**
 * The groups of the clips of `files` laid one after another from `at`: all the pictures, and the
 * clips of each sound track. A file's clips end by the longest video at the latest; a file after
 * that is left out (the first has to fit).
 */
function fileGroups(files: readonly FileItem[], at: number, theme: Readonly<ComponentTheme>): Made {
  const video: { clips: NewClip[]; owners: number[] } = { clips: [], owners: [] };
  const audio: { clips: NewClip[]; owners: number[]; stream: number }[] = [];
  let cursor = at;
  let trimmedAtMax = false;
  files.forEach((file, owner) => {
    if (file.kind === 'sound' && file.sounds.length === 0)
      refuse('That file has no sound track to play');
    const room = MAX_VIDEO_MS - cursor;
    if (room < MIN_CLIP_MS) {
      if (owner === 0) refuse('A video is at most 6 hours long, and there is no room left there');
      trimmedAtMax = true;
      return;
    }
    const duration = Math.max(MIN_CLIP_MS, Math.min(file.duration, room));
    const made = fileMediaClips({ ...file, duration }, cursor, theme);
    if (made === null) refuse('There is no style to show that file');
    for (const clip of made.video) {
      video.clips.push(clip);
      video.owners.push(owner);
    }
    made.audio.forEach((clips, n) => {
      let group = audio[n];
      if (group === undefined) {
        group = { clips: [], owners: [], stream: file.sounds[n]!.stream };
        audio[n] = group;
      }
      for (const clip of clips) {
        group.clips.push(clip);
        group.owners.push(owner);
      }
    });
    if (duration < file.duration) trimmedAtMax = true;
    cursor += duration;
  });
  const groups: PlaceGroup[] = [];
  const beatmapVideo = files.some(
    (file) => (file.kind === 'picture' || file.kind === 'video') && file.track === 'beatmapVideo',
  );
  if (video.clips.length > 0) {
    groups.push({
      lane: 'video',
      stream: null,
      ...video,
      ...(beatmapVideo ? { sort: 'beatmapVideo' as const } : {}),
    });
  }
  for (const group of audio) groups.push({ lane: 'audio', ...group });
  return {
    groups,
    primary: files.some((file) => file.kind !== 'sound') ? 'video' : 'audio',
    trimmedAtMax,
  };
}

/** The groups of the clips an item makes, pictures first. */
function groupsOf(
  draft: Draft,
  edit: { item: MediaItem; params: Readonly<ProjectMediaParams> },
  at: number,
): Made | null {
  const { item } = edit;
  // What is put in looks like what is there.
  const theme = newClipTheme(draft.tl, draft.ctx.fallbackTheme);
  if (item.kind === 'row') {
    if (item.items.length === 0) refuse('There is no file to place');
    return fileGroups(item.items, at, theme);
  }
  if (item.kind !== 'project') return fileGroups([item], at, theme);
  const seed = newPlayfieldSeed(draft.tl, draft.ctx.fallbackSkin);
  const made = projectMediaClips(
    item.item,
    draft.tl,
    draft.ctx.facts,
    edit.params,
    at,
    theme,
    seed,
  );
  if (made === null) return null;
  const groups: PlaceGroup[] = [];
  const group = (lane: 'video' | 'audio', clips: readonly NewClip[]): PlaceGroup => ({
    lane,
    clips,
    owners: clips.map(() => 0),
    stream: null,
  });
  // The pictures of each sort go on a track of their own (the storyboard's two parts).
  const sorts = [...new Set(made.video.map(sortOf))];
  for (const sort of sorts) {
    const clips = made.video.filter((clip) => sortOf(clip) === sort);
    groups.push({
      ...group('video', clips),
      ...(sort === 'storyboardFront' ? { unpointed: true } : {}),
    });
  }
  if (made.audio.length > 0) {
    // The storyboard's sounds are left out, as a file's are, where there is no room for their
    // track; the failure effect's sound is not.
    groups.push({
      ...group('audio', made.audio),
      ...(item.item === 'storyboard' ? { optional: true } : {}),
    });
  }
  return { groups, primary: projectMediaLane(item.item), trimmedAtMax: false };
}

/** What a placed item is called in the label of the step. */
function itemName(item: MediaItem, first: NewClip): string {
  if (item.kind === 'project') return PROJECT_MEDIA_NAMES[item.item];
  if (item.kind === 'row') return `${item.items.length} files`;
  if (item.kind === 'sound') return item.asset.name;
  return nameOf(first);
}

/**
 * Puts the clips of each group of `made` on a track (see the rules at the top of this file) and
 * tells what happened in `notes`. `pointed` is the track the item was dropped on. Refuses when
 * not a single clip could be placed.
 */
function putGroups(
  draft: Draft,
  made: Made,
  pointed: string | null,
  notes: PlaceNotes,
): { ids: string[]; owned: { id: string; owner: number }[] } {
  const ids: string[] = [];
  /** Each clip placed with the file it is of. */
  const owned: { id: string; owner: number }[] = [];
  let free = pointed;
  for (const group of made.groups) {
    // Only the first group of the kind the item is dropped as is dropped on the pointed track.
    const dropped = group.lane === made.primary && group.unpointed !== true;
    const wanted = dropped ? free : null;
    if (dropped) free = null;
    let track = existingTrack(draft, group, wanted);
    const isNew = track === null;
    // The sound tracks that fit are placed and the rest told (a file's) or left out (the
    // storyboard's sounds); the failure effect refuses.
    if (
      track === null &&
      (group.stream !== null || group.optional === true) &&
      draft.tl.audio.length >= EDIT_LIMITS.audioTracks
    ) {
      if (group.stream !== null) notes.skippedSounds.push(group.stream);
      continue;
    }
    track ??= newTrack(draft, group);
    if (wanted !== null && track.id !== wanted) notes.pointedBusy = true;
    group.clips.forEach((clip, n) => {
      const id = pushClip(draft, track.id, clip).id;
      ids.push(id);
      owned.push({ id, owner: group.owners[n]! });
    });
    if (group.lane === 'audio') notes.soundClips += group.clips.length;
    notes.where.push(`${trackLabel(draft.tl, track)}${isNew ? ' (new track)' : ''}`);
  }
  if (ids.length === 0) {
    refuse(
      `A time line holds at most ${EDIT_LIMITS.audioTracks} audio tracks, and there is no room for a track for this sound`,
    );
  }
  return { ids, owned };
}

/**
 * Puts the clips of `item` on the time line from video time `at`: on `track` when it is free for
 * them, else as above. The clips of a file's picture and its sound tracks, and the failure
 * effect with its sound, are linked to each other; nothing else is. A sound track that has no
 * room for a track of its own is left out and told in the notes (the audio track limit); the
 * rest are placed. The storyboard's sounds are left out the same way, beside its pictures.
 */
export function placeMedia(
  draft: Draft,
  edit: {
    item: MediaItem;
    at: number;
    track: string | null;
    params: Readonly<ProjectMediaParams>;
  },
): Outcome {
  const at = Math.max(0, snap(draft, edit.at));
  const made = groupsOf(draft, edit, at);
  if (made === null) {
    refuse(
      edit.item.kind === 'project' && edit.item.item === 'storyboard'
        ? 'This beatmap has no storyboard to draw'
        : 'This play did not fail, so it has no failure effect',
    );
  }
  const notes: PlaceNotes = {
    where: [],
    pointedBusy: false,
    trimmedAtMax: made.trimmedAtMax,
    skippedSounds: [],
    soundClips: 0,
  };
  const { ids, owned } = putGroups(draft, made, edit.track, notes);
  // The clips of one file are linked to each other, never to those of another file.
  const owners = [...new Set(owned.map((entry) => entry.owner))];
  let linked = false;
  for (const owner of owners) {
    const own = owned.filter((entry) => entry.owner === owner).map((entry) => entry.id);
    if (own.length < 2) continue;
    draft.tl.links.push({
      id: newId(draft, `link-${own[0]}`),
      clips: [...own].sort(),
      fadesLinked: true,
    });
    linked = true;
  }
  if (linked) sortLinks(draft);
  const first = made.groups.find((group) => group.lane === 'video') ?? made.groups[0]!;
  return {
    label: `Add ${itemName(edit.item, first.clips[0]!)} to ${notes.where.join(' and ')}`,
    // The project's own media select all they placed; a file selects its first clip (the picture).
    select:
      edit.item.kind === 'project'
        ? ids
        : owners.map((owner) => owned.find((entry) => entry.owner === owner)!.id),
    notes,
  };
}

/**
 * Gives the video clip `edit.clip` its sound: the sound clips placing the file with its sound
 * would have made (`edit.sounds`, each at the video clip's start, in-point, length and speed),
 * on a free sound track of their kind or a new one, and linked to the video clip (in the link it
 * is in already, if any). Refused for a clip that is no video, a clip of another file than
 * `edit.asset`, and a video that has its sound linked already.
 */
export function addVideoSound(
  draft: Draft,
  edit: { clip: string; asset: AssetRef; sounds: readonly SoundPick[] },
): Outcome {
  const { clip } = placeOf(draft, edit.clip);
  if (clip.kind !== 'element' || clip.type !== 'video') {
    refuse(`${quoted(clip)} is no video, so it has no sound to add`);
  }
  if (elementClipFile(clip, draft.ctx.styles) !== edit.asset.sha256) {
    refuse(`${quoted(clip)} does not show that file`);
  }
  if (linkedSoundsOf(draft.tl, clip, draft.ctx.styles).length > 0) {
    refuse(`${quoted(clip)} has its sound already`);
  }
  if (edit.sounds.length === 0) refuse('That file has no sound track to play');
  const clips = fileSoundClips(
    {
      kind: 'video',
      asset: edit.asset,
      inPoint: clip.media.inPoint,
      duration: clip.duration,
      speed: clip.media.speed,
      sounds: edit.sounds,
    },
    clip.start,
    clip.options.loop === true,
  );
  const made: Made = {
    groups: clips.map((group, n) => ({
      lane: 'audio' as const,
      clips: group,
      owners: group.map(() => 0),
      stream: edit.sounds[n]!.stream,
    })),
    primary: 'audio',
    trimmedAtMax: false,
  };
  const notes: PlaceNotes = {
    where: [],
    pointedBusy: false,
    trimmedAtMax: false,
    skippedSounds: [],
    soundClips: 0,
  };
  const { ids } = putGroups(draft, made, null, notes);
  const link = linkOf(draft.tl, clip.id);
  if (link === undefined) {
    draft.tl.links.push({
      id: newId(draft, `link-${clip.id}`),
      clips: [clip.id, ...ids].sort(),
      fadesLinked: true,
    });
  } else {
    link.clips = [...link.clips, ...ids].sort();
  }
  sortLinks(draft);
  return {
    label: `Add the sound of ${quoted(clip)} to ${notes.where.join(' and ')}`,
    select: [clip.id, ...ids],
    notes,
  };
}
