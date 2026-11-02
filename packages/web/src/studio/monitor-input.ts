/**
 * The pointer on the studio's monitor: a press picks the front-most clip under it (again on the
 * same spot, the next one down) and starts to move it, Ctrl adds or removes one, a press on the
 * shared box of several moves them together, a corner scales, a right-click lists everything under
 * the pointer, and with no button down the pointer outlines what a press would pick. A drag is a
 * preview of the studio's state while the pointer is down and one step of its history when it is
 * released; Esc takes it back (`cancel`).
 */

import type { LayoutRect } from '@ord/core';
import { openContextMenu } from '../ui/dropdown.ts';
import type { DropdownItem } from '../ui/dropdown.ts';
import type { Corner } from './monitor-gesture.ts';
import { chooseHit, hitsAt } from './monitor-pick.ts';
import type { LastPick, PickSurface, PickTarget, Point } from './monitor-pick.ts';
import { moveClips, moveGroup, scaleClips, scaleGroup } from './monitor-sessions.ts';
import type { DragSession, GroupDrag } from './monitor-sessions.ts';
import type { MonitorView } from './monitor-view.ts';
import type { StudioState } from './studio-state.ts';

/** How far (CSS pixels) the pointer moves before a press becomes a drag: a click moves nothing. */
const DRAG_THRESHOLD = 3;

/** The group whose box is shown, with what its drags need. */
export interface GroupShown {
  readonly drag: GroupDrag;
  readonly box: LayoutRect;
  readonly members: readonly PickTarget[];
}

export interface MonitorInputConfig {
  readonly state: StudioState;
  readonly view: MonitorView;
  /** The layers of the frame at the playhead, front to back. */
  targets(): PickTarget[];
  readonly surface: PickSurface;
  /** The playhead, video ms. */
  playhead(): number;
  /** The group box shown now; null for none. */
  group(): GroupShown | null;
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
}

export class MonitorInput {
  private readonly config: MonitorInputConfig;
  private press: Press | null = null;
  private last: LastPick | null = null;
  private hoverFrame = 0;
  private hovered: PointerEvent | null = null;
  private readonly lifetime = new AbortController();

  constructor(config: MonitorInputConfig) {
    this.config = config;
    const { frame } = config.view;
    const listen = { signal: this.lifetime.signal };
    frame.addEventListener('pointerdown', (event) => this.down(event), listen);
    frame.addEventListener('pointermove', (event) => this.move(event), listen);
    frame.addEventListener('pointerup', (event) => this.up(event), listen);
    frame.addEventListener('pointercancel', () => this.cancel(), listen);
    frame.addEventListener('pointerleave', () => this.leave(), listen);
    frame.addEventListener('contextmenu', (event) => this.menu(event), listen);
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
    const { state } = this.config;
    state.selectElement(null);
    state.select({});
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
    };
  }

  private down(event: PointerEvent): void {
    if (event.button !== 0) return;
    const { view, state } = this.config;
    // The arrow keys move the clips selected while the monitor has the keyboard.
    view.frame.focus({ preventScroll: true });
    this.stopHover();
    const node = event.target as HTMLElement;
    const handle = node.closest<HTMLElement>('[data-handle]')?.dataset.handle as Corner | undefined;
    const owner = node.closest<HTMLElement>('[data-box]')?.dataset.box;
    const from = view.point(event);
    const ctrl = event.ctrlKey || event.metaKey;
    const at = this.config.playhead();
    const targets = this.config.targets();
    if (owner === 'group') {
      const group = this.config.group();
      if (group === null) return;
      const session =
        handle === undefined
          ? moveGroup(group.drag, group.members, targets, at, from)
          : scaleGroup(group.drag, at, from);
      // A press in the group's box that moves nothing picks the clip under it: a click on the
      // picture always selects a clip, never the group.
      this.begin(event, session, () => this.pickOnly(from));
      return;
    }
    const selected = state.selected.clips;
    if (owner === 'multi' && (handle !== undefined || !(ctrl || event.altKey))) {
      const session =
        handle === undefined
          ? moveClips(targets, selected, at, from)
          : scaleClips(targets, selected, at, handle, from);
      // A press in the shared box that moves nothing picks what is under it.
      this.begin(event, session, () => this.pickOnly(from));
      return;
    }
    if (owner === 'single' && handle !== undefined) {
      this.begin(event, scaleClips(targets, selected, at, handle, from), null);
      return;
    }
    this.pick(event, from);
  }

  /** Selects the front-most clip under `point`, or nothing. */
  private pickOnly(point: Point): void {
    const hit = this.hits(point)[0];
    if (hit === undefined) this.clearSelection();
    else this.selectClips([hit.clipId]);
  }

  /** A press on the picture: selects what it picks and starts to move it. */
  private pick(event: PointerEvent, from: Point): void {
    const { state } = this.config;
    const ctrl = event.ctrlKey || event.metaKey;
    const hits = this.hits(from);
    const click = { x: event.clientX, y: event.clientY, alt: event.altKey, ctrl };
    const index = chooseHit(hits, click, state.selected.clips, this.last);
    if (index < 0) {
      this.last = null;
      // A click on nothing clears; a Ctrl+click on nothing keeps what is selected.
      if (!ctrl) this.clearSelection();
      return;
    }
    const hit = hits[index]!;
    if (ctrl) {
      this.last = null;
      this.toggle(hit.clipId);
      return;
    }
    this.last = {
      x: event.clientX,
      y: event.clientY,
      ids: hits.map((entry) => entry.clipId),
      index,
    };
    this.selectClips([hit.clipId]);
    // Selecting a card can move the playhead to it: the drag starts from the frame as it is now.
    const at = this.config.playhead();
    this.begin(event, moveClips(this.config.targets(), [hit.clipId], at, from), null);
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
    this.config.view.showGuides([]);
    if (press.moved) this.config.state.finish(press.session.label);
    else press.click?.();
  }

  /** Takes back the drag in progress (Esc); returns whether there was one. */
  cancel(): boolean {
    const press = this.press;
    if (press === null) return false;
    this.press = null;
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
    this.hovered = event;
    if (this.hoverFrame !== 0) return;
    // At most once a frame: finding the layer under the pointer reads the pictures.
    this.hoverFrame = requestAnimationFrame(() => {
      this.hoverFrame = 0;
      const pointer = this.hovered;
      if (pointer === null || this.config.state.dragging) return;
      const hits = this.hits(this.config.view.point(pointer));
      const click = {
        x: pointer.clientX,
        y: pointer.clientY,
        alt: pointer.altKey,
        ctrl: pointer.ctrlKey || pointer.metaKey,
      };
      const index = chooseHit(hits, click, this.config.state.selected.clips, this.last);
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
        if (click.ctrlKey || click.metaKey) this.toggle(hit.clipId);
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
