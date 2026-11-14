/**
 * What the timeline panel shows of an edit time line, worked out without any DOM: the rows of the
 * track list (the video tracks from the top, the audio tracks, the group rows among them, the
 * members of a collapsed group left out), the labels and numbers of the track headers, the draw
 * order each video track really has, and the hue of each group (the mixer's).
 */

import { clipEnd, clipPlaces, drawOrder, levelPartners, linkedPartners } from '@ord/core/edit';
import type {
  AudioClip,
  AudioTrack,
  EditTimeline,
  Group,
  VideoClip,
  VideoTrack,
} from '@ord/core/edit';
import { CLIP_PROPERTIES } from './key-model.ts';
import type { KeyProperty } from './key-model.ts';

export type AnyTrack = VideoTrack | AudioTrack;

/** How many hues the groups cycle through in the mixer. */
export const GROUP_HUES = 6;

/** What a video track's header says of its draw order. */
export interface OrderInfo {
  /** 1 is the backmost. */
  rank: number;
  of: number;
  /** The track's own priority; null when it has none. */
  own: number | null;
  /** The priority that decides: the track's own; null for none. */
  effective: number | null;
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
      /**
       * The ids of the selectable clips on the member tracks (not locked): what a click on the
       * row selects.
       */
      clips: string[];
      /**
       * The span of the member clips, video ms: the block the row shows; null when the members
       * have no clip.
       */
      span: { start: number; end: number } | null;
      /** The row's members are drawn right under it (it is not collapsed). */
      open: boolean;
    }
  | {
      kind: 'keys';
      /** Whose keyframes the row shows: the clips of a video track. */
      of: VideoTrack;
      /** The property of the row. */
      property: KeyProperty;
      label: string;
      /** The group of the track, if it is in one. */
      group: Group | null;
      /** A member's row (indented under its track). */
      member: boolean;
      /** The last row of its group's rows shown (the tail line goes under it). */
      last: boolean;
    }
  | {
      kind: 'track';
      track: AnyTrack;
      group: Group | null;
      /** The last member of its group's rows shown (the group's tail line goes under it). */
      last: boolean;
      /** V3, A2… */
      label: string;
      order: OrderInfo | null;
    };

/** Whether every clip of a group row is selected (and it has some): the row then shows selected. */
export function groupIsSelected(clips: readonly string[], selected: readonly string[]): boolean {
  return clips.length > 0 && clips.every((id) => selected.includes(id));
}

/** A flag of a group's tracks together: all on, all off, or a mix. */
export type MemberFlag = 'on' | 'off' | 'mixed';

/** The state of `flag` over `members`: what a group row's lock, eye and mute buttons show. */
export function memberFlag(
  members: readonly AnyTrack[],
  flag: 'locked' | 'hidden' | 'disabled' | 'muted',
): MemberFlag {
  const set = (track: AnyTrack): boolean => {
    switch (flag) {
      case 'locked':
        return track.locked;
      case 'hidden':
        return track.kind === 'video' && track.hidden;
      case 'disabled':
        return track.kind === 'video' && track.disabled;
      case 'muted':
        return track.kind === 'audio' && track.muted;
    }
  };
  const values = members.map(set);
  if (values.every(Boolean)) return 'on';
  return values.some(Boolean) ? 'mixed' : 'off';
}

/**
 * The ids of the clips of `tracks` that can be selected: those on tracks that are not locked (a
 * clip on a locked track cannot be selected, as in a video editor). What a click on a group row
 * selects.
 */
export function selectableClips(tracks: readonly AnyTrack[]): string[] {
  return tracks.filter((track) => !track.locked).flatMap((track) => track.clips.map((c) => c.id));
}

/**
 * The linked clips the action under way, or one on the selection, would carry along: the
 * partners a move takes, or while an edge is trimmed (`drag.trims`) only those level with the
 * trimmed clips. Clips that are selected, on a locked track (the edit would be refused) or left
 * behind by Alt (`drag.alone`) are not among them. What the timeline outlines.
 */
export function followingClips(
  timeline: Readonly<EditTimeline>,
  selected: readonly string[],
  drag: { readonly alone?: boolean; readonly trims?: readonly string[] } | null,
): ReadonlySet<string> {
  if (drag?.alone === true) return new Set();
  const places = clipPlaces(timeline);
  const trims = drag?.trims;
  const carried =
    trims === undefined
      ? linkedPartners(timeline, selected)
      : new Set(trims.flatMap((id) => levelPartners(timeline, id, places)));
  const own = new Set(trims ?? selected);
  return new Set(
    [...carried].filter((id) => !own.has(id) && places.get(id)?.track.locked === false),
  );
}

/** The hue index of each group, by id: in the order the groups are listed. */
export function groupHues(timeline: Readonly<EditTimeline>): Map<string, number> {
  const hues = new Map<string, number>();
  for (const [index, group] of timeline.groups.entries()) hues.set(group.id, index % GROUP_HUES);
  return hues;
}

/**
 * The label of the track `index` of its kind: V1 is the lowest video track, A1 the top audio
 * track.
 */
export function trackLabel(kind: 'video' | 'audio', index: number): string {
  return `${kind === 'video' ? 'V' : 'A'}${index + 1}`;
}

/** The draw order of every video track, by track id. */
export function orderInfos(timeline: Readonly<EditTimeline>): Map<string, OrderInfo> {
  const order = drawOrder(timeline);
  const infos = new Map<string, OrderInfo>();
  const total = timeline.video.length;
  order.forEach((index, at) => {
    const track = timeline.video[index]!;
    const effective = track.priority;
    const rank = at + 1;
    const place = trackLabel('video', index);
    const moved = rank !== index + 1;
    let tip = `Draw order ${rank} of ${total}; 1 = backmost, ${total} = front-most.`;
    if (effective !== null) {
      tip += ` Drawn by priority ${effective}: ${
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
      moved,
      tip,
    });
  });
  return infos;
}

/** The ids of the tracks whose keyframe rows are open. */
export type OpenKeys = ReadonlySet<string>;

/** The span of the clips on `tracks`, video ms; null for none. */
function spanOf(
  timeline: Readonly<EditTimeline>,
  tracks: readonly AnyTrack[],
): { start: number; end: number } | null {
  let start = Number.POSITIVE_INFINITY;
  let end = Number.NEGATIVE_INFINITY;
  for (const track of tracks) {
    for (const clip of track.clips as readonly (VideoClip | AudioClip)[]) {
      start = Math.min(start, clip.start);
      end = Math.max(end, clipEnd(clip, timeline.clockRate));
    }
  }
  return start === Number.POSITIVE_INFINITY ? null : { start, end };
}

/**
 * The rows of the track list of `timeline` (see the module's notes); `open`: whose keyframe rows
 * are shown.
 */
export function timelineRows(
  timeline: Readonly<EditTimeline>,
  open: OpenKeys = new Set(),
): TimelineRow[] {
  const groups = new Map(timeline.groups.map((group) => [group.id, group]));
  const infos = orderInfos(timeline);
  const rows: TimelineRow[] = [];
  const seen = new Set<string>();
  const add = (tracks: readonly AnyTrack[], kind: 'video' | 'audio'): void => {
    for (const track of tracks) {
      const group = track.group === null ? null : (groups.get(track.group) ?? null);
      if (group !== null && !seen.has(group.id)) {
        seen.add(group.id);
        const members = tracks.filter((entry) => entry.group === group.id);
        rows.push({
          kind: 'group',
          group,
          members,
          clips: selectableClips(members),
          span: spanOf(timeline, members),
          open: !group.collapsed,
        });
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
        last: last && !keyed,
        label: trackLabel(kind, list.indexOf(track as never)),
        order: kind === 'video' ? (infos.get(track.id) ?? null) : null,
      });
      if (keyed) {
        for (const [index, property] of CLIP_PROPERTIES.entries()) {
          rows.push({
            kind: 'keys',
            of: track as VideoTrack,
            property: property.id,
            label: property.label,
            group,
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
