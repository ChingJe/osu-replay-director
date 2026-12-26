/**
 * What a press on the timeline starts: the In and Out flags, the grips of the track list, a group
 * row (it selects the clips of its tracks, and drags them), a clip (moved, trimmed from its edge,
 * or cut by the razor), a gap, a transition (selected, or its length dragged from the edge away
 * from the cut), a header or the lanes (the playhead goes there). The router selects as it should
 * and hands the timeline the drag that follows.
 */

import { clickedClips, clipDuration, clipPlaces, linkOf } from '@ord/core/edit';
import type { TimelineDrag } from '../../ui/timeline-drag.ts';
import type { StudioState } from '../../project/studio-state.ts';
import { crossing, cutAllTracks, selectGroupClips } from './actions.ts';
import { pointDrag } from './audio-drag.ts';
import type { AudioController } from './audio-controller.ts';
import { fadeDrag, fadeField } from './fade-drag.ts';
import { keyDrag } from './key-drag.ts';
import type { KeyController } from './key-controller.ts';
import { marqueeDrag, marqueeMode } from './marquee.ts';
import { clickDrag, flagDrag, isClick, moveDrag, snapAt, trimDrag } from './pointer.ts';
import type { Drag, PointerHost } from './pointer.ts';
import { reorderDrag } from './reorder.ts';
import type { ReorderMarks } from './view-model.ts';
import { transitionDrag } from './transition-drag.ts';
import { HEAD_W } from './view.ts';

/** Whether a click adds to the selection or takes from it: Ctrl or Shift, as in a video editor. */
export function togglesSelection(event: Pick<PointerEvent, 'ctrlKey' | 'shiftKey'>): boolean {
  return event.ctrlKey || event.shiftKey;
}

export interface RouterHost {
  readonly state: StudioState;
  readonly grid: HTMLElement;
  /** The scrolling element the grid is in (the box of a drag from empty space is drawn in it). */
  readonly scroller: HTMLElement;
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
  /** Sets what a grip drag marks in the track list (null: the drag is over) and draws it. */
  setReorder(marks: ReorderMarks | null): void;
}

/**
 * `drag`, and a release without a drag selects what `select` says: a click on a clip of a
 * selection of several leaves just that clip selected, as in a video editor.
 */
function onClickSelect(drag: Drag, press: PointerEvent, select: () => void): Drag {
  return {
    ...drag,
    finish(event) {
      const moved = drag.finish(event);
      if (!moved && isClick(press, event)) select();
      return moved;
    },
  };
}

/** The edge (`start` or `end`) of the handle a press is on; undefined for none. */
function edgeOf(target: HTMLElement): 'start' | 'end' | undefined {
  return target.closest<HTMLElement>('[data-edge]')?.dataset.edge as 'start' | 'end' | undefined;
}

export class PointerRouter {
  private readonly host: RouterHost;
  /** The last press (time, place), for telling a double press. */
  private lastPress = { time: 0, x: -100, y: -100, onGap: false };
  /** Whether the first press of the double press just told was on a gap. */
  private pairBeganOnGap = false;

  constructor(host: RouterHost) {
    this.host = host;
  }

  /** Whether `event` is the second press of a double press (quick, and in nearly the same place). */
  doublePress(event: PointerEvent): boolean {
    const last = this.lastPress;
    const onGap = (event.target as HTMLElement).closest?.('[data-gap]') != null;
    const now = { time: event.timeStamp, x: event.clientX, y: event.clientY, onGap };
    this.lastPress = now;
    const near = Math.hypot(now.x - last.x, now.y - last.y) <= 5;
    if (!near || now.time - last.time > 450) return false;
    this.pairBeganOnGap = last.onGap;
    // A third press is the start of a new pair.
    this.endDoublePress();
    return true;
  }

  /** Makes the next press one of its own, however soon and close it comes. */
  endDoublePress(): void {
    this.lastPress = { time: 0, x: -100, y: -100, onGap: false };
  }

  /** The primary button went down on `event.target`; false when nothing here starts a drag. */
  press(event: PointerEvent): void {
    const target = event.target as HTMLElement;
    const { state, pointer } = this.host;
    // A field (the name being typed) keeps the focus and acts on its own.
    if (target.closest('input')) return;
    this.host.focus();
    // Buttons act on their own.
    if (target.closest('button')) return;
    const alone = event.altKey;
    const additive = togglesSelection(event);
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
      this.host.setDrag(flagDrag(pointer, event, flag.dataset.flag as 'in' | 'out'));
      return;
    }
    const grip = target.closest<HTMLElement>('[data-grip]');
    if (grip) {
      const head = grip.closest<HTMLElement>('[data-track], [data-group-head]')!;
      const group = head.dataset.groupHead;
      this.host.setDrag(
        reorderDrag(
          {
            state,
            grid: this.host.grid,
            dropLine: this.host.dropLine,
            mark: (marks) => this.host.setReorder(marks),
          },
          event,
          group ?? head.dataset.track!,
          group !== undefined,
        ),
      );
      return;
    }
    if (this.host.razor() && event.shiftKey && target.closest('.tl-lane[data-lane-kind]')) {
      // Shift with the razor cuts every unlocked track at the pointer (snapped as the razor is).
      cutAllTracks(state, snapAt(pointer, event.clientX, false));
      return;
    }
    const groupSpan = target.closest<HTMLElement>('.tl-gspan');
    if (groupSpan) {
      this.groupDown(event, groupSpan.dataset.groupSpan!);
      return;
    }
    const transitionNode = target.closest<HTMLElement>('.tl-transition');
    const handle = target.closest<HTMLElement>('[data-transition-handle]');
    if (transitionNode && handle && !this.host.razor()) {
      // The edge of a block away from the cut: selects the transition and drags its length.
      const id = transitionNode.dataset.transition!;
      state.select({ transition: id });
      this.host.setDrag(
        transitionDrag(pointer, id, handle.dataset.transitionHandle as 'left' | 'right'),
      );
      return;
    }
    if (transitionNode && !this.host.razor()) {
      // A press on a transition selects it (the clips under it are reached beside it).
      state.select({ transition: transitionNode.dataset.transition! });
      return;
    }
    // The razor cuts the clip under a transition's block, which lies over it.
    const clipNode =
      target.closest<HTMLElement>('.tl-clip') ??
      (transitionNode
        ? document
            .elementsFromPoint(event.clientX, event.clientY)
            .find((item): item is HTMLElement => item.matches('.tl-clip'))
        : undefined);
    if (clipNode) {
      this.clipDown(event, clipNode, additive, alone);
      return;
    }
    const head = target.closest<HTMLElement>('.tl-head');
    if (
      head !== null &&
      (head.dataset.track !== undefined || head.dataset.groupHead !== undefined)
    ) {
      this.headDown(head, additive);
      return;
    }
    // What is left is empty space: a lane's (or a gap's) empty part, the ruler and the marker
    // lane, the rows between the tracks, and beyond them. A click that moves nothing selects
    // nothing (Ctrl and Shift keep the selection), and in a lane it puts the playhead there; a
    // drag from the lanes' empty space draws a box that selects the clips it touches, a drag from
    // the ruler or the marker lane moves the playhead.
    const lane = target.closest<HTMLElement>('.tl-lane');
    const scale =
      head?.classList.contains('tl-head--ruler') === true ||
      lane?.dataset.lane === 'ruler' ||
      lane?.dataset.lane === 'markers';
    const mode = marqueeMode(event);
    const deselect = (): void => {
      if (mode === 'replace' && !scale) state.deselectAll();
    };
    const beyondHeads = event.clientX >= this.host.scroller.getBoundingClientRect().left + HEAD_W;
    if (lane === null) {
      this.host.setDrag(
        scale || !beyondHeads
          ? clickDrag(event, deselect)
          : marqueeDrag(this.marquee(), event, mode, deselect),
      );
      return;
    }
    if (!scale) {
      // The playhead goes where a click was; a drag does not move it, it draws a box.
      const at = pointer.timeAt(event.clientX);
      this.host.setDrag(
        marqueeDrag(this.marquee(), event, mode, () => {
          if (this.host.scrub.press(at)) this.host.scrub.end();
          deselect();
        }),
      );
      return;
    }
    if (!this.host.scrub.press(pointer.timeAt(event.clientX))) return;
    this.host.setDrag({
      move: (ev) => this.host.scrub.move(pointer.timeAt(ev.clientX), ev.buttons),
      finish: (ev) => {
        this.host.scrub.end();
        if (isClick(event, ev)) deselect();
        return false;
      },
      cancel: () => this.host.scrub.takeBack(),
      drop: () => this.host.scrub.end(),
    });
  }

  private marquee(): { state: StudioState; scroller: HTMLElement } {
    return { state: this.host.state, scroller: this.host.scroller };
  }

  /**
   * A press on the empty part of `scroller` below the rows: a click there selects nothing (the
   * scrollbars are the scroller's too, but they are not empty space).
   */
  pressBelowRows(event: PointerEvent, scroller: HTMLElement): void {
    if (event.target !== scroller) return;
    const box = scroller.getBoundingClientRect();
    if (event.clientX >= box.left + scroller.clientWidth) return;
    if (event.clientY >= box.top + scroller.clientHeight) return;
    const mode = marqueeMode(event);
    this.host.setDrag(
      marqueeDrag(this.marquee(), event, mode, () => {
        if (mode === 'replace') this.host.state.deselectAll();
      }),
    );
  }

  /**
   * The second press of a double press: on a gap, after a first press on a gap too (a press on a
   * clip, a quick Delete and a press on the gap it left is not one), it selects the gap (Delete
   * then closes it); a single press on a gap is a press on empty space. Returns whether it did.
   */
  doublePressOnGap(event: PointerEvent): boolean {
    const gap = (event.target as HTMLElement).closest<HTMLElement>('[data-gap]');
    if (gap === null || !this.pairBeganOnGap) return false;
    this.host.focus();
    this.host.state.select({
      gap: {
        track: gap.dataset.gap!,
        start: Number(gap.dataset.gapStart),
        end: Number(gap.dataset.gapEnd),
      },
    });
    return true;
  }

  /** The second press of a double press on a fade handle sets that fade to 0 (Alt: only this clip's). */
  doublePressOnFade(event: PointerEvent): boolean {
    // By position: the first press may have drawn the timeline again (the event's target is then the grid).
    const stack = document.elementsFromPoint(event.clientX, event.clientY);
    const handle = stack.find((item): item is HTMLElement => item.matches('.tl-fade'));
    const clipNode = handle?.closest<HTMLElement>('[data-clip]');
    if (handle === undefined || !clipNode) return false;
    const side = handle.dataset.fade as 'in' | 'out';
    const { state } = this.host;
    const clip = clipPlaces(state.timeline).get(clipNode.dataset.clip!)?.clip;
    if (clip === undefined) return true;
    if ((side === 'in' ? clip.fadeInMs : clip.fadeOutMs) === 0) return true;
    state.edit({
      op: 'setClip',
      clip: clip.id,
      patch: { [fadeField(side)]: 0 },
      alone: event.altKey,
    });
    return true;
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

  /**
   * A press on a group row's lane: selects every clip on the member tracks (Ctrl or Shift adds
   * them, or takes them out); from then on it is a selection like any other. On the row's block it
   * also cuts them (razor) or drags them all, as a selection of those clips is dragged.
   */
  private groupDown(event: PointerEvent, group: string): void {
    const { state, pointer } = this.host;
    const additive = togglesSelection(event);
    selectGroupClips(state, group, additive);
    if (additive) return;
    const clips = [...state.selected.clips];
    if (clips.length === 0) return;
    if (this.host.razor()) {
      const at = snapAt(pointer, event.clientX, false);
      const across = crossing(state.timeline, clips, at);
      if (across.length === 0) state.say('The cut is not inside the group’s clips');
      else state.edit({ op: 'split', clips: across, at, alone: false });
      return;
    }
    this.host.setDrag(
      moveDrag(pointer, event, clips[0]!, clips, event.altKey, false, this.spanOf(clips)),
    );
  }

  /** The time the clips cover, video ms. */
  private spanOf(clips: readonly string[]): { start: number; end: number } {
    const { timeline } = this.host.state;
    const places = clipPlaces(timeline);
    let start = Number.POSITIVE_INFINITY;
    let end = Number.NEGATIVE_INFINITY;
    for (const id of clips) {
      const clip = places.get(id)?.clip;
      if (clip === undefined) continue;
      start = Math.min(start, clip.start);
      end = Math.max(end, clip.start + clipDuration(clip, timeline.clockRate));
    }
    return { start, end };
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
      const at = snapAt(pointer, event.clientX, false);
      state.select({ clips: [id] });
      state.edit({ op: 'split', clips: [id], at, alone });
      return;
    }
    const edge = edgeOf(event.target as HTMLElement);
    const current = state.selected.clips;
    // A click selects the clip's whole link (Alt: only the clip), as Shift and Ctrl add or remove
    // it. A press on a clip of a selection of several keeps the selection, so that the whole
    // selection can be dragged.
    const group = clickedClips(state.timeline, id, alone);
    // An edge of a selection that is more, or less, than a click gives trims all of it.
    const together =
      edge !== undefined &&
      !additive &&
      !alone &&
      current.length > 1 &&
      current.includes(id) &&
      (current.length !== group.length || !group.every((entry) => current.includes(entry)));
    let clips: string[];
    if (additive) {
      clips = current.includes(id)
        ? current.filter((entry) => !group.includes(entry))
        : [...current.filter((entry) => !group.includes(entry)), ...group];
      state.select({ clips });
      if (!clips.includes(id)) return;
    } else if (together || (current.includes(id) && current.length > 1 && edge === undefined)) {
      clips = [...current];
    } else {
      clips = group;
      state.select({ clips });
    }
    const place = clipPlaces(state.timeline).get(id)?.clip;
    if (place === undefined) return;
    if (edge !== undefined) {
      const length = clipDuration(place, state.timeline.clockRate);
      const from = edge === 'start' ? place.start : place.start + length;
      if (!together) {
        this.host.setDrag(trimDrag(pointer, event, [id], edge, from, alone));
        return;
      }
      const trimmed = [id, ...clips.filter((entry) => entry !== id)];
      const trim = trimDrag(pointer, event, trimmed, edge, from, false);
      this.host.setDrag(onClickSelect(trim, event, () => state.select({ clips: group })));
      return;
    }
    // Alt drags this clip alone: the rest of the selection and the linked clips stay.
    // The partners of the clip pressed follow it by their link: the drag lists only the clip, so
    // that a move to another track does not try to take the sound along.
    const mine = linkOf(state.timeline, id)?.clips ?? [];
    const moved = alone ? [id] : clips.filter((entry) => entry === id || !mine.includes(entry));
    const drag = moveDrag(pointer, event, id, moved, alone, true);
    this.host.setDrag(
      clips.length > 1 && !additive
        ? onClickSelect(drag, event, () => state.select({ clips: group }))
        : drag,
    );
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
      selectGroupClips(state, group, additive);
    }
  }
}
