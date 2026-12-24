/**
 * Trimming one edge of several clips by one length. Clip starts and ends are straight lines in
 * that length, so where the first two clips meet is worked out rather than searched for.
 */

import { copyData } from '../../field-checks.ts';
import { TIME_EPSILON } from '../clips.ts';
import { MAX_VIDEO_MS } from '../limits.ts';
import { timelineRefusal } from '../timeline-refusal.ts';
import {
  endOf,
  listed,
  newDraft,
  placeOf,
  placesOf,
  quoted,
  Refusal,
  refuse,
  snap,
  touch,
  verifyTracks,
} from './draft.ts';
import type { AnyClip, AnyTrack, Draft } from './draft.ts';
import { seconds, trimClip } from './geometry.ts';
import type { Role } from './geometry.ts';
import type { Outcome } from './outcome.ts';
import type { TimelineEdit } from './timeline-edit.ts';
import { planTrim } from './trim-plan.ts';

interface Motion {
  id: string;
  /** ms per ms of the trim. */
  startRate: number;
  /** ms per ms of the trim; 0 for a clip that is only moved. */
  lengthRate: number;
  role: Role;
  start: number;
  length: number;
}

interface Trim {
  edge: 'start' | 'end';
  /** 1: the edge moves later; -1: earlier. */
  direction: 1 | -1;
  motions: ReadonlyMap<string, Motion>;
}

function move(draft: Draft, trim: Trim, clip: AnyClip, motion: Motion, by: number): void {
  const start = motion.start + motion.startRate * by;
  if (motion.lengthRate === 0) clip.start = start;
  else if (trim.edge === 'start') {
    clip.start = start - trim.direction * by;
    trimClip(draft, clip, 'start', start, motion.role);
  } else {
    clip.start = start;
    trimClip(draft, clip, 'end', start + motion.length + trim.direction * by, motion.role);
  }
}

function moveAll(draft: Draft, trim: Trim, by: number): void {
  for (const motion of trim.motions.values()) {
    move(draft, trim, placeOf(draft, motion.id).clip, motion, by);
  }
}

function refusalAt(draft: Draft, trim: Trim, by: number): string | null {
  const probe = newDraft(draft.before, draft.ctx);
  try {
    for (const { id, role } of trim.motions.values()) touch(probe, id, role);
    moveAll(probe, trim, by);
    verifyTracks(probe);
  } catch (error) {
    if (error instanceof Refusal) return error.message;
    throw error;
  }
  for (const id of trim.motions.keys()) {
    const { clip } = placeOf(probe, id);
    if (endOf(probe, clip) > MAX_VIDEO_MS + TIME_EPSILON) {
      return `${quoted(clip)} would end past the longest video (${seconds(MAX_VIDEO_MS)})`;
    }
  }
  return timelineRefusal(probe.tl, probe.ctx.styles);
}

function roomFor(draft: Draft, trim: Trim, by: number): number {
  let room = by;
  const { frameMs } = draft.ctx;
  const limit = (space: number, closing: number): void => {
    if (closing <= 0) return;
    let most = Math.max(0, space) / closing;
    // Closing twice as fast or more, the two meet between two frames.
    if (closing > 1) most = Math.floor((most + TIME_EPSILON) / frameMs) * frameMs;
    room = Math.min(room, most);
  };
  const tracks = new Set<AnyTrack>([...trim.motions.keys()].map((id) => placeOf(draft, id).track));
  for (const track of tracks) {
    let before: { end: number; rate: number } | null = null;
    for (const clip of track.clips) {
      const motion = trim.motions.get(clip.id);
      const startRate = motion?.startRate ?? 0;
      const endRate = startRate + (motion?.lengthRate ?? 0);
      const end = endOf(draft, clip);
      if (before !== null) limit(clip.start - before.end, before.rate - startRate);
      limit(clip.start, -startRate);
      limit(MAX_VIDEO_MS - end, endRate);
      before = { end, rate: endRate };
    }
  }
  return room;
}

/**
 * The longest trim up to `by` that `motion`'s clip can take, with the pressed edge (at `edge`) on
 * the frame grid when that is less than `by`.
 */
function reach(draft: Draft, trim: Trim, motion: Motion, edge: number, by: number): number {
  const clip = placeOf(draft, motion.id).clip;
  const fits = (length: number): boolean => {
    try {
      move(draft, trim, copyData(clip) as AnyClip, motion, length);
      return true;
    } catch (error) {
      if (error instanceof Refusal) return false;
      throw error;
    }
  };
  if (fits(by)) return by;
  const { frameMs } = draft.ctx;
  const { direction } = trim;
  const first = direction > 0 ? Math.floor(edge / frameMs) + 1 : Math.ceil(edge / frameMs) - 1;
  const lengthAt = (step: number): number =>
    direction * ((first + direction * step) * frameMs - edge);
  let low = -1;
  let high = Math.floor((by - lengthAt(0)) / frameMs) + 1;
  while (high - low > 1) {
    const middle = Math.floor((low + high) / 2);
    if (lengthAt(middle) <= by && fits(lengthAt(middle))) low = middle;
    else high = middle;
  }
  return low < 0 ? 0 : lengthAt(low);
}

export function trimTogether(
  draft: Draft,
  edit: Extract<TimelineEdit, { op: 'trimTogether' }>,
): Outcome {
  const to = snap(draft, edit.to);
  const own = listed(draft, edit.clips);
  const pressed = placeOf(draft, own[0]!).clip;
  const old = edit.edge === 'start' ? pressed.start : endOf(draft, pressed);
  if (Math.abs(to - old) <= TIME_EPSILON) refuse('Nothing to trim');
  const direction = to > old ? 1 : -1;
  const outward = edit.edge === 'start' ? direction < 0 : direction > 0;
  const plan = planTrim(draft.tl, placesOf(draft), own, edit.edge, outward);
  const motions = new Map<string, Motion>();
  for (const id of new Set([...own, ...plan.trimmed, ...plan.pushes.keys()])) {
    const { clip } = placeOf(draft, id);
    const trimmed = plan.trimmed.has(id);
    const grows = edit.edge === 'start' && trimmed && !plan.keepStart.has(id);
    const follows = !own.includes(id) && (trimmed || plan.byLink.has(id));
    const role: Role = follows ? 'partner' : 'own';
    touch(draft, id, role);
    motions.set(id, {
      id,
      startRate: (plan.pushes.get(id) ?? 0) + (grows ? direction : 0),
      lengthRate: trimmed ? (outward ? 1 : -1) : 0,
      role,
      start: clip.start,
      length: endOf(draft, clip) - clip.start,
    });
  }
  const trim: Trim = { edge: edit.edge, direction, motions };
  const asked = Math.abs(to - old);
  let by = roomFor(draft, trim, asked);
  // Shortest first: it likely stops soonest, and each clip that lowers `by` costs a search.
  for (const motion of [...motions.values()].sort((a, b) => a.length - b.length)) {
    if (motion.lengthRate !== 0) by = reach(draft, trim, motion, old, by);
  }
  let stopped: string | null = null;
  if (by < asked - TIME_EPSILON) {
    stopped = refusalAt(draft, trim, Math.min(asked, by + draft.ctx.frameMs));
    if (by <= TIME_EPSILON) refuse(stopped ?? 'Nothing to trim');
  }
  moveAll(draft, trim, by);
  const name = own.length === 1 ? quoted(pressed) : `${own.length} clips`;
  const pushed = Math.max(0, ...plan.pushes.values()) * by;
  return {
    label: pushed > 0 ? `Extend ${name} (pushes ${seconds(pushed)})` : `Trim ${name}`,
    select: own,
    ...(stopped === null ? {} : { stopped }),
  };
}
