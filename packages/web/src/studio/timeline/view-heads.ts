/**
 * The headers of the track list: a track's (grip, keyframe toggle, name, draw order, lock, hide,
 * disable, or the audio track's volume, mute and solo) and a group row's (grip, collapse, name,
 * badges, keyframe toggle, lock, hide or mute).
 */

import { el } from '../../dom.ts';
import { icon } from '../../ui/icons.ts';
import type { TimelineRow } from './model.ts';
import { adjustIsSet, adjustSummary } from './regions.ts';
import type { ViewModel } from './view-model.ts';
import { button } from './view-parts.ts';

function renameInput(id: string, value: string): HTMLInputElement {
  const input = el('input', {
    class: 'tl-rename',
    attrs: { 'data-rename': id, spellcheck: 'false', maxlength: '40', 'aria-label': 'Name' },
  });
  input.value = value;
  return input;
}

function nameNode(model: ViewModel, id: string, name: string, act: string): HTMLElement {
  if (model.renaming === id) return renameInput(id, name);
  return el('span', {
    class: name === '' ? 'tl-name tl-name--empty' : 'tl-name',
    text: name === '' ? 'unnamed' : name,
    attrs: { 'data-act': act, 'data-tip': 'Double-click to rename' },
  });
}

export function trackHead(
  model: ViewModel,
  row: Extract<TimelineRow, { kind: 'track' }>,
): HTMLElement {
  const { track } = row;
  const selected = model.selection.tracks.includes(track.id);
  const head = el('div', {
    class: 'tl-head tl-head--track',
    attrs: {
      'data-track': track.id,
      'data-track-kind': track.kind,
      'aria-selected': String(selected),
      'data-off': String(track.kind === 'video' ? track.disabled : false),
    },
  });
  const grip = el(
    'span',
    {
      class: 'tl-grip',
      attrs: { 'data-grip': 'track', 'data-tip': 'Drag to move the track in the list' },
    },
    [icon('grip-vertical', 'sm')],
  );
  head.append(grip);
  const label = el('span', { class: 'tl-label', text: row.label });
  if (track.kind === 'video') {
    const shown = model.open.has(track.id);
    head.append(
      button(
        'keys',
        shown ? 'chevron-down' : 'chevron-right',
        shown
          ? 'Hide the keyframe rows'
          : 'Show the keyframe rows: Position, Scale, Rotation, Opacity, Crop',
        { 'data-track': track.id },
        shown,
      ),
    );
    const order = row.order!;
    const own = order.own !== null ? (order.own > 0 ? '↑' : '↓') : '';
    const num = el('span', {
      class: order.moved || order.effective !== null ? 'tl-num tl-num--moved' : 'tl-num',
      text: `${own}${order.rank}`,
      attrs: { 'data-tip': order.tip, 'data-order': String(order.rank) },
    });
    head.append(label, nameNode(model, track.id, track.name, 'rename-track'), num);
    head.append(
      button(
        'lock',
        track.locked ? 'lock' : 'unlock',
        track.locked ? 'Unlock' : 'Lock: its clips cannot be edited',
        { 'data-track': track.id },
        track.locked,
      ),
      button(
        'hide',
        track.hidden ? 'eye-off' : 'eye',
        track.hidden
          ? 'Show in the preview'
          : 'Hide in the preview only (the export still draws it)',
        { 'data-track': track.id },
        track.hidden,
      ),
      button(
        'disable',
        'power',
        track.disabled
          ? 'Enable the track'
          : 'Disable the track (neither the preview nor the export draws it)',
        { 'data-track': track.id },
        track.disabled,
      ),
    );
  } else {
    head.append(label, nameNode(model, track.id, track.name, 'rename-track'));
    const volume = el('input', {
      class: 'tl-volume',
      attrs: {
        type: 'number',
        step: '0.5',
        min: '-60',
        max: '12',
        'data-field': 'track-volume',
        'data-track': track.id,
        'aria-label': 'Track volume (dB)',
        'data-tip': 'Track volume, dB',
      },
    });
    volume.value = String(track.volumeDb);
    head.append(
      button(
        'lock',
        track.locked ? 'lock' : 'unlock',
        track.locked ? 'Unlock' : 'Lock',
        { 'data-track': track.id },
        track.locked,
      ),
      button(
        'mute',
        null,
        'Mute: left out of the preview and the export',
        { 'data-track': track.id },
        track.muted,
        'M',
      ),
      button(
        'solo',
        null,
        'Solo: preview only, the export ignores it',
        { 'data-track': track.id },
        model.solo.has(track.id),
        'S',
      ),
      volume,
    );
  }
  return head;
}

export function groupHead(
  model: ViewModel,
  row: Extract<TimelineRow, { kind: 'group' }>,
): HTMLElement {
  const { group } = row;
  const selected = model.selection.groups.includes(group.id);
  const video = group.kind === 'video';
  const head = el('div', {
    class: 'tl-head tl-head--group',
    attrs: { 'data-group-head': group.id, 'aria-selected': String(selected) },
  });
  head.append(
    el(
      'span',
      {
        class: 'tl-grip',
        attrs: { 'data-grip': 'group', 'data-tip': 'Drag to move the whole group in the list' },
      },
      [icon('grip-vertical', 'sm')],
    ),
    button(
      'collapse',
      row.open ? 'chevron-down' : 'chevron-right',
      row.open ? 'Collapse: hide the member tracks' : 'Expand: show the member tracks',
      { 'data-group': group.id },
    ),
    el('span', { class: 'tl-groupname' }, [
      nameNode(model, group.id, group.name, 'rename-group'),
      el('span', {
        class: 'tl-meta',
        text: `· ${row.members.length} track${row.members.length === 1 ? '' : 's'}`,
      }),
    ]),
  );
  if (adjustIsSet(group)) {
    head.append(
      el('span', { class: 'tl-badge', text: 'ADJ', attrs: { 'data-tip': adjustSummary(group) } }),
    );
  }
  if (group.kind === 'video' && group.priority !== null) {
    head.append(
      el('span', {
        class: 'tl-badge tl-badge--prio',
        text: `P${group.priority}`,
        attrs: {
          'data-tip': `Draw priority ${group.priority} of the group: member tracks without a priority of their own are drawn with it (higher = in front)`,
        },
      }),
    );
  }
  head.append(
    button(
      'keys',
      null,
      model.open.has(group.id)
        ? 'Hide the keyframe rows of the group’s adjustments'
        : 'Show the keyframe rows of the group’s adjustments',
      { 'data-group': group.id },
      model.open.has(group.id),
      '◇',
    ),
    button(
      'group-lock',
      group.locked ? 'lock' : 'unlock',
      group.locked ? 'Unlock every track of the group' : 'Lock every track of the group',
      { 'data-group': group.id },
      group.locked,
    ),
    video
      ? button(
          'group-hide',
          group.hidden ? 'eye-off' : 'eye',
          group.hidden
            ? 'Show the group in the preview'
            : 'Hide every track of the group in the preview',
          { 'data-group': group.id },
          group.hidden,
        )
      : button(
          'group-mute',
          null,
          'Mute every track of the group',
          { 'data-group': group.id },
          group.muted,
          'M',
        ),
  );
  return head;
}
