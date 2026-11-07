/**
 * The edits of tracks: add, delete, set a track's own fields, and move tracks in the list (the
 * tree drop: into a group, out of it, or a whole group). A track that leaves its group takes the
 * group's adjustment with it (baked), so that nothing on the picture or in the sound changes.
 */

import { boolean, firstProblem, integer, number, text } from '../../field-checks.ts';
import type { AudioTrack, Group, VideoTrack } from '../edit-timeline.ts';
import { EDIT_LIMITS, NAME_LIMITS, PRIORITY_LIMITS, VOLUME_LIMITS } from '../limits.ts';
import { bakeGroupAdjust, isDefaultAdjust } from './bake.ts';
import {
  findGroup,
  findTrack,
  isLocked,
  moved,
  newId,
  placeOf,
  quoted,
  refuse,
  removeClips,
  touchTrack,
  trackLabel,
} from './draft.ts';
import type { AnyTrack, Draft } from './draft.ts';
import { fieldName } from './field-names.ts';
import type { Outcome } from './outcome.ts';
import type { TimelineEdit } from './timeline-edit.ts';

/** The track list of a kind (the draft's own array). */
export function trackList(draft: Draft, kind: 'video' | 'audio'): AnyTrack[] {
  return kind === 'video' ? draft.tl.video : draft.tl.audio;
}

/** The tracks of `group`, in list order. */
export function membersOf(draft: Draft, group: Group): AnyTrack[] {
  return trackList(draft, group.kind).filter((track) => track.group === group.id);
}

/** Refuses a place between two tracks of one group when the track would not belong to it. */
function insideGroup(draft: Draft, list: readonly AnyTrack[], index: number): Group | null {
  const before = index > 0 ? list[index - 1]! : null;
  const after = index < list.length ? list[index]! : null;
  if (before === null || after === null || before.group === null || before.group !== after.group) {
    return null;
  }
  return findGroup(draft, before.group);
}

export function addTrack(draft: Draft, edit: Extract<TimelineEdit, { op: 'addTrack' }>): Outcome {
  const list = trackList(draft, edit.kind);
  const limit = edit.kind === 'video' ? EDIT_LIMITS.videoTracks : EDIT_LIMITS.audioTracks;
  if (list.length >= limit) refuse(`A time line holds at most ${limit} ${edit.kind} tracks`);
  if (!Number.isInteger(edit.index) || edit.index < 0 || edit.index > list.length) {
    refuse('There is no such place in the track list');
  }
  if (edit.group === null) {
    const inside = insideGroup(draft, list, edit.index);
    if (inside !== null)
      refuse(`That place is inside the group ‘${inside.name}’; add the track above or below it`);
  } else {
    const group = findGroup(draft, edit.group);
    if (group.kind !== edit.kind)
      refuse(`A ${edit.kind} track cannot go into a ${group.kind} group`);
    const at = list.flatMap((track, index) => (track.group === group.id ? [index] : []));
    if (edit.index < at[0]! || edit.index > at[at.length - 1]! + 1) {
      refuse(`A track added to ‘${group.name}’ goes among its tracks`);
    }
  }
  const id = newId(draft, edit.kind);
  const base = { id, name: '', group: edit.group, locked: false };
  const track: AnyTrack =
    edit.kind === 'video'
      ? { ...base, kind: 'video', hidden: false, disabled: false, priority: null, clips: [] }
      : { ...base, kind: 'audio', muted: false, volumeDb: 0, clips: [] };
  list.splice(edit.index, 0, track);
  moved(draft);
  return { label: `Add ${edit.kind} track`, select: [id] };
}

/** Drops a track whose group has no other member: the group goes with it. */
function dropEmptyGroups(draft: Draft): void {
  draft.tl.groups = draft.tl.groups.filter((group) =>
    trackList(draft, group.kind).some((track) => track.group === group.id),
  );
}

/** Removes tracks with their clips and links; clips that followed a removed video track follow none. */
export function removeTracks(draft: Draft, ids: readonly string[]): void {
  const doomed = ids.map((id) => findTrack(draft, id));
  const clips = new Set<string>();
  for (const track of doomed) {
    touchTrack(draft, track);
    for (const clip of track.clips) clips.add(clip.id);
  }
  const gone = new Set(ids);
  // Clips that followed a removed track follow none from now on; a locked track keeps its clips as they are.
  const followers = draft.tl.video.flatMap((track) =>
    gone.has(track.id)
      ? []
      : track.clips.flatMap((clip) =>
          clip.kind === 'element' && clip.follows !== null && gone.has(clip.follows) ? [clip] : [],
        ),
  );
  for (const clip of followers) {
    const { track } = placeOf(draft, clip.id);
    if (isLocked(draft.tl, track)) {
      refuse(
        `${trackLabel(draft.tl, track)} is locked, and ${quoted(draft, clip)} on it follows a track that would be deleted. Unlock it first.`,
      );
    }
  }
  removeClips(draft, clips);
  draft.tl.video = draft.tl.video.filter((track) => !gone.has(track.id));
  draft.tl.audio = draft.tl.audio.filter((track) => !gone.has(track.id));
  for (const clip of followers) clip.follows = null;
  dropEmptyGroups(draft);
  moved(draft);
}

export function removeTrack(draft: Draft, trackId: string): Outcome {
  const track = findTrack(draft, trackId);
  const label = trackLabel(draft.tl, track, true);
  removeTracks(draft, [trackId]);
  return { label: `Delete ${label}`, select: [] };
}

/** A track's or group's `name`, `locked`… fields and how each is checked. */
type PatchRules = Readonly<Record<string, (value: unknown) => unknown>>;

const NAME_TRACK = (value: unknown) => text(value, 'name', NAME_LIMITS.track, 0);
const NAME_GROUP = (value: unknown) => text(value, 'name', NAME_LIMITS.group);
const FLAG = (value: unknown) => boolean(value, 'value');
const PRIORITY = (value: unknown): number | null => {
  if (value === null) return null;
  const priority = integer(value, 'priority', PRIORITY_LIMITS.min, PRIORITY_LIMITS.max);
  return priority === 0 ? null : priority;
};

const TRACK_RULES: Readonly<Record<'video' | 'audio', PatchRules>> = {
  video: { name: NAME_TRACK, locked: FLAG, hidden: FLAG, disabled: FLAG, priority: PRIORITY },
  audio: {
    name: NAME_TRACK,
    locked: FLAG,
    muted: FLAG,
    volumeDb: (value) =>
      number(value, fieldName('volumeDb'), VOLUME_LIMITS.track.min, VOLUME_LIMITS.track.max),
  },
};

const GROUP_RULES: Readonly<Record<'video' | 'audio', PatchRules>> = {
  video: {
    name: NAME_GROUP,
    collapsed: FLAG,
    locked: FLAG,
    hidden: FLAG,
    disabled: FLAG,
    priority: PRIORITY,
  },
  audio: { name: NAME_GROUP, collapsed: FLAG, locked: FLAG, muted: FLAG },
};

/** Checks a patch against the fields its target has; the values to write, or a refusal. */
function checkedPatch(
  patch: Readonly<object>,
  rules: PatchRules,
  what: string,
): [string, unknown][] {
  const entries: [string, unknown][] = [];
  for (const [field, value] of Object.entries(patch)) {
    if (value === undefined) continue;
    const rule = rules[field];
    if (rule === undefined) refuse(`${what} has no ${fieldName(field)} to set`);
    const problem = firstProblem(() => {
      entries.push([field, rule(value)]);
    });
    if (problem !== null) refuse(`Not a valid ${fieldName(field)}: ${problem}`);
  }
  if (entries.length === 0) refuse('Nothing to change');
  return entries;
}

/** The label of a change to one field (`Lock V3`), or of several. */
function changeLabel(entries: readonly [string, unknown][], target: string): string {
  if (entries.length > 1) return `Change ${target}`;
  const [field, value] = entries[0]!;
  switch (field) {
    case 'name':
      return `Rename ${target}`;
    case 'locked':
      return `${value ? 'Lock' : 'Unlock'} ${target}`;
    case 'hidden':
      return `${value ? 'Hide' : 'Show'} ${target}`;
    case 'disabled':
      return `${value ? 'Disable' : 'Enable'} ${target}`;
    case 'muted':
      return `${value ? 'Mute' : 'Unmute'} ${target}`;
    case 'collapsed':
      return `${value ? 'Collapse' : 'Expand'} ${target}`;
    case 'priority':
      return `Set draw priority of ${target}`;
    default:
      return `Set ${fieldName(field)} of ${target}`;
  }
}

export function setTrack(draft: Draft, edit: Extract<TimelineEdit, { op: 'setTrack' }>): Outcome {
  const track = findTrack(draft, edit.track);
  const entries = checkedPatch(edit.patch, TRACK_RULES[track.kind], trackLabel(draft.tl, track));
  Object.assign(track, Object.fromEntries(entries));
  return { label: changeLabel(entries, trackLabel(draft.tl, track)), select: [track.id] };
}

export function setGroup(draft: Draft, edit: Extract<TimelineEdit, { op: 'setGroup' }>): Outcome {
  const group = findGroup(draft, edit.group);
  const entries = checkedPatch(edit.patch, GROUP_RULES[group.kind], `A ${group.kind} group`);
  Object.assign(group, Object.fromEntries(entries));
  return {
    label: changeLabel(entries, `‘${group.name}’`),
    select: [group.id],
    history: entries.some(([field]) => field !== 'collapsed'),
  };
}

/**
 * Takes `trackIds` out of `group` without changing what they show: bakes the group's adjustment
 * into them, writes the group's flags and priority onto them, and deletes the group when none
 * of its tracks stay.
 */
export function leaveGroup(draft: Draft, group: Group, trackIds: readonly string[]): void {
  const leaving = trackIds.map((id) => findTrack(draft, id));
  const remaining = membersOf(draft, group).filter((track) => !trackIds.includes(track.id));
  bakeGroupAdjust(
    draft,
    group,
    trackIds,
    remaining.map((track) => track.id),
  );
  for (const track of leaving) {
    track.locked ||= group.locked;
    if (group.kind === 'video') {
      const video = track as VideoTrack;
      video.hidden ||= group.hidden;
      video.disabled ||= group.disabled;
      video.priority ??= group.priority;
    } else {
      (track as AudioTrack).muted ||= group.muted;
    }
    track.group = null;
  }
  if (remaining.length === 0) draft.tl.groups = draft.tl.groups.filter((g) => g.id !== group.id);
}

/** Whether a group changes anything for its members (an adjustment, a priority, a flag). */
function affectsMembers(group: Readonly<Group>): boolean {
  if (!isDefaultAdjust(group)) return true;
  if (group.locked) return true;
  return group.kind === 'video'
    ? group.priority !== null || group.hidden || group.disabled
    : group.muted;
}

export function moveTracks(
  draft: Draft,
  edit: Extract<TimelineEdit, { op: 'moveTracks' }>,
): Outcome {
  const ids = [...new Set(edit.tracks)];
  if (ids.length === 0) refuse('Select a track first');
  const named = ids.map((id) => findTrack(draft, id));
  const kind = named[0]!.kind;
  if (named.some((track) => track.kind !== kind)) {
    refuse('Video tracks and audio tracks keep to their own areas');
  }
  const list = trackList(draft, kind);
  const wholeGroup =
    edit.group !== null &&
    named.every((track) => track.group === edit.group) &&
    list.filter((track) => track.group === edit.group).length === named.length;
  if (ids.length > 1 && !wholeGroup) refuse('Move one track, or all the tracks of one group');
  // A group keeps its members' order whatever order they were named in.
  const moving = wholeGroup ? list.filter((track) => track.group === edit.group) : named;
  const rest = list.filter((track) => !ids.includes(track.id));
  if (!Number.isInteger(edit.index) || edit.index < 0 || edit.index > rest.length) {
    refuse('There is no such place in the track list');
  }
  const inside = insideGroup(draft, rest, edit.index);
  const target = wholeGroup || edit.group === null ? null : findGroup(draft, edit.group);
  if (wholeGroup || edit.group === null) {
    if (inside !== null) {
      refuse(
        wholeGroup
          ? 'A group cannot go inside another group'
          : `That place is inside the group ‘${inside.name}’; drop above or below it`,
      );
    }
  } else {
    if (target!.kind !== kind) refuse(`A ${kind} track cannot go into a ${target!.kind} group`);
    const at = rest.flatMap((track, index) => (track.group === target!.id ? [index] : []));
    if (at.length > 0 && (edit.index < at[0]! || edit.index > at[at.length - 1]! + 1)) {
      refuse(`Drop it among the tracks of ‘${target!.name}’`);
    }
  }
  const from = wholeGroup ? null : moving[0]!.group;
  const to = wholeGroup ? null : (target?.id ?? null);
  const next = [...rest.slice(0, edit.index), ...moving, ...rest.slice(edit.index)];
  const same = next.every((track, index) => track === list[index]);
  if (!wholeGroup && from === to && same) refuse('Nothing to move');
  if (wholeGroup && same) refuse('Nothing to move');
  const track = moving[0]!;
  if (!wholeGroup && from !== null && from !== to)
    leaveGroup(draft, findGroup(draft, from), [track.id]);
  if (target !== null) track.group = target.id;
  list.splice(0, list.length, ...next);
  moved(draft);
  const name = wholeGroup ? `‘${findGroup(draft, edit.group!).name}’` : trackLabel(draft.tl, track);
  let label = `Move ${name}`;
  if (target !== null && target.id !== from) {
    label = `${trackLabel(draft.tl, track)} joined ‘${target.name}’`;
    if (affectsMembers(target)) label += " (the group's adjustments and priority now apply)";
  }
  return { label, select: ids };
}
