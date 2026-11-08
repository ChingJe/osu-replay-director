/**
 * What the buttons of the track headers and the group rows do (lock, hide, disable, mute,
 * collapse, add a track): each is an edit of the time line.
 */

import type { StudioState } from '../../project/studio-state.ts';
import { groupsActedOn, setGroupsFlag, toggleCollapse } from './actions.ts';

/** Runs the action of the header button `button` (`data-act`, with `data-track` or `data-group`). */
export function headAction(state: StudioState, button: HTMLElement): void {
  const track = button.dataset.track;
  const group = button.dataset.group;
  const trackOf = (id: string) =>
    [...state.timeline.video, ...state.timeline.audio].find((t) => t.id === id);
  const groupOf = (id: string) => state.timeline.groups.find((g) => g.id === id);
  switch (button.dataset.act) {
    case 'lock':
      if (track) state.edit({ op: 'setTrack', track, patch: { locked: !trackOf(track)!.locked } });
      break;
    case 'hide':
      if (track) {
        const t = trackOf(track);
        if (t?.kind === 'video')
          state.edit({ op: 'setTrack', track, patch: { hidden: !t.hidden } });
      }
      break;
    case 'disable':
      if (track) {
        const t = trackOf(track);
        if (t?.kind === 'video')
          state.edit({ op: 'setTrack', track, patch: { disabled: !t.disabled } });
      }
      break;
    case 'mute':
      if (track) {
        const t = trackOf(track);
        if (t?.kind === 'audio') state.edit({ op: 'setTrack', track, patch: { muted: !t.muted } });
      }
      break;
    case 'collapse':
      if (group) toggleCollapse(state, group);
      break;
    // On a group row that is one of several selected, the switch is for all of them: they all
    // take the value the clicked one is switched to.
    case 'group-lock':
      if (group)
        setGroupsFlag(state, groupsActedOn(state, group), 'locked', !groupOf(group)!.locked);
      break;
    case 'group-hide': {
      const g = group ? groupOf(group) : undefined;
      if (g?.kind === 'video')
        setGroupsFlag(state, groupsActedOn(state, g.id), 'hidden', !g.hidden);
      break;
    }
    case 'group-mute': {
      const g = group ? groupOf(group) : undefined;
      if (g?.kind === 'audio') setGroupsFlag(state, groupsActedOn(state, g.id), 'muted', !g.muted);
      break;
    }
    case 'add-video':
      state.edit({
        op: 'addTrack',
        kind: 'video',
        index: state.timeline.video.length,
        group: null,
      });
      break;
    case 'add-audio':
      state.edit({
        op: 'addTrack',
        kind: 'audio',
        index: state.timeline.audio.length,
        group: null,
      });
      break;
  }
}

/**
 * Renames the track or group `id` to `typed` (trimmed). An unchanged name is no edit (it would
 * only say that there is nothing to change), and a group cannot have an empty name.
 */
export function renameTrackOrGroup(state: StudioState, id: string, typed: string): void {
  const name = typed.trim();
  const group = state.timeline.groups.find((entry) => entry.id === id);
  const track = [...state.timeline.video, ...state.timeline.audio].find((entry) => entry.id === id);
  const current = (group ?? track)?.name;
  if (current === undefined || name === current) return;
  if (group !== undefined && name !== '') {
    state.edit({ op: 'setGroup', group: id, patch: { name } });
  } else if (group === undefined) {
    state.edit({ op: 'setTrack', track: id, patch: { name } });
  }
}

/** Sets an audio track's volume to `db`, kept within -60..+12; false when `db` is not a number. */
export function setTrackVolume(state: StudioState, track: string, db: number): boolean {
  if (!Number.isFinite(db)) return false;
  state.edit({ op: 'setTrack', track, patch: { volumeDb: Math.max(-60, Math.min(12, db)) } });
  return true;
}
