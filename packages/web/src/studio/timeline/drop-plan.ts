/**
 * Where a dragged track (or a whole group) lands when dropped in the track list, and how the drop
 * is shown: the tree drop. A drop is a place between two entries of the list, cut at each entry's
 * middle; between two members of a group it is inside the group, between two entries outside
 * every group it is outside; at a group's edges (above its first member, below its last, below a
 * collapsed group row) the pointer's side of the grip column decides (right: inside, left:
 * outside); on a collapsed group row the track joins the group as its last. A group row dragged
 * moves as a whole among the entries of the top level and never into another group.
 *
 * Pure: the geometry comes in as numbers, the plan comes out as the `moveTracks` edit, the
 * insertion line and what to light up.
 */

import type { EditTimeline, TimelineEdit } from '@ord/core/edit';
import { trackLabel } from './model.ts';

/** A row of the list the drop works on (one kind of track), as it is on screen. */
export interface DropRow {
  /** The id of the group (a group row) or of the track. */
  id: string;
  kind: 'group' | 'track';
  /** The group a track row belongs to; null for others. */
  group: string | null;
  top: number;
  bottom: number;
}

export interface DropInput {
  timeline: Readonly<EditTimeline>;
  kind: 'video' | 'audio';
  /** Shown top to bottom. */
  rows: readonly DropRow[];
  /** What is dragged. */
  dragged: { kind: 'track' | 'group'; id: string };
  pointer: { x: number; y: number };
  /** The x where the grip column ends: a pointer right of it is inside a group. */
  gripX: number;
}

export interface DropPlan {
  /** The edit to make; null when the drop changes nothing. */
  edit: Extract<TimelineEdit, { op: 'moveTracks' }> | null;
  /** The insertion line: the y it is drawn at and whether it is indented (inside a group). */
  line: { y: number; indent: boolean } | null;
  /** The group lit up (its row and members); null for none. */
  lit: string | null;
  /** The drop is on a collapsed group row (the row lights up; no line). */
  onto: boolean;
  /** The status line. */
  text: string;
}

type Track = EditTimeline['video'][number] | EditTimeline['audio'][number];

function nameOf(timeline: Readonly<EditTimeline>, kind: 'video' | 'audio', track: Track): string {
  const list = kind === 'video' ? timeline.video : timeline.audio;
  const label = trackLabel(kind, list.indexOf(track as never));
  return track.name === '' ? label : `${label} ${track.name}`;
}

/** The underlying index in `rest` (the list without the dragged tracks) for display index `d`. */
function underlying(kind: 'video' | 'audio', length: number, d: number): number {
  // The video list is bottom to top, shown top to bottom.
  return kind === 'video' ? length - d : d;
}

/** The plan of a drop of `input.dragged` with the pointer where it is. */
export function planDrop(input: DropInput): DropPlan {
  const { timeline, kind, rows, dragged, pointer, gripX } = input;
  const tracks: readonly Track[] = kind === 'video' ? timeline.video : timeline.audio;
  const display = kind === 'video' ? [...tracks].reverse() : [...tracks];
  const groups = new Map(timeline.groups.map((group) => [group.id, group]));
  const moving =
    dragged.kind === 'group'
      ? display.filter((track) => track.group === dragged.id)
      : display.filter((track) => track.id === dragged.id);
  const movingIds = new Set(moving.map((track) => track.id));
  const rest = display.filter((track) => !movingIds.has(track.id));
  const restUnderlying = tracks.filter((track) => !movingIds.has(track.id));
  const own = dragged.kind === 'group' ? dragged.id : (moving[0]?.group ?? null);

  // The entries the pointer is between: the rows that are not what is dragged.
  const entries = rows.filter(
    (row) =>
      !(row.kind === 'track' && movingIds.has(row.id)) &&
      !(row.kind === 'group' && dragged.kind === 'group' && row.id === dragged.id),
  );
  const middle = (row: DropRow): number => (row.top + row.bottom) / 2;
  const y = pointer.y;
  const collapsed = (row: DropRow): boolean =>
    row.kind === 'group' &&
    !entries.some((entry) => entry.kind === 'track' && entry.group === row.id);

  // Which entry, and whether on a collapsed group row (28 %–80 % of its height).
  let slot = entries.filter((row) => middle(row) < y).length;
  let onto: DropRow | null = null;
  if (dragged.kind === 'track') {
    for (const row of entries) {
      if (!collapsed(row) || y < row.top || y > row.bottom) continue;
      const f = (y - row.top) / Math.max(1, row.bottom - row.top);
      if (f >= 0.28 && f <= 0.8) onto = row;
    }
  }

  let text: string;
  let target: string | null = null;
  let displayIndex: number; // among `rest`, 0 is the top
  let line: DropPlan['line'] = null;
  const firstOf = (group: string): number => rest.findIndex((track) => track.group === group);
  const lastOf = (group: string): number => rest.findLastIndex((track) => track.group === group);

  if (dragged.kind === 'group') {
    // Top-level entries: a track outside every group, or a group with its members.
    const units: { top: number; bottom: number; first: number; group: string | null }[] = [];
    for (const row of entries) {
      const last = units.at(-1);
      if (row.kind === 'track' && row.group !== null && last?.group === row.group) {
        last.bottom = row.bottom;
      } else if (row.kind === 'track' && row.group !== null) {
        units.push({ top: row.top, bottom: row.bottom, first: -1, group: row.group });
      } else {
        units.push({
          top: row.top,
          bottom: row.bottom,
          first: -1,
          group: row.kind === 'group' ? row.id : null,
        });
      }
    }
    slot = units.filter((unit) => (unit.top + unit.bottom) / 2 < y).length;
    const next = units[slot];
    displayIndex = next === undefined ? rest.length : rest.findIndex((t) => unitStart(t, next));
    function unitStart(track: Track, unit: (typeof units)[number]): boolean {
      if (unit.group !== null) return track.group === unit.group;
      return rows.some(
        (row) => row.kind === 'track' && row.id === track.id && row.top === unit.top,
      );
    }
    if (displayIndex < 0) displayIndex = rest.length;
    line = { y: next === undefined ? (units.at(-1)?.bottom ?? 0) : next.top, indent: false };
    const name = groups.get(dragged.id)?.name ?? 'group';
    const before = next === undefined ? null : rest[displayIndex];
    text = `Move the group ${name} ${
      before === undefined || before === null
        ? `to the end of the ${kind} tracks`
        : `above ${nameOf(timeline, kind, before)}`
    }`;
  } else if (onto !== null) {
    target = onto.id;
    const last = lastOf(onto.id);
    displayIndex = last < 0 ? rest.length : last + 1;
    const name = groups.get(onto.id)?.name ?? 'group';
    text = `Drop into ${name} (as its last track)`;
  } else {
    const prev = entries[slot - 1];
    const next = entries[slot];
    const nextGroup = next?.kind === 'track' ? next.group : null;
    const inside = pointer.x >= gripX;
    let place: 'in' | 'top' | 'end' | 'out' = 'out';
    let prevGroup: string | null = null;
    if (prev?.kind === 'group') {
      prevGroup = prev.id;
      if (collapsed(prev)) place = 'end';
      else if (nextGroup === prev.id) place = 'top';
    } else if (prev?.kind === 'track' && prev.group !== null) {
      prevGroup = prev.group;
      place = nextGroup === prev.group ? 'in' : 'end';
    }
    const intoGroup = place === 'in' || ((place === 'top' || place === 'end') && inside);
    if (intoGroup) target = prevGroup;
    const boundary = place === 'top' || place === 'end';
    if (intoGroup && prevGroup !== null) {
      if (place === 'end') displayIndex = lastOf(prevGroup) + 1;
      else if (place === 'top') displayIndex = firstOf(prevGroup);
      else displayIndex = rest.findIndex((track) => track.id === next!.id);
    } else if (place === 'top' && prevGroup !== null) {
      // Outside, above the group row.
      displayIndex = firstOf(prevGroup);
    } else if (next === undefined) {
      displayIndex = rest.length;
    } else if (next.kind === 'group') {
      displayIndex = firstOf(next.id);
      if (displayIndex < 0) displayIndex = rest.length;
    } else {
      displayIndex = rest.findIndex((track) => track.id === next.id);
    }
    if (displayIndex < 0) displayIndex = rest.length;
    // The line: at the top of the entry after the slot, or the bottom of the entry before it.
    let lineY: number;
    if (intoGroup && place === 'end') lineY = prev!.bottom;
    else if (intoGroup && place === 'top') lineY = next!.top;
    else if (place === 'top' && prev !== undefined) lineY = prev.top;
    else lineY = next === undefined ? (prev?.bottom ?? 0) : next.top;
    line = { y: lineY, indent: intoGroup };
    const anchor = rest[displayIndex];
    const where =
      anchor === undefined ? `the end of the ${kind} tracks` : nameOf(timeline, kind, anchor);
    if (intoGroup) {
      const name = groups.get(target!)?.name ?? 'group';
      text =
        place === 'end'
          ? `Drop into ${name}, as its last track`
          : place === 'top'
            ? `Drop into ${name}, as its first track`
            : `Drop into ${name}, above ${where}`;
    } else {
      text = `Drop outside groups, ${anchor === undefined ? `at ${where}` : `above ${where}`}`;
    }
    if (boundary) {
      text += intoGroup
        ? ' (pointer left of the grip column = outside)'
        : ` (pointer to the right = into ${groups.get(prevGroup!)?.name ?? 'the group'})`;
    }
  }

  // The result: unchanged when the order and the group stay.
  const before = restUnderlying.length;
  const index = underlying(kind, before, displayIndex);
  const target2 = dragged.kind === 'group' ? dragged.id : target;
  const result = [...restUnderlying];
  result.splice(index, 0, ...(kind === 'video' ? [...moving].reverse() : moving));
  const same = target2 === own && result.every((track, at) => track.id === tracks[at]?.id);
  if (same && !onto) {
    const name =
      dragged.kind === 'group'
        ? `The group ${groups.get(dragged.id)?.name}`
        : nameOf(timeline, kind, moving[0]!);
    return { edit: null, line, lit: target, onto: false, text: `${name} stays where it is` };
  }
  return {
    edit: {
      op: 'moveTracks',
      tracks: (kind === 'video' ? [...moving].reverse() : moving).map((track) => track.id),
      index,
      group: target2,
    },
    line: onto === null ? line : null,
    lit: target,
    onto: onto !== null,
    text,
  };
}
