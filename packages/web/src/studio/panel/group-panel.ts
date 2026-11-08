/**
 * The property panel for a group of the track list (its row selected) and for a unit (one block
 * of a group row): the group's name and flags, its drawing priority and the order its tracks are
 * drawn in, its members, its adjustments (applied to each member) with their keyframes and
 * curve, and Ungroup; a unit's range, its clips and their partners, and its deletion.
 */

import { clipEnd, clipPlaces } from '@ord/core/edit';
import type { Group } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { createSwitch } from '../../ui/switch.ts';
import { formRow } from '../../ui/options-form.ts';
import { clipName } from '../timeline/labels.ts';
import { formatLength, formatTenths } from '../../ui/time-format.ts';
import { orderInfos, trackLabel } from '../timeline/model.ts';
import type { PanelContext } from './context.ts';
import { curveRows } from './curve-rows.ts';
import { actions, button, head, infoRow, note, section } from './parts.ts';
import { pivotRows } from './pivot-rows.ts';
import { priorityRow } from './priority-field.ts';
import { groupPropertyRows } from './property-row.ts';
import { deleteSelection, setGroupsFlag, ungroupSelection } from '../timeline/actions.ts';

/** A switch for a flag of the group. */
function flagRow(
  ctx: PanelContext,
  group: Group,
  label: string,
  flag: 'locked' | 'hidden' | 'disabled' | 'muted',
  checked: boolean,
): HTMLElement {
  return formRow(
    label,
    createSwitch({
      label,
      name: `group-${flag}`,
      checked,
      onChange: (value) =>
        ctx.state.edit({ op: 'setGroup', group: group.id, patch: { [flag]: value } }),
    }),
  );
}

/** The group's name as a field; an empty name is not taken. */
function nameRow(ctx: PanelContext, group: Group): HTMLElement {
  const input = el('input', {
    attrs: {
      type: 'text',
      value: group.name,
      maxlength: '40',
      'aria-label': 'Group name',
      'data-field': 'group-name',
    },
  });
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') input.blur();
  });
  input.addEventListener('change', () => {
    const name = input.value.trim();
    if (name !== '' && name !== group.name) {
      ctx.state.edit({ op: 'setGroup', group: group.id, patch: { name } });
    } else input.value = group.name;
  });
  return formRow('Name', el('label', { class: 'input input--sm' }, [input]));
}

/** The priority field of a video group (blank: its tracks draw by their positions). */
function priorityRows(ctx: PanelContext, group: Extract<Group, { kind: 'video' }>): HTMLElement[] {
  return [
    priorityRow(ctx, {
      value: group.priority,
      name: 'group-priority',
      history: `Priority of ${group.name}`,
      edit: (priority) => ({ op: 'setGroup', group: group.id, patch: { priority } }),
    }),
    note(
      'A track with no priority of its own takes the group’s. A blank priority draws the tracks by their positions.',
    ),
  ];
}

/** The members: each track with its drawing order and its clips; a click brings its row into view. */
function memberRows(ctx: PanelContext, group: Group): HTMLElement[] {
  const { state } = ctx;
  const kind = group.kind;
  const tracks = kind === 'video' ? state.timeline.video : state.timeline.audio;
  const orders = kind === 'video' ? orderInfos(state.timeline) : null;
  const rows: HTMLElement[] = [section('Members')];
  tracks.forEach((track, index) => {
    if (track.group !== group.id) return;
    const order = orders?.get(track.id);
    const item = el(
      'button',
      {
        class: 'studio-member',
        attrs: { type: 'button', 'data-member': track.id },
      },
      [
        el('b', { text: trackLabel(kind, index) }),
        el('span', { text: track.name === '' ? 'Track' : track.name }),
        el('i', {
          text: `${track.clips.length} ${track.clips.length === 1 ? 'clip' : 'clips'}${
            order === undefined ? '' : ` · draw ${order.rank}/${order.of}`
          }`,
        }),
      ],
    );
    item.addEventListener('click', () => {
      state.select({ tracks: [track.id] });
      ctx.reveal(track.id);
    });
    rows.push(item);
  });
  return rows;
}

/** The panel's rows for the group `groupId`. */
export function groupPanel(ctx: PanelContext, groupId: string): HTMLElement[] {
  const { state } = ctx;
  const group = state.timeline.groups.find((entry) => entry.id === groupId);
  if (group === undefined) return [];
  const rows: HTMLElement[] = [
    head(group.kind === 'video' ? 'Video group' : 'Audio group', group.name),
    nameRow(ctx, group),
    flagRow(ctx, group, 'Locked', 'locked', group.locked),
  ];
  if (group.kind === 'video') {
    rows.push(
      flagRow(ctx, group, 'Hidden', 'hidden', group.hidden),
      flagRow(ctx, group, 'Disabled', 'disabled', group.disabled),
      ...priorityRows(ctx, group),
    );
  } else {
    rows.push(flagRow(ctx, group, 'Muted', 'muted', group.muted));
  }
  rows.push(...memberRows(ctx, group));
  rows.push(
    section('Group adjustments'),
    note(
      group.kind === 'video'
        ? 'Applies to each member, about the pivot (the cross on the monitor).'
        : 'Applies to the volume of each member track.',
    ),
    ...(group.kind === 'video' ? pivotRows(ctx, group) : []),
    ...groupPropertyRows(ctx, groupId, group.name),
    ...curveRows(ctx),
    actions(
      button('Ungroup', 'ungroup', () => {
        state.edit({ op: 'ungroup', group: groupId });
      }),
    ),
    note(
      'Ungroup keeps the picture and the sound as they are: the adjustments are baked into the tracks.',
    ),
  );
  return rows;
}

/**
 * The panel's rows for several group rows selected together: what they are, what can be done to
 * all of them at once, and why the rest (a group's own adjustments, its priority, its pivot, its
 * name, grouping them) needs a single group.
 */
export function groupsPanel(ctx: PanelContext, ids: readonly string[]): HTMLElement[] {
  const { state } = ctx;
  const groups = ids.flatMap((id) => state.timeline.groups.find((entry) => entry.id === id) ?? []);
  if (groups.length === 0) return [];
  const members = (group: Group): number =>
    [...state.timeline.video, ...state.timeline.audio].filter((track) => track.group === group.id)
      .length;
  const rows: HTMLElement[] = [head('Selection', `${groups.length} groups`)];
  for (const group of groups) {
    rows.push(
      infoRow(
        group.name,
        `${group.kind === 'video' ? 'Video' : 'Audio'} · ${members(group)} ${members(group) === 1 ? 'track' : 'tracks'}`,
      ),
    );
  }
  const flag = (
    text: string,
    name: string,
    key: 'locked' | 'hidden' | 'disabled' | 'muted',
    value: boolean,
  ): HTMLElement => button(text, name, () => setGroupsFlag(state, ids, key, value));
  const video = groups.some((group) => group.kind === 'video');
  const audio = groups.some((group) => group.kind === 'audio');
  // Pairs of buttons, one pair to a row: the panel is narrow.
  const pair = (...buttons: HTMLElement[]): void => {
    rows.push(actions(...buttons));
  };
  if (video) {
    pair(
      flag('Disable all', 'groups-disable', 'disabled', true),
      flag('Enable all', 'groups-enable', 'disabled', false),
    );
    pair(
      flag('Hide all', 'groups-hide', 'hidden', true),
      flag('Show all', 'groups-show', 'hidden', false),
    );
  }
  if (audio) {
    pair(
      flag('Mute all', 'groups-mute', 'muted', true),
      flag('Unmute all', 'groups-unmute', 'muted', false),
    );
  }
  pair(
    flag('Lock all', 'groups-lock', 'locked', true),
    flag('Unlock all', 'groups-unlock', 'locked', false),
  );
  rows.push(
    actions(
      button('Ungroup all', 'groups-ungroup', () => ungroupSelection(state)),
      button('Delete all', 'groups-delete', () => deleteSelection(state, false, false), 'danger'),
    ),
    note(
      'Dragging a block of one of these groups on its row moves all of their clips together. Switches on a group row (lock, hide, mute) act on all of them.',
    ),
    note(
      'Not for several groups at once: the name, draw priority, pivot and adjustments (position, scale, rotation, opacity, volume) belong to one group, and a group holds tracks, so groups cannot be grouped into a bigger one. Select a single group for these.',
    ),
  );
  return rows;
}

/** The panel's rows for a unit: the clips `clips` that a group row's block moves together. */
export function unitPanel(ctx: PanelContext, clips: readonly string[]): HTMLElement[] {
  const { state, elements } = ctx;
  const places = clipPlaces(state.timeline);
  const found = clips.flatMap((id) => {
    const place = places.get(id);
    return place === undefined ? [] : [place];
  });
  if (found.length === 0) return [];
  const rate = state.timeline.clockRate;
  const start = Math.min(...found.map((place) => place.clip.start));
  const end = Math.max(...found.map((place) => clipEnd(place.clip, rate)));
  const rows: HTMLElement[] = [
    head('Unit', `${found.length} ${found.length === 1 ? 'clip' : 'clips'}`),
    infoRow('Range', `${formatTenths(start)} – ${formatTenths(end)}`),
    infoRow('Length', formatLength(end - start)),
    section('Clips'),
  ];
  for (const place of found) {
    rows.push(
      infoRow(
        place.track.name === '' ? trackLabel(place.kind, place.trackIndex) : place.track.name,
        clipName(place.clip, elements),
      ),
    );
  }
  const partners = state.timeline.links.flatMap((link) =>
    clips.includes(link.video) && !clips.includes(link.audio)
      ? [link.audio]
      : clips.includes(link.audio) && !clips.includes(link.video)
        ? [link.video]
        : [],
  );
  if (partners.length > 0) {
    rows.push(section('Linked clips that move with it'));
    for (const id of partners) {
      const place = places.get(id);
      if (place !== undefined) {
        rows.push(
          infoRow(trackLabel(place.kind, place.trackIndex), clipName(place.clip, elements)),
        );
      }
    }
  }
  rows.push(
    actions(
      button('Delete unit', 'delete-unit', () => {
        if (state.edit({ op: 'delete', clips: [...clips], alone: false }).ok) state.select({});
      }),
    ),
  );
  return rows;
}
