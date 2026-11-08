/**
 * The edits the timeline's buttons and keys make of the selection: split at the playhead, delete,
 * ripple delete, enable and disable, nudge, link and unlink, group and ungroup, collapse and
 * expand. Each turns what is selected into one `TimelineEdit` (or says in the status line why
 * nothing can be done) and applies it through the studio state. `alone` is the Alt key: the edit
 * leaves the linked partners out.
 */

import { clipDuration, clipPlaces } from '@ord/core/edit';
import type { EditTimeline } from '@ord/core/edit';
import type { StudioState, TimelineSelection } from '../../project/studio-state.ts';

/** The clips an edit acts on: the selected clips, or the unit selected on a group row. */
export function selectedClips(selection: TimelineSelection): string[] {
  return selection.unit !== null ? [...selection.unit] : [...selection.clips];
}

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

/** Splits the selected clips (and what they are linked to) at video time `at`. */
export function splitSelection(state: StudioState, at: number, alone: boolean): void {
  const clips = selectedClips(state.selected);
  if (clips.length === 0) {
    state.say('Select a clip to split');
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
  const clips = selectedClips(state.selected);
  const { groups } = state.selected;
  if (clips.length === 0 && groups.length > 0) {
    // Group rows selected and no clips: the groups go with their tracks (the row's menu does the same).
    state.edit(groups.map((group) => ({ op: 'removeGroup', group })));
    return;
  }
  if (clips.length === 0) {
    state.say('Nothing is selected');
    return;
  }
  const unit = state.selected.unit !== null;
  const outcome = state.edit({
    op: ripple && !unit ? 'rippleDelete' : 'delete',
    clips,
    alone: unit ? false : alone,
  });
  if (outcome.ok && ripple && unit) {
    state.say(`${outcome.label} (a group row has no ripple: it leaves a gap)`);
  }
}

/** Enables the selected clips when all are disabled, else disables them. */
export function toggleEnabled(state: StudioState, alone: boolean): void {
  const clips = selectedClips(state.selected);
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
  const clips = selectedClips(state.selected);
  if (clips.length === 0) {
    state.say('Select a clip to move');
    return;
  }
  state.edit({ op: 'nudge', clips, frames, alone: state.selected.unit !== null ? false : alone });
}

/** The selected video clip and audio clip that Link works on; null with the reason. */
function linkable(
  timeline: Readonly<EditTimeline>,
  clips: readonly string[],
): { video: string; audio: string } | string {
  const places = clipPlaces(timeline);
  const video = clips.filter((id) => places.get(id)?.kind === 'video');
  const audio = clips.filter((id) => places.get(id)?.kind === 'audio');
  if (video.length !== 1 || audio.length !== 1 || clips.length !== 2) {
    return 'Select exactly one video clip and one audio clip to link them.';
  }
  return { video: video[0]!, audio: audio[0]! };
}

/** Link: the selected pair is linked; Unlink: a linked clip loses its link. */
export function toggleLink(state: StudioState): void {
  const { timeline } = state;
  const clips = selectedClips(state.selected);
  const linked = timeline.links.find(
    (link) => clips.includes(link.video) || clips.includes(link.audio),
  );
  if (linked !== undefined && clips.length > 0) {
    // Both clips of the pair selected, or one of them: unlink.
    if (clips.length === 1 || (clips.includes(linked.video) && clips.includes(linked.audio))) {
      state.edit({ op: 'unlink', clip: linked.video });
      return;
    }
  }
  const pair = linkable(timeline, clips);
  if (typeof pair === 'string') {
    state.say(pair);
    return;
  }
  state.edit({ op: 'link', video: pair.video, audio: pair.audio });
}

/** Unlink the selected clip. */
export function unlinkSelection(state: StudioState): void {
  const clips = selectedClips(state.selected);
  const link = state.timeline.links.find(
    (entry) => clips.includes(entry.video) || clips.includes(entry.audio),
  );
  if (link === undefined) state.say('The selected clip is not linked');
  else state.edit({ op: 'unlink', clip: link.video });
}

/** Moves the audio side of the selected clips' links into sync. */
export function moveIntoSync(state: StudioState): void {
  const clips = selectedClips(state.selected);
  if (clips.length === 0) {
    state.say('Select a linked clip');
    return;
  }
  state.edit({ op: 'moveIntoSync', clips });
}

/** The tracks Group works on: the headers selected, else the tracks of the clips selected. */
function selectedTracks(state: StudioState): string[] {
  const { selected, timeline } = state;
  if (selected.tracks.length > 0) return [...selected.tracks];
  const places = clipPlaces(timeline);
  const tracks = new Set<string>();
  for (const id of selectedClips(selected)) {
    const place = places.get(id);
    if (place !== undefined) tracks.add(place.track.id);
  }
  return [...tracks];
}

/**
 * Gathers the selected tracks in a new group, which is then selected; returns its id (for the
 * name to be typed), or null when nothing was grouped.
 */
export function groupSelection(state: StudioState): string | null {
  const tracks = selectedTracks(state);
  if (tracks.length < 2) {
    state.say('Select two or more tracks of one kind (Ctrl+click the headers) to group them.');
    return null;
  }
  // The group takes the place of the topmost track, named for the user to change.
  return state.edit({ op: 'group', tracks, name: 'Group' }).ok
    ? (state.selected.groups[0] ?? null)
    : null;
}

/** The group of the selected row, track or clip; null when there is none. */
export function selectedGroup(state: StudioState): string | null {
  const { selected, timeline } = state;
  if (selected.groups.length > 0) return selected.groups[0]!;
  const tracks = selectedTracks(state);
  const found = [...timeline.video, ...timeline.audio].find(
    (track) => tracks.includes(track.id) && track.group !== null,
  );
  return found?.group ?? null;
}

/**
 * Dissolves the selected group, or every selected group when several rows are selected (the
 * tracks stay, the picture and sound do not change).
 */
export function ungroupSelection(state: StudioState): void {
  const { groups } = state.selected;
  if (groups.length > 1) {
    state.edit(groups.map((group) => ({ op: 'ungroup', group })));
    return;
  }
  const group = selectedGroup(state);
  if (group === null) state.say('Select a group (its row, or one of its tracks) to ungroup it.');
  else state.edit({ op: 'ungroup', group });
}

/** The ids of the groups an action on the group row `clicked` reaches: all selected ones when it is one of several, else it alone. */
export function groupsActedOn(state: StudioState, clicked: string): string[] {
  const { groups } = state.selected;
  return groups.length > 1 && groups.includes(clicked) ? [...groups] : [clicked];
}

/** Sets a flag of each of `groups` (one step: a refusal of any refuses all). */
export function setGroupsFlag(
  state: StudioState,
  groups: readonly string[],
  flag: 'locked' | 'hidden' | 'disabled' | 'muted',
  value: boolean,
): void {
  const kinds = new Map(state.timeline.groups.map((group) => [group.id, group.kind]));
  const takes = (kind: 'video' | 'audio' | undefined): boolean =>
    flag === 'locked' ||
    (kind === 'video' && (flag === 'hidden' || flag === 'disabled')) ||
    (kind === 'audio' && flag === 'muted');
  const edits = groups
    .filter((group) => takes(kinds.get(group)))
    .map((group) => ({ op: 'setGroup', group, patch: { [flag]: value } }) as const);
  if (edits.length === 0) return;
  // An edit selects what it changed (the first group); the rows stay selected together.
  if (state.edit(edits).ok) state.select({ groups: [...groups] });
}

/**
 * Collapses or expands `group`, or the selected group; with several group rows selected, all of
 * them (they collapse unless every one is collapsed already, then they expand).
 */
export function toggleCollapse(state: StudioState, group?: string): void {
  const chosen =
    group !== undefined
      ? [group]
      : state.selected.groups.length > 1
        ? [...state.selected.groups]
        : [selectedGroup(state)];
  const found = chosen.flatMap(
    (id) => state.timeline.groups.find((entry) => entry.id === id) ?? [],
  );
  if (found.length === 0) {
    state.say('Select a group to collapse or expand it.');
    return;
  }
  // One group flips; several go the same way, so that a mixed selection ends up alike.
  const collapsed =
    found.length === 1 ? !found[0]!.collapsed : found.some((entry) => !entry.collapsed);
  state.edit(found.map((entry) => ({ op: 'setGroup', group: entry.id, patch: { collapsed } })));
}
