/**
 * Trimming an edge of clips. The listed clips go to the new time; so do the linked clips that
 * cover the same time as one of them (same start and end), at the same edge. Going outward
 * into a clip that touches pushes the later clips of the track (a clip's own trim); on a group
 * row nothing is pushed, so the trim stops at the next clip (the edit is refused naming it).
 */

import { TIME_EPSILON } from '../clips.ts';
import { endOf, levelPartnersOf, listed, placeOf, quoted, refuse, snap, touch } from './draft.ts';
import type { Draft } from './draft.ts';
import { seconds, trimClip } from './geometry.ts';
import type { Outcome } from './outcome.ts';
import { shiftWithPartners } from './ripple.ts';
import type { TimelineEdit } from './timeline-edit.ts';

export function trimClips(draft: Draft, edit: Extract<TimelineEdit, { op: 'trim' }>): Outcome {
  const to = snap(draft, edit.to);
  const own = listed(draft, edit.clips);
  const partners: string[] = [];
  if (!edit.alone) {
    for (const id of own) {
      for (const partner of levelPartnersOf(draft, id)) {
        if (!own.includes(partner) && !partners.includes(partner)) partners.push(partner);
      }
    }
  }
  const parts = [...own, ...partners];
  for (const id of own) touch(draft, id, 'own');
  for (const id of partners) touch(draft, id, 'partner');
  const first = placeOf(draft, own[0]!);
  const old = edit.edge === 'start' ? first.clip.start : endOf(draft, first.clip);
  if (Math.abs(to - old) <= TIME_EPSILON) refuse('Nothing to trim');
  const outward = edit.edge === 'start' ? to < old : to > old;
  const growth = Math.abs(to - old);
  // A clip's own trim pushes the later clips of its track when a clip touches that edge.
  const touching = first.track.clips.some((other) =>
    edit.edge === 'start'
      ? other !== first.clip && Math.abs(endOf(draft, other) - first.clip.start) <= TIME_EPSILON
      : other !== first.clip && Math.abs(other.start - old) <= TIME_EPSILON,
  );
  const pushing = edit.push && outward && touching;
  const shifts = new Map<string, number>();
  if (pushing) {
    const limit = edit.edge === 'start' ? first.clip.start : old;
    for (const clip of first.track.clips) {
      if (!parts.includes(clip.id) && clip.start >= limit - TIME_EPSILON)
        shifts.set(clip.id, growth);
    }
  }
  for (const id of parts) {
    const { clip } = placeOf(draft, id);
    const role = partners.includes(id) ? 'partner' : 'own';
    if (pushing && edit.edge === 'start') {
      // The clip keeps its start: it grows at the front by showing earlier content, and ends later.
      const keep = clip.start;
      clip.start = keep + growth;
      trimClip(draft, clip, 'start', keep, role);
    } else {
      trimClip(draft, clip, edit.edge, to, role);
    }
  }
  if (pushing) shiftWithPartners(draft, shifts, new Set(parts));
  const name = quoted(draft, placeOf(draft, own[0]!).clip);
  return {
    label: pushing ? `Extend ${name} (pushes ${seconds(growth)})` : `Trim ${name}`,
    select: own,
  };
}
