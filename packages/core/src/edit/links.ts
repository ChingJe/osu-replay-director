/**
 * Links: sets of clips that go together. What an edit takes along with a clip (the other members
 * of its link), and whose fades follow a clip's.
 */

import { clipEnd } from './clips.ts';
import type { ClipPlace } from './clips.ts';
import type { EditTimeline, Link } from './edit-timeline.ts';

/** The link `clipId` is in, or undefined when it is in none. */
export function linkOf(timeline: Readonly<EditTimeline>, clipId: string): Link | undefined {
  return timeline.links.find((link) => link.clips.includes(clipId));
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
 * Whose fades follow a clip's. `partner`: the clip is in a link whose fades are linked, and some
 * other member starts and ends together with it (within half a frame): setting the clip's fade
 * sets that member's (the `clips`). `apart`: the link's fades are linked but no member covers the
 * same time, so the clip's fades are its own for now. Null: the clip is in no link, or its link's
 * fades are not linked.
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
  const rate = timeline.clockRate;
  const half = frameMs / 2;
  const clips = link.clips.filter((id) => {
    const other = places.get(id)?.clip;
    return (
      id !== clipId &&
      other !== undefined &&
      Math.abs(own.start - other.start) < half &&
      Math.abs(clipEnd(own, rate) - clipEnd(other, rate)) < half
    );
  });
  return { kind: clips.length > 0 ? 'partner' : 'apart', clips, link: link.id };
}
