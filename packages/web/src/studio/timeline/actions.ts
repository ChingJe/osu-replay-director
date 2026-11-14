/**
 * The edits the timeline's buttons and keys make of the selection: split at the playhead, delete,
 * ripple delete, cut all tracks, enable and disable, nudge, link and unlink, group and ungroup,
 * collapse and expand, and the selection a group row makes. Each turns what is selected into one
 * `TimelineEdit` (or says in the status line why nothing can be done) and applies it through the
 * studio state. `alone` is the Alt key: the edit leaves the linked partners out.
 */

import { clipDuration, clipPlaces, linkOf } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type { StudioState } from '../../project/studio-state.ts';
import { selectableClips } from './model.ts';

/** The clips of `ids` that a cut at video time `at` crosses (it is inside them). */
export function crossing(
  timeline: Readonly<EditTimeline>,
  ids: readonly string[],
  at: number,
): string[] {
  const places = clipPlaces(timeline);
  return ids.filter((id) => {
    const clip = places.get(id)?.clip;
    return (
      clip !== undefined &&
      clip.start < at &&
      at < clip.start + clipDuration(clip, timeline.clockRate)
    );
  });
}

/** Cuts every unlocked track at video time `at` (what cannot be cut is left whole, and said). */
export function cutAllTracks(state: StudioState, at: number): void {
  state.edit({ op: 'splitAll', at });
}

/**
 * Splits the selected clips (and what they are linked to) at video time `at`. With nothing
 * selected nothing is cut, as a wrong cut across every track is easy to miss; cutting every
 * unlocked track is its own command (`cutAllTracks`).
 */
export function splitSelection(state: StudioState, at: number, alone: boolean): void {
  const clips = [...state.selected.clips];
  if (clips.length === 0) {
    state.say('Nothing is selected');
    return;
  }
  const across = crossing(state.timeline, clips, at);
  if (across.length === 0) {
    state.say('The playhead is not inside a selected clip');
    return;
  }
  state.edit({ op: 'split', clips: across, at, alone });
}

/** Deletes the selection; `ripple` closes the gap it leaves. */
export function deleteSelection(state: StudioState, ripple: boolean, alone: boolean): void {
  const clips = [...state.selected.clips];
  if (clips.length === 0) {
    state.say('Nothing is selected');
    return;
  }
  state.edit({ op: ripple ? 'rippleDelete' : 'delete', clips, alone });
}

/** Enables the selected clips when all are disabled, else disables them. */
export function toggleEnabled(state: StudioState, alone: boolean): void {
  const clips = [...state.selected.clips];
  if (clips.length === 0) {
    state.say('Nothing is selected');
    return;
  }
  const places = clipPlaces(state.timeline);
  const allOff = clips.every((id) => places.get(id)?.clip.disabled === true);
  state.edit({ op: 'setEnabled', clips, enabled: allOff, alone });
}

/** Moves the selected clips one frame. */
export function nudgeSelection(state: StudioState, frames: 1 | -1, alone: boolean): void {
  const clips = [...state.selected.clips];
  if (clips.length === 0) {
    state.say('Select a clip to move');
    return;
  }
  state.edit({ op: 'nudge', clips, frames, alone });
}

/**
 * Whether Ctrl+L takes the clips out of their links: only when every one of them is linked, as
 * in Premiere. A selection that mixes linked and loose clips links them all together (the old
 * links join into the new one).
 */
export function linkKeyUnlinks(state: StudioState, clips: readonly string[]): boolean {
  return clips.length > 0 && clips.every((id) => linkOf(state.timeline, id) !== undefined);
}

/**
 * Link and Unlink as one key (Ctrl+L): unlinks when every selected clip is linked, otherwise
 * links the selected clips, two or more, together.
 */
export function toggleLink(state: StudioState): void {
  const clips = [...state.selected.clips];
  if (clips.length === 0) {
    state.say('Select the clips to link');
    return;
  }
  if (linkKeyUnlinks(state, clips)) {
    state.edit({ op: 'unlink', clips });
  } else if (clips.length < 2) {
    state.say('Select two or more clips to link them.');
  } else {
    state.edit({ op: 'link', clips });
  }
}

/** Link the selected clips (two or more). */
export function linkSelection(state: StudioState): void {
  const clips = [...state.selected.clips];
  if (clips.length < 2) state.say('Select two or more clips to link them.');
  else state.edit({ op: 'link', clips });
}

/** Take the selected clips out of their links. */
export function unlinkSelection(state: StudioState): void {
  const clips = [...state.selected.clips];
  if (clips.every((id) => linkOf(state.timeline, id) === undefined)) {
    state.say('The selected clips are not linked');
  } else {
    state.edit({ op: 'unlink', clips });
  }
}

/** The tracks Group works on: the headers selected, else the tracks of the clips selected. */
function selectedTracks(state: StudioState): string[] {
  const { selected, timeline } = state;
  if (selected.tracks.length > 0) return [...selected.tracks];
  const places = clipPlaces(timeline);
  const tracks = new Set<string>();
  for (const id of selected.clips) {
    const place = places.get(id);
    if (place !== undefined) tracks.add(place.track.id);
  }
  return [...tracks];
}

/**
 * Gathers the selected tracks in a new group, whose tracks are then selected; returns its id (for
 * the name to be typed), or null when nothing was grouped.
 */
export function groupSelection(state: StudioState): string | null {
  const tracks = selectedTracks(state);
  if (tracks.length < 2) {
    state.say('Select two or more tracks of one kind (Ctrl+click the headers) to group them.');
    return null;
  }
  // The group takes the place of the topmost track, named for the user to change.
  if (!state.edit({ op: 'group', tracks, name: 'Group' }).ok) return null;
  const first = state.timeline.video.find((track) => track.id === state.selected.tracks[0]);
  return (
    first?.group ??
    state.timeline.audio.find((track) => track.id === state.selected.tracks[0])?.group ??
    null
  );
}

/** The group of the selected header or clip; null when there is none. */
export function selectedGroup(state: StudioState): string | null {
  const { timeline } = state;
  const tracks = selectedTracks(state);
  const found = [...timeline.video, ...timeline.audio].find(
    (track) => tracks.includes(track.id) && track.group !== null,
  );
  return found?.group ?? null;
}

/** Dissolves `group`, or the selected one (the tracks stay as they are). */
export function ungroupSelection(state: StudioState, group?: string): void {
  const chosen = group ?? selectedGroup(state);
  if (chosen === null) state.say('Select a group (one of its tracks) to ungroup it.');
  else state.edit({ op: 'ungroup', group: chosen });
}

/** The clips a click on the row of `group` selects: those of its tracks that are not locked. */
export function groupClips(timeline: Readonly<EditTimeline>, group: string): string[] {
  return selectableClips(
    [...timeline.video, ...timeline.audio].filter((track) => track.group === group),
  );
}

/**
 * A press on a group row (its header or its lane, open or collapsed): selects every clip on the
 * member tracks that is not locked, as if the user had selected them one by one. With
 * `additive` (Ctrl) they are added to the selection, or taken out when all of them are in it
 * already.
 */
export function selectGroupClips(state: StudioState, group: string, additive: boolean): void {
  const clips = groupClips(state.timeline, group);
  if (!additive) {
    state.select({ clips });
    return;
  }
  const current = state.selected.clips;
  const all = clips.length > 0 && clips.every((id) => current.includes(id));
  state.select({
    clips: all
      ? current.filter((id) => !clips.includes(id))
      : [...current.filter((id) => !clips.includes(id)), ...clips],
  });
}

/** Sets a flag of the tracks of `group` (one step: the group row's lock, eye and mute buttons). */
export function setGroupFlag(
  state: StudioState,
  group: string,
  flag: 'locked' | 'hidden' | 'disabled' | 'muted',
  value: boolean,
): void {
  state.edit({ op: 'setGroup', group, patch: { [flag]: value } });
}

/** Collapses or expands `group`, or the group of the selection. */
export function toggleCollapse(state: StudioState, group?: string): void {
  const found = state.timeline.groups.find((entry) => entry.id === (group ?? selectedGroup(state)));
  if (found === undefined) {
    state.say('Select a group to collapse or expand it.');
    return;
  }
  state.edit({ op: 'setGroup', group: found.id, patch: { collapsed: !found.collapsed } });
}
