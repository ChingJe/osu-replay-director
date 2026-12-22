/**
 * The right-click menus of the timeline: of a clip, of a track's header, of a group's row and of
 * the ruler. Each lists what can be done with it and runs the same edits the buttons and keys do.
 */

import { clickedClips, clipPlaces, clipsShowingPlayer, isWholeLink, linkOf } from '@ord/core/edit';
import { currentStyles } from '../../render/pack/installed-packs.ts';
import type { DropdownItem } from '../../ui/dropdown.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { addVideoSound, soundOffer } from '../media/video-sound.ts';
import { openSpeedDialog, speedBlock } from './speed-dialog.ts';
import {
  deleteSelection,
  groupSelection,
  linkSelection,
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
  /** The hash of the file the clip `id` plays; null for a clip that plays none. */
  fileOf(id: string): string | null;
  /** Shows the file `sha256` selected in the project's Media list. */
  revealMedia(sha256: string): void;
  /**
   * Reads what the menu of the clip `id` needs of its file (a video's sound tracks); null when
   * nothing needs waiting for, so the menu can open at once.
   */
  prepare(id: string): Promise<void> | null;
  /** The menu of the ruler at `clientX`. */
  rulerMenu(clientX: number): DropdownItem[];
}

const item = (
  name: string,
  label: string,
  icon: DropdownItem['icon'],
  run: () => void,
  extra: Partial<DropdownItem> = {},
): DropdownItem => ({ name, label, icon, run, ...extra });

/** The disabled state of the Speed/Duration item, with the reason as its tip. */
function speedNote(reason: string | null): Partial<DropdownItem> {
  return reason === null ? {} : { disabled: true, tip: reason };
}

/**
 * The menu of the clip `id` (selected first when it is not selected). `alone`: Alt was held when
 * the menu was opened, so Speed/Duration leaves the clip's links alone.
 */
export function clipMenu(host: MenuHost, id: string, alone = false): DropdownItem[] {
  const { state } = host;
  const timeline = state.timeline;
  // A clip that is not selected is selected as a click does (its whole link; with Alt, itself
  // alone). Alt on a clip of a larger selection narrows it to the clip.
  if (alone) state.select({ clips: [id] });
  else if (!state.selected.clips.includes(id)) {
    state.select({ clips: clickedClips(timeline, id, false) });
  }
  const clips = [...state.selected.clips];
  const linked = clips.some((id) => linkOf(timeline, id) !== undefined);
  const places = clipPlaces(timeline);
  const allOff = clips.every((c) => places.get(c)?.clip.disabled === true);
  // A selected link (a picture and its sound) offers its clicked clip's file too.
  const file = clips.length === 1 || isWholeLink(timeline, clips) ? host.fileOf(id) : null;
  const sound = soundOffer(timeline, id);
  const showing = clipsShowingPlayer(timeline, currentStyles());
  return [
    item(
      'select-player',
      'Select Clips That Show the Player',
      null,
      () => state.select({ clips: showing.map((clip) => clip.id) }),
      showing.length === 0
        ? { separated: true, disabled: true, tip: 'No clip of the time line shows the player' }
        : { separated: true },
    ),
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
    item(
      'speed',
      'Speed/Duration…',
      'gauge',
      () => openSpeedDialog(state, alone),
      speedNote(speedBlock(state)),
    ),
    item('link', 'Link', 'link', () => linkSelection(state), { disabled: clips.length < 2 }),
    item('unlink', 'Unlink', 'unlink', () => unlinkSelection(state), { disabled: !linked }),
    ...(sound === null
      ? []
      : [
          item(
            'video-sound',
            "Add the video's sound",
            'volume-2',
            () => addVideoSound(state, id),
            sound.ok ? {} : { disabled: true, tip: sound.why },
          ),
        ]),
    ...(file === null
      ? []
      : [item('reveal', 'Reveal in Media', 'folder-open', () => host.revealMedia(file))]),
  ];
}

/** The menu of the header of the track `id`. */
function trackMenu(host: MenuHost, id: string): DropdownItem[] {
  const { state } = host;
  const timeline = state.timeline;
  const track = [...timeline.video, ...timeline.audio].find((t) => t.id === id)!;
  if (!state.selected.tracks.includes(id)) state.select({ tracks: [id] });
  const video = track.kind === 'video';
  return [
    item('rename', 'Rename', 'pencil', () => host.rename(id)),
    item('lock', track.locked ? 'Unlock' : 'Lock', 'lock', () =>
      state.edit({ op: 'setTrack', track: id, patch: { locked: !track.locked } }),
    ),
    video
      ? item('hide', track.disabled ? 'Show the track' : 'Hide the track', 'eye', () =>
          state.edit({ op: 'setTrack', track: id, patch: { disabled: !track.disabled } }),
        )
      : item('mute', track.muted ? 'Unmute' : 'Mute', 'volume-2', () =>
          state.edit({ op: 'setTrack', track: id, patch: { muted: !track.muted } }),
        ),
    ...(video
      ? []
      : [
          item('volume', 'Volume 0 dB', 'volume-2', () =>
            state.edit({ op: 'setTrack', track: id, patch: { volumeDb: 0 } }),
          ),
        ]),
    item('group', 'Group the selected tracks', 'folder', () => groupSelection(state), {
      disabled: state.selected.tracks.length < 2,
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
function groupMenu(host: MenuHost, id: string): DropdownItem[] {
  const { state } = host;
  const group = state.timeline.groups.find((g) => g.id === id)!;
  return [
    item('rename', 'Rename', 'pencil', () => host.rename(id)),
    item('collapse', group.collapsed ? 'Expand' : 'Collapse', 'chevron-down', () =>
      toggleCollapse(state, id),
    ),
    item('ungroup', 'Ungroup', 'folder-open', () => ungroupSelection(state, id)),
    item(
      'delete-group',
      'Delete the group with its tracks',
      'trash-2',
      () => state.edit({ op: 'removeGroup', group: id }),
      { danger: true },
    ),
  ];
}

/**
 * The menu of what the right-click `event` landed on (a clip, a group row, a track header, the
 * ruler); null for none.
 */
export function menuFor(
  host: MenuHost,
  target: HTMLElement,
  event: Pick<MouseEvent, 'altKey' | 'clientX'>,
): DropdownItem[] | null {
  const clip = target.closest<HTMLElement>('[data-clip]');
  if (clip) return clipMenu(host, clip.dataset.clip!, event.altKey);
  if (target.closest('.tl-ruler')) return host.rulerMenu(event.clientX);
  const group = target.closest<HTMLElement>('[data-group-head]');
  if (group) return groupMenu(host, group.dataset.groupHead!);
  const head = target.closest<HTMLElement>('.tl-head[data-track]');
  return head ? trackMenu(host, head.dataset.track!) : null;
}
