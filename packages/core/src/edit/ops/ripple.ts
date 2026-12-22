/**
 * Pushing and pulling: moving the later clips of one track (and the clips linked to them) by the
 * same amount: closing a gap, extending a clip into one that touches it. Only the track whose
 * clips are pushed moves, plus the clips linked to those; a linked clip that would run into
 * something, or sits on a locked track, refuses the whole edit. And the ripple delete, which takes
 * a stretch of time out of every unlocked track.
 */

import { TIME_EPSILON } from '../clips.ts';
import {
  endOf,
  findTrack,
  partnersOf,
  placeOf,
  quoted,
  refuse,
  removeClips,
  touch,
  trackLabel,
  withPartners,
} from './draft.ts';
import type { Draft } from './draft.ts';
import { seconds } from './geometry.ts';
import type { Outcome } from './outcome.ts';
import { cutAt, crossedBy, problemAt } from './split.ts';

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
    for (const partner of partnersOf(draft, id)) {
      if (exclude.has(partner)) continue;
      const other = all.get(partner);
      if (other === undefined) {
        all.set(partner, delta);
        asPartner.add(partner);
      } else if (Math.abs(other - delta) > TIME_EPSILON) {
        const clip = placeOf(draft, partner).clip;
        refuse(
          `${quoted(clip)} is linked to a clip that moves by a different amount; unlink it first`,
        );
      }
    }
  }
  for (const [id, delta] of all) {
    const place = touch(draft, id, asPartner.has(id) ? 'partner' : 'own');
    place.clip.start += delta;
  }
}

/** The stretches of time of `spans` as separate ones, in order: overlapping or touching ones joined. */
function unionOf(
  spans: readonly { start: number; end: number }[],
): { start: number; end: number }[] {
  const joined: { start: number; end: number }[] = [];
  for (const span of [...spans].sort((a, b) => a.start - b.start)) {
    const last = joined[joined.length - 1];
    if (last !== undefined && span.start <= last.end + TIME_EPSILON) {
      last.end = Math.max(last.end, span.end);
    } else {
      joined.push({ ...span });
    }
  }
  return joined;
}

/**
 * Takes the time of `span` out of every unlocked track and closes it up; the clips in `kept` are
 * neither cut nor moved. `command` names the edit in a refusal. Gives the ids of the tracks that
 * changed.
 */
export function takeOut(
  draft: Draft,
  { start, end }: { start: number; end: number },
  command: string,
  kept: ReadonlySet<string> = new Set(),
): Set<string> {
  const open = (): { id: string; track: string }[] =>
    [...draft.tl.video, ...draft.tl.audio]
      .filter((track) => !track.locked)
      .flatMap((track) => track.clips.map((clip) => ({ id: clip.id, track: track.id })))
      .filter(({ id }) => !kept.has(id));
  for (const at of [end, start]) {
    const crossing = open().filter(({ id }) => crossedBy(draft, id, at));
    for (const { id } of crossing) {
      const { clip } = placeOf(draft, id);
      if (clip.kind === 'fail' || (clip.kind === 'gameplayAudio' && clip.part === 'fail')) {
        refuse(`${command} would cut the failure effect; lock its track or delete a shorter part`);
      }
      const problem = problemAt(draft, clip, at);
      if (problem !== null) refuse(`${command}: ${quoted(clip)} ${problem}`);
    }
    if (crossing.length > 0) {
      cutAt(
        draft,
        crossing.map(({ id }) => id),
        [],
        at,
      );
    }
  }
  const changed = new Set<string>();
  const doomed = new Set<string>();
  for (const { id, track } of open()) {
    const { clip } = placeOf(draft, id);
    if (clip.start >= start - TIME_EPSILON && endOf(draft, clip) <= end + TIME_EPSILON) {
      touch(draft, id, 'own');
      doomed.add(id);
      changed.add(track);
    } else if (clip.start >= end - TIME_EPSILON) {
      touch(draft, id, 'own').clip.start -= end - start;
      changed.add(track);
    }
  }
  removeClips(draft, doomed);
  return changed;
}

/**
 * Ripple delete: takes the time the clips cover (and their linked clips, unless `alone`) out of
 * every unlocked track, video and audio, and closes it up. A clip of another track that lies
 * inside that time goes; one that crosses an edge of it is cut there and the part inside goes;
 * what comes after moves earlier by the length taken. A locked track does not change at all. A
 * failure effect that an edge crosses cannot be cut, which refuses the whole edit.
 */
export function rippleDelete(draft: Draft, ids: readonly string[], alone: boolean): Outcome {
  const { own, partners } = withPartners(draft, ids, alone);
  // The clips named are on unlocked tracks (a linked clip on a locked one only gives its time).
  for (const id of own) touch(draft, id, 'own');
  const spans = unionOf(
    [...own, ...partners].map((id) => {
      const { clip } = placeOf(draft, id);
      return { start: clip.start, end: endOf(draft, clip) };
    }),
  );
  const changed = new Set<string>();
  let removed = 0;
  // From the last stretch to the first: what is done to a later one does not move an earlier one.
  for (const span of spans.reverse()) {
    removed += span.end - span.start;
    for (const track of takeOut(draft, span, 'Ripple delete')) changed.add(track);
  }
  return {
    label: `Ripple delete · removed ${seconds(removed)} from ${changed.size} track${changed.size === 1 ? '' : 's'}`,
    select: [],
  };
}

/** Close gap: pulls the clips after the gap of `track` at video time `at` back to where it begins. */
export function closeGap(draft: Draft, trackId: string, at: number): Outcome {
  const track = findTrack(draft, trackId);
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
