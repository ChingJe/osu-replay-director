/**
 * The edits of groups (folders of adjacent tracks of one kind): make one from tracks, ungroup,
 * and delete a group with its tracks.
 */

import { firstProblem, text } from '../../field-checks.ts';
import type { AudioGroup, VideoGroup } from '../edit-timeline.ts';
import { fixed } from '../keyframes.ts';
import { EDIT_LIMITS, NAME_LIMITS } from '../limits.ts';
import { findGroup, findTrack, moved, newId, refuse, trackLabel } from './draft.ts';
import type { AnyTrack, Draft } from './draft.ts';
import type { Outcome } from './outcome.ts';
import { leaveGroup, membersOf, removeTracks, trackList } from './tracks.ts';

/** A new group of the given tracks; they gather at the place of the highest one on screen. */
export function groupTracks(draft: Draft, trackIds: readonly string[], name: string): Outcome {
  const ids = [...new Set(trackIds)];
  const tracks = ids.map((id) => findTrack(draft, id));
  if (tracks.length < 2) refuse('Select at least two tracks to group them.');
  const kind = tracks[0]!.kind;
  if (tracks.some((track) => track.kind !== kind)) {
    refuse('Groups hold tracks of one kind; the video and its sound stay connected by their link.');
  }
  for (const track of tracks) {
    if (track.group !== null) {
      const group = findGroup(draft, track.group);
      refuse(
        `${trackLabel(draft.tl, track, true)} is already in the group "${group.name}". Ungroup it first.`,
      );
    }
  }
  if (draft.tl.groups.length >= EDIT_LIMITS.groups)
    refuse(`A time line holds at most ${EDIT_LIMITS.groups} groups`);
  const problem = firstProblem(() => text(name, 'name', NAME_LIMITS.group));
  if (problem !== null) refuse(`Not a valid name: ${problem}`);
  const checked = name;
  const id = newId(draft, 'group');
  const list = trackList(draft, kind);
  // The list runs bottom to top for video and top to bottom for audio: what is on top on screen comes
  // last in `video` and first in `audio`.
  const screen: AnyTrack[] = kind === 'video' ? [...list].reverse() : [...list];
  const chosen = new Set(ids);
  const members = screen.filter((track) => chosen.has(track.id));
  const place = screen.findIndex((track) => chosen.has(track.id));
  const others = screen.filter((track) => !chosen.has(track.id));
  const arranged = [...others.slice(0, place), ...members, ...others.slice(place)];
  list.splice(0, list.length, ...(kind === 'video' ? arranged.reverse() : arranged));
  for (const track of members) track.group = id;
  const common = { id, name: checked, collapsed: false, locked: false };
  const group: VideoGroup | AudioGroup =
    kind === 'video'
      ? {
          ...common,
          kind: 'video',
          hidden: false,
          disabled: false,
          priority: null,
          adjust: {
            pivot: null,
            opacity: fixed(1),
            position: fixed([0, 0]),
            scale: fixed(1),
            rotation: fixed(0),
          },
        }
      : { ...common, kind: 'audio', muted: false, adjust: { volumeDb: fixed(0) } };
  draft.tl.groups.push(group);
  moved(draft);
  return {
    label: `Group ${members.map((track) => trackLabel(draft.tl, track)).join(', ')}`,
    select: [id],
  };
}

/** Dissolves a group; its tracks stay where they are and keep what they showed (the adjustment is baked in). */
export function ungroup(draft: Draft, groupId: string): Outcome {
  const group = findGroup(draft, groupId);
  const ids = membersOf(draft, group).map((track) => track.id);
  leaveGroup(draft, group, ids);
  return { label: `Ungroup ‘${group.name}’`, select: ids };
}

/** Deletes a group with its tracks, their clips and the links of those. */
export function removeGroup(draft: Draft, groupId: string): Outcome {
  const group = findGroup(draft, groupId);
  const ids = membersOf(draft, group).map((track) => track.id);
  removeTracks(draft, ids);
  draft.tl.groups = draft.tl.groups.filter((candidate) => candidate.id !== groupId);
  return { label: `Delete group ‘${group.name}’`, select: [] };
}
