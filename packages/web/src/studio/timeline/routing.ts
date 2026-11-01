/**
 * What a press on the timeline starts: the In and Out flags, the grips of the track list, a join's
 * chip, the unit of a group row, a clip (moved, trimmed from its edge, or cut by the razor), a gap,
 * a header or the lanes (the playhead goes there). The router selects as it should and hands the
 * timeline the drag that follows.
 */

import { clipDuration, clipPlaces, unitsOf } from '@ord/core/edit';
import type { Unit } from '@ord/core/edit';
import type { TimelineDrag } from '../../play/timeline-drag.ts';
import type { StudioState } from '../studio-state.ts';
import { crossing } from './actions.ts';
import { fadeDrag, pointDrag } from './audio-drag.ts';
import type { AudioController } from './audio-controller.ts';
import { keyDrag } from './key-drag.ts';
import type { KeyController } from './key-controller.ts';
import { flagDrag, moveDrag, snapAt, trimDrag, unitMoveDrag, unitTrimDrag } from './pointer.ts';
import type { Drag, PointerHost } from './pointer.ts';
import { reorderDrag } from './reorder.ts';

export interface RouterHost {
  readonly state: StudioState;
  readonly grid: HTMLElement;
  readonly dropLine: HTMLElement;
  readonly scrub: TimelineDrag;
  readonly pointer: PointerHost;
  /** The keyframes' selection: a press on a diamond selects it, any other press drops it. */
  readonly keys: Pick<KeyController, 'select' | 'clear' | 'selectionOf'>;
  /** The volume points' selection: a press on a point selects it, any other press drops it. */
  readonly audio: Pick<AudioController, 'select' | 'clear'>;
  /** Whether the razor is the tool. */
  razor(): boolean;
  /** Takes the keyboard focus (the timeline's keys work while it has it). */
  focus(): void;
  /** Keeps `drag` going until the pointer is released. */
  setDrag(drag: Drag): void;
}

/** The edge (`start` or `end`) of the handle a press is on; undefined for none. */
function edgeOf(target: HTMLElement): 'start' | 'end' | undefined {
  return target.closest<HTMLElement>('[data-edge]')?.dataset.edge as 'start' | 'end' | undefined;
}

export class PointerRouter {
  private readonly host: RouterHost;

  constructor(host: RouterHost) {
    this.host = host;
  }

  /** The primary button went down on `event.target`; false when nothing here starts a drag. */
  press(event: PointerEvent): void {
    const target = event.target as HTMLElement;
    const { state, pointer } = this.host;
    // A field (the name being typed) keeps the focus and acts on its own.
    if (target.closest('input')) return;
    this.host.focus();
    // Buttons act on their own (the join chips are the exception: they select the join).
    if (target.closest('button:not([data-join-chip])')) return;
    const alone = event.altKey;
    const additive = event.ctrlKey || event.metaKey;
    const key = target.closest<HTMLElement>('.tl-key');
    if (key) {
      const selection = this.host.keys.selectionOf(key);
      this.host.keys.select(selection);
      if (selection !== null) this.host.setDrag(keyDrag(pointer, event, selection));
      return;
    }
    const fade = target.closest<HTMLElement>('.tl-fade');
    const point = target.closest<HTMLElement>('.tl-vpoint');
    if (fade || point) {
      this.host.keys.clear();
      this.audioDown(event, fade, point);
      return;
    }
    this.host.keys.clear();
    this.host.audio.clear();

    const flag = target.closest<HTMLElement>('[data-flag]');
    if (flag) {
      this.host.setDrag(flagDrag(pointer, flag.dataset.flag as 'in' | 'out'));
      return;
    }
    const grip = target.closest<HTMLElement>('[data-grip]');
    if (grip) {
      const head = grip.closest<HTMLElement>('[data-track], [data-group-head]')!;
      const group = head.dataset.groupHead;
      this.host.setDrag(
        reorderDrag(
          { state, grid: this.host.grid, dropLine: this.host.dropLine },
          event,
          group ?? head.dataset.track!,
          group !== undefined,
        ),
      );
      return;
    }
    const chip = target.closest<HTMLElement>('[data-join-chip]');
    if (chip) {
      state.select({ clips: [chip.dataset.joinChip!] });
      return;
    }
    const unitNode = target.closest<HTMLElement>('.tl-unit');
    if (unitNode) {
      this.unitDown(event, unitNode);
      return;
    }
    const clipNode = target.closest<HTMLElement>('.tl-clip');
    if (clipNode) {
      this.clipDown(event, clipNode, additive, alone);
      return;
    }
    const gap = target.closest<HTMLElement>('[data-gap]');
    if (gap) {
      state.select({
        gap: {
          track: gap.dataset.gap!,
          start: Number(gap.dataset.gapStart),
          end: Number(gap.dataset.gapEnd),
        },
      });
    }
    const head = target.closest<HTMLElement>('.tl-head');
    if (head && !head.classList.contains('tl-head--ruler')) {
      this.headDown(head, additive);
      return;
    }
    // The ruler, the marker lane or the empty part of a lane: the playhead goes there.
    const lane = target.closest<HTMLElement>('.tl-lane');
    if (lane === null || !this.host.scrub.press(pointer.timeAt(event.clientX))) return;
    this.host.setDrag({
      move: (ev) => this.host.scrub.move(pointer.timeAt(ev.clientX), ev.buttons),
      finish: () => {
        this.host.scrub.end();
        return false;
      },
      cancel: () => this.host.scrub.end(),
    });
    const onScale = lane.dataset.lane === 'ruler' || lane.dataset.lane === 'markers';
    if (gap === null && !onScale && !additive) state.select({});
  }

  /** A press on a fade handle or a volume point of an audio clip's strip: selects the clip and drags it. */
  private audioDown(
    event: PointerEvent,
    fade: HTMLElement | null,
    point: HTMLElement | null,
  ): void {
    const { state, pointer } = this.host;
    const clip = (fade ?? point)!.closest<HTMLElement>('[data-clip]')!.dataset.clip!;
    if (fade) {
      this.host.audio.clear();
      state.select({ clips: [clip] });
      this.host.setDrag(fadeDrag(pointer, event, clip, fade.dataset.fade as 'in' | 'out'));
      return;
    }
    // Measured before selecting: selecting draws the timeline again.
    const strip = point!.closest('.tl-clip')!.querySelector('.tl-aline')!.getBoundingClientRect();
    const selected = this.host.audio.select(point!);
    this.host.setDrag(
      pointDrag(pointer, event, clip, selected.point, { top: strip.top, height: strip.height }),
    );
  }

  /** A press on the unit of a group row: select it, and cut it (razor) or drag it. */
  private unitDown(event: PointerEvent, node: HTMLElement): void {
    const { state, pointer } = this.host;
    const group = node.dataset.group!;
    const unit: Unit | undefined = unitsOf(state.timeline, group)[Number(node.dataset.unit)];
    if (unit === undefined) return;
    state.select({ group, unit: unit.clips });
    if (this.host.razor()) {
      const at = snapAt(pointer, event.clientX, event.shiftKey);
      const clips = crossing(state.timeline, unit.clips, at);
      if (clips.length === 0) state.say('The cut is not inside the unit’s clips');
      else state.edit({ op: 'split', clips, at, alone: false });
      return;
    }
    const edge = edgeOf(event.target as HTMLElement);
    this.host.setDrag(
      edge === undefined
        ? unitMoveDrag(pointer, event, unit)
        : unitTrimDrag(pointer, event, unit, edge),
    );
  }

  private clipDown(
    event: PointerEvent,
    node: HTMLElement,
    additive: boolean,
    alone: boolean,
  ): void {
    const { state, pointer } = this.host;
    const id = node.dataset.clip!;
    if (this.host.razor()) {
      const at = snapAt(pointer, event.clientX, event.shiftKey);
      state.select({ clips: [id] });
      state.edit({ op: 'split', clips: [id], at, alone });
      return;
    }
    const edge = edgeOf(event.target as HTMLElement);
    const current = state.selected.clips;
    let clips: string[];
    if (additive) {
      clips = current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id];
      state.select({ clips });
      if (!clips.includes(id)) return;
    } else if (current.includes(id) && current.length > 1 && edge === undefined) {
      clips = [...current];
    } else {
      clips = [id];
      state.select({ clips });
    }
    const place = clipPlaces(state.timeline).get(id)?.clip;
    if (place === undefined) return;
    if (edge !== undefined) {
      const length = clipDuration(place, state.timeline.clockRate);
      const from = edge === 'start' ? place.start : place.start + length;
      this.host.setDrag(trimDrag(pointer, event, [id], edge, from, true, alone));
      return;
    }
    this.host.setDrag(moveDrag(pointer, event, id, clips, alone, true));
  }

  private headDown(head: HTMLElement, additive: boolean): void {
    const { state } = this.host;
    const track = head.dataset.track;
    const group = head.dataset.groupHead;
    if (track !== undefined) {
      const tracks = state.selected.tracks;
      const next = additive
        ? tracks.includes(track)
          ? tracks.filter((entry) => entry !== track)
          : [...tracks, track]
        : [track];
      state.select({ tracks: next });
    } else if (group !== undefined) {
      state.select({ group });
    }
  }
}
