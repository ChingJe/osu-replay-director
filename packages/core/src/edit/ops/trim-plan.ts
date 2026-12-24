/**
 * Which clips a trim of several clips changes, and how far each is pushed, in lengths of the trim:
 * the edge of every one of them moves by the same length, so a push is a whole number of those.
 */

import { clipEnd, clipPlaces, TIME_EPSILON } from '../clips.ts';
import type { ClipPlace } from '../clips.ts';
import type { EditTimeline } from '../edit-timeline.ts';
import { levelPartners } from '../links.ts';
import { quoted, Refusal, refuse } from './draft.ts';

export interface TrimPlan {
  /** The clips whose length changes: those listed and those linked and level with one of them. */
  trimmed: ReadonlySet<string>;
  /** The trimmed clips that keep their start while their start edge is pulled. */
  keepStart: ReadonlySet<string>;
  /** The clips that move later, each by so many lengths of the trim. */
  pushes: ReadonlyMap<string, number>;
  /** The pushed clips that move only because they are linked to another. */
  byLink: ReadonlySet<string>;
}

interface Planning {
  timeline: Readonly<EditTimeline>;
  places: ReadonlyMap<string, ClipPlace>;
  /** Each trimmed clip with those level with it, itself included. */
  units: ReadonlyMap<string, readonly string[]>;
  /** The listed clips with a clip touching the edge pulled outward. */
  pushing: ReadonlySet<string>;
  pushes: Map<string, number>;
  byLink: Set<string>;
}

function placeIn(plan: Planning, id: string): ClipPlace {
  return plan.places.get(id)!;
}

function endIn(plan: Planning, id: string): number {
  return clipEnd(placeIn(plan, id).clip, plan.timeline.clockRate);
}

/** Whether the two clips play at some same time. */
function together(plan: Planning, a: string, b: string): boolean {
  return (
    placeIn(plan, a).clip.start < endIn(plan, b) - TIME_EPSILON &&
    placeIn(plan, b).clip.start < endIn(plan, a) - TIME_EPSILON
  );
}

function refuseApart(plan: Planning, id: string): never {
  refuse(
    `${quoted(placeIn(plan, id).clip)} is linked to a clip that moves by a different amount; unlink it first`,
  );
}

function touches(plan: Planning, id: string, edge: 'start' | 'end'): boolean {
  const { clip, track } = placeIn(plan, id);
  const clips: readonly ClipPlace['clip'][] = track.clips;
  const index = clips.indexOf(clip);
  const other = clips[edge === 'start' ? index - 1 : index + 1];
  if (other === undefined) return false;
  const gap = edge === 'start' ? clip.start - endIn(plan, other.id) : other.start - endIn(plan, id);
  return Math.abs(gap) <= TIME_EPSILON;
}

/** Every clip after a pushing one of its track moves by one length more than the one before it. */
function pushAlongTracks(plan: Planning): void {
  const tracks = new Set([...plan.pushing].map((id) => placeIn(plan, id).track));
  for (const track of tracks) {
    let count = 0;
    for (const clip of track.clips) {
      if (count > 0) plan.pushes.set(clip.id, count);
      if (plan.pushing.has(clip.id)) count++;
    }
  }
}

/** Clips that are linked and level stay level. */
function pushUnits(plan: Planning): void {
  for (const unit of new Set(plan.units.values())) {
    const counts = new Set(unit.flatMap((id) => plan.pushes.get(id) ?? []));
    if (counts.size > 1) refuseApart(plan, unit[0]!);
    for (const count of counts) for (const id of unit) plan.pushes.set(id, count);
  }
}

/**
 * The links of pushed clips move with them, except a pushing clip (and what is level with it) and
 * what a pushed clip comes after on its own track.
 */
function pushLinks(plan: Planning): void {
  for (const link of plan.timeline.links) {
    const pushed = link.clips.filter((id) => plan.pushes.has(id));
    if (pushed.length === 0) continue;
    for (const id of link.clips) {
      if (plan.pushes.has(id)) continue;
      if (plan.units.get(id)?.some((member) => plan.pushing.has(member))) continue;
      const own = placeIn(plan, id);
      const leading = pushed.filter((other) => {
        const place = placeIn(plan, other);
        return place.track !== own.track || place.clip.start < own.clip.start;
      });
      const near = leading.filter((other) => together(plan, id, other));
      const counts = new Set((near.length > 0 ? near : leading).map((x) => plan.pushes.get(x)!));
      if (counts.size > 1) refuseApart(plan, id);
      for (const count of counts) {
        plan.pushes.set(id, count);
        plan.byLink.add(id);
      }
    }
    for (const a of link.clips) {
      for (const b of link.clips) {
        if (placeIn(plan, a).track === placeIn(plan, b).track || !together(plan, a, b)) continue;
        if ((plan.pushes.get(a) ?? 0) !== (plan.pushes.get(b) ?? 0)) refuseApart(plan, a);
      }
    }
  }
}

/** `own` are clips of the time line, without repeats; `outward`: the edge makes them longer. */
export function planTrim(
  timeline: Readonly<EditTimeline>,
  places: ReadonlyMap<string, ClipPlace>,
  own: readonly string[],
  edge: 'start' | 'end',
  outward: boolean,
): TrimPlan {
  const units = new Map<string, readonly string[]>();
  for (const id of own) {
    if (units.has(id)) continue;
    const unit = [id, ...levelPartners(timeline, id, places)];
    for (const member of unit) units.set(member, unit);
  }
  const plan: Planning = {
    timeline,
    places,
    units,
    pushing: new Set(),
    pushes: new Map(),
    byLink: new Set(),
  };
  if (outward) {
    plan.pushing = new Set(own.filter((id) => touches(plan, id, edge)));
    pushAlongTracks(plan);
    pushUnits(plan);
    pushLinks(plan);
  }
  const keepStart = new Set<string>();
  if (edge === 'start') {
    for (const unit of new Set(units.values())) {
      if (unit.some((id) => plan.pushing.has(id))) for (const id of unit) keepStart.add(id);
    }
  }
  return {
    trimmed: new Set(units.keys()),
    keepStart,
    pushes: plan.pushes,
    byLink: plan.byLink,
  };
}

/** The clips a trim of `own` pushes later when it makes them longer; none when it is refused. */
export function clipsPushedByTrim(
  timeline: Readonly<EditTimeline>,
  own: readonly string[],
  edge: 'start' | 'end',
): ReadonlySet<string> {
  try {
    return new Set(planTrim(timeline, clipPlaces(timeline), own, edge, true).pushes.keys());
  } catch (error) {
    if (error instanceof Refusal) return new Set();
    throw error;
  }
}
