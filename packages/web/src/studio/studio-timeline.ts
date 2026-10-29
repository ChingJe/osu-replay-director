/**
 * The studio's timeline, under the monitor: a ruler, the program track, the markers lane and a
 * track for each element of the gameplay, on one axis (`TimelineAxis`) with the playhead across
 * them.
 * - **Program**: the intro cards and the results as clips whose right edge sets their length;
 *   the gameplay clips (the kept parts of the play) with edges to trim them, the skipped parts
 *   between them empty, and a chip for the transition between each two; the failure where the
 *   play fails. A click selects a clip for the inspector.
 * - **Markers**: the misses, the breaks and where the play failed.
 * - **Elements**: when each element shows in each gameplay clip; dragging a bar's edge sets its
 *   in or out point there (an element span).
 * A click or drag on the ruler, or on an empty part of a lane, moves the playhead.
 */

import { MIN_SEGMENT_MS } from '@ord/core';
import type { PlacedElement, TimelineClip } from '@ord/core';
import { el } from '../dom.ts';
import { icon } from '../ui/icons.ts';
import type { TimelineRange } from '../playback/timeline-range.ts';
import { TimelineDrag } from '../play/timeline-drag.ts';
import type { ScrubHandlers } from '../play/timeline-drag.ts';
import type { MarkersContent } from '../play/timeline-markers-view.ts';
import { TRANSITION_INFO, chipLabel, played } from './transition-labels.ts';
import { formatSeconds, formatTenths, sceneClipName } from './clip-names.ts';
import { elementName } from './layout-edit.ts';
import type { StudioState } from './studio-state.ts';
import { TimelineAxis } from './timeline-axis.ts';
import type { AxisSpan } from './timeline-axis.ts';
import {
  clipBounds,
  elementWindows,
  gameplayClips,
  setElementSpan,
  setSceneClip,
  snapTime,
  transitionSegments,
  trimClip,
} from './timeline-edit.ts';
import type { PlaySpan } from './timeline-edit.ts';

export interface StudioTimelineConfig {
  readonly state: StudioState;
  readonly range: TimelineRange;
  /** What the time line can keep of the play. */
  readonly play: PlaySpan;
  /** The play's clock rate (what a transition plays depends on it). */
  readonly clockRate: number;
  readonly markers: MarkersContent;
  /** The beatmap's breaks, beatmap ms. */
  readonly breaks: readonly PlaySpan[];
  /** Where the playback is, beatmap ms. */
  playhead(): number;
  readonly scrub: ScrubHandlers;
  /** The tools at the right of the header (snapping, undo, the video's length…). */
  readonly tools: readonly HTMLElement[];
  /** Whether snapping is on. */
  snapping(): boolean;
}

/** How near (CSS pixels) a dragged edge comes to a snap target to land on it. */
const SNAP_PX = 6;
/** Ticks on the ruler, every this many ms of the play, labelled every `LABEL_EVERY`. */
const TICK_STEPS = [1000, 5000, 10_000, 30_000, 60_000];
const LABEL_EVERY = 6;

/** An edge being dragged. */
interface EdgeDrag {
  readonly kind: 'trim' | 'scene' | 'span';
  readonly clipId: string;
  readonly edge: 'start' | 'end';
  readonly element: PlacedElement | null;
  readonly pointerId: number;
  /** The lane's left and width when the drag began, CSS pixels. */
  readonly left: number;
  readonly width: number;
  readonly axis: TimelineAxis;
  /** For a scene clip: its length and the pointer's x when the drag began. */
  readonly startLength: number;
  readonly startX: number;
  readonly label: string;
}

function place(node: HTMLElement, span: AxisSpan): HTMLElement {
  node.style.left = `${span.left * 100}%`;
  node.style.width = `${span.width * 100}%`;
  return node;
}

export class StudioTimeline {
  readonly element: HTMLElement;
  private readonly config: StudioTimelineConfig;
  private readonly heads: HTMLElement;
  private readonly lanes: HTMLElement;
  private readonly playheadLine: HTMLElement;
  private readonly played: HTMLElement;
  private readonly scrubDrag: TimelineDrag;
  private axis: TimelineAxis;
  private drag: EdgeDrag | null = null;

  constructor(config: StudioTimelineConfig) {
    this.config = config;
    this.axis = new TimelineAxis(config.state.timeline, config.range);
    this.scrubDrag = new TimelineDrag(config.scrub);
    this.heads = el('div', { class: 'studio-tl__heads' });
    this.playheadLine = el('div', {
      class: 'studio-tl__playhead',
      attrs: { 'data-studio': 'playhead' },
    });
    this.played = el('div', { class: 'studio-tl__played' });
    this.lanes = el('div', { class: 'studio-tl__lanes', attrs: { 'data-studio': 'lanes' } });
    const body = el('div', { class: 'studio-tl__body' }, [
      this.heads,
      el('div', { class: 'studio-tl__area' }, [this.lanes, this.played, this.playheadLine]),
    ]);
    this.element = el(
      'section',
      { class: 'studio-panel studio-tl', attrs: { 'data-studio': 'timeline' } },
      [
        el('div', { class: 'studio-panel__head' }, [
          el('span', { class: 'studio-panel__title', text: 'Timeline' }),
          el('div', { class: 'studio-tl__tools' }, [...config.tools]),
        ]),
        body,
      ],
    );
    this.lanes.addEventListener('pointerdown', (event) => this.down(event));
    this.lanes.addEventListener('pointermove', (event) => this.move(event));
    this.lanes.addEventListener('pointerup', (event) => this.up(event));
    this.lanes.addEventListener('pointercancel', () => this.cancel());
    this.update();
  }

  get dragging(): boolean {
    return this.drag !== null || this.scrubDrag.active;
  }

  /** Draws the tracks again for the state as it is. */
  update(): void {
    const { state } = this.config;
    // A drag goes on reading the axis it began on (`EdgeDrag.axis`); the tracks show the new one.
    this.axis = new TimelineAxis(state.timeline, this.config.range);
    const heads: HTMLElement[] = [el('div', { class: 'studio-tl__head studio-tl__head--ruler' })];
    const lanes: HTMLElement[] = [this.ruler()];
    heads.push(el('div', { class: 'studio-tl__head studio-tl__head--program', text: 'Program' }));
    lanes.push(this.program());
    heads.push(el('div', { class: 'studio-tl__head', text: 'Markers' }));
    lanes.push(this.markersLane());
    const elements = [...state.layout.elements]
      .reverse()
      .filter((element) => element.scenes.includes('gameplay') && element.type !== 'playfield');
    for (const element of elements) {
      const selected = element.id === state.element;
      const head = el(
        'button',
        {
          class: 'studio-tl__head studio-tl__head--element',
          attrs: {
            type: 'button',
            'aria-pressed': String(selected),
            'data-track': element.id,
            'data-hidden': String(!element.visible),
          },
        },
        [icon(element.visible ? 'eye' : 'eye-off', 'sm'), elementName(element)],
      );
      head.addEventListener('click', () => {
        state.selectClip(null);
        state.selectElement(element.id);
      });
      heads.push(head);
      lanes.push(this.elementLane(element, selected));
    }
    this.heads.replaceChildren(...heads);
    this.lanes.replaceChildren(...lanes);
    this.setTime(this.config.playhead());
  }

  /** Moves the playhead to beatmap time `time`. */
  setTime(time: number): void {
    const x = this.axis.playX(time);
    this.playheadLine.style.left = `${x * 100}%`;
    const start = this.axis.playX(this.config.range.start);
    this.played.style.left = `${start * 100}%`;
    this.played.style.width = `${Math.max(0, x - start) * 100}%`;
  }

  private ruler(): HTMLElement {
    const { range } = this.config;
    const lane = el('div', {
      class: 'studio-tl__lane studio-tl__ruler',
      attrs: { 'data-lane': 'ruler' },
    });
    const length = range.end - range.start;
    const step = TICK_STEPS.find((candidate) => length / candidate <= 60) ?? 120_000;
    const first = Math.ceil(range.start / step) * step;
    for (let time = first, n = Math.round(first / step); time <= range.end; time += step, n++) {
      const tick = el('i', { class: `studio-tl__tick${n % LABEL_EVERY === 0 ? ' is-major' : ''}` });
      tick.style.left = `${this.axis.playX(time) * 100}%`;
      if (n % LABEL_EVERY === 0) tick.append(el('span', { text: formatSeconds(time) }));
      lane.append(tick);
    }
    return lane;
  }

  private program(): HTMLElement {
    const { state, play } = this.config;
    const lane = el('div', {
      class: 'studio-tl__lane studio-tl__program',
      attrs: { 'data-lane': 'program' },
    });
    const clips = state.timeline.clips;
    const selected = state.clip;
    const gameplay = gameplayClips(state.timeline);
    const clipNode = (
      clip: TimelineClip,
      kind: string,
      title: string,
      sub: string,
    ): HTMLElement => {
      const node = el(
        'div',
        {
          class: `studio-clip studio-clip--${kind}`,
          attrs: {
            'data-clip': clip.id,
            'data-kind': clip.kind,
            'aria-selected': String(clip.id === selected),
          },
        },
        [el('span', { class: 'studio-clip__title', text: title }), el('small', { text: sub })],
      );
      return node;
    };
    for (const clip of clips) {
      if (clip.kind === 'scene') {
        const span = this.axis.sceneSpan(clip.id);
        if (span === null) continue;
        const node = clipNode(
          clip,
          'scene',
          sceneClipName(clip.scene),
          `${(clip.durationMs / 1000).toFixed(1)} s`,
        );
        node.dataset.enabled = String(clip.enabled);
        node.append(
          el('i', {
            class: 'studio-clip__edge studio-clip__edge--end',
            attrs: { 'data-edge': 'end' },
          }),
        );
        lane.append(place(node, span));
      } else if (clip.kind === 'gameplay') {
        const bounds = clipBounds(clip, play);
        const index = gameplay.indexOf(clip);
        const name = gameplay.length > 1 ? `Gameplay ${index + 1}` : 'Gameplay';
        const node = clipNode(
          clip,
          'game',
          name,
          `${formatTenths(bounds.start)} – ${formatTenths(bounds.end)}`,
        );
        node.append(
          el('i', {
            class: 'studio-clip__edge studio-clip__edge--start',
            attrs: { 'data-edge': 'start' },
          }),
          el('i', {
            class: 'studio-clip__edge studio-clip__edge--end',
            attrs: { 'data-edge': 'end' },
          }),
        );
        lane.append(place(node, this.axis.playSpan(bounds.start, bounds.end)));
      } else if (clip.kind === 'transition') {
        const at = clips.indexOf(clip);
        const before = clips[at - 1];
        const after = clips[at + 1];
        if (before?.kind !== 'gameplay' || after?.kind !== 'gameplay') continue;
        const from = clipBounds(before, play).end;
        const to = clipBounds(after, play).start;
        const info = TRANSITION_INFO[clip.transition.kind];
        const around = transitionSegments(state.timeline, clip.id, play);
        const title =
          around === null
            ? info.name
            : chipLabel(
                clip.transition,
                played(around.before, around.after, this.config.clockRate),
              );
        const chip = el('button', {
          class: 'studio-chip',
          text: info.mark,
          attrs: {
            type: 'button',
            title,
            'aria-label': `Transition: ${title}`,
            'aria-pressed': String(clip.id === selected),
            'data-clip': clip.id,
            'data-kind': 'transition',
          },
        });
        chip.style.setProperty('--chip', info.colour);
        chip.style.left = `${this.axis.playX((from + to) / 2) * 100}%`;
        lane.append(chip);
      } else if (clip.kind === 'fail' && this.config.markers.failTime !== null) {
        const node = clipNode(clip, 'fail', 'Fail', '');
        const at = this.config.markers.failTime;
        lane.append(place(node, this.axis.playSpan(at, at + Math.max(clip.effectMs, 1000))));
      }
    }
    return lane;
  }

  private markersLane(): HTMLElement {
    const { markers, breaks } = this.config;
    const lane = el('div', {
      class: 'studio-tl__lane studio-tl__markers',
      attrs: { 'data-lane': 'markers' },
    });
    for (const period of breaks) {
      lane.append(
        place(
          el('i', { class: 'studio-tl__break', attrs: { title: 'Break' } }),
          this.axis.playSpan(period.start, period.end),
        ),
      );
    }
    for (const marker of markers.markers) {
      if (marker.kind !== 'miss') continue;
      const tick = el('i', {
        class: 'studio-tl__miss',
        attrs: { title: `Miss at ${formatTenths(marker.time)}` },
      });
      tick.style.left = `${this.axis.playX(marker.time) * 100}%`;
      lane.append(tick);
    }
    if (markers.failTime !== null) {
      const flag = el('i', {
        class: 'studio-tl__fail',
        attrs: { title: `Failed at ${formatTenths(markers.failTime)}` },
      });
      flag.style.left = `${this.axis.playX(markers.failTime) * 100}%`;
      lane.append(flag);
    }
    return lane;
  }

  private elementLane(element: PlacedElement, selected: boolean): HTMLElement {
    const { state, play } = this.config;
    const lane = el('div', {
      class: 'studio-tl__lane studio-tl__element',
      attrs: { 'data-lane': element.id, 'aria-selected': String(selected) },
    });
    for (const clip of gameplayClips(state.timeline)) {
      for (const window of elementWindows(state.timeline, element.id, clip, play)) {
        const bar = el(
          'div',
          { class: 'studio-bar', attrs: { 'data-clip': clip.id, 'data-element': element.id } },
          [
            el('i', {
              class: 'studio-clip__edge studio-clip__edge--start',
              attrs: { 'data-edge': 'start' },
            }),
            el('i', {
              class: 'studio-clip__edge studio-clip__edge--end',
              attrs: { 'data-edge': 'end' },
            }),
          ],
        );
        if (!element.visible) bar.dataset.hidden = 'true';
        lane.append(place(bar, this.axis.playSpan(window.start, window.end)));
      }
    }
    return lane;
  }

  // ---- Pointer -------------------------------------------------------------------------

  /** The pointer's place as a fraction of the lanes' width. */
  private fraction(event: PointerEvent, left: number, width: number): number {
    return Math.min(1, Math.max(0, (event.clientX - left) / Math.max(1, width)));
  }

  private down(event: PointerEvent): void {
    if (event.button !== 0) return;
    const { state } = this.config;
    const target = event.target as HTMLElement;
    const rect = this.lanes.getBoundingClientRect();
    const edge = target.dataset.edge as 'start' | 'end' | undefined;
    const owner = target.closest<HTMLElement>('[data-clip]');
    const clipId = owner?.dataset.clip ?? null;
    if (edge !== undefined && clipId !== null && owner !== null) {
      const clip = state.timeline.clips.find((entry) => entry.id === clipId);
      const elementId = owner.dataset.element;
      const element =
        elementId === undefined
          ? null
          : (state.layout.elements.find((entry) => entry.id === elementId) ?? null);
      const kind = element !== null ? 'span' : clip?.kind === 'scene' ? 'scene' : 'trim';
      event.preventDefault();
      this.lanes.setPointerCapture(event.pointerId);
      this.drag = {
        kind,
        clipId,
        edge,
        element,
        pointerId: event.pointerId,
        left: rect.left,
        width: rect.width,
        axis: this.axis,
        startLength: clip?.kind === 'scene' ? clip.durationMs : 0,
        startX: event.clientX,
        label:
          kind === 'scene'
            ? 'Length of a scene clip'
            : kind === 'span'
              ? `${edge === 'start' ? 'In' : 'Out'} point of ${elementName(element!)}`
              : 'Trim clip',
      };
      if (element !== null) state.selectElement(element.id);
      else state.selectClip(clipId);
      return;
    }
    if (owner !== null && clipId !== null) {
      const elementId = owner.dataset.element;
      if (elementId !== undefined) {
        state.selectClip(null);
        state.selectElement(elementId);
      } else {
        state.selectElement(null);
        state.selectClip(clipId);
      }
      return;
    }
    // Anywhere else in the play: the playhead goes there.
    const x = this.fraction(event, rect.left, rect.width);
    if (!this.axis.inPlay(x)) return;
    event.preventDefault();
    this.lanes.setPointerCapture(event.pointerId);
    this.scrubDrag.press(this.axis.timeAt(x));
  }

  /** The snap targets of a dragged edge: the play's markers, breaks, clips' edges, the playhead. */
  private snapTargets(): number[] {
    const { markers, breaks, state, play } = this.config;
    const targets = [this.config.playhead(), play.start, play.end];
    for (const marker of markers.markers) if (marker.kind === 'miss') targets.push(marker.time);
    for (const period of breaks) targets.push(period.start, period.end);
    if (markers.failTime !== null) targets.push(markers.failTime);
    for (const clip of gameplayClips(state.committed.timeline)) {
      const bounds = clipBounds(clip, play);
      targets.push(bounds.start, bounds.end);
    }
    return targets;
  }

  private move(event: PointerEvent): void {
    const drag = this.drag;
    if (drag === null) {
      if (this.scrubDrag.active) {
        const rect = this.lanes.getBoundingClientRect();
        this.scrubDrag.move(
          this.axis.timeAt(this.fraction(event, rect.left, rect.width)),
          event.buttons,
        );
      }
      return;
    }
    if (event.pointerId !== drag.pointerId) return;
    const { state, play } = this.config;
    const timeline = state.committed.timeline;
    if (drag.kind === 'scene') {
      const ms = drag.axis.msIn((event.clientX - drag.startX) / Math.max(1, drag.width));
      state.preview(
        {
          timeline:
            setSceneClip(timeline, drag.clipId, { durationMs: drag.startLength + ms }) ?? timeline,
        },
        false,
      );
      return;
    }
    let time = drag.axis.timeAt(this.fraction(event, drag.left, drag.width));
    if (this.config.snapping()) {
      time = snapTime(time, this.snapTargets(), drag.axis.msIn(SNAP_PX / Math.max(1, drag.width)));
    }
    if (drag.kind === 'trim') {
      const next = trimClip(timeline, drag.clipId, drag.edge, time, play);
      state.preview({ timeline: next ?? timeline }, false);
      return;
    }
    const element = drag.element!;
    const clip = gameplayClips(timeline).find((entry) => entry.id === drag.clipId);
    if (clip === undefined) return;
    const windows = elementWindows(timeline, element.id, clip, play);
    const current = windows[0] ?? clipBounds(clip, play);
    const start =
      drag.edge === 'start' ? Math.min(time, current.end - MIN_SEGMENT_MS) : current.start;
    const end = drag.edge === 'end' ? Math.max(time, current.start + MIN_SEGMENT_MS) : current.end;
    const next = setElementSpan(timeline, element, drag.clipId, start, end, play);
    state.preview({ timeline: next ?? timeline }, false);
  }

  private up(event: PointerEvent): void {
    if (this.scrubDrag.active) {
      this.scrubDrag.end();
      return;
    }
    const drag = this.drag;
    if (drag === null || event.pointerId !== drag.pointerId) return;
    this.drag = null;
    this.config.state.finish(drag.label);
  }

  /** Takes back the drag in progress (Esc); returns whether there was one. */
  cancel(): boolean {
    if (this.scrubDrag.active) {
      this.scrubDrag.end();
      return true;
    }
    const drag = this.drag;
    if (drag === null) return false;
    this.drag = null;
    if (this.lanes.hasPointerCapture(drag.pointerId))
      this.lanes.releasePointerCapture(drag.pointerId);
    this.config.state.cancel();
    return true;
  }
}
