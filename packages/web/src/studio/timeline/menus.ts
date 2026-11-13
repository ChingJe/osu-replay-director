/**
 * The right-click menus of the timeline: of a clip, of a track's header and of a group's row. Each
 * lists what can be done with it and runs the same edits the buttons and keys do.
 */

import { clipPlaces, linkedPartners, linkOf } from '@ord/core/edit';
import type { DropdownItem } from '../../ui/dropdown.ts';
import type { StudioState } from '../../project/studio-state.ts';
import {
  deleteSelection,
  groupSelection,
  linkSelection,
  selectedClips,
  toggleCollapse,
  toggleEnabled,
  ungroupSelection,
  unlinkSelection,
} from './actions.ts';

/** What the menus need of the timeline. */
export interface MenuHost {
  readonly state: StudioState;
  /** Splits the selected clips at the playhead. */
  split(alone: boolean): void;
  /** Starts typing the name of the track or group `id`. */
  rename(id: string): void;
  /** Opens the Draw order list. */
  drawOrder(): void;
}

const item = (
  name: string,
  label: string,
  icon: DropdownItem['icon'],
  run: () => void,
  extra: Partial<DropdownItem> = {},
): DropdownItem => ({ name, label, icon, run, ...extra });

/** The menu of the clip `id` (selected first when it is not selected). */
export function clipMenu(host: MenuHost, id: string): DropdownItem[] {
  const { state } = host;
  const timeline = state.timeline;
  // A clip that is not selected is selected with the clips it is linked to, as a click does.
  if (!state.selected.clips.includes(id)) {
    state.select({ clips: [...linkedPartners(timeline, [id]), id] });
  }
  const clips = selectedClips(state.selected);
  const linked = clips.some((id) => linkOf(timeline, id) !== undefined);
  const places = clipPlaces(timeline);
  const allOff = clips.every((c) => places.get(c)?.clip.disabled === true);
  return [
    item('split', 'Split at the playhead', 'scissors', () => host.split(false)),
    item('split-one', 'Split this side only', 'scissors', () => host.split(true), {
      disabled: !linked,
    }),
    item('toggle', allOff ? 'Enable' : 'Disable', 'power', () => toggleEnabled(state, false)),
    item('delete', 'Delete', 'trash-2', () => deleteSelection(state, false, false), {
      danger: true,
    }),
    item('ripple', 'Ripple delete', 'trash-2', () => deleteSelection(state, true, false), {
      danger: true,
    }),
    item('link', 'Link', 'link', () => linkSelection(state), { disabled: clips.length < 2 }),
    item('unlink', 'Unlink', 'unlink', () => unlinkSelection(state), { disabled: !linked }),
  ];
}

/** The menu of the header of the track `id`. */
export function trackMenu(host: MenuHost, id: string): DropdownItem[] {
  const { state } = host;
  const timeline = state.timeline;
  const track = [...timeline.video, ...timeline.audio].find((t) => t.id === id)!;
  if (!state.selected.tracks.includes(id)) state.select({ tracks: [id] });
  const video = track.kind === 'video';
  return [
    item('rename', 'Rename', 'sliders-horizontal', () => host.rename(id)),
    item('lock', track.locked ? 'Unlock' : 'Lock', 'lock', () =>
      state.edit({ op: 'setTrack', track: id, patch: { locked: !track.locked } }),
    ),
    video
      ? item('hide', track.hidden ? 'Show in the preview' : 'Hide in the preview', 'eye', () =>
          state.edit({ op: 'setTrack', track: id, patch: { hidden: !track.hidden } }),
        )
      : item('mute', track.muted ? 'Unmute' : 'Mute', 'volume-2', () =>
          state.edit({ op: 'setTrack', track: id, patch: { muted: !track.muted } }),
        ),
    video
      ? item('disable', track.disabled ? 'Enable the track' : 'Disable the track', 'power', () =>
          state.edit({ op: 'setTrack', track: id, patch: { disabled: !track.disabled } }),
        )
      : item('volume', 'Volume 0 dB', 'volume-2', () =>
          state.edit({ op: 'setTrack', track: id, patch: { volumeDb: 0 } }),
        ),
    item('group', 'Group the selected tracks', 'layout-grid', () => groupSelection(state), {
      disabled: state.selected.tracks.length < 2,
    }),
    item('priority', 'Draw priority…', 'arrow-up-down', () => host.drawOrder(), {
      disabled: !video,
    }),
    item('add', video ? 'Add a video track' : 'Add an audio track', 'plus', () =>
      state.edit({
        op: 'addTrack',
        kind: track.kind,
        index: (video ? timeline.video : timeline.audio).indexOf(track as never) + (video ? 1 : 0),
        group: track.group,
      }),
    ),
    item(
      'delete-track',
      'Delete the track',
      'trash-2',
      () => state.edit({ op: 'removeTrack', track: id }),
      {
        danger: true,
      },
    ),
  ];
}

/** The menu of the row of the group `id`. */
export function groupMenu(host: MenuHost, id: string): DropdownItem[] {
  const { state } = host;
  const group = state.timeline.groups.find((g) => g.id === id)!;
  const { groups } = state.selected;
  // A row that is one of several selected keeps the selection: the menu is for all of them.
  if (groups.length > 1 && groups.includes(id)) {
    return [
      item('ungroup', `Ungroup ${groups.length} groups`, 'unlock', () => ungroupSelection(state)),
      item(
        'delete-group',
        `Delete ${groups.length} groups with their tracks`,
        'trash-2',
        () => deleteSelection(state, false, false),
        { danger: true },
      ),
    ];
  }
  state.select({ groups: [id] });
  return [
    item('rename', 'Rename', 'sliders-horizontal', () => host.rename(id)),
    item('collapse', group.collapsed ? 'Expand' : 'Collapse', 'chevron-down', () =>
      toggleCollapse(state, id),
    ),
    item('ungroup', 'Ungroup', 'unlock', () => ungroupSelection(state)),
    item('priority', 'Draw priority…', 'arrow-up-down', () => host.drawOrder(), {
      disabled: group.kind !== 'video',
    }),
    item(
      'delete-group',
      'Delete the group with its tracks',
      'trash-2',
      () => state.edit({ op: 'removeGroup', group: id }),
      { danger: true },
    ),
  ];
}

/** The menu of what a right-click landed on (a clip, a group row, a track header); null for none. */
export function menuFor(host: MenuHost, target: HTMLElement): DropdownItem[] | null {
  const clip = target.closest<HTMLElement>('[data-clip]');
  if (clip) return clipMenu(host, clip.dataset.clip!);
  const group = target.closest<HTMLElement>('[data-group-head]');
  if (group) return groupMenu(host, group.dataset.groupHead!);
  const head = target.closest<HTMLElement>('.tl-head[data-track]');
  return head ? trackMenu(host, head.dataset.track!) : null;
}
