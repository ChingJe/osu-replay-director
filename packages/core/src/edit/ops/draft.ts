/**
 * The working copy an edit changes, and what every edit shares: refusing, finding clips and
 * tracks, naming them in messages, the links' partners, new ids, and the checks that guard the
 * tracks an edit has touched (locks, overlaps, the video's start).
 */

import { copyData } from '../../field-checks.ts';
import type { VideoLayout } from '../../layout/layout.ts';
import { clipEnd, clipPlaces, TIME_EPSILON } from '../clips.ts';
import type { ClipPlace } from '../clips.ts';
import { takenIds } from '../ids.ts';
import { linkOf, withoutClips } from '../links.ts';
import type {
  AudioClip,
  AudioTrack,
  EditTimeline,
  Group,
  VideoClip,
  VideoTrack,
} from '../edit-timeline.ts';
import { TRACK_ID } from '../edit-timeline.ts';
import type { EditContext } from './timeline-edit.ts';

/** An edit refused: thrown from anywhere in an edit, caught by `applyEdit` (the input is untouched). */
export class Refusal extends Error {}

export function refuse(message: string): never {
  throw new Refusal(message);
}

/** The clips of either kind of track. */
export type AnyClip = VideoClip | AudioClip;
export type AnyTrack = VideoTrack | AudioTrack;

/** The copy an edit works on, with what the edit has changed so far. */
export interface Draft {
  /** The time line the edit started from, unchanged. */
  before: Readonly<EditTimeline>;
  /** A deep copy of the time line: edits change it freely; a refusal throws it away. */
  tl: EditTimeline;
  layout: Readonly<VideoLayout>;
  ctx: Readonly<EditContext>;
  /** Clips the edit changed as its own (moved, resized, added). */
  touched: Set<string>;
  /** Clips the edit changed only because they are linked to one it changes. */
  partners: Set<string>;
  /** Tracks whose clips changed: sorted and checked for overlaps at the end. */
  tracks: Set<string>;
  /** Where each clip is; null when clips changed track or were added or removed since. */
  places: Map<string, ClipPlace> | null;
}

export function newDraft(
  timeline: Readonly<EditTimeline>,
  layout: Readonly<VideoLayout>,
  ctx: Readonly<EditContext>,
): Draft {
  return {
    before: timeline,
    tl: copyData(timeline) as EditTimeline,
    layout,
    ctx,
    touched: new Set(),
    partners: new Set(),
    tracks: new Set(),
    places: null,
  };
}

/** Forget the cached places: call after clips changed track or were added or removed. */
export function moved(draft: Draft): void {
  draft.places = null;
}

/** Where every clip is (cached until `moved`). */
export function placesOf(draft: Draft): ReadonlyMap<string, ClipPlace> {
  draft.places ??= clipPlaces(draft.tl);
  return draft.places;
}

export function placeOf(draft: Draft, clipId: string): ClipPlace {
  const place = placesOf(draft).get(clipId);
  if (place === undefined) refuse(`There is no clip ${clipId}`);
  return place;
}

export function findGroup(draft: Draft, groupId: string): Group {
  const group = draft.tl.groups.find((candidate) => candidate.id === groupId);
  if (group === undefined) refuse(`There is no group ${groupId}`);
  return group;
}

/** The track `trackId`, or undefined when there is none (an edit may have removed it). */
export function trackById(draft: Draft, trackId: string): AnyTrack | undefined {
  return (
    draft.tl.video.find((t) => t.id === trackId) ?? draft.tl.audio.find((t) => t.id === trackId)
  );
}

export function findTrack(draft: Draft, trackId: string): AnyTrack {
  const track = trackById(draft, trackId);
  if (track === undefined) refuse(`There is no track ${trackId}`);
  return track;
}

/** `V3` (bottom video track is V1) or `A2` (top audio track is A1), with the track's name when `named`. */
export function trackLabel(
  timeline: Readonly<EditTimeline>,
  track: Readonly<AnyTrack>,
  named = false,
): string {
  const list: readonly AnyTrack[] = track.kind === 'video' ? timeline.video : timeline.audio;
  const label = `${track.kind === 'video' ? 'V' : 'A'}${list.findIndex((t) => t.id === track.id) + 1}`;
  return named && track.name !== '' ? `${label} ${track.name}` : label;
}

const SCENE_NAMES: Readonly<Record<string, string>> = {
  playerCard: 'Player card',
  beatmapCard: 'Beatmap card',
  results: 'Results',
};

/** What the time line shows for a clip: its name, else its kind's (or element's) name. */
export function clipName(draft: Draft, clip: Readonly<AnyClip>): string {
  if (clip.name !== null && clip.name !== '') return clip.name;
  const element = (id: string) => draft.layout.elements.find((e) => e.id === id);
  switch (clip.kind) {
    case 'background':
      return 'Background';
    case 'playfield':
      return 'Playfield';
    case 'scene':
      return SCENE_NAMES[clip.scene] ?? clip.scene;
    case 'fail':
      return 'Failure';
    case 'element':
      return element(clip.elementId)?.name ?? element(clip.elementId)?.type ?? clip.elementId;
    case 'gameplayAudio':
      return clip.part === 'play' ? 'Game audio' : 'Fail sound';
    case 'song':
      return 'Song';
    case 'media':
      return clip.source.kind === 'asset'
        ? clip.source.asset.name
        : (element(clip.source.elementId)?.name ?? 'Video sound');
  }
}

/** `‘Name’`: a clip's name in a message. */
export function quoted(draft: Draft, clip: Readonly<AnyClip>): string {
  return `‘${clipName(draft, clip)}’`;
}

/** Whether a track is locked, by its own flag or its group's. */
export function isLocked(timeline: Readonly<EditTimeline>, track: Readonly<AnyTrack>): boolean {
  if (track.locked) return true;
  return track.group !== null && timeline.groups.some((g) => g.id === track.group && g.locked);
}

/** A clip's end, video ms. */
export function endOf(draft: Draft, clip: Readonly<AnyClip>): number {
  return clipEnd(clip, draft.tl.clockRate);
}

/** Marks a clip as changed by the edit; refuses when its track is locked. */
export function touch(draft: Draft, clipId: string, role: 'own' | 'partner' = 'own'): ClipPlace {
  const place = placeOf(draft, clipId);
  if (isLocked(draft.tl, place.track)) {
    refuse(
      role === 'own'
        ? `${trackLabel(draft.tl, place.track)} is locked`
        : `${quoted(draft, place.clip)} is linked to a moving clip, but ${trackLabel(draft.tl, place.track)} is locked. Unlock it or unlink first.`,
    );
  }
  (role === 'own' ? draft.touched : draft.partners).add(clipId);
  draft.tracks.add(place.track.id);
  return place;
}

/** Marks a track as changed (a clip arrives on it or leaves it); refuses when it is locked. */
export function touchTrack(draft: Draft, track: AnyTrack): void {
  if (isLocked(draft.tl, track)) refuse(`${trackLabel(draft.tl, track)} is locked`);
  draft.tracks.add(track.id);
}

/** The other clips of the link `clipId` is in (none when it is in no link). */
export function partnersOf(draft: Draft, clipId: string): string[] {
  const link = linkOf(draft.tl, clipId);
  return link === undefined ? [] : link.clips.filter((id) => id !== clipId);
}

/**
 * The members of `clipId`'s link that cover the same time as it (the same start and end), the
 * ones an edge or a slip of the clip reaches too: a trim of one clip does not cut into a linked
 * clip that is longer or shorter.
 *
 * This is the rule for trims, slips and fades on linked clips: they carry only the members whose
 * edges are level with the edited clip. A linked clip that spans a different time (a music clip
 * linked to a picture, say) has no counterpart edge to move, so it is left as it is rather than
 * cut by the same amount; it stays in the link for moves, deletes and the like.
 */
export function levelPartnersOf(draft: Draft, clipId: string): string[] {
  const rate = draft.tl.clockRate;
  const same = (a: number, b: number): boolean => Math.abs(a - b) <= TIME_EPSILON;
  const own = placeOf(draft, clipId).clip;
  return partnersOf(draft, clipId).filter((id) => {
    const other = placeOf(draft, id).clip;
    return same(own.start, other.start) && same(clipEnd(own, rate), clipEnd(other, rate));
  });
}

/** The clips an edit lists, deduplicated and known; refuses when there are none. */
export function listed(draft: Draft, ids: readonly string[]): string[] {
  if (ids.length === 0) refuse('Select a clip first');
  const unique = [...new Set(ids)];
  for (const id of unique) placeOf(draft, id);
  return unique;
}

/**
 * The clips an edit works on: those listed, then the partners of them that are not listed
 * (none when `alone`).
 */
export function withPartners(
  draft: Draft,
  ids: readonly string[],
  alone: boolean,
): { own: string[]; partners: string[] } {
  const own = listed(draft, ids);
  if (alone) return { own, partners: [] };
  const known = new Set(own);
  const partners: string[] = [];
  for (const id of own) {
    for (const partner of partnersOf(draft, id)) {
      if (known.has(partner)) continue;
      known.add(partner);
      partners.push(partner);
    }
  }
  return { own, partners };
}

/** Rounds a video time or a length to the project's frame grid. */
export function snap(draft: Draft, ms: number): number {
  const frame = draft.ctx.frameMs;
  return Math.round(ms / frame) * frame;
}

/** An id no group, track, clip or link has, from `base` (the time line's ids are lower-case, short). */
export function newId(draft: Draft, base: string, taken: Set<string> = allIds(draft)): string {
  const stem =
    base
      .toLowerCase()
      .replace(/[^a-z0-9-]/g, '-')
      .replace(/^-+/, '')
      .slice(0, 26) || 'x';
  let id = stem;
  for (let n = 2; taken.has(id) || !TRACK_ID.test(id); n++) id = `${stem}-${n}`;
  taken.add(id);
  return id;
}

/** Every id of the groups, tracks, clips and links (one namespace). */
export function allIds(draft: Draft): Set<string> {
  return takenIds(draft.tl);
}

/**
 * Takes `clipIds` out of their links; a link left with fewer than two clips is dissolved (its
 * last clip stays, unlinked).
 */
export function dropLinksOf(draft: Draft, clipIds: ReadonlySet<string>): void {
  draft.tl.links = withoutClips(draft.tl.links, clipIds);
}

/** Removes clips and the links that name them. */
export function removeClips(draft: Draft, doomed: ReadonlySet<string>): void {
  for (const track of [...draft.tl.video, ...draft.tl.audio]) {
    const clips: AnyClip[] = track.clips;
    const kept = clips.filter((clip) => !doomed.has(clip.id));
    if (kept.length !== clips.length) {
      clips.splice(0, clips.length, ...kept);
      draft.tracks.add(track.id);
    }
  }
  dropLinksOf(draft, doomed);
  moved(draft);
}

/** Keeps `links` sorted by id, as the time line's check requires. */
export function sortLinks(draft: Draft): void {
  draft.tl.links.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/**
 * Sorts the tracks the edit changed and refuses when a clip runs into another or starts before
 * the video: the clip that the edit changed is the one named; a linked partner gets the message
 * that says so.
 */
export function verifyTracks(draft: Draft): void {
  for (const trackId of draft.tracks) {
    const track = trackById(draft, trackId);
    if (track === undefined) continue;
    const clips: AnyClip[] = track.clips;
    clips.sort((a, b) => a.start - b.start);
    const label = trackLabel(draft.tl, track);
    for (let index = 0; index < clips.length; index++) {
      const clip = clips[index]!;
      if (clip.start < -TIME_EPSILON) {
        const partner = draft.partners.has(clip.id);
        refuse(
          partner
            ? `${quoted(draft, clip)} (linked, on ${label}) would run into the start of the video. Unlink it or make room first.`
            : `${quoted(draft, clip)} would start before the beginning of the video`,
        );
      }
      const before = index > 0 ? clips[index - 1]! : null;
      if (before === null || clip.start >= endOf(draft, before) - TIME_EPSILON) continue;
      const mover = draft.touched.has(clip.id) || draft.partners.has(clip.id) ? clip : before;
      const other = mover === clip ? before : clip;
      refuse(
        draft.partners.has(mover.id) && !draft.touched.has(mover.id)
          ? `${quoted(draft, mover)} (linked, on ${label}) would run into ${quoted(draft, other)}. Unlink it or make room first.`
          : `${quoted(draft, mover)} would run into ${quoted(draft, other)} (on ${label})`,
      );
    }
  }
}
