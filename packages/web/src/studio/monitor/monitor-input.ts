/**
 * The pointer on the studio's monitor: a press picks the front-most clip under it (again on the
 * same spot, the next one down) and starts to move it, Ctrl adds or removes one, a press on the
 * shared box of several moves them together, a corner scales (an element's bottom-right handle sizes its box), a right-click lists everything under
 * the pointer, and with no button down the pointer outlines what a press would pick. A drag is a
 * preview of the studio's state while the pointer is down and one step of its history when it is
 * released; Esc takes it back (`cancel`).
 */

import { openContextMenu } from '../../ui/dropdown.ts';
import type { DropdownItem } from '../../ui/dropdown.ts';
import type { Corner } from './monitor-gesture.ts';
import { chooseHit, grabbedHit, hitsAt } from './monitor-pick.ts';
import type { LastPick, PickSurface, PickTarget, Point } from './monitor-pick.ts';
import type { RowPick } from './monitor-rows.ts';
import { nextSelection } from '../panel/row-selection.ts';
import type { RowSelection } from '../panel/row-selection.ts';
import { zoomedPictureFrame } from '@ord/core';
import { frameEdit, frameSession, samePicture } from './monitor-framing.ts';
import type { FramingHandle, FramingPeer } from './monitor-framing.ts';
import { holdHalfDone } from '../../project/half-done.ts';
import { moveClips, scaleClips, sizeClip } from './monitor-sessions.ts';
import type { DragSession } from './monitor-sessions.ts';
import type { MonitorView } from './monitor-view.ts';
import type { SnapLines } from '../../geometry/snapping.ts';
import type { StudioState } from '../../project/studio-state.ts';

/** How long a wheel turn waits for the next before the zoom of a picture is kept, ms. */
const WHEEL_QUIET_MS = 250;

/** How far (CSS pixels) the pointer moves before a press becomes a drag: a click moves nothing. */
const DRAG_THRESHOLD = 3;

export interface MonitorInputConfig {
  readonly state: StudioState;
  readonly view: MonitorView;
  /** The layers of the frame at the playhead, front to back. */
  targets(): PickTarget[];
  readonly surface: PickSurface;
  /** The lines of the video's frame, which a drag snaps to. */
  frame(): SnapLines;
  /** The playhead, video ms. */
  playhead(): number;
  /** The rows selected in the inspector's Rows list, which a click on a row of a leaderboard here selects too. */
  readonly rows: {
    readonly selection: RowSelection;
    /** The row of a leaderboard layer drawn at `point`; null when it is on none. */
    at(target: PickTarget, point: Point): RowPick | null;
  };
}

/** A press that may become a drag. */
interface Press {
  readonly session: DragSession;
  readonly pointerId: number;
  /** Where the pointer went down, CSS pixels. */
  readonly client: Point;
  /** Whether it has moved far enough to be a drag. */
  moved: boolean;
  /** What a release without a move does. */
  readonly click: (() => void) | null;
  readonly release: () => void;
}

/** What of the selection's own drawing `node` is part of: a handle, or the box shared by several clips. */
function overOf(node: HTMLElement): 'handle' | 'multi' | null {
  if (node.closest('[data-handle]')) return 'handle';
  return node.closest('[data-box="multi"]') ? 'multi' : null;
}

export class MonitorInput {
  private readonly config: MonitorInputConfig;
  private press: Press | null = null;
  /** A press on the black around the picture: a click that moves nothing selects nothing. */
  private backdropPress: { readonly pointerId: number; readonly client: Point } | null = null;
  private last: LastPick | null = null;
  private hoverFrame = 0;
  /** The pointer over the frame with no button down, and the keys held: what the hover is for. */
  private hovered: {
    clientX: number;
    clientY: number;
    altKey: boolean;
    ctrlKey: boolean;
    /** What of the selection's own drawing it is on: its handles and shared box take the press. */
    over: 'handle' | 'multi' | null;
  } | null = null;
  /** The frames of the selected clips' own pictures, as the monitor draws them, back to front. */
  private frames: readonly FramingHandle[] = [];
  /** The chosen pictures of the selected clips, drawn now or not: what a framing is written to. */
  private peers: readonly FramingPeer[] = [];
  /** A zoom of a picture by the wheel that is not yet kept as a step of the history. */
  private zoom: {
    handle: FramingHandle;
    frame: FramingHandle['frame'];
    timer: ReturnType<typeof setTimeout>;
    release: () => void;
  } | null = null;
  private readonly lifetime = new AbortController();

  constructor(config: MonitorInputConfig) {
    this.config = config;
    const { frame } = config.view;
    const listen = { signal: this.lifetime.signal };
    frame.addEventListener('pointerdown', (event) => this.down(event), listen);
    frame.addEventListener('pointermove', (event) => this.move(event), listen);
    frame.addEventListener('pointerup', (event) => this.up(event), listen);
    frame.addEventListener('pointercancel', () => this.cancelPress(), listen);
    // A drag whose button-up never came (the capture taken away, the window left) is taken back:
    // else the press would stay for good and every later press would be ignored. The browser also
    // sends it after every release, so it must not take back anything but a press.
    frame.addEventListener('lostpointercapture', () => this.cancelPress(), listen);
    window.addEventListener(
      'blur',
      () => {
        this.keepZoom();
        this.cancelPress();
      },
      listen,
    );
    frame.addEventListener('pointerleave', () => this.leave(), listen);
    config.view.backdrop.addEventListener(
      'pointerdown',
      (event) => this.backdropDown(event),
      listen,
    );
    window.addEventListener('pointerup', (event) => this.backdropUp(event), listen);
    window.addEventListener('pointercancel', () => (this.backdropPress = null), listen);
    frame.addEventListener('contextmenu', (event) => this.menu(event), listen);
    frame.addEventListener('wheel', (event) => this.wheel(event), { ...listen, passive: false });
    // What is selected changes what a press grabs (Alt picks beneath it, a press on the spot of the
    // last pick keeps it): the outline is worked out again when it changes under a still pointer.
    const unsubscribe = config.state.subscribe((change) => {
      if (change === 'selection') this.refreshHover();
    });
    this.lifetime.signal.addEventListener('abort', unsubscribe);
    // What a click would pick depends on the keys held (Ctrl, Alt): the outline follows them.
    for (const type of ['keydown', 'keyup'] as const) {
      document.addEventListener(
        type,
        (event) => {
          if (this.hovered === null) return;
          const { altKey, ctrlKey } = event;
          this.hovered = { ...this.hovered, altKey, ctrlKey };
          this.refreshHover();
        },
        listen,
      );
    }
  }

  /**
   * The frames of the pictures a press or the wheel can move and zoom (those of the selected
   * clips drawn now), and the pictures of the selected clips a change to one of them is written to.
   */
  setFrames(handles: readonly FramingHandle[], peers: readonly FramingPeer[]): void {
    this.frames = handles;
    this.peers = peers;
  }

  /** Whether a press is being dragged. */
  get dragging(): boolean {
    return this.press?.moved === true;
  }

  private hits(point: Point): PickTarget[] {
    return hitsAt(this.config.targets(), point, this.config.surface);
  }

  /** Makes `clips` the selection (nothing else is selected). */
  private selectClips(clips: readonly string[]): void {
    this.config.state.select({ clips: [...clips] });
  }

  /** Forgets everything selected, on the monitor and the timeline. */
  private clearSelection(): void {
    this.config.state.deselectAll();
  }

  /** Adds the clip `id` to the selection, or takes it out when it is in. */
  private toggle(id: string): void {
    const clips = this.config.state.selected.clips;
    this.selectClips(clips.includes(id) ? clips.filter((clip) => clip !== id) : [...clips, id]);
  }

  private begin(
    event: PointerEvent,
    session: DragSession | null,
    click: (() => void) | null,
  ): void {
    if (session === null) return;
    event.preventDefault();
    this.config.view.frame.setPointerCapture(event.pointerId);
    this.press = {
      session,
      pointerId: event.pointerId,
      client: { x: event.clientX, y: event.clientY },
      moved: false,
      click,
      release: holdHalfDone({ drop: () => this.cancelPress(), leave: () => this.cancelPress() }),
    };
  }

  private down(event: PointerEvent): void {
    // One press at a time: another finger or pen does not start a second drag over the first.
    if (event.button !== 0 || this.press !== null) return;
    this.keepZoom();
    const { view, state } = this.config;
    // The arrow keys move the clips selected while the monitor has the keyboard.
    view.frame.focus({ preventScroll: true });
    this.stopHover();
    const node = event.target as HTMLElement;
    const grabbed = node.closest<HTMLElement>('[data-handle]')?.dataset.handle;
    const sizing = grabbed === 'size';
    const handle = sizing ? undefined : (grabbed as Corner | undefined);
    const owner = node.closest<HTMLElement>('[data-box]')?.dataset.box;
    const from = view.point(event);
    const framed = this.frameOf(node);
    if (framed !== undefined && handle === undefined && !event.ctrlKey) {
      // A press on the frame of a picture of the clip's own moves the picture, not the clip.
      this.begin(event, frameSession(framed, this.peers, from), null);
      return;
    }
    const ctrl = event.ctrlKey;
    const at = this.config.playhead();
    const frame = this.config.frame();
    const targets = this.config.targets();
    const selected = state.selected.clips;
    if (owner === 'multi' && (handle !== undefined || !(ctrl || event.altKey))) {
      const session =
        handle === undefined
          ? moveClips(targets, selected, at, from, frame)
          : scaleClips(targets, selected, at, handle, from, frame);
      // A press in the shared box that moves nothing picks what is under it.
      this.begin(event, session, () => this.pickOnly(from));
      return;
    }
    if (owner === 'single' && sizing) {
      // The box is the picture's clip's: a clip linked to a sound is selected with it, and the
      // sound is not on the picture.
      const sized = node.closest<HTMLElement>('[data-monitor-clip]')?.dataset.monitorClip;
      this.begin(
        event,
        sized === undefined ? null : sizeClip(targets, sized, at, from, frame),
        null,
      );
      return;
    }
    if (owner === 'single' && handle !== undefined) {
      this.begin(event, scaleClips(targets, selected, at, handle, from, frame), null);
      return;
    }
    this.pick(event, from);
  }

  /** The frame of a picture `node` is part of, if it is. */
  private frameOf(node: HTMLElement): FramingHandle | undefined {
    const { framing, framingClip, framingPlay } =
      node.closest<HTMLElement>('[data-framing]')?.dataset ?? {};
    return this.frames.find(
      (handle) =>
        handle.field === framing &&
        handle.clipId === framingClip &&
        handle.play?.toString() === framingPlay,
    );
  }

  /** The wheel over a frame zooms the picture in it; the step is kept once the wheel is still. */
  private wheel(event: WheelEvent): void {
    // Ctrl+wheel zooms the monitor's picture itself.
    if (event.ctrlKey || this.press !== null) return;
    const handle = this.frameOf(event.target as HTMLElement);
    if (handle === undefined) return;
    event.preventDefault();
    const { state } = this.config;
    const zooming = this.zoom?.handle;
    // A preview starts from the committed project: the zoom of another picture is kept first.
    if (zooming && !samePicture(zooming, handle)) {
      this.keepZoom();
    }
    const frame = zoomedPictureFrame(this.zoom?.frame ?? handle.frame, event.deltaY);
    if (this.zoom !== null) clearTimeout(this.zoom.timer);
    state.previewEdit(frameEdit(handle, this.peers, { scale: frame.scale }));
    const timer = setTimeout(() => this.keepZoom(), WHEEL_QUIET_MS);
    const release =
      this.zoom?.release ??
      holdHalfDone({ drop: () => this.forgetZoom(), leave: () => this.keepZoom() });
    this.zoom = { handle, frame, timer, release };
  }

  private keepZoom(): void {
    if (this.forgetZoom()) this.config.state.finish('Zoom of the picture');
  }

  private forgetZoom(): boolean {
    const zoom = this.zoom;
    if (zoom === null) return false;
    this.zoom = null;
    clearTimeout(zoom.timer);
    zoom.release();
    return true;
  }

  /**
   * A press on the black around the picture (not on the picture, and not on a control). A press
   * that goes on to drag is left alone (it is a drag, not a click); one that releases without
   * moving selects nothing, as a click on an empty part of the picture does.
   */
  private backdropDown(event: PointerEvent): void {
    const target = event.target as Element;
    if (event.button !== 0 || this.press !== null) return;
    if (this.config.view.frame.contains(target) || target.closest('button, input, select, a')) {
      return;
    }
    // Ctrl adds to a selection: a click on nothing keeps what is selected.
    if (event.ctrlKey) return;
    this.backdropPress = {
      pointerId: event.pointerId,
      client: { x: event.clientX, y: event.clientY },
    };
  }

  private backdropUp(event: PointerEvent): void {
    const press = this.backdropPress;
    if (press === null || event.pointerId !== press.pointerId) return;
    this.backdropPress = null;
    const far = Math.hypot(event.clientX - press.client.x, event.clientY - press.client.y);
    if (far < DRAG_THRESHOLD) this.clearSelection();
  }

  /** Selects the front-most clip under `point`, or nothing. */
  private pickOnly(point: Point): void {
    const hit = this.hits(point)[0];
    if (hit === undefined) this.clearSelection();
    else this.selectClips([hit.clipId]);
  }

  /**
   * A press on the picture grabs the clip the hover outlines (`grabbedHit`): the front-most one
   * under the pointer, whatever is selected. A clip already selected is dragged as it is and a
   * click that moves nothing goes a layer deeper on the same spot; any other is selected and
   * dragged. Ctrl toggles a clip and Alt picks the layer beneath the selected one, at once.
   */
  private pick(event: PointerEvent, from: Point): void {
    const { state } = this.config;
    const ctrl = event.ctrlKey;
    const hits = this.hits(from);
    const click = { x: event.clientX, y: event.clientY, alt: event.altKey, ctrl };
    const selected = state.selected.clips;
    const index = grabbedHit(hits, click, selected, this.last);
    if (index < 0) {
      this.last = null;
      // A click on nothing clears; a Ctrl+click on nothing keeps what is selected.
      if (!ctrl) this.clearSelection();
      return;
    }
    const hit = hits[index]!;
    const frame = this.config.frame();
    const row = this.config.rows.at(hit, from);
    const onSelected = selected.includes(hit.clipId);
    // On a row of a selected leaderboard Ctrl and Shift change the rows selected, as in the list.
    if (row !== null && onSelected && (ctrl || event.shiftKey)) {
      this.last = null;
      this.pickRow(selected, row, event);
      return;
    }
    if (ctrl) {
      this.last = null;
      this.toggle(hit.clipId);
      return;
    }
    const again = selected.length === 1 && selected[0] === hit.clipId && !event.altKey;
    if (again) {
      // The clip grabbed is the one selected: it is dragged, and a click that moves nothing goes
      // a layer deeper on the same spot, or selects the row of a leaderboard it is on.
      const at = this.config.playhead();
      const session = moveClips(this.config.targets(), selected, at, from, frame);
      this.begin(
        event,
        session,
        row === null
          ? () => this.pickByClick(click, from)
          : () => this.pickRow(selected, row, event),
      );
      return;
    }
    this.remember(click, hits, index);
    this.selectClips([hit.clipId]);
    if (row !== null) this.config.rows.selection.set([hit.clipId], [row.id]);
    // Selecting a card can move the playhead to it: the drag starts from the frame as it is now.
    const at = this.config.playhead();
    this.begin(event, moveClips(this.config.targets(), [hit.clipId], at, from, frame), null);
  }

  /** Selects the row `row` in the Rows list of the clips `clips`, as a click in the list does. */
  private pickRow(
    clips: readonly string[],
    row: RowPick,
    event: Pick<MouseEvent, 'ctrlKey' | 'metaKey' | 'shiftKey'>,
  ): void {
    const { selection } = this.config.rows;
    selection.set(clips, nextSelection(row.order, selection.rowsFor(clips), row.id, event), row.id);
  }

  private remember(
    click: { x: number; y: number },
    hits: readonly PickTarget[],
    index: number,
  ): void {
    this.last = { x: click.x, y: click.y, ids: hits.map((entry) => entry.clipId), index };
  }

  /** The click on the selected clip that moved nothing: the next layer down on the same spot, else the front-most. */
  private pickByClick(
    click: { x: number; y: number; alt: boolean; ctrl: boolean },
    from: Point,
  ): void {
    const hits = this.hits(from);
    const index = chooseHit(hits, click, this.config.state.selected.clips, this.last);
    if (index < 0) {
      this.last = null;
      this.clearSelection();
      return;
    }
    this.remember(click, hits, index);
    this.selectClips([hits[index]!.clipId]);
  }

  private move(event: PointerEvent): void {
    const press = this.press;
    if (press === null || event.pointerId !== press.pointerId) {
      if (press === null && event.buttons === 0) this.hoverAt(event);
      return;
    }
    if (!press.moved) {
      const far = Math.hypot(event.clientX - press.client.x, event.clientY - press.client.y);
      if (far < DRAG_THRESHOLD) return;
      press.moved = true;
    }
    const { state, view } = this.config;
    const { edit, guides } = press.session.edit(view.point(event), !event.altKey);
    state.previewEdit(edit);
    view.showGuides(guides);
  }

  private up(event: PointerEvent): void {
    const press = this.press;
    if (press === null || event.pointerId !== press.pointerId) return;
    this.press = null;
    press.release();
    this.config.view.showGuides([]);
    if (press.moved) this.config.state.finish(press.session.label);
    else press.click?.();
  }

  /** Takes back the drag or the zoom in progress (Esc); returns whether there was one. */
  cancel(): boolean {
    if (this.forgetZoom()) {
      this.config.state.cancel();
      return true;
    }
    return this.cancelPress();
  }

  private cancelPress(): boolean {
    const press = this.press;
    if (press === null) return false;
    this.press = null;
    press.release();
    const { view, state } = this.config;
    view.showGuides([]);
    if (view.frame.hasPointerCapture(press.pointerId)) {
      view.frame.releasePointerCapture(press.pointerId);
    }
    if (press.moved) state.cancel();
    return true;
  }

  // ---- hover -----------------------------------------------------------------------------------

  private hoverAt(event: PointerEvent): void {
    const { clientX, clientY, altKey, ctrlKey } = event;
    const over = overOf(event.target as HTMLElement);
    this.hovered = { clientX, clientY, altKey, ctrlKey, over };
    this.refreshHover();
  }

  /**
   * Works out again what a click at the pointer would pick (a key was pressed or let go, the
   * selection or the picture changed), at most once a frame; nothing while the pointer is off the
   * frame or a drag is on.
   */
  refreshHover(): void {
    if (this.hovered === null || this.press !== null || this.hoverFrame !== 0) return;
    // At most once a frame: finding the layer under the pointer reads the pictures.
    this.hoverFrame = requestAnimationFrame(() => {
      this.hoverFrame = 0;
      let pointer = this.hovered;
      if (pointer === null || this.press !== null || this.config.state.dragging) return;
      // What is under a still pointer is not what the last move found when the selection was
      // drawn again since (its handles and shared box come and go).
      if (typeof document.elementFromPoint === 'function') {
        const node = document.elementFromPoint(pointer.clientX, pointer.clientY);
        pointer = { ...pointer, over: node === null ? null : overOf(node as HTMLElement) };
        this.hovered = pointer;
      }
      const click = {
        x: pointer.clientX,
        y: pointer.clientY,
        alt: pointer.altKey,
        ctrl: pointer.ctrlKey,
      };
      // A handle, and the shared box of several clips (which a press drags, unless Ctrl or Alt
      // is held), are drawn already: no other clip is outlined over them.
      const shared = pointer.over === 'multi' && !(click.ctrl || click.alt);
      if (pointer.over === 'handle' || shared) {
        this.config.view.showHover(null);
        return;
      }
      const hits = this.hits(this.config.view.point(pointer));
      const index = grabbedHit(hits, click, this.config.state.selected.clips, this.last);
      this.config.view.showHover(index < 0 ? null : (hits[index] ?? null));
    });
  }

  private stopHover(): void {
    cancelAnimationFrame(this.hoverFrame);
    this.hoverFrame = 0;
    this.hovered = null;
    this.config.view.showHover(null);
  }

  private leave(): void {
    if (this.press === null) this.stopHover();
  }

  // ---- the list --------------------------------------------------------------------------------

  /** Right-click: everything under the pointer, front to back, to pick from. */
  private menu(event: MouseEvent): void {
    event.preventDefault();
    const { view } = this.config;
    this.stopHover();
    const hits = this.hits(view.point(event));
    if (hits.length === 0) return;
    const items: DropdownItem[] = hits.map((hit) => ({
      name: `pick-${hit.clipId}`,
      label: hit.name,
      icon: 'layers',
      note: `${hit.trackLabel} · ${hit.tag}`,
      hover: (over) => view.showHover(over ? hit : null),
      run: (click) => {
        this.last = null;
        if (click.ctrlKey) this.toggle(hit.clipId);
        else this.selectClips([hit.clipId]);
      },
    }));
    openContextMenu(items, event.clientX, event.clientY, view.frame);
  }

  dispose(): void {
    this.lifetime.abort();
    cancelAnimationFrame(this.hoverFrame);
  }
}
