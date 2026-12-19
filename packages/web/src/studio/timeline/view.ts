/**
 * The timeline's DOM, built from a view model: the ruler and the marker lane, a header and a lane
 * for each row of the track list (the section rows, the group rows with the span of their
 * members, the tracks with their clips, the gaps between clips), the playhead and the In and Out
 * marks. It only draws; the pointer handlers read what the nodes say (`data-*`) and edit through
 * the studio state.
 *
 * Three things are marked on the clips, each its own way: a selected clip (`aria-selected`: what
 * the inspector and the monitor act on), a linked clip (a chain before its name; its partners that
 * a timeline action will carry along are outlined, `data-follow`), and the clips of a group (the
 * group's headers and lanes are marked, `data-group-on`, while its row is hovered or selected).
 */

import { sceneSettleAt } from '@ord/core';
import { unseenSpans } from '@ord/core/edit';
import type { AudioClip, ElementClip, VideoClip } from '@ord/core/edit';
import { clipEnd } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { icon } from '../../ui/icons.ts';
import { clipMedia } from '../media/media-status.ts';
import { AXIS_PAD, rulerSteps } from './axis.ts';
import type { TimeAxis } from './axis.ts';
import { clipName, clipTag } from './labels.ts';
import { boardBadge } from './board-badge.ts';
import { speedBadge } from './speed-badge.ts';
import { formatLength, formatTick } from '../../ui/time-format.ts';
import { audioDecor } from './audio-view.ts';
import { pictureFadeDecor } from './fade-view.ts';
import { keyHead, keyLane } from './key-view.ts';
import type { AnyTrack, TimelineRow } from './model.ts';
import { groupIsSelected, timelineRows } from './model.ts';
import { summaryBars } from './group-summary.ts';
import type { Span } from './regions.ts';
import { dropZoneNodes } from './transition-drop.ts';
import { transitionNodes } from './transition-view.ts';
import { groupHead, trackHead } from './view-heads.ts';
import { pendingNodes } from './pending-view.ts';
import type { LaneMarks, ReorderMarks, ViewModel } from './view-model.ts';
import { MARKER_COLOURS, MARKER_KINDS } from '../../playback/timeline-markers.ts';
import { button, place } from './view-parts.ts';

/** The width of the headers, px. */
export const HEAD_W = 232;
/** The height of rows, px. */
const ROW_H = {
  section: 26,
  video: 28,
  audio: 44,
  group: 28,
  keys: 20,
  ruler: 24,
  markers: 18,
};

/** The rows' heights with the tracks compact (a row's names and labels fit on one line). */
const COMPACT_ROW_H = { ...ROW_H, section: 20, video: 22, audio: 32, group: 22, keys: 16 };
const REGULAR_ROW_H = { ...ROW_H };

/** Makes the tracks compact or regular: the heights of the rows drawn from now on. */
export function setCompactRows(compact: boolean): void {
  Object.assign(ROW_H, compact ? COMPACT_ROW_H : REGULAR_ROW_H);
}
/** The grip column of a header, px: a pointer right of it drops into a group. */
export const GRIP_W = 26;

/** The width of the lanes, px. */
export function laneWidth(model: Pick<ViewModel, 'axis' | 'end'>): number {
  return Math.ceil(model.axis.x(model.end)) + 2 * AXIS_PAD + 120;
}

/** The tag colour class of a clip. */
export function kindClass(clip: Readonly<Pick<VideoClip | AudioClip, 'kind'>>): string {
  switch (clip.kind) {
    case 'background':
      return 'bg';
    case 'storyboard':
    case 'storyboardAudio':
      return 'storyboard';
    case 'playfield':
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

/** The stretches of an element clip its element cannot be seen in (the skip button outside the intro…), as dimmed nodes. */
function unseenNodes(model: ViewModel, clip: Readonly<ElementClip>): HTMLElement[] {
  const { axis, timeline } = model;
  const unseen = unseenSpans(timeline, clip, model.facts.appears[clip.type]);
  if (unseen === null) return [];
  return unseen.map((span) =>
    place(
      el('i', {
        class: 'tl-unseen',
        attrs: { 'data-unseen': 'true' },
      }),
      axis.x(span.start) - axis.x(clip.start),
      axis.x(span.end) - axis.x(span.start),
    ),
  );
}

/**
 * The mark on a selected card clip where all the style's enter animations are done: its `settle`,
 * earlier in a clip shorter than the style's natural length (see `sceneSettleAt`).
 */
function settleNodes(model: ViewModel, clip: Extract<VideoClip, { kind: 'scene' }>): HTMLElement[] {
  const timing = model.sceneTiming(clip);
  if (timing === null) return [];
  // The card is as long as its clip and what trimming skipped of its start; the mark is left out
  // when the entrance was trimmed away.
  const at = sceneSettleAt(timing, clip.inPoint + clip.duration) - clip.inPoint;
  if (at < 0) return [];
  const mark = place(
    el('i', {
      class: 'tl-settle',
      attrs: { 'data-settle': String(at), 'data-tip': 'All enter animations have finished here' },
    }),
    model.axis.x(clip.start + at) - model.axis.x(clip.start),
    2,
  );
  return [mark];
}

/** `data-has-transition`: `none`, `start`, `end` or `both`. */
function transitionSides(sides: Set<'start' | 'end'> | undefined): string {
  if (sides === undefined) return 'none';
  return sides.size === 2 ? 'both' : [...sides][0]!;
}

function clipNode(
  model: ViewModel,
  clip: Readonly<VideoClip | AudioClip>,
  context: {
    /** Every clip that is in a link. */
    linked: ReadonlySet<string>;
    locked: boolean;
    /**
     * The edges of each clip a transition sits on: those trim edges shrink, so the transition's
     * block can be reached; the other edge keeps its full size.
     */
    transitioned: Map<string, Set<'start' | 'end'>>;
  },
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
        'data-linked': String(context.linked.has(clip.id)),
        'data-follow': String(model.follow.has(clip.id)),
        'data-moving': String(model.moving.has(clip.id)),
        'data-locked': String(context.locked),
        'data-has-transition': transitionSides(context.transitioned.get(clip.id)),
      },
    }),
    axis.x(clip.start),
    axis.x(end - clip.start),
  );
  const file = clipMedia(clip, model.media, timeline.clockRate);
  const name = clipName(clip);
  const label = el('span', { class: 'tl-clip__label' }, [
    context.linked.has(clip.id) ? icon('link', 'sm') : null,
    el('b', { class: 'tl-clip__tag', text: clipTag(clip) }),
    el('span', {
      class: 'tl-clip__name',
      text:
        file?.changed === true
          ? `Changed: ${file.name}`
          : file?.offline === true
            ? `Missing: ${file.name}`
            : name,
    }),
    boardBadge(clip, model.drawsPlace),
    speedBadge(clip),
  ]);
  if (clip.kind === 'element') node.dataset.element = clip.type;
  if (file?.offline === true) {
    node.dataset.offline = file.changed ? 'changed' : 'true';
    node.dataset.tip = file.changed
      ? `${file.name} has changed since it was linked: Use the changed file, or Relink, in the Media tab.`
      : `Media offline: ${file.name} is not in the library. Replace file… in the panel.`;
  }
  if (file?.spentFrom != null) {
    // The file has played out: the clip goes on (the last frame stays, or there is silence).
    const from = axis.x(clip.start + file.spentFrom);
    const spent = place(
      el('i', {
        class: 'tl-spent',
        attrs: { 'data-spent': 'true', 'data-tip': `${file.name} has played out here` },
      }),
      from - axis.x(clip.start),
      axis.x(end) - from,
    );
    node.append(spent);
  }
  if (clip.kind === 'element') node.append(...unseenNodes(model, clip));
  if (clip.kind === 'scene' && selected) node.append(...settleNodes(model, clip));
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
  } else {
    const [shade, ...handles] = pictureFadeDecor(clip, end - clip.start, axis);
    node.prepend(shade!);
    node.append(...handles);
  }
  node.title = `${name} · ${formatLength(end - clip.start)}`;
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

/** A video or audio track's lane with its clips, gaps, joins. */
function trackLane(
  model: ViewModel,
  row: Extract<TimelineRow, { kind: 'track' }>,
  linked: ReadonlySet<string>,
): HTMLElement {
  const { track } = row;
  const lane = el('div', {
    class: 'tl-lane',
    attrs: { 'data-lane': track.id, 'data-lane-kind': track.kind },
  });
  lane.dataset.locked = String(track.locked);
  lane.append(...gapNodes(model, track));
  const { locked } = track;
  const transitioned = new Map<string, Set<'start' | 'end'>>();
  const mark = (id: string, side: 'start' | 'end'): void => {
    transitioned.set(id, (transitioned.get(id) ?? new Set()).add(side));
  };
  if (track.kind === 'video') {
    for (const { at } of track.transitions) {
      if (at.edge === 'join') {
        mark(at.left, 'end');
        mark(at.right, 'start');
      } else mark(at.clip, at.edge);
    }
  }
  for (const clip of track.clips) {
    lane.append(clipNode(model, clip, { linked, locked, transitioned }));
  }
  lane.append(...pendingNodes(model.pending, model.axis, track.id, track.kind));
  if (track.kind === 'video') {
    lane.append(
      ...transitionNodes(
        model.timeline,
        track,
        model.axis,
        model.frameMs,
        model.selection.transition,
      ),
    );
    if (model.zones && !locked) lane.append(...dropZoneNodes(model.timeline, track, model.axis));
  }
  return lane;
}

/**
 * The frame of a group row on its lane: the span of its member clips, with no fill and no name
 * (those are in the header and the tooltip), so the row does not read as a clip. Collapsed, it
 * holds one thin bar for each member track's clips; open, the members show their own clips and
 * only the frame is left. It is selected when every member clip is, and shows as moving while
 * one of them is dragged, so it follows them live.
 */
function groupSpanNode(
  model: ViewModel,
  row: Extract<TimelineRow, { kind: 'group' }>,
  span: { start: number; end: number },
): HTMLElement {
  const { axis, timeline } = model;
  const { group } = row;
  const count = `${row.members.length} track${row.members.length === 1 ? '' : 's'}`;
  const text = `${group.name}: ${count}, ${formatLength(span.end - span.start)}`;
  const left = axis.x(span.start);
  const node = place(
    el('div', {
      class: row.open ? 'tl-gspan tl-gspan--open' : 'tl-gspan',
      attrs: {
        'data-group-span': group.id,
        'aria-selected': String(groupIsSelected(row.clips, model.selection.clips)),
        'data-moving': String(row.clips.some((id) => model.moving.has(id))),
        role: 'button',
        'data-tip': `${text}. Click to select their clips`,
        'aria-label': text,
      },
    }),
    left,
    axis.x(span.end - span.start),
  );
  if (row.open) return node;
  const bars = summaryBars(
    row.members.map((member) => ({
      off: member.kind === 'video' ? member.disabled : member.muted,
      clips: (member.clips as readonly (VideoClip | AudioClip)[]).map((clip) => ({
        kind: kindClass(clip),
        start: clip.start,
        end: clipEnd(clip, timeline.clockRate),
        disabled: clip.disabled,
      })),
    })),
    (ms) => axis.x(ms),
    left,
  );
  node.append(
    el(
      'div',
      { class: 'tl-gspan__bars' },
      bars.map((bar) => {
        const item = el('i', {
          class: `tl-gspan__bar tl-clip--${bar.kind}`,
          attrs: { 'data-off': String(bar.faded) },
        });
        item.style.left = `${bar.left}px`;
        item.style.width = `${bar.width}px`;
        item.style.top = `calc(${bar.top}% + 0.5px)`;
        // A hairline between the bands, but never less than a pixel of bar.
        item.style.height = `max(1px, calc(${bar.height}% - 1px))`;
        return item;
      }),
    ),
  );
  return node;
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

/** The marker lane's header: the filter of the kinds, and the jumps to the previous and next marker. */
function markerHead(marks: LaneMarks): HTMLElement {
  return el('div', { class: 'tl-head tl-head--ruler', attrs: { 'data-head': 'markers' } }, [
    el('span', { class: 'tl-label', text: 'Markers' }),
    el('span', { class: 'tl-spacer' }),
    button(
      'marker-filter',
      'funnel',
      'Filter markers',
      {},
      false,
      `${marks.shown.size}/${MARKER_KINDS.length}`,
    ),
    button('marker-prev', 'chevron-left', 'Previous marker', { 'data-kbd': 'Shift+N' }),
    button('marker-next', 'chevron-right', 'Next marker', { 'data-kbd': 'N' }),
  ]);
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
  for (const marker of marks.markers) {
    const node = el('i', {
      class: 'tl-marker',
      attrs: { 'data-kind': marker.kind, 'data-tip': marker.tip },
    });
    node.style.left = `${axis.x(marker.at)}px`;
    node.style.setProperty('--mc', MARKER_COLOURS[marker.kind]);
    lane.append(node);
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

/**
 * Puts the rows of `current` that `rows` would draw the same back in the place of the new ones,
 * so that a redraw touches only what changed. A row the user is pressing a button of, or a lane a
 * press or a measurement is aimed at, is then still the same element when it is released: a row
 * taken out of the page in between would lose the press. The ruler row, whose marks and ticks
 * change without the row being another, keeps its element and gets the new ones drawn into it.
 */
export function keepRows(rows: HTMLElement[], current: ParentNode): void {
  const old = Array.from(current.children).filter((child) => child.classList.contains('tl-row'));
  rows.forEach((row, index) => {
    const kept = old[index];
    if (kept === undefined) return;
    if (kept.outerHTML === row.outerHTML) {
      rows[index] = kept as HTMLElement;
      return;
    }
    if (row.dataset.row !== 'ruler' || (kept as HTMLElement).dataset.row !== 'ruler') return;
    const lane = kept.querySelector<HTMLElement>('.tl-lane');
    const fresh = row.querySelector<HTMLElement>('.tl-lane');
    if (lane === null || fresh === null) return;
    lane.replaceChildren(...fresh.children);
    lane.style.width = fresh.style.width;
    rows[index] = kept as HTMLElement;
  });
}

/**
 * Makes the children of `parent` be `nodes`, in that order, moving only what is not in its
 * place (a node that stays is not taken out of the page, so it keeps its focus and its press).
 */
export function placeChildren(parent: HTMLElement, nodes: readonly Node[]): void {
  const wanted = new Set<Node>(nodes);
  for (const child of Array.from(parent.childNodes)) if (!wanted.has(child)) child.remove();
  let cursor = parent.firstChild;
  for (const node of nodes) {
    if (node === cursor) cursor = cursor.nextSibling;
    else parent.insertBefore(node, cursor);
  }
}

/**
 * The groups whose rows and member tracks are marked: the one whose row is hovered (`hot`), those
 * whose clips are all selected, and those a drag in progress is moving clips of.
 */
export function groupsMarked(
  entries: readonly TimelineRow[],
  selected: readonly string[],
  moving: ReadonlySet<string>,
  hot: string | null,
): Set<string> {
  const on = new Set<string>();
  for (const entry of entries) {
    if (entry.kind !== 'group') continue;
    if (
      hot === entry.group.id ||
      groupIsSelected(entry.clips, selected) ||
      entry.clips.some((id) => moving.has(id))
    ) {
      on.add(entry.group.id);
    }
  }
  return on;
}

/**
 * The attributes a grip drag puts on a row of the track list: `data-dragging` on the dragged
 * rows and their keyframe rows (`ofId` is the id the row belongs to), `data-lit` on the rows of
 * the folder or the track the drop would join.
 */
export function reorderAttrs(
  marks: ReorderMarks | null,
  ofId: string,
  own: string | null,
  groupOf: string | null,
): Record<string, string> {
  const attrs: Record<string, string> = {};
  if (marks === null) return attrs;
  if (marks.dragged.has(ofId)) attrs['data-dragging'] = 'true';
  const lit = marks.lit;
  if (lit !== null && (own === lit.id || groupOf === lit.id)) {
    attrs['data-lit'] = lit.onto ? 'onto' : 'true';
  }
  return attrs;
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
  add(
    row(
      rulerHead,
      ruler,
      ROW_H.ruler,
      { 'data-row': 'ruler', 'data-focus-key': 'ruler' },
      'tl-row--sticky',
    ),
  );
  add(
    row(markerHead(model.marks), markerLane(model), ROW_H.markers, {
      'data-row': 'markers',
      'data-focus-key': 'markers',
    }),
  );
  const entries = timelineRows(model.timeline, model.open);
  // The places held for clips that will go on a track of their own: a row for each kind.
  const ghost = (kind: 'video' | 'audio'): HTMLElement | null => {
    const nodes = pendingNodes(model.pending, model.axis, null, kind);
    if (nodes.length === 0) return null;
    const lane = el('div', { class: 'tl-lane', attrs: { 'data-lane-ghost': kind } }, nodes);
    const head = el('div', { class: 'tl-head' }, [
      el('span', { class: 'tl-label', text: 'New track' }),
    ]);
    return row(head, lane, kind === 'video' ? ROW_H.video : ROW_H.audio, {
      'data-row': `ghost-${kind}`,
      'data-focus-key': `ghost-${kind}`,
    });
  };
  const linked = new Set(model.timeline.links.flatMap((link) => link.clips));
  // A group's headers and lanes are marked while its row is hovered, selected or moving.
  const on = groupsMarked(entries, model.selection.clips, model.moving, model.hotGroup);
  const groupOn = (id: string): string => String(on.has(id));
  for (const entry of entries) {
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
      add(
        row(
          head,
          el('div', { class: 'tl-lane' }),
          ROW_H.section,
          {
            'data-row': `section-${entry.section}`,
            'data-focus-key': `section-${entry.section}`,
          },
          'tl-row--section',
        ),
      );
      // New video tracks go on top of the others, new sound tracks after them.
      const held = entry.section === 'video' ? ghost('video') : null;
      if (held !== null) add(held);
    } else if (entry.kind === 'group') {
      const lane = el('div', {
        class: 'tl-lane tl-lane--group',
        attrs: { 'data-lane-group': entry.group.id },
      });
      if (entry.span !== null) lane.append(groupSpanNode(model, entry, entry.span));
      const node = row(
        groupHead(model, entry),
        lane,
        ROW_H.group,
        {
          'data-row': 'group',
          'data-id': entry.group.id,
          'data-focus-key': `group:${entry.group.id}`,
          'data-group-on': groupOn(entry.group.id),
          ...reorderAttrs(model.reorder, entry.group.id, entry.group.id, null),
        },
        `tl-row--group${entry.open ? '' : ' tl-row--tail'}`,
      );
      add(node);
    } else if (entry.kind === 'keys') {
      const node = row(
        keyHead(model, entry),
        keyLane(model, entry),
        ROW_H.keys,
        {
          'data-row': 'keys',
          'data-key-of': entry.of.id,
          'data-key-prop': entry.property,
          'data-focus-key': `keys:${entry.of.id}:${entry.property}`,
          'data-group-of': entry.group?.id ?? '',
          'data-group-on': entry.group === null ? 'false' : groupOn(entry.group.id),
          ...reorderAttrs(model.reorder, entry.of.id, null, entry.group?.id ?? null),
        },
        ['tl-row--keys', entry.member ? 'tl-row--member' : '', entry.last ? 'tl-row--tail' : '']
          .join(' ')
          .trim(),
      );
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
        trackLane(model, entry, linked),
        height,
        {
          'data-row': 'track',
          'data-id': track.id,
          'data-focus-key': `track:${track.id}`,
          'data-group-of': entry.group?.id ?? '',
          'data-group-on': entry.group === null ? 'false' : groupOn(entry.group.id),
          ...reorderAttrs(model.reorder, track.id, track.id, entry.group?.id ?? null),
        },
        classes.join(' ').trim(),
      );
      add(node);
    }
  }
  const heldAudio = ghost('audio');
  if (heldAudio !== null) add(heldAudio);
  return rows;
}
