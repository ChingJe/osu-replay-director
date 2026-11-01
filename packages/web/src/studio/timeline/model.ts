/**
 * What the timeline panel shows of an edit time line, worked out without any DOM: the rows of the
 * track list (the video tracks from the top, the audio tracks, the group rows among them, the
 * members of a collapsed group left out), the labels and numbers of the track headers, the draw
 * order each video track really has, and the colour of each group.
 */

import { drawOrder, unitsOf } from '@ord/core/edit';
import type { AudioTrack, EditTimeline, Group, Unit, VideoGroup, VideoTrack } from '@ord/core/edit';
import { CLIP_PROPERTIES, groupProperties } from './key-model.ts';
import type { KeyProperty } from './key-model.ts';

export type AnyTrack = VideoTrack | AudioTrack;

/** How many hues the groups cycle through. */
export const GROUP_HUES = 6;

/** What a video track's header says of its draw order. */
export interface OrderInfo {
  /** 1 is the backmost. */
  rank: number;
  of: number;
  /** The track's own priority; null when it has none. */
  own: number | null;
  /** The priority that decides (the track's own, else its group's); null for none. */
  effective: number | null;
  /** Whether the track's own priority is the one that decides. */
  fromGroup: Group | null;
  /** Whether the rank differs from the track's place in the list. */
  moved: boolean;
  tip: string;
}

/** A row of the track list. */
export type TimelineRow =
  | { kind: 'section'; section: 'video' | 'audio' }
  | {
      kind: 'group';
      group: Group;
      members: AnyTrack[];
      units: Unit[];
      hue: number;
      /** The row's members are drawn right under it (it is not collapsed). */
      open: boolean;
      /** Whether keyframe rows of its adjustments follow it. */
      keyed: boolean;
    }
  | {
      kind: 'keys';
      /** Whose keyframes the row shows: the clips of a video track, or the adjustments of a group. */
      of: { kind: 'track'; track: VideoTrack } | { kind: 'group'; group: Group };
      /** The property of the row; null is a group's one thin row of all its keyframes. */
      property: KeyProperty | null;
      label: string;
      /** The group its colour and its band come from (the track's group, or the group itself). */
      group: Group | null;
      hue: number | null;
      /** A member's row (indented under its track); not a group's own. */
      member: boolean;
      /** The last row of its group's rows shown (the tail line goes under it). */
      last: boolean;
    }
  | {
      kind: 'track';
      track: AnyTrack;
      group: Group | null;
      hue: number | null;
      /** The last member of its group's rows shown (the group's tail line goes under it). */
      last: boolean;
      /** V3, A2… */
      label: string;
      order: OrderInfo | null;
    };

/** The hue index of each group, by id: in the order the groups are listed. */
export function groupHues(timeline: Readonly<EditTimeline>): Map<string, number> {
  const hues = new Map<string, number>();
  for (const [index, group] of timeline.groups.entries()) hues.set(group.id, index % GROUP_HUES);
  return hues;
}

/** The label of the track `index` of its kind: V1 is the lowest video track, A1 the top audio track. */
export function trackLabel(kind: 'video' | 'audio', index: number): string {
  return `${kind === 'video' ? 'V' : 'A'}${index + 1}`;
}

/** The draw order of every video track, by track id. */
export function orderInfos(timeline: Readonly<EditTimeline>): Map<string, OrderInfo> {
  const order = drawOrder(timeline);
  const groups = new Map(timeline.groups.map((group) => [group.id, group]));
  const infos = new Map<string, OrderInfo>();
  const total = timeline.video.length;
  order.forEach((index, at) => {
    const track = timeline.video[index]!;
    const group = track.group === null ? null : (groups.get(track.group) ?? null);
    const groupPriority = group?.kind === 'video' ? (group as VideoGroup).priority : null;
    const effective = track.priority ?? groupPriority;
    const rank = at + 1;
    const place = trackLabel('video', index);
    const moved = rank !== index + 1;
    let tip = `Draw order ${rank} of ${total}; 1 = backmost, ${total} = front-most.`;
    if (effective !== null) {
      const source = track.priority !== null ? '' : ` (from the group “${group?.name ?? ''}”)`;
      tip += ` Drawn by priority ${effective}${source}: ${
        effective > 0 ? 'in front of' : 'behind'
      } every track without a priority, whatever its position in the list.`;
    } else if (moved) {
      tip += ` Its position (${place}) alone would give ${index + 1}; another track's priority moved it.`;
    }
    infos.set(track.id, {
      rank,
      of: total,
      own: track.priority,
      effective,
      fromGroup: track.priority === null && groupPriority !== null ? group : null,
      moved,
      tip,
    });
  });
  return infos;
}

/** The ids of the tracks and groups whose keyframe rows are open (a group with keys has its thin row anyway). */
export type OpenKeys = ReadonlySet<string>;

/** Whether any adjustment of `group` has keyframes. */
function groupKeyed(group: Readonly<Group>): boolean {
  return groupProperties(group).some(
    (property) =>
      (group.adjust as unknown as Record<string, { keys: unknown[] }>)[property.id]!.keys.length >
      0,
  );
}

/** The rows of the track list of `timeline` (see the module's notes); `open`: whose keyframe rows are shown. */
export function timelineRows(
  timeline: Readonly<EditTimeline>,
  open: OpenKeys = new Set(),
): TimelineRow[] {
  const hues = groupHues(timeline);
  const groups = new Map(timeline.groups.map((group) => [group.id, group]));
  const infos = orderInfos(timeline);
  const rows: TimelineRow[] = [];
  const seen = new Set<string>();
  const add = (tracks: readonly AnyTrack[], kind: 'video' | 'audio'): void => {
    for (const track of tracks) {
      const group = track.group === null ? null : (groups.get(track.group) ?? null);
      if (group !== null && !seen.has(group.id)) {
        seen.add(group.id);
        const keyRows = open.has(group.id)
          ? groupProperties(group).map((property) => property.id as KeyProperty | null)
          : groupKeyed(group)
            ? [null]
            : [];
        rows.push({
          kind: 'group',
          group,
          members: tracks.filter((entry) => entry.group === group.id),
          units: unitsOf(timeline, group.id),
          hue: hues.get(group.id)!,
          open: !group.collapsed,
          keyed: keyRows.length > 0,
        });
        for (const [index, property] of keyRows.entries()) {
          rows.push({
            kind: 'keys',
            of: { kind: 'group', group },
            property,
            label:
              property === null
                ? 'Group adjustment keys'
                : groupProperties(group).find((entry) => entry.id === property)!.label,
            group,
            hue: hues.get(group.id)!,
            member: false,
            last: group.collapsed && index === keyRows.length - 1,
          });
        }
      }
      if (group?.collapsed === true) continue;
      const list = kind === 'video' ? timeline.video : timeline.audio;
      const members = group === null ? [] : tracks.filter((entry) => entry.group === group.id);
      const last = group !== null && members.at(-1) === track;
      const keyed = track.kind === 'video' && open.has(track.id);
      rows.push({
        kind: 'track',
        track,
        group,
        hue: group === null ? null : hues.get(group.id)!,
        last: last && !keyed,
        label: trackLabel(kind, list.indexOf(track as never)),
        order: kind === 'video' ? (infos.get(track.id) ?? null) : null,
      });
      if (keyed) {
        for (const [index, property] of CLIP_PROPERTIES.entries()) {
          rows.push({
            kind: 'keys',
            of: { kind: 'track', track: track as VideoTrack },
            property: property.id,
            label: property.label,
            group,
            hue: group === null ? null : hues.get(group.id)!,
            member: group !== null,
            last: last && index === CLIP_PROPERTIES.length - 1,
          });
        }
      }
    }
  };
  rows.push({ kind: 'section', section: 'video' });
  // The video tracks from the top: the last of the list is the front-most position.
  add([...timeline.video].reverse(), 'video');
  rows.push({ kind: 'section', section: 'audio' });
  add(timeline.audio, 'audio');
  return rows;
}
