/**
 * Trimming an edge of clips. The listed clips go to the new time; so do the partners that are in
 * sync with them (same start and end, offset under half a frame), at the same edge. Going outward
 * into a clip that touches pushes the later clips of the track (a clip's own trim); on a group
 * row nothing is pushed, so the trim stops at the next clip (the edit is refused naming it).
 */

import { clipEnd, TIME_EPSILON } from '../clips.ts';
import type { AudioClip, VideoClip } from '../edit-timeline.ts';
import { pairOffset } from '../links.ts';
import { endOf, listed, partnerOf, placeOf, quoted, refuse, snap, touch } from './draft.ts';
import type { Draft } from './draft.ts';
import { seconds, trimClip } from './geometry.ts';
import type { Outcome } from './outcome.ts';
import { shiftWithPartners } from './ripple.ts';
import type { TimelineEdit } from './timeline-edit.ts';

/** The partner of `clipId` when the two are in sync and cover the same time; null otherwise. */
function syncedPartner(draft: Draft, clipId: string): string | null {
  const partner = partnerOf(draft, clipId);
  if (partner === null) return null;
  const link = draft.tl.links.find((candidate) => candidate.id === partner.link)!;
  const video = placeOf(draft, link.video).clip as VideoClip;
  const audio = placeOf(draft, link.audio).clip as AudioClip;
  const rate = draft.tl.clockRate;
  const offset = pairOffset(video, audio, link.sync, rate);
  if (!(Math.abs(offset) < draft.ctx.frameMs / 2)) return null;
  const same = (a: number, b: number): boolean => Math.abs(a - b) <= TIME_EPSILON;
  const a = placeOf(draft, clipId).clip;
  const b = placeOf(draft, partner.clip).clip;
  return same(a.start, b.start) && same(clipEnd(a, rate), clipEnd(b, rate)) ? partner.clip : null;
}

export function trimClips(draft: Draft, edit: Extract<TimelineEdit, { op: 'trim' }>): Outcome {
  const to = snap(draft, edit.to);
  const own = listed(draft, edit.clips);
  const partners: string[] = [];
  if (!edit.alone) {
    for (const id of own) {
      const partner = syncedPartner(draft, id);
      if (partner !== null && !own.includes(partner) && !partners.includes(partner))
        partners.push(partner);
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
