/**
 * The timeline's DOM, built from a view model: the ruler and the marker lane, a header and a lane
 * for each row of the track list (the section rows, the group rows with the units of their
 * members, the tracks with their clips, the gaps between clips, the transitions on the cuts of
 * the plays), the playhead and the In and Out marks. It only draws; the pointer handlers read
 * what the nodes say (`data-*`) and edit through the studio state.
 */

import { effectiveTransition, linkOffset, linkedPartners } from '@ord/core/edit';
import type {
  AudioClip,
  EditTimeline,
  GameplayClip,
  Group,
  PlayFacts,
  Unit,
  VideoClip,
} from '@ord/core/edit';
import { clipEnd } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { icon } from '../../ui/icons.ts';
import type { TimelineSelection } from '../studio-state.ts';
import { AXIS_PAD, rulerSteps } from './axis.ts';
import type { TimeAxis } from './axis.ts';
import {
  TRANSITION_INFO,
  clipName,
  clipTag,
  formatLength,
  formatOffset,
  formatTick,
  joinLabel,
} from './labels.ts';
import type { ElementNames } from './labels.ts';
import { audioDecor } from './audio-view.ts';
import type { PointSelection } from './audio-view.ts';
import { keyHead, keyLane } from './key-view.ts';
import type { KeyViewModel } from './key-view.ts';
import type { AnyTrack, OpenKeys, TimelineRow } from './model.ts';
import { timelineRows } from './model.ts';
import { adjustIsSet, adjustSummary } from './regions.ts';
import type { Span } from './regions.ts';
import { button, place } from './view-parts.ts';

/** The width of the headers, px. */
export const HEAD_W = 232;
/** The height of rows, px. */
export const ROW_H = {
  section: 26,
  video: 28,
  audio: 44,
  group: 28,
  keys: 20,
  ruler: 24,
  markers: 18,
};
/** The grip column of a header, px: a pointer right of it drops into a group. */
export const GRIP_W = 26;

/** What is marked on the marker lane, in video time. */
export interface LaneMarks {
  readonly misses: readonly number[];
  readonly breaks: readonly Span[];
  readonly fail: number | null;
  readonly black: readonly Span[];
  readonly multi: readonly Span[];
}

export interface ViewModel extends KeyViewModel {
  readonly facts: Readonly<PlayFacts>;
  /** The tracks and groups whose keyframe rows are shown. */
  readonly open: OpenKeys;
  /** The volume point selected; null for none. */
  readonly pointSel: PointSelection | null;
  /** The video's length, ms (the lanes are a little longer). */
  readonly end: number;
  /** The video times on screen, with a screen's width around them (the ruler is drawn for it). */
  readonly visible: Span;
  readonly elements: ElementNames;
  readonly selection: TimelineSelection;
  readonly renaming: string | null;
  readonly marks: LaneMarks;
  readonly inOut: { in: number | null; out: number | null };
  /** Tracks soloed in the preview. */
  readonly solo: ReadonlySet<string>;
}

/** The width of the lanes, px. */
export function laneWidth(model: Pick<ViewModel, 'axis' | 'end'>): number {
  return Math.ceil(model.axis.x(model.end)) + 2 * AXIS_PAD + 120;
}

/** The tag colour class of a clip. */
function kindClass(clip: Readonly<VideoClip | AudioClip>): string {
  switch (clip.kind) {
    case 'gameplay':
    case 'gameplayAudio':
      return 'game';
    case 'scene':
    case 'song':
      return 'scene';
    case 'fail':
      return 'fail';
    case 'element':
      return 'element';
    case 'media':
      return 'media';
  }
}

/** The offset badge text of each clip out of sync with its partner. */
function offsetsOf(timeline: Readonly<EditTimeline>, frameMs: number): Map<string, number> {
  const offsets = new Map<string, number>();
  for (const link of timeline.links) {
    const offset = linkOffset(timeline, link.id);
    if (Math.abs(offset) < frameMs / 2) continue;
    offsets.set(link.video, offset);
    offsets.set(link.audio, -offset);
  }
  return offsets;
}

/** The chip and window of the join into `clip`, or nothing. */
function joinNodes(model: ViewModel, clip: Readonly<GameplayClip>): HTMLElement[] {
  if (clip.transitionIn === null) return [];
  const join = effectiveTransition(model.timeline as EditTimeline, clip.id, model);
  if (join === null) return [];
  const { axis } = model;
  const info = TRANSITION_INFO[join.kind];
  const nodes: HTMLElement[] = [];
  if (join.kind !== 'cut') {
    const window = place(
      el('div', { class: 'tl-window', attrs: { 'data-join': clip.id } }),
      axis.x(clip.start - join.duration / 2),
      axis.x(join.duration),
    );
    window.style.setProperty('--chip', info.colour);
    nodes.push(window);
    if (join.hold.left > 0 || join.hold.right > 0) {
      const frames = Math.round((join.hold.left + join.hold.right) / model.frameMs);
      const hold = place(
        el('div', { class: 'tl-hold', attrs: { 'data-tip': `Holds ${frames} frames` } }),
        axis.x(clip.start - join.hold.right),
        axis.x(join.hold.left + join.hold.right),
      );
      nodes.push(hold);
    }
  }
  const selected = model.selection.clips.includes(clip.id);
  const chip = el(
    'button',
    {
      class: join.kind === 'cut' ? 'tl-chip tl-chip--cut' : 'tl-chip',
      attrs: {
        type: 'button',
        'data-join-chip': clip.id,
        'aria-pressed': String(selected),
        'data-tip': `${joinLabel(join, clip.transitionIn)}: ${info.description}${
          join.hold.left + join.hold.right > 0
            ? ` Holds ${Math.round((join.hold.left + join.hold.right) / model.frameMs)} frames.`
            : ''
        }`,
      },
    },
    [
      el('span', { text: info.mark }),
      el('span', { class: 'tl-chip__label', text: joinLabel(join, clip.transitionIn) }),
    ],
  );
  chip.style.left = `${axis.x(clip.start)}px`;
  chip.style.setProperty('--chip', info.colour);
  nodes.push(chip);
  return nodes;
}

function clipNode(
  model: ViewModel,
  clip: Readonly<VideoClip | AudioClip>,
  context: { partners: Set<string>; offsets: Map<string, number>; locked: boolean },
): HTMLElement {
  const { axis, timeline } = model;
  const end = clipEnd(clip, timeline.clockRate);
  const selected = model.selection.clips.includes(clip.id);
  const node = place(
    el('div', {
      class: `tl-clip tl-clip--${kindClass(clip)}`,
      attrs: {
        'data-clip': clip.id,
        'data-kind': clip.kind,
        'aria-selected': String(selected),
        'data-disabled': String(clip.disabled),
        'data-partner': String(context.partners.has(clip.id)),
        'data-locked': String(context.locked),
      },
    }),
    axis.x(clip.start),
    axis.x(end - clip.start),
  );
  const label = el('span', { class: 'tl-clip__label' }, [
    el('b', { class: 'tl-clip__tag', text: clipTag(clip, model.elements) }),
    el('span', { class: 'tl-clip__name', text: clipName(clip, model.elements) }),
  ]);
  node.append(
    label,
    el('i', { class: 'tl-edge tl-edge--start', attrs: { 'data-edge': 'start' } }),
    el('i', { class: 'tl-edge tl-edge--end', attrs: { 'data-edge': 'end' } }),
  );
  if ('gainDb' in clip) {
    const [wave, line, ...handles] = audioDecor(
      { axis, clockRate: timeline.clockRate, pointSel: model.pointSel },
      clip,
    );
    node.prepend(wave!, line!);
    node.append(...handles);
  }
  const offset = context.offsets.get(clip.id);
  if (offset !== undefined) {
    node.append(
      el('span', {
        class: 'tl-offset',
        text: formatOffset(offset),
        attrs: { 'data-tip': 'Out of sync with its linked clip' },
      }),
    );
  }
  node.title = `${clipName(clip, model.elements)} · ${formatLength(end - clip.start)}`;
  return node;
}

/** The blank stretches of a track before its last clip, as nodes. */
function gapNodes(model: ViewModel, track: AnyTrack): HTMLElement[] {
  const nodes: HTMLElement[] = [];
  let at = 0;
  for (const clip of track.clips) {
    const gap = clip.start - at;
    if (gap > model.frameMs / 2) {
      const selected =
        model.selection.gap?.track === track.id && Math.abs(model.selection.gap.start - at) < 1e-6;
      nodes.push(
        place(
          el('div', {
            class: 'tl-gap',
            attrs: {
              'data-gap': track.id,
              'data-gap-start': String(at),
              'data-gap-end': String(clip.start),
              'aria-selected': String(selected),
            },
          }),
          model.axis.x(at),
          model.axis.x(gap),
        ),
      );
    }
    at = Math.max(at, clipEnd(clip, model.timeline.clockRate));
  }
  return nodes;
}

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

function trackHead(model: ViewModel, row: Extract<TimelineRow, { kind: 'track' }>): HTMLElement {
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

/** A video or audio track's lane with its clips, gaps, joins. */
function trackLane(model: ViewModel, row: Extract<TimelineRow, { kind: 'track' }>): HTMLElement {
  const { track } = row;
  const lane = el('div', {
    class: 'tl-lane',
    attrs: { 'data-lane': track.id, 'data-lane-kind': track.kind },
  });
  lane.dataset.locked = String(track.locked || (row.group?.locked ?? false));
  lane.append(...gapNodes(model, track));
  const partners = linkedPartners(model.timeline, model.selection.clips);
  const offsets = offsetsOf(model.timeline, model.frameMs);
  const locked = track.locked || (row.group?.locked ?? false);
  for (const clip of track.clips) {
    lane.append(clipNode(model, clip, { partners, offsets, locked }));
  }
  if (track.kind === 'video') {
    for (const clip of track.clips) {
      if (clip.kind === 'gameplay') lane.append(...joinNodes(model, clip));
    }
  }
  return lane;
}

function unitNode(
  model: ViewModel,
  group: Group,
  unit: Unit,
  index: number,
  members: readonly AnyTrack[],
): HTMLElement {
  const { axis } = model;
  const node = place(
    el('div', {
      class: 'tl-unit',
      attrs: {
        'data-unit': String(index),
        'data-group': group.id,
        'aria-selected': String(
          model.selection.unit !== null &&
            unit.clips.some((id) => model.selection.unit!.includes(id)),
        ),
      },
    }),
    axis.x(unit.start),
    axis.x(unit.end - unit.start),
  );
  const rate = model.timeline.clockRate;
  members.forEach((track, row) => {
    for (const clip of track.clips) {
      if (!unit.clips.includes(clip.id)) continue;
      const stripe = place(
        el('i', { class: `tl-unit__stripe tl-clip--${kindClass(clip)}` }),
        axis.x(clip.start - unit.start),
        axis.x(clipEnd(clip, rate) - clip.start),
      );
      stripe.style.bottom = `${1 + row * 4}px`;
      node.append(stripe);
    }
  });
  node.append(
    el('span', { class: 'tl-unit__label' }, [
      el('span', { text: group.name }),
      el('em', {
        text: `${unit.clips.length} clip${unit.clips.length === 1 ? '' : 's'} · ${formatLength(unit.end - unit.start)}`,
      }),
    ]),
    el('i', { class: 'tl-edge tl-edge--start', attrs: { 'data-edge': 'start' } }),
    el('i', { class: 'tl-edge tl-edge--end', attrs: { 'data-edge': 'end' } }),
  );
  return node;
}

function groupHead(model: ViewModel, row: Extract<TimelineRow, { kind: 'group' }>): HTMLElement {
  const { group } = row;
  const selected = model.selection.group === group.id;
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

/**
 * The ruler lane: ticks and labels for the video times `visible` (the part of the lanes on
 * screen, with some around it; the timeline draws it again when it is scrolled away).
 */
export function rulerLane(axis: TimeAxis, visible: Span): HTMLElement {
  const lane = el('div', { class: 'tl-lane tl-ruler', attrs: { 'data-lane': 'ruler' } });
  const { step, label } = rulerSteps(axis.pxPerMs);
  const first = Math.max(0, Math.floor(visible.start / step) * step);
  for (let t = first; t <= visible.end; t += step) {
    const major = t % label === 0;
    const tick = el('i', { class: major ? 'tl-tick tl-tick--major' : 'tl-tick' });
    tick.style.left = `${axis.x(t)}px`;
    if (major) tick.append(el('span', { text: formatTick(t, label) }));
    lane.append(tick);
  }
  return lane;
}

/** The marker lane: misses, breaks, the failure, black parts and parts with several plays. */
function markerLane(model: ViewModel): HTMLElement {
  const lane = el('div', { class: 'tl-lane tl-markers', attrs: { 'data-lane': 'markers' } });
  const { axis, marks } = model;
  for (const span of marks.black) {
    lane.append(
      place(
        el('div', {
          class: 'tl-region tl-region--black',
          attrs: { 'data-tip': 'Black: nothing is drawn here' },
        }),
        axis.x(span.start),
        axis.x(span.end - span.start),
      ),
    );
  }
  for (const span of marks.multi) {
    lane.append(
      place(
        el('div', {
          class: 'tl-region tl-region--multi',
          attrs: { 'data-tip': 'More than one play is drawn here: slower to render' },
        }),
        axis.x(span.start),
        axis.x(span.end - span.start),
      ),
    );
  }
  for (const span of marks.breaks) {
    lane.append(
      place(
        el('div', { class: 'tl-region tl-region--break', attrs: { 'data-tip': 'Break' } }),
        axis.x(span.start),
        axis.x(span.end - span.start),
      ),
    );
  }
  for (const at of marks.misses) {
    const miss = el('i', { class: 'tl-miss' });
    miss.style.left = `${axis.x(at)}px`;
    lane.append(miss);
  }
  if (marks.fail !== null) {
    const fail = el('i', { class: 'tl-fail', attrs: { 'data-tip': 'The play fails here' } });
    fail.style.left = `${axis.x(marks.fail)}px`;
    lane.append(fail);
  }
  return lane;
}

/** The In and Out flags and the band between, drawn over the ruler. */
function markLayer(model: ViewModel): HTMLElement[] {
  const { axis, inOut } = model;
  const nodes: HTMLElement[] = [];
  if (inOut.in !== null || inOut.out !== null) {
    const from = inOut.in ?? 0;
    const to = inOut.out ?? model.end;
    nodes.push(
      place(el('div', { class: 'tl-band' }), axis.x(from), axis.x(Math.max(0, to - from))),
    );
  }
  for (const [which, at] of [
    ['in', inOut.in],
    ['out', inOut.out],
  ] as const) {
    if (at === null) continue;
    const flag = el(
      'i',
      {
        class: `tl-flag tl-flag--${which}`,
        attrs: { 'data-flag': which, 'data-tip': which === 'in' ? 'In point' : 'Out point' },
      },
      [el('span', { text: which === 'in' ? 'I' : 'O' })],
    );
    flag.style.left = `${axis.x(at)}px`;
    nodes.push(flag);
  }
  return nodes;
}

function row(
  head: HTMLElement | null,
  lane: HTMLElement,
  height: number,
  attrs: Record<string, string> = {},
  className = '',
): HTMLElement {
  const node = el('div', { class: `tl-row ${className}`.trim(), attrs });
  node.style.height = `${height}px`;
  node.append(head ?? el('div', { class: 'tl-head' }), lane);
  return node;
}

/** The rows of the grid (the ruler and the marker lane first). */
export function renderRows(model: ViewModel): HTMLElement[] {
  const width = laneWidth(model);
  const rows: HTMLElement[] = [];
  const add = (node: HTMLElement): void => {
    (node.querySelector('.tl-lane') as HTMLElement | null)?.style.setProperty(
      'width',
      `${width}px`,
    );
    rows.push(node);
  };
  const rulerHead = el('div', { class: 'tl-head tl-head--ruler' }, [
    el('span', { class: 'tl-label', text: 'Time' }),
  ]);
  const ruler = rulerLane(model.axis, model.visible);
  ruler.append(...markLayer(model));
  add(row(rulerHead, ruler, ROW_H.ruler, { 'data-row': 'ruler' }, 'tl-row--sticky'));
  add(
    row(
      el('div', { class: 'tl-head tl-head--ruler' }, [
        el('span', { class: 'tl-label', text: 'Markers' }),
      ]),
      markerLane(model),
      ROW_H.markers,
      { 'data-row': 'markers' },
    ),
  );
  for (const entry of timelineRows(model.timeline, model.open)) {
    if (entry.kind === 'section') {
      const video = entry.section === 'video';
      const head = el('div', { class: 'tl-head tl-head--section' }, [
        el('span', { class: 'tl-label', text: video ? 'Video' : 'Audio' }),
        el('span', { class: 'tl-spacer' }),
        button(
          video ? 'add-video' : 'add-audio',
          'plus',
          video ? 'Add a video track' : 'Add an audio track',
          {},
          false,
          video ? 'Video track' : 'Audio track',
        ),
      ]);
      const hint = video
        ? 'Higher track = drawn in front, unless a draw priority says otherwise. The number on each track is its real draw order (1 = backmost).'
        : 'Mute applies to the export too. Solo only changes what you hear in the preview.';
      add(
        row(
          head,
          el('div', { class: 'tl-lane tl-lane--note' }, [
            el('span', { class: 'tl-note', text: hint }),
          ]),
          ROW_H.section,
          { 'data-row': `section-${entry.section}` },
          'tl-row--section',
        ),
      );
    } else if (entry.kind === 'group') {
      const lane = el('div', {
        class: 'tl-lane tl-lane--group',
        attrs: { 'data-lane-group': entry.group.id },
      });
      for (const [index, unit] of entry.units.entries()) {
        lane.append(unitNode(model, entry.group, unit, index, entry.members));
      }
      const node = row(
        groupHead(model, entry),
        lane,
        ROW_H.group,
        { 'data-row': 'group', 'data-id': entry.group.id },
        `tl-row--group${entry.open || entry.keyed ? '' : ' tl-row--tail'}`,
      );
      node.style.setProperty('--gc', `var(--tl-hue-${entry.hue})`);
      add(node);
    } else if (entry.kind === 'keys') {
      const owner = entry.of.kind === 'group' ? entry.of.group.id : entry.of.track.id;
      const node = row(
        keyHead(model, entry),
        keyLane(model, entry),
        ROW_H.keys,
        {
          'data-row': 'keys',
          'data-key-of': owner,
          'data-key-prop': entry.property ?? '',
          'data-group-of': entry.group?.id ?? '',
        },
        [
          'tl-row--keys',
          entry.member ? 'tl-row--member' : '',
          entry.group !== null && !entry.member ? 'tl-row--group-keys' : '',
          entry.last ? 'tl-row--tail' : '',
        ]
          .join(' ')
          .trim(),
      );
      if (entry.hue !== null) node.style.setProperty('--gc', `var(--tl-hue-${entry.hue})`);
      add(node);
    } else {
      const { track } = entry;
      const height = track.kind === 'video' ? ROW_H.video : ROW_H.audio;
      const classes = [
        'tl-row--track',
        entry.group === null ? '' : 'tl-row--member',
        entry.last ? 'tl-row--tail' : '',
      ];
      const node = row(
        trackHead(model, entry),
        trackLane(model, entry),
        height,
        { 'data-row': 'track', 'data-id': track.id, 'data-group-of': entry.group?.id ?? '' },
        classes.join(' ').trim(),
      );
      if (entry.hue !== null) node.style.setProperty('--gc', `var(--tl-hue-${entry.hue})`);
      add(node);
    }
  }
  return rows;
}
