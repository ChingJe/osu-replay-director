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
  /** The clips pushed because of what is before them on their own track. */
  alongTrack: Set<string>;
}

function placeIn(plan: Planning, id: string): ClipPlace {
  return plan.places.get(id)!;
}

function touches(plan: Planning, id: string, edge: 'start' | 'end'): boolean {
  const { clip, track } = placeIn(plan, id);
  const clips: readonly ClipPlace['clip'][] = track.clips;
  const index = clips.indexOf(clip);
  const other = clips[edge === 'start' ? index - 1 : index + 1];
  if (other === undefined) return false;
  const rate = plan.timeline.clockRate;
  const gap =
    edge === 'start' ? clip.start - clipEnd(other, rate) : other.start - clipEnd(clip, rate);
  return Math.abs(gap) <= TIME_EPSILON;
}

/**
 * Pushes `id` at least `count` lengths; true when that is further than before. More than there
 * are pushing clips means the links lead in a circle, and no distance would do.
 */
function raise(plan: Planning, id: string, count: number): boolean {
  if (count <= (plan.pushes.get(id) ?? 0)) return false;
  if (count > plan.pushing.size) {
    refuse(
      `${quoted(placeIn(plan, id).clip)} is linked to a clip that moves by a different amount; unlink it first`,
    );
  }
  plan.pushes.set(id, count);
  return true;
}

/**
 * From a pushing clip on, or a moved one with the next against it, every later clip of the track
 * moves at least as far as the one before it, and one length further when that one is pushing.
 */
function pushAlongTracks(plan: Planning, tracks: ReadonlySet<ClipPlace['track']>): boolean {
  let raised = false;
  for (const track of tracks) {
    let least = 0;
    for (const clip of track.clips) {
      if (least > 0) {
        plan.alongTrack.add(clip.id);
        raised = raise(plan, clip.id, least) || raised;
      }
      const pushing = plan.pushing.has(clip.id);
      // A clip moved by its link with room after it takes nothing along.
      if (least > 0 || pushing || touches(plan, clip.id, 'end')) {
        least = Math.max(least, (plan.pushes.get(clip.id) ?? 0) + (pushing ? 1 : 0));
      }
    }
  }
  return raised;
}

/** Whether the clip, or what is level with it, is before `source` on the track of `source`. */
function isBefore(plan: Planning, id: string, source: ClipPlace): boolean {
  return (plan.units.get(id) ?? [id]).some((member) => {
    const place = placeIn(plan, member);
    return place.track === source.track && place.clip.start < source.clip.start;
  });
}

/**
 * Linked clips move as far as the one of them pushed furthest. Not one that is before it on its
 * own track: it is what pushes it.
 */
function pushLinks(plan: Planning): boolean {
  let raised = false;
  for (const link of plan.timeline.links) {
    for (const from of link.clips) {
      const count = plan.pushes.get(from);
      if (count === undefined) continue;
      const source = placeIn(plan, from);
      for (const id of link.clips) {
        if (!isBefore(plan, id, source)) raised = raise(plan, id, count) || raised;
      }
    }
  }
  return raised;
}

function push(plan: Planning): void {
  const tracks = new Set([...plan.pushing].map((id) => placeIn(plan, id).track));
  let raised = true;
  while (raised) {
    const along = pushAlongTracks(plan, tracks);
    raised = pushLinks(plan) || along;
  }
}

/**
 * A pushing clip keeps its start, and with it the trimmed clips linked to it, or their content
 * would part from its own. Not one before it on its track, which it would then grow into.
 */
function keptStarts(plan: Planning): Set<string> {
  const kept = new Set(plan.pushing);
  for (const link of plan.timeline.links) {
    for (const from of link.clips) {
      if (!plan.pushing.has(from)) continue;
      const source = placeIn(plan, from);
      for (const id of link.clips) {
        if (plan.units.has(id) && !isBefore(plan, id, source)) kept.add(id);
      }
    }
  }
  return kept;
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
    alongTrack: new Set(),
  };
  if (outward) {
    plan.pushing = new Set(own.filter((id) => touches(plan, id, edge)));
    push(plan);
  }
  return {
    trimmed: new Set(units.keys()),
    keepStart: edge === 'start' ? keptStarts(plan) : new Set(),
    pushes: plan.pushes,
    byLink: new Set([...plan.pushes.keys()].filter((id) => !plan.alongTrack.has(id))),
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
