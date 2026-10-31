/**
 * Pushing and pulling: moving the later clips of one track (and the partners linked to them) by
 * the same amount: a ripple delete, closing a gap, extending a clip into one that touches it.
 * Only the track whose clips are pushed moves, plus the clips linked to those; a partner that
 * would run into something, or sits on a locked track, refuses the whole edit.
 */

import { TIME_EPSILON } from '../clips.ts';
import {
  clipName,
  dropLinksOf,
  endOf,
  moved,
  partnerOf,
  placeOf,
  quoted,
  refuse,
  touch,
  trackLabel,
  withPartners,
} from './draft.ts';
import type { Draft } from './draft.ts';
import { seconds } from './geometry.ts';
import type { Outcome } from './outcome.ts';

/**
 * Moves the clips of `shifts` (id → ms) and the partners linked to them. A partner already in
 * `shifts` must move by the same amount; the clips in `exclude` (trimmed or deleted by the same
 * edit) are not moved as partners.
 */
export function shiftWithPartners(
  draft: Draft,
  shifts: ReadonlyMap<string, number>,
  exclude: ReadonlySet<string> = new Set(),
): void {
  const all = new Map(shifts);
  const asPartner = new Set<string>();
  for (const [id, delta] of shifts) {
    const partner = partnerOf(draft, id);
    if (partner === null || exclude.has(partner.clip)) continue;
    const other = all.get(partner.clip);
    if (other === undefined) {
      all.set(partner.clip, delta);
      asPartner.add(partner.clip);
    } else if (Math.abs(other - delta) > TIME_EPSILON) {
      const clip = placeOf(draft, partner.clip).clip;
      refuse(
        `${quoted(draft, clip)} is linked to a clip that moves by a different amount; unlink it first`,
      );
    }
  }
  for (const [id, delta] of all) {
    const place = touch(draft, id, asPartner.has(id) ? 'partner' : 'own');
    place.clip.start += delta;
  }
}

/**
 * Ripple delete: deletes the clips (and partners) and pulls the later clips of the listed clips'
 * tracks back, with their partners.
 */
export function rippleDelete(draft: Draft, ids: readonly string[], alone: boolean): Outcome {
  const { own, partners } = withPartners(draft, ids, alone);
  const doomed = new Set([...own, ...partners]);
  const lengths = new Map<string, { start: number; length: number }[]>();
  for (const id of doomed) touch(draft, id, partners.includes(id) ? 'partner' : 'own');
  // Only the tracks of the listed clips are pulled back; a deleted partner leaves a gap on its own.
  for (const id of own) {
    const { clip, track } = placeOf(draft, id);
    const entry = lengths.get(track.id) ?? [];
    entry.push({ start: clip.start, length: endOf(draft, clip) - clip.start });
    lengths.set(track.id, entry);
  }
  const shifts = new Map<string, number>();
  for (const [trackId, gone] of lengths) {
    const track = [...draft.tl.video, ...draft.tl.audio].find((t) => t.id === trackId)!;
    for (const clip of track.clips) {
      if (doomed.has(clip.id)) continue;
      const pulled = gone.reduce((sum, g) => (g.start < clip.start ? sum + g.length : sum), 0);
      if (pulled > 0) shifts.set(clip.id, -pulled);
    }
  }
  shiftWithPartners(draft, shifts, doomed);
  const first = clipName(draft, placeOf(draft, own[0]!).clip);
  removeClips(draft, doomed);
  return { label: `Ripple delete ${first}${own.length > 1 ? ` and ${own.length - 1} more` : ''}` };
}

/** Removes clips and the links that name them. */
export function removeClips(draft: Draft, doomed: ReadonlySet<string>): void {
  for (const track of [...draft.tl.video, ...draft.tl.audio]) {
    const clips = track.clips as { id: string }[];
    const kept = clips.filter((clip) => !doomed.has(clip.id));
    if (kept.length !== clips.length) {
      clips.splice(0, clips.length, ...kept);
      draft.tracks.add(track.id);
    }
  }
  dropLinksOf(draft, doomed);
  moved(draft);
}

/** Close gap: pulls the clips after the gap of `track` at video time `at` back to where it begins. */
export function closeGap(draft: Draft, trackId: string, at: number): Outcome {
  const track = [...draft.tl.video, ...draft.tl.audio].find((t) => t.id === trackId);
  if (track === undefined) refuse(`There is no track ${trackId}`);
  const label = trackLabel(draft.tl, track);
  let from = 0;
  let next: number | null = null;
  for (const clip of track.clips) {
    const end = endOf(draft, clip);
    if (clip.start < at - TIME_EPSILON && end > at + TIME_EPSILON)
      refuse(`There is no gap at that time on ${label}`);
    if (end <= at + TIME_EPSILON) from = Math.max(from, end);
    else if (next === null || clip.start < next) next = clip.start;
  }
  if (next === null || next - from <= TIME_EPSILON)
    refuse(`There is no gap to close at that time on ${label}`);
  const length = next - from;
  const shifts = new Map<string, number>();
  for (const clip of track.clips)
    if (clip.start >= next - TIME_EPSILON) shifts.set(clip.id, -length);
  shiftWithPartners(draft, shifts);
  return { label: `Close gap (${seconds(length)}) on ${label}` };
}
