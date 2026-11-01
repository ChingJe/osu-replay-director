/**
 * What the timeline panel shows of an edit time line, worked out without any DOM: the rows of the
 * track list (the video tracks from the top, the audio tracks, the group rows among them, the
 * members of a collapsed group left out), the labels and numbers of the track headers, the draw
 * order each video track really has, and the colour of each group.
 */

import { drawOrder, unitsOf } from '@ord/core/edit';
import type { AudioTrack, EditTimeline, Group, Unit, VideoGroup, VideoTrack } from '@ord/core/edit';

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

/** The rows of the track list of `timeline` (see the module's notes). */
export function timelineRows(timeline: Readonly<EditTimeline>): TimelineRow[] {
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
        rows.push({
          kind: 'group',
          group,
          members: tracks.filter((entry) => entry.group === group.id),
          units: unitsOf(timeline, group.id),
          hue: hues.get(group.id)!,
          open: !group.collapsed,
        });
      }
      if (group?.collapsed === true) continue;
      const list = kind === 'video' ? timeline.video : timeline.audio;
      const members = group === null ? [] : tracks.filter((entry) => entry.group === group.id);
      rows.push({
        kind: 'track',
        track,
        group,
        hue: group === null ? null : hues.get(group.id)!,
        last: group !== null && members.at(-1) === track,
        label: trackLabel(kind, list.indexOf(track as never)),
        order: kind === 'video' ? (infos.get(track.id) ?? null) : null,
      });
    }
  };
  rows.push({ kind: 'section', section: 'video' });
  // The video tracks from the top: the last of the list is the front-most position.
  add([...timeline.video].reverse(), 'video');
  rows.push({ kind: 'section', section: 'audio' });
  add(timeline.audio, 'audio');
  return rows;
}
