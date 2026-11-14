/**
 * Putting the project's own media on the time line (`placeMedia`): the clips of an item are put
 * on a track by the rules of a video editor's project panel, never over a clip and never pushing
 * one:
 * - dropped on a track of the right kind that is free for them, they go there, at the time of the
 *   drop;
 * - otherwise (a button pressed, or the pointed track is busy, locked or of the wrong kind) on the
 *   first track from the top that already holds clips of the same sort (see `MediaSort`) and is
 *   free for them at that time;
 * - otherwise on a new track: for a picture, above the topmost track of its sort; for a sound,
 *   after the last one.
 *
 * Placing is one step: the new track and the clips arrive together.
 */

import { TIME_EPSILON, clipEnd } from '../clips.ts';
import type { AudioClip, VideoClip, VideoTrack } from '../edit-timeline.ts';
import { elementCategory } from '../element-tracks.ts';
import { STRUCTURE_IDS } from '../structure-tracks.ts';
import {
  PROJECT_MEDIA_NAMES,
  mediaSortOf,
  projectMediaClips,
  projectMediaLane,
} from '../project-media.ts';
import type { MediaSort, ProjectMedia, ProjectMediaParams } from '../project-media.ts';
import { addClip } from './clips.ts';
import { isLocked, newId, refuse, sortLinks, snap, trackLabel } from './draft.ts';
import type { AnyTrack, Draft } from './draft.ts';
import type { Outcome } from './outcome.ts';
import type { NewClip } from './timeline-edit.ts';
import { addTrack } from './tracks.ts';

/** What a new track of a sort is called. */
const TRACK_NAMES: Readonly<Record<MediaSort, string>> = {
  card: 'Cards',
  playfield: 'Playfield',
  background: 'Background',
  song: 'Card music',
  gameplay: 'Gameplay audio',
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

/** The track a new time line keeps for each sort. */
const STRUCTURE_TRACKS: Readonly<Record<MediaSort, string>> = {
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

/**
 * Where a new picture track of `sort` goes in the video track list (bottom first). Above the
 * topmost track of its sort. Without one: cards go over the play and the elements of the game
 * and of the application but under the user's own (where a new project has them); the play over
 * the background; the background at the bottom.
 */
function newVideoIndex(draft: Draft, sort: MediaSort): number {
  const list = draft.tl.video;
  const top = (match: (track: VideoTrack) => boolean): number => {
    for (let i = list.length - 1; i >= 0; i--) if (match(list[i]!)) return i;
    return -1;
  };
  const same = top((track) => holds(track, sort));
  if (same >= 0) return outsideGroups(list, same + 1);
  if (sort === 'background') return 0;
  if (sort === 'playfield')
    return outsideGroups(list, top((track) => holds(track, 'background')) + 1);
  const own = (id: string): boolean => {
    const element = draft.layout.elements.find((entry) => entry.id === id);
    return element !== undefined && elementCategory(element) !== 'overlays';
  };
  // Over the background and the play and what is drawn from the replay, never under the background.
  const under = Math.max(
    top((track) => holds(track, 'background')),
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
    if (holds(track, sort)) last = index;
  });
  return outsideGroups(list, last < 0 ? list.length : last + 1);
}

/** The track to put `clips` on, as a new track made now when no track will do. */
function trackFor(
  draft: Draft,
  lane: 'video' | 'audio',
  clips: readonly NewClip[],
  sort: MediaSort,
  pointed: string | null,
): { track: AnyTrack; created: boolean } {
  const rate = draft.tl.clockRate;
  const from = Math.min(...clips.map((clip) => clip.start));
  const to = Math.max(...clips.map((clip) => clipEnd(standIn(clip), rate)));
  const list: readonly AnyTrack[] = lane === 'video' ? draft.tl.video : draft.tl.audio;
  // Like a video editor's, the search skips only locked tracks: a hidden or muted track is as good.
  const fits = (track: AnyTrack): boolean =>
    !isLocked(draft.tl, track) && freeAt(draft, track, from, to);
  const target = pointed === null ? undefined : list.find((track) => track.id === pointed);
  if (target !== undefined && fits(target)) return { track: target, created: false };
  const order = lane === 'video' ? [...list].reverse() : [...list];
  const found = order.find((track) => holds(track, sort) && fits(track));
  if (found !== undefined) return { track: found, created: false };
  const index = lane === 'video' ? newVideoIndex(draft, sort) : newAudioIndex(draft, sort);
  const made = addTrack(draft, { op: 'addTrack', kind: lane, index, group: null });
  const id = made.select![0]!;
  const track = (lane === 'video' ? draft.tl.video : draft.tl.audio).find((t) => t.id === id)!;
  track.name = TRACK_NAMES[sort];
  return { track, created: true };
}

/**
 * Puts the clips of `item` on the time line from video time `at`: on `track` when it is free for
 * them, else as above. The failure effect brings its sound, which is linked to it as in a new
 * project; nothing else is linked.
 */
export function placeMedia(
  draft: Draft,
  edit: {
    item: ProjectMedia;
    at: number;
    track: string | null;
    params: Readonly<ProjectMediaParams>;
  },
): Outcome {
  const at = Math.max(0, snap(draft, edit.at));
  const made = projectMediaClips(
    edit.item,
    draft.tl,
    draft.layout,
    draft.ctx.facts,
    edit.params,
    at,
  );
  if (made === null) refuse('This play did not fail, so it has no failure effect');
  const primary = projectMediaLane(edit.item);
  const ids: string[] = [];
  const where: string[] = [];
  for (const lane of ['video', 'audio'] as const) {
    const clips = made[lane];
    if (clips.length === 0) continue;
    const sort = mediaSortOf(standIn(clips[0]!))!;
    const { track, created } = trackFor(
      draft,
      lane,
      clips,
      sort,
      lane === primary ? edit.track : null,
    );
    for (const clip of clips) ids.push(...addClip(draft, track.id, clip).select!);
    where.push(`${trackLabel(draft.tl, track)}${created ? ' (new track)' : ''}`);
  }
  if (ids.length > 1) {
    draft.tl.links.push({
      id: newId(draft, `link-${ids[0]}`),
      clips: [...ids].sort(),
      fadesLinked: true,
    });
    sortLinks(draft);
  }
  return {
    label: `Add ${PROJECT_MEDIA_NAMES[edit.item]} to ${where.join(' and ')}`,
    select: ids,
  };
}
