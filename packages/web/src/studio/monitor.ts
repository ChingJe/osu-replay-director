/**
 * The studio's monitor: the player's picture (the renderer itself, so that what it shows is the
 * video) with the editing layer over it. The layer draws the viewfinder corners around the frame,
 * the safe areas, the selected element's box with its handles and name, and the snapping
 * guides; and turns pointer drags into edits of the layout: a drag on an element moves it, on a
 * corner resizes it keeping its proportions, on an edge scales it (Shift: stretches it, for the
 * types that may be stretched), on the handle above it turns it. Snapping is on unless Alt is
 * held. Esc takes a drag back. Edits are previews of the studio's state while the pointer is
 * down and one step of its history when it is released.
 */

import { REFERENCE_FRAME } from '@ord/core';
import type { LayoutRect, PlacedElement, SceneKind, VideoScene } from '@ord/core';
import { el } from '../dom.ts';
import {
  HANDLES,
  canRotate,
  canStretch,
  elementName,
  moveRect,
  resizeRect,
  rotateBy,
  roundRect,
  updateElement,
} from './layout-edit.ts';
import type { Handle } from './layout-edit.ts';
import { SAFE_AREAS, safeRect, snapLines, snapMove, snapResize } from './snapping.ts';
import type { Guide } from './snapping.ts';
import type { StudioState } from './studio-state.ts';

export interface MonitorConfig {
  /** What the picture is in: the layer covers it. */
  readonly view: HTMLElement;
  readonly state: StudioState;
  /** The boxes of the elements drawn, reference pixels (`GameRenderer.elementBoxes`). */
  boxes(): ReadonlyMap<string, LayoutRect>;
  /** The style name of an element, for its tag. */
  styleName(element: Readonly<PlacedElement>): string;
}

/** A drag in progress. */
interface Drag {
  readonly id: string;
  readonly kind: 'move' | 'rotate' | Handle;
  readonly pointerId: number;
  /** Where the pointer went down, reference pixels. */
  readonly from: { x: number; y: number };
  readonly box: LayoutRect;
  readonly rotation: number;
  readonly label: string;
  /** Where the pointer went down, CSS pixels; null once it has moved far enough to drag. */
  still: { readonly x: number; readonly y: number } | null;
}

/** How far (CSS pixels) the pointer moves before a press becomes a drag: a click moves nothing. */
const DRAG_THRESHOLD = 3;

/** A point turned by `degrees` about `centre`. */
function turn(
  point: { x: number; y: number },
  centre: { x: number; y: number },
  degrees: number,
): { x: number; y: number } {
  const angle = (degrees * Math.PI) / 180;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const dx = point.x - centre.x;
  const dy = point.y - centre.y;
  return { x: centre.x + cos * dx - sin * dy, y: centre.y + sin * dx + cos * dy };
}

function centreOf(rect: LayoutRect): { x: number; y: number } {
  return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
}

/** The label of the history step a drag makes. */
function dragLabel(kind: Drag['kind'], name: string): string {
  if (kind === 'move') return `Move ${name}`;
  if (kind === 'rotate') return `Rotate ${name}`;
  return `Resize ${name}`;
}

export class Monitor {
  readonly layer: HTMLElement;
  private readonly config: MonitorConfig;
  private readonly frame: HTMLElement;
  private readonly corners: HTMLElement;
  private readonly safe: HTMLElement;
  private readonly guides: HTMLElement;
  private readonly selection: HTMLElement;
  private readonly tag: HTMLElement;
  private readonly hover: HTMLElement;
  /** The "Media offline" cards over the pictures whose file is missing. */
  private readonly offline: HTMLElement;
  private drag: Drag | null = null;
  private safeShown = false;
  /** The scene shown, whose elements are selected and moved on it. */
  private scene: VideoScene = 'gameplay';
  /** CSS pixels per reference pixel, and where the frame is in the view. */
  private fit = { scale: 1, x: 0, y: 0, width: 0, height: 0 };
  private readonly lifetime = new AbortController();

  constructor(config: MonitorConfig) {
    this.config = config;
    this.corners = el('div', { class: 'studio-viewfinder', attrs: { 'aria-hidden': 'true' } }, [
      el('i'),
      el('i'),
      el('i'),
      el('i'),
    ]);
    this.safe = el(
      'div',
      { class: 'studio-safe', attrs: { 'data-studio': 'safe-areas' } },
      SAFE_AREAS.map((area) => {
        const box = el('div', { class: 'studio-safe__area', attrs: { title: area.name } });
        const rect = safeRect(area.fraction);
        box.style.left = `${(rect.x / REFERENCE_FRAME.width) * 100}%`;
        box.style.top = `${(rect.y / REFERENCE_FRAME.height) * 100}%`;
        box.style.width = `${(rect.width / REFERENCE_FRAME.width) * 100}%`;
        box.style.height = `${(rect.height / REFERENCE_FRAME.height) * 100}%`;
        return box;
      }),
    );
    this.safe.hidden = true;
    this.guides = el('div', { class: 'studio-guides' });
    this.tag = el('span', { class: 'studio-sel__tag' });
    this.selection = el('div', { class: 'studio-sel', attrs: { 'data-studio': 'selection' } }, [
      this.tag,
      ...HANDLES.map((handle) =>
        el('i', {
          class: `studio-sel__handle studio-sel__handle--${handle}`,
          attrs: { 'data-handle': handle },
        }),
      ),
      el('i', { class: 'studio-sel__rotate', attrs: { 'data-handle': 'rotate', title: 'Rotate' } }),
    ]);
    this.selection.hidden = true;
    this.hover = el('div', { class: 'studio-hover' });
    this.hover.hidden = true;
    this.offline = el('div', { class: 'studio-offline-layer' });
    this.frame = el('div', { class: 'studio-frame', attrs: { 'data-studio': 'monitor' } }, [
      this.safe,
      this.offline,
      this.hover,
      this.guides,
      this.selection,
    ]);
    this.layer = el('div', { class: 'studio-overlay' }, [this.corners, this.frame]);
    const listen = { signal: this.lifetime.signal };
    this.frame.addEventListener('pointerdown', (event) => this.down(event), listen);
    this.frame.addEventListener('pointermove', (event) => this.move(event), listen);
    this.frame.addEventListener('pointerup', (event) => this.up(event), listen);
    this.frame.addEventListener('pointercancel', () => this.cancel(), listen);
    this.frame.addEventListener('pointerleave', () => (this.hover.hidden = true), listen);
    config.view.append(this.layer);
  }

  /** Whether the safe areas are shown. */
  get safeAreas(): boolean {
    return this.safeShown;
  }

  setSafeAreas(shown: boolean): void {
    this.safeShown = shown;
    this.safe.hidden = !shown;
  }

  /**
   * The monitor shows a scene (`kind`, named `name`) in place of the gameplay, or the gameplay
   * again (null): the elements of the scene shown are the ones selected and moved on it.
   */
  setScene(shown: { readonly kind: SceneKind; readonly name: string } | null): void {
    if (shown === null) delete this.frame.dataset.scene;
    else this.frame.dataset.scene = shown.name;
    this.scene = shown?.kind ?? 'gameplay';
    this.draw();
  }

  /** Fits the layer to the picture (`canvas`, the renderer's) where it is now. */
  place(canvas: HTMLCanvasElement | null): void {
    const view = this.config.view.getBoundingClientRect();
    const rect = canvas?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    const x = rect.left - view.left;
    const y = rect.top - view.top;
    const { fit } = this;
    if (fit.x === x && fit.y === y && fit.width === rect.width && fit.height === rect.height)
      return;
    this.fit = {
      scale: rect.width / REFERENCE_FRAME.width,
      x,
      y,
      width: rect.width,
      height: rect.height,
    };
    for (const node of [this.frame, this.corners]) {
      const pad = node === this.corners ? 10 : 0;
      node.style.left = `${this.fit.x - pad}px`;
      node.style.top = `${this.fit.y - pad}px`;
      node.style.width = `${this.fit.width + 2 * pad}px`;
      node.style.height = `${this.fit.height + 2 * pad}px`;
    }
    this.draw();
  }

  /** Draws the selection as the state has it. */
  draw(): void {
    const { state } = this.config;
    const id = state.element;
    const element =
      id === null ? undefined : state.layout.elements.find((entry) => entry.id === id);
    const box = id === null ? undefined : this.config.boxes().get(id);
    if (element === undefined || box === undefined || !element.scenes.includes(this.scene)) {
      this.selection.hidden = true;
      return;
    }
    this.selection.hidden = false;
    this.position(this.selection, box, element.rotation);
    this.selection.dataset.locked = String(element.locked);
    this.selection.dataset.rotate = String(canRotate(element));
    this.tag.textContent = `${elementName(element)} · ${this.config.styleName(element)}`;
  }

  /**
   * Shows the "Media offline" card over each of `cards`: where the video would draw a picture or
   * video whose file the library has lost.
   */
  showOffline(cards: readonly { box: LayoutRect; rotation: number; name: string }[]): void {
    this.offline.replaceChildren(
      ...cards.map(({ box, rotation, name }) => {
        const card = el('div', { class: 'studio-offline', attrs: { 'data-offline-card': name } }, [
          el('b', { text: 'Media offline' }),
          el('span', { text: 'File not found' }),
          el('i', { text: name }),
        ]);
        this.position(card, box, rotation);
        return card;
      }),
    );
  }

  /** Puts `node` over `box` (reference pixels) turned by `rotation`. */
  private position(node: HTMLElement, box: LayoutRect, rotation: number): void {
    const { scale } = this.fit;
    node.style.left = `${box.x * scale}px`;
    node.style.top = `${box.y * scale}px`;
    node.style.width = `${box.width * scale}px`;
    node.style.height = `${box.height * scale}px`;
    node.style.transform = rotation === 0 ? '' : `rotate(${rotation}deg)`;
  }

  /** The pointer's place in reference pixels. */
  private point(event: PointerEvent): { x: number; y: number } {
    const rect = this.frame.getBoundingClientRect();
    const { scale } = this.fit;
    return { x: (event.clientX - rect.left) / scale, y: (event.clientY - rect.top) / scale };
  }

  /** The front-most element under `point` that can be selected on the monitor. */
  private hit(point: { x: number; y: number }): PlacedElement | null {
    const boxes = this.config.boxes();
    const elements = this.config.state.layout.elements;
    for (let index = elements.length - 1; index >= 0; index--) {
      const element = elements[index]!;
      if (!element.visible || element.locked || !element.scenes.includes(this.scene)) continue;
      const box = boxes.get(element.id);
      if (box === undefined) continue;
      const local = turn(point, centreOf(box), -element.rotation);
      if (
        local.x >= box.x &&
        local.x <= box.x + box.width &&
        local.y >= box.y &&
        local.y <= box.y + box.height
      ) {
        return element;
      }
    }
    return null;
  }

  private down(event: PointerEvent): void {
    if (event.button !== 0) return;
    const { state } = this.config;
    const point = this.point(event);
    const handle = (event.target as HTMLElement).dataset.handle as Drag['kind'] | undefined;
    let element: PlacedElement | null = null;
    if (handle !== undefined && state.element !== null) {
      element = state.layout.elements.find((entry) => entry.id === state.element) ?? null;
    } else {
      element = this.hit(point);
      state.selectElement(element?.id ?? null);
    }
    if (element === null || element.locked) return;
    const box = this.config.boxes().get(element.id);
    if (box === undefined) return;
    const kind: Drag['kind'] = handle ?? 'move';
    if (kind === 'rotate' && !canRotate(element)) return;
    event.preventDefault();
    this.frame.setPointerCapture(event.pointerId);
    this.drag = {
      id: element.id,
      kind,
      pointerId: event.pointerId,
      from: point,
      box: { ...box },
      rotation: element.rotation,
      label: dragLabel(kind, elementName(element)),
      still: { x: event.clientX, y: event.clientY },
    };
  }

  private move(event: PointerEvent): void {
    const drag = this.drag;
    const point = this.point(event);
    if (drag === null || event.pointerId !== drag.pointerId) {
      this.showHover(point);
      return;
    }
    if (drag.still !== null) {
      const moved = Math.hypot(event.clientX - drag.still.x, event.clientY - drag.still.y);
      if (moved < DRAG_THRESHOLD) return;
      drag.still = null;
    }
    const { state } = this.config;
    const layout = state.committed.layout;
    const element = layout.elements.find((entry) => entry.id === drag.id);
    if (element === undefined) return;
    const snapping = !event.altKey;
    const others = snapping
      ? [...this.config.boxes()]
          .filter(([id]) => id !== drag.id && this.visibleHere(id))
          .map(([, box]) => box)
      : [];
    const lines = snapLines(others);
    let guides: Guide[] = [];
    let change: Partial<PlacedElement>;
    if (drag.kind === 'rotate') {
      change = {
        rotation: rotateBy(centreOf(drag.box), drag.from, point, drag.rotation, snapping),
      };
    } else if (drag.kind === 'move') {
      let rect = moveRect(drag.box, point.x - drag.from.x, point.y - drag.from.y);
      if (snapping) ({ rect, guides } = snapMove(rect, lines));
      change = { rect: roundRect(rect) };
    } else {
      // The pointer's move along the element's own axes, as it is turned.
      const delta = turn(
        { x: point.x - drag.from.x, y: point.y - drag.from.y },
        { x: 0, y: 0 },
        -drag.rotation,
      );
      const stretch = event.shiftKey && canStretch(element);
      let rect = resizeRect(drag.box, drag.kind, delta.x, delta.y, { stretch });
      if (snapping && drag.rotation === 0) {
        ({ rect, guides } = snapResize(rect, drag.kind, !stretch, lines));
      }
      change = { rect: roundRect(rect) };
    }
    this.showGuides(guides);
    state.preview({ layout: updateElement(layout, drag.id, change) });
  }

  /** Whether the element `id` shows in the scene shown. */
  private visibleHere(id: string): boolean {
    const element = this.config.state.layout.elements.find((entry) => entry.id === id);
    return element?.visible === true && element.scenes.includes(this.scene);
  }

  private up(event: PointerEvent): void {
    const drag = this.drag;
    if (drag === null || event.pointerId !== drag.pointerId) return;
    this.drag = null;
    this.showGuides([]);
    this.config.state.finish(drag.label);
  }

  /** Takes back the drag in progress (Esc); returns whether there was one. */
  cancel(): boolean {
    const drag = this.drag;
    if (drag === null) return false;
    this.drag = null;
    this.showGuides([]);
    if (this.frame.hasPointerCapture(drag.pointerId)) {
      this.frame.releasePointerCapture(drag.pointerId);
    }
    this.config.state.cancel();
    return true;
  }

  private showHover(point: { x: number; y: number }): void {
    const element = this.hit(point);
    const box = element === null ? undefined : this.config.boxes().get(element.id);
    if (element === null || box === undefined || element.id === this.config.state.element) {
      this.hover.hidden = true;
      this.frame.style.cursor = '';
      return;
    }
    this.hover.hidden = false;
    this.position(this.hover, box, element.rotation);
    this.frame.style.cursor = 'move';
  }

  private showGuides(guides: readonly Guide[]): void {
    const { scale } = this.fit;
    this.guides.replaceChildren(
      ...guides.map((guide) => {
        const line = el('i', { class: `studio-guide studio-guide--${guide.axis}` });
        if (guide.axis === 'x') line.style.left = `${guide.at * scale}px`;
        else line.style.top = `${guide.at * scale}px`;
        return line;
      }),
    );
  }

  dispose(): void {
    this.lifetime.abort();
    this.layer.remove();
  }
}
