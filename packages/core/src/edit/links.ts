/**
 * Links: sets of clips that go together. What an edit takes along with a clip (the other members
 * of its link), and whose fades follow a clip's.
 */

import { clipEnd, TIME_EPSILON } from './clips.ts';
import type { ClipPlace } from './clips.ts';
import type { EditTimeline, Link } from './edit-timeline.ts';

/** The link `clipId` is in, or undefined when it is in none. */
export function linkOf(timeline: Readonly<EditTimeline>, clipId: string): Link | undefined {
  return timeline.links.find((link) => link.clips.includes(clipId));
}

/**
 * The clips a click on `clipId` selects: the whole link it is in (the clicked clip last, so the
 * inspector shows it), or only the clip when it is in none or `alone`.
 */
export function clickedClips(
  timeline: Readonly<EditTimeline>,
  clipId: string,
  alone: boolean,
): string[] {
  const link = alone ? undefined : linkOf(timeline, clipId);
  return link === undefined ? [clipId] : [...link.clips.filter((id) => id !== clipId), clipId];
}

/**
 * `ids` and the other members of the links they are in, in their order (a member comes where its
 * link is first met). What a box or a Shift/Ctrl click selects, since a link is selected whole.
 */
export function withLinkMembers(
  timeline: Readonly<EditTimeline>,
  ids: readonly string[],
): string[] {
  const out: string[] = [];
  const add = (id: string): void => {
    if (!out.includes(id)) out.push(id);
  };
  for (const id of ids) {
    const link = linkOf(timeline, id);
    if (link === undefined) add(id);
    else for (const member of link.clips) add(member);
  }
  return out;
}

/** Whether `ids` are exactly the clips of one link: a selection made by clicking a linked clip. */
export function isWholeLink(timeline: Readonly<EditTimeline>, ids: readonly string[]): boolean {
  const first = ids[0];
  const link = first === undefined ? undefined : linkOf(timeline, first);
  return (
    link !== undefined &&
    link.clips.length === ids.length &&
    link.clips.every((id) => ids.includes(id))
  );
}

/**
 * `links` without the clips `gone`: a link left with fewer than two clips is dissolved (its last
 * clip stays, unlinked).
 */
export function withoutClips(links: readonly Link[], gone: ReadonlySet<string>): Link[] {
  return links.flatMap((link) => {
    const kept = link.clips.filter((id) => !gone.has(id));
    if (kept.length === link.clips.length) return [link];
    return kept.length < 2 ? [] : [{ ...link, clips: kept }];
  });
}

/**
 * The clips linked to those of `ids` that `ids` does not list: what an edit that is not `alone`
 * takes along. The interface uses it to show what moves with a clip and to leave it out of the
 * snap targets.
 */
export function linkedPartners(
  timeline: Readonly<EditTimeline>,
  ids: Iterable<string>,
): Set<string> {
  const listed = new Set(ids);
  const partners = new Set<string>();
  for (const link of timeline.links) {
    if (!link.clips.some((clip) => listed.has(clip))) continue;
    for (const clip of link.clips) if (!listed.has(clip)) partners.add(clip);
  }
  return partners;
}

/**
 * The members of `clipId`'s link that cover the same time as it (the same start and end), the
 * ones an edge of the clip reaches too: a trim of one clip does not cut into a linked
 * clip that is longer or shorter.
 *
 * This is the rule for trims and fades on linked clips: they carry only the members whose
 * edges are level with the edited clip. A linked clip that spans a different time (a music clip
 * linked to a picture, say) has no counterpart edge to move, so it is left as it is rather than
 * cut by the same amount; it stays in the link for moves, deletes and the like. `places` are the
 * time line's (`clipPlaces`).
 */
export function levelPartners(
  timeline: Readonly<EditTimeline>,
  clipId: string,
  places: ReadonlyMap<string, ClipPlace>,
): string[] {
  const link = linkOf(timeline, clipId);
  const own = places.get(clipId)?.clip;
  if (link === undefined || own === undefined) return [];
  const rate = timeline.clockRate;
  const same = (a: number, b: number): boolean => Math.abs(a - b) <= TIME_EPSILON;
  return link.clips.filter((id) => {
    const other = places.get(id)?.clip;
    return (
      id !== clipId &&
      other !== undefined &&
      same(own.start, other.start) &&
      same(clipEnd(own, rate), clipEnd(other, rate))
    );
  });
}

/**
 * The clips of `clipId`'s link whose fades follow its fade (and whose fade it follows): the one
 * rule of which clips take part in a fade link. Fades follow between a picture and its sounds only:
 * never from one picture to another, and a background clip takes no part at all (a card's or a
 * song's fade never changes the background under it, and a locked Background track never blocks
 * it). Empty for a clip that is in no link or is itself a background.
 */
export function fadeFollowers(
  timeline: Readonly<EditTimeline>,
  clipId: string,
  places: ReadonlyMap<string, ClipPlace>,
): string[] {
  const link = linkOf(timeline, clipId);
  const own = places.get(clipId);
  if (link === undefined || own === undefined || own.clip.kind === 'background') return [];
  return link.clips.filter((id) => {
    const other = places.get(id);
    return (
      id !== clipId &&
      other !== undefined &&
      other.clip.kind !== 'background' &&
      !(own.kind === 'video' && other.kind === 'video')
    );
  });
}

/**
 * Whose fades follow a clip's. `partner`: the clip is in a link whose fades are linked, and some
 * other member (see `fadeFollowers`) starts and ends together with it (within half a frame):
 * setting the clip's fade sets that member's (the `clips`). `apart`: the link's fades are linked
 * but no such member covers the same time, so the clip's fades are its own until a member covers the same time. Null: the clip
 * is in no link, or its link's fades are not linked, or no member of the link can follow it.
 */
export type FadeLink = { kind: 'partner' | 'apart'; clips: string[]; link: string };

/** The `FadeLink` of clip `clipId`; `places` are the time line's (`clipPlaces`). */
export function fadeLinkOf(
  timeline: Readonly<EditTimeline>,
  clipId: string,
  frameMs: number,
  places: ReadonlyMap<string, ClipPlace>,
): FadeLink | null {
  const link = linkOf(timeline, clipId);
  const own = places.get(clipId)?.clip;
  if (link === undefined || !link.fadesLinked || own === undefined) return null;
  const followers = fadeFollowers(timeline, clipId, places);
  if (followers.length === 0) return null;
  const rate = timeline.clockRate;
  const half = frameMs / 2;
  const clips = followers.filter((id) => {
    const other = places.get(id)!.clip;
    return (
      Math.abs(own.start - other.start) < half &&
      Math.abs(clipEnd(own, rate) - clipEnd(other, rate)) < half
    );
  });
  return { kind: clips.length > 0 ? 'partner' : 'apart', clips, link: link.id };
}
