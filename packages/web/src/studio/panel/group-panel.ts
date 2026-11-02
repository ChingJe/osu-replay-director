/**
 * The property panel for a group of the track list (its row selected) and for a unit (one block
 * of a group row): the group's name and flags, its drawing priority and the order its tracks are
 * drawn in, its members, its adjustments (applied to each member) with their keyframes and
 * curve, and Ungroup; a unit's range, its clips and their partners, and its deletion.
 */

import { clipPlaces } from '@ord/core/edit';
import type { Group } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { createSwitch } from '../../ui/switch.ts';
import { formRow, numberField } from '../options-form.ts';
import { clipName, formatLength, formatTenths } from '../timeline/labels.ts';
import { orderInfos, trackLabel } from '../timeline/model.ts';
import type { PanelContext } from './context.ts';
import { curveRows } from './curve-rows.ts';
import { actions, button, head, infoRow, note, section } from './parts.ts';
import { groupPropertyRows } from './property-row.ts';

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
function priorityRow(ctx: PanelContext, group: Extract<Group, { kind: 'video' }>): HTMLElement[] {
  const { state } = ctx;
  const label = `Priority of ${group.name}`;
  const set = (value: number | null): void => {
    state.edit({ op: 'setGroup', group: group.id, patch: { priority: value } });
  };
  return [
    formRow(
      'Priority',
      numberField({
        value: group.priority,
        name: 'group-priority',
        scrub: {
          perPixel: 0.25,
          min: -99,
          max: 99,
          decimals: 0,
          live: (value) =>
            state.previewEdit({
              op: 'setGroup',
              group: group.id,
              patch: { priority: value === 0 ? null : value },
            }),
          end: () => {
            state.finish(label);
          },
          cancel: () => state.cancel(),
        },
        onCommit: (value) => set(Math.round(value) === 0 ? null : Math.round(value)),
        onClear: () => set(null),
      }),
    ),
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
      ...priorityRow(ctx, group),
    );
  } else {
    rows.push(flagRow(ctx, group, 'Muted', 'muted', group.muted));
  }
  rows.push(...memberRows(ctx, group));
  rows.push(
    section('Group adjustments'),
    note(
      group.kind === 'video'
        ? 'Applies to each member, about the centre of the members together (the cross on the monitor).'
        : 'Applies to the volume of each member track.',
    ),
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
  const end = Math.max(
    ...found.map((place) => {
      const clip = place.clip;
      return (
        clip.start + ('duration' in clip ? clip.duration : (clip.outPoint - clip.inPoint) / rate)
      );
    }),
  );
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
