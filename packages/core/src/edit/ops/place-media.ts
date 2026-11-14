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
 * sound track of a video has a track of its own). Placing is one step: the new tracks and the
 * clips arrive together; the clips of one item are linked.
 */

import { TIME_EPSILON, clipEnd } from '../clips.ts';
import type { AudioClip, VideoClip, VideoTrack } from '../edit-timeline.ts';
import { elementCategory } from '../element-tracks.ts';
import { fileMediaClips } from '../file-media.ts';
import type { MediaItem, PlaceNotes, PlaceParams } from '../file-media.ts';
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
import { clipName, newId, refuse, sortLinks, snap, trackLabel } from './draft.ts';
import type { AnyTrack, Draft } from './draft.ts';
import type { Outcome } from './outcome.ts';
import type { NewClip } from './timeline-edit.ts';
import { extendEndCard } from './end-card.ts';
import { addTrack } from './tracks.ts';

/**
 * What a new track of a sort is called; `null`: the track is named after what is on it (a
 * picture track by its element) or not at all (a sound track).
 */
const TRACK_NAMES: Readonly<Record<MediaSort, string | null>> = {
  card: 'Cards',
  playfield: 'Playfield',
  background: 'Background',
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
function holds(draft: Draft, track: Readonly<AnyTrack>, sort: MediaSort): boolean {
  const clips = track.clips as readonly (VideoClip | AudioClip)[];
  return clips.length === 0
    ? track.id === STRUCTURE_TRACKS[sort]
    : clips.some((clip) => mediaSortOf(clip, draft.layout) === sort);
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

/**
 * Where a new picture track of `sort` goes in the video track list (bottom first). Above the
 * topmost track of its sort. Without one: cards go over the play and the elements of the game
 * and of the application but under the user's own (where a new project has them); the play over
 * the background; the background at the bottom; the user's own on top.
 */
function newVideoIndex(draft: Draft, sort: MediaSort): number {
  const list = draft.tl.video;
  const top = (match: (track: VideoTrack) => boolean): number => {
    for (let i = list.length - 1; i >= 0; i--) if (match(list[i]!)) return i;
    return -1;
  };
  const same = top((track) => holds(draft, track, sort));
  if (same >= 0) return outsideGroups(list, same + 1);
  if (sort === 'background') return 0;
  // The user's own pictures go on top, where a new project has its overlays.
  if (sort === 'overlay') return outsideGroups(list, list.length);
  if (sort === 'playfield')
    return outsideGroups(list, top((track) => holds(draft, track, 'background')) + 1);
  const own = (id: string): boolean => {
    const element = draft.layout.elements.find((entry) => entry.id === id);
    return element !== undefined && elementCategory(element) !== 'overlays';
  };
  // Over the background and the play and what is drawn from the replay, never under the background.
  const under = Math.max(
    top((track) => holds(draft, track, 'background')),
    top((track) =>
      track.clips.some(
        (clip) => clip.kind === 'playfield' || (clip.kind === 'element' && own(clip.elementId)),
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
    if (holds(draft, track, sort)) last = index;
  });
  return outsideGroups(list, last < 0 ? list.length : last + 1);
}

/** The sort of a clip to place. */
function sortOf(draft: Draft, clip: NewClip): MediaSort {
  const sort = mediaSortOf(standIn(clip), draft.layout);
  // Only the clips of media are placed, and every one of those has a sort.
  if (sort === null) refuse('That clip is no media');
  return sort;
}

/** One set of clips that go on one track: the pictures of an item, or the clips of one sound track. */
interface PlaceGroup {
  readonly lane: 'video' | 'audio';
  readonly clips: readonly NewClip[];
  /** The sound track of a sound group (from 0); null for pictures. */
  readonly stream: number | null;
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
  const sort = sortOf(draft, group.clips[0]!);
  const order = group.lane === 'video' ? [...list].reverse() : [...list];
  return order.find((track) => holds(draft, track, sort) && fits(track)) ?? null;
}

/** What a picture or video clip is called: its element's name, else its kind's (Picture, Video). */
function nameOf(draft: Draft, clip: NewClip): string {
  if (clip.kind !== 'element') return clipName(draft, standIn(clip));
  const element = draft.layout.elements.find((entry) => entry.id === clip.elementId);
  return (
    element?.name ??
    (element === undefined ? clipName(draft, standIn(clip)) : ELEMENT_TYPE_INFO[element.type].name)
  );
}

/** A new track for the clips of `group`, named as its sort says (or after its element). */
function newTrack(draft: Draft, group: PlaceGroup): AnyTrack {
  const sort = sortOf(draft, group.clips[0]!);
  const index = group.lane === 'video' ? newVideoIndex(draft, sort) : newAudioIndex(draft, sort);
  const made = addTrack(draft, { op: 'addTrack', kind: group.lane, index, group: null });
  const id = made.select![0]!;
  const track = (group.lane === 'video' ? draft.tl.video : draft.tl.audio).find(
    (t) => t.id === id,
  )!;
  const fixed = TRACK_NAMES[sort];
  if (fixed !== null) track.name = fixed;
  else if (group.lane === 'video') track.name = nameOf(draft, group.clips[0]!);
  return track;
}

/** The groups of the clips an item makes, pictures first; a file's clips are cut at the longest video. */
function groupsOf(
  draft: Draft,
  edit: { item: MediaItem; params: Readonly<ProjectMediaParams> },
  at: number,
): { groups: PlaceGroup[]; primary: 'video' | 'audio'; trimmedAtMax: boolean } | null {
  const { item } = edit;
  if (item.kind === 'project') {
    const made = projectMediaClips(
      item.item,
      draft.tl,
      draft.layout,
      draft.ctx.facts,
      edit.params,
      at,
    );
    if (made === null) return null;
    const groups: PlaceGroup[] = [];
    if (made.video.length > 0) groups.push({ lane: 'video', clips: made.video, stream: null });
    if (made.audio.length > 0) groups.push({ lane: 'audio', clips: made.audio, stream: null });
    return { groups, primary: projectMediaLane(item.item), trimmedAtMax: false };
  }
  if (item.kind === 'sound' && item.sounds.length === 0)
    refuse('That file has no sound track to play');
  // A file's clips end by the longest video at the latest.
  const room = MAX_VIDEO_MS - at;
  if (room < MIN_CLIP_MS)
    refuse('A video is at most 6 hours long, and there is no room left there');
  const duration = Math.max(MIN_CLIP_MS, Math.min(item.duration, room));
  const made = fileMediaClips({ ...item, duration }, draft.layout, at);
  if (made === null) refuse('The layout has no such element');
  const groups: PlaceGroup[] = [];
  if (made.video.length > 0) groups.push({ lane: 'video', clips: made.video, stream: null });
  for (const [n, clips] of made.audio.entries()) {
    groups.push({ lane: 'audio', clips, stream: item.sounds[n]!.stream });
  }
  return {
    groups,
    primary: item.kind === 'sound' ? 'audio' : 'video',
    trimmedAtMax: duration < item.duration,
  };
}

/** What a placed item is called in the label of the step. */
function itemName(draft: Draft, item: MediaItem, first: NewClip): string {
  if (item.kind === 'project') return PROJECT_MEDIA_NAMES[item.item];
  if (item.kind === 'sound') return item.asset.name;
  return nameOf(draft, first);
}

/**
 * Puts the clips of `item` on the time line from video time `at`: on `track` when it is free for
 * them, else as above. The clips of a file's picture and its sound tracks, and the failure
 * effect with its sound, are linked to each other; nothing else is. A sound track that has no
 * room for a track of its own is left out and told in the notes (the audio track limit); the
 * rest are placed.
 */
export function placeMedia(
  draft: Draft,
  edit: {
    item: MediaItem;
    at: number;
    track: string | null;
    params: Readonly<PlaceParams>;
  },
): Outcome {
  const at = Math.max(0, snap(draft, edit.at));
  const made = groupsOf(draft, edit, at);
  if (made === null) refuse('This play did not fail, so it has no failure effect');
  const ids: string[] = [];
  const notes: PlaceNotes = {
    where: [],
    pointedBusy: false,
    trimmedAtMax: made.trimmedAtMax,
    skippedSounds: [],
    soundClips: 0,
    cardExtended: null,
    cardKept: null,
  };
  if (edit.item.kind !== 'project' && edit.params.extendEndCard) {
    // Before the clips are put down: the card is lengthened to where the video will end.
    const rate = draft.tl.clockRate;
    const to = Math.max(
      ...made.groups.flatMap((group) => group.clips.map((clip) => clipEnd(standIn(clip), rate))),
    );
    const card = extendEndCard(draft, to);
    if (card !== null) {
      if ('kept' in card) notes.cardKept = card.kept;
      else notes.cardExtended = { scene: card.scene, from: card.from, to };
    }
  }
  let pointed = edit.track;
  for (const group of made.groups) {
    // Only the first group of the kind the item is dropped as is dropped on the pointed track.
    const wanted = group.lane === made.primary ? pointed : null;
    if (group.lane === made.primary) pointed = null;
    let track = existingTrack(draft, group, wanted);
    const isNew = track === null;
    // The sound tracks that fit are placed and the rest told (a file's; a project item refuses).
    if (
      track === null &&
      group.stream !== null &&
      draft.tl.audio.length >= EDIT_LIMITS.audioTracks
    ) {
      notes.skippedSounds.push(group.stream);
      continue;
    }
    track ??= newTrack(draft, group);
    if (wanted !== null && track.id !== wanted) notes.pointedBusy = true;
    for (const clip of group.clips) ids.push(pushClip(draft, track.id, clip).id);
    if (group.lane === 'audio') notes.soundClips += group.clips.length;
    notes.where.push(`${trackLabel(draft.tl, track)}${isNew ? ' (new track)' : ''}`);
  }
  if (ids.length === 0) {
    refuse(
      `A time line holds at most ${EDIT_LIMITS.audioTracks} audio tracks, and there is no room for a track for this sound`,
    );
  }
  if (ids.length > 1) {
    draft.tl.links.push({
      id: newId(draft, `link-${ids[0]}`),
      clips: [...ids].sort(),
      fadesLinked: true,
    });
    sortLinks(draft);
  }
  const first = made.groups.find((group) => group.lane === 'video') ?? made.groups[0]!;
  return {
    label: `Add ${itemName(draft, edit.item, first.clips[0]!)} to ${notes.where.join(' and ')}${notes.cardExtended === null ? '' : ' and lengthen the card'}`,
    // The project's own media select all they placed; a file selects its first clip (the picture).
    select: edit.item.kind === 'project' ? ids : [ids[0]!],
    notes,
  };
}
