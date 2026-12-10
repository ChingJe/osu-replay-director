/**
 * Dropping a transition from the Transitions tab on the timeline. While one is dragged over the
 * timeline, every unlocked video track shows the places it may go: the start of a clip that
 * nothing touches before, the end of one nothing touches after, and each cut between touching
 * clips, a cut in three thirds (the left one ends the transition at the cut, the middle one
 * centers it, the right one starts it there). The part under the pointer lights up, the window it
 * would play is drawn on the lane (shortened, or holding a frame, as it would be), and letting go
 * puts it there as one step of the history, replacing what the place had, and selects it.
 */

import { applyEdit, clipEnd, TRANSITION_DEFAULT_MS, transitionSlots } from '@ord/core/edit';
import type {
  EditTimeline,
  TransitionAlign,
  TransitionKind,
  VideoTrack,
  VideoTransition,
} from '@ord/core/edit';
import { el } from '../../dom.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { TimeAxis } from './axis.ts';
import {
  ALIGN_LABELS,
  findWindow,
  TRANSITION_NAMES,
  transitionNodes,
  transitionPlace,
  transitionTip,
  videoTrackName,
} from './transition-view.ts';
import { place } from './view-parts.ts';

/** The media type a drag of a transition carries; the kind follows it, in lower case. */
const TRANSITION_DRAG_TYPE = 'application/x-ord-transition';

const KIND_OF_TYPE: Readonly<Record<string, TransitionKind>> = {
  [`${TRANSITION_DRAG_TYPE}-crossdissolve`]: 'crossDissolve',
  [`${TRANSITION_DRAG_TYPE}-diptoblack`]: 'dipToBlack',
};

/** How wide (px) the zone of a clip's start or end is, at most. */
const EDGE_ZONE_PX = 22;
/** How wide (px) each third of a cut's zone is, at most. */
const THIRD_PX = 12;

/** The thirds of a cut's zone, from the left, and the alignment each gives. */
const THIRDS: readonly TransitionAlign[] = ['end', 'center', 'start'];

/** Starts the drag of a transition of `kind` from the node whose `dragstart` event is `event`. */
export function startTransitionDrag(event: DragEvent, kind: TransitionKind): void {
  event.dataTransfer?.setData(`${TRANSITION_DRAG_TYPE}-${kind.toLowerCase()}`, kind);
  if (event.dataTransfer) event.dataTransfer.effectAllowed = 'copy';
}

/** The kind of transition a drag in progress carries; null when it is no drag of one. */
function dragKind(event: DragEvent): TransitionKind | null {
  for (const type of event.dataTransfer?.types ?? []) {
    const kind = KIND_OF_TYPE[type];
    if (kind !== undefined) return kind;
  }
  return null;
}

/** The nodes that mark where a transition can be dropped on `track`'s lane. */
export function dropZoneNodes(
  timeline: Readonly<EditTimeline>,
  track: Readonly<VideoTrack>,
  axis: TimeAxis,
): HTMLElement[] {
  // The zones are kept inside their clips, so that at a low zoom they do not overlap and every
  // place can be reached.
  const widthOf = (id: string): number => {
    const clip = track.clips.find((entry) => entry.id === id);
    return clip === undefined
      ? Infinity
      : axis.x(clipEnd(clip, timeline.clockRate)) - axis.x(clip.start);
  };
  return transitionSlots(track, timeline.clockRate).map((slot) => {
    const { at } = slot;
    const x = axis.x(slot.cut);
    const attrs: Record<string, string> = { 'data-zone': at.edge, 'data-zone-track': track.id };
    // What a drop here would replace (the attribute is there only when something is).
    if (slot.taken !== null) attrs['data-zone-taken'] = slot.taken.kind;
    if (at.edge === 'join') {
      attrs['data-zone-left'] = at.left;
      attrs['data-zone-right'] = at.right;
    } else {
      attrs['data-zone-clip'] = at.clip;
    }
    // A cut's zone reaches half its width into each clip, a clip edge's reaches half the clip.
    const width =
      at.edge === 'join'
        ? Math.min(THIRD_PX * THIRDS.length, widthOf(at.left), widthOf(at.right))
        : Math.min(EDGE_ZONE_PX, widthOf(at.clip) / 2);
    const third = width / THIRDS.length;
    const left = at.edge === 'join' ? x - width / 2 : at.edge === 'start' ? x : x - width;
    const parts =
      at.edge === 'join'
        ? THIRDS.map((align, index) =>
            place(
              el('i', {
                class: 'tl-zone__part',
                attrs: { 'data-zone-part': 'true', 'data-align': align },
              }),
              index * third,
              third,
            ),
          )
        : [el('i', { class: 'tl-zone__part', attrs: { 'data-zone-part': 'true' } })];
    return place(el('div', { class: 'tl-zone', attrs }, parts), left, width);
  });
}

/** The track and the place a zone's part names, as `addTransition` takes them. */
function targetOf(part: HTMLElement): { track: string; at: VideoTransition['at'] } {
  const zone = part.closest<HTMLElement>('[data-zone]')!;
  const { zoneTrack, zoneClip, zoneLeft, zoneRight } = zone.dataset;
  const track = zoneTrack!;
  switch (zone.dataset.zone) {
    case 'start':
      return { track, at: { edge: 'start', clip: zoneClip! } };
    case 'end':
      return { track, at: { edge: 'end', clip: zoneClip! } };
    default:
      return {
        track,
        at: {
          edge: 'join',
          left: zoneLeft!,
          right: zoneRight!,
          align: part.dataset.align as TransitionAlign,
        },
      };
  }
}

/** What the timeline gives the drop. */
export interface TransitionDropHost {
  readonly state: StudioState;
  frameMs(): number;
  pxPerMs(): number;
  /** Draws the timeline with (or without) the drop zones. */
  showZones(on: boolean): void;
}

/** Makes the timeline take transitions dragged over `grid`; returns what removes it. */
export function attachTransitionDrop(grid: HTMLElement, host: TransitionDropHost): () => void {
  const abort = new AbortController();
  const listen = { signal: abort.signal };
  const { state } = host;
  let active = false;
  let hover: HTMLElement | null = null;
  /** The kind and the pointer's x of the part lit, to draw it again where a redraw wiped it. */
  let lit: { kind: TransitionKind; clientX: number } | null = null;

  const clearHover = (): void => {
    hover?.removeAttribute('data-on');
    hover = null;
    lit = null;
    for (const node of grid.querySelectorAll('[data-preview]')) node.remove();
  };
  const finish = (): void => {
    if (!active) return;
    active = false;
    clearHover();
    host.showZones(false);
  };

  /** Draws the window a drop on `part` would play, and says what it would do. */
  const preview = (part: HTMLElement, kind: TransitionKind, event: DragEvent): void => {
    const { track, at } = targetOf(part);
    const result = applyEdit(
      state.timeline,
      { op: 'addTransition', track, kind, durationMs: TRANSITION_DEFAULT_MS, at },
      state.editContext(),
    );
    if (!result.ok) return;
    const id = result.select![0]!;
    const found = findWindow(result.timeline, id, host.frameMs());
    const lane = grid.querySelector<HTMLElement>(`[data-lane="${CSS.escape(track)}"]`);
    if (found === null || lane === null) return;
    const axis = new TimeAxis(host.pxPerMs());
    const block = transitionNodes(result.timeline, found.track, axis, host.frameMs(), null).find(
      (node) => node.dataset.transition === id,
    )!;
    block.removeAttribute('data-transition');
    block.dataset.preview = 'true';
    lane.append(block);
    const { window } = found;
    const taken = part.closest<HTMLElement>('[data-zone]')!.dataset.zoneTaken;
    const where = transitionPlace(window, videoTrackName(found.track, found.trackIndex));
    const lines = [
      `${TRANSITION_NAMES[kind]} → ${where}${at.edge === 'join' ? ` · ${ALIGN_LABELS[at.align].toLowerCase()}` : ''}`,
      taken === undefined ? null : `replaces ${TRANSITION_NAMES[taken as TransitionKind]}`,
      ...transitionTip(window).split('\n').slice(1),
    ].filter((line): line is string => line !== null);
    const label = el('div', { class: 'tl-droplabel', attrs: { 'data-preview': 'label' } });
    label.replaceChildren(
      ...lines.map((line, index) => el('div', { text: line, class: index === 0 ? 'lead' : '' })),
    );
    const box = grid.getBoundingClientRect();
    const laneBox = lane.getBoundingClientRect();
    label.style.left = `${event.clientX - box.left + 14}px`;
    label.style.top = `${Math.max(0, laneBox.top - box.top - 18 * lines.length - 6)}px`;
    grid.append(label);
  };

  const over = (event: DragEvent): void => {
    const kind = dragKind(event);
    if (kind === null) return;
    if (!active) {
      // Drawing the zones replaces the nodes under the pointer: the next event finds them.
      active = true;
      host.showZones(true);
      return;
    }
    const part = (event.target as HTMLElement).closest<HTMLElement>('[data-zone-part]');
    if (part === null) {
      clearHover();
      return;
    }
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'copy';
    if (part === hover) return;
    clearHover();
    hover = part;
    lit = { kind, clientX: event.clientX };
    part.dataset.on = 'true';
    preview(part, kind, event);
  };

  /** What names the place a zone stands for (the zone's own attributes, not what is drawn on it). */
  const placeKey = (zone: HTMLElement): string =>
    JSON.stringify(
      Object.entries(zone.dataset)
        .filter(([name]) => name.startsWith('zone') && name !== 'zoneTaken')
        .sort(),
    );
  /** The part of a zone drawn now that stands for the same place as `old`, drawn before. */
  const partDrawnAgain = (old: HTMLElement): HTMLElement | null => {
    const oldZone = old.closest<HTMLElement>('[data-zone]');
    if (oldZone === null) return null;
    const key = placeKey(oldZone);
    const index = [...oldZone.querySelectorAll('[data-zone-part]')].indexOf(old);
    for (const zone of grid.querySelectorAll<HTMLElement>('[data-zone]')) {
      if (placeKey(zone) !== key) continue;
      return zone.querySelectorAll<HTMLElement>('[data-zone-part]')[index] ?? null;
    }
    return null;
  };
  // Any redraw of the timeline (a project change, a measured file) replaces the zones with new
  // ones, which are not lit and have no preview; a pointer held still sends no event to light
  // them again, so the lit part and its window are drawn again on the new nodes.
  const redrawn = new MutationObserver(() => {
    if (!active || hover === null || lit === null || hover.isConnected) return;
    const part = partDrawnAgain(hover);
    if (part === null) return;
    hover = part;
    part.dataset.on = 'true';
    for (const node of grid.querySelectorAll('[data-preview]')) node.remove();
    preview(part, lit.kind, { clientX: lit.clientX } as DragEvent);
  });
  redrawn.observe(grid, { childList: true });
  abort.signal.addEventListener('abort', () => redrawn.disconnect());
  grid.addEventListener('dragenter', over, listen);
  grid.addEventListener('dragover', over, listen);
  grid.addEventListener(
    'dragleave',
    (event) => {
      if (dragKind(event) === null || grid.contains(event.relatedTarget as Node | null)) return;
      // The pointer left the timeline (the lanes are scrolled inside their parent).
      const box = (grid.parentElement ?? grid).getBoundingClientRect();
      const outside =
        event.clientX < box.left ||
        event.clientX > box.right ||
        event.clientY < box.top ||
        event.clientY > box.bottom;
      if (outside) finish();
    },
    listen,
  );
  grid.addEventListener(
    'drop',
    (event) => {
      const kind = dragKind(event);
      if (kind === null) return;
      const part = (event.target as HTMLElement).closest<HTMLElement>('[data-zone-part]');
      const target = part === null ? null : targetOf(part);
      event.preventDefault();
      finish();
      if (target !== null) {
        state.edit({ op: 'addTransition', kind, durationMs: TRANSITION_DEFAULT_MS, ...target });
      }
    },
    listen,
  );
  // A drop elsewhere, or Esc: the drag ends at its source.
  window.addEventListener('dragend', finish, listen);
  window.addEventListener('drop', finish, listen);
  return () => abort.abort();
}
