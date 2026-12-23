/**
 * The thumbnail editor's canvas: the design drawn at the size the panel leaves (sharp at the
 * screen's pixel ratio), with the editing layer over it as on the studio's monitor: the selected
 * element's box with its handles and name, the snapping guides, YouTube's overlay zones on
 * request, and the text typed in place. A press selects the front-most element under it; a drag
 * moves it (snapping to the canvas's edges, centre and margins and to the other elements, unless
 * Alt is held) or, on a handle, resizes it. A badge the data takes out of the picture keeps a
 * dashed frame where it would be (editor only), which can be selected and moved like the badge.
 * The export preview hides what only the editor shows. A double-click (or Enter) edits a text or a badge in
 * place: Enter keeps it, Shift+Enter starts a new line, Esc takes it back.
 */

import {
  THUMBNAIL_FRAME,
  THUMBNAIL_LIMITS,
  movedPictureFrame,
  zoomedPictureFrame,
} from '@ord/core';
import type { BadgeElement, PictureFrame, TextElement, ThumbnailElement } from '@ord/core';
import { el } from '../dom.ts';
import { holdHalfDone } from '../project/half-done.ts';
import type { Handle } from './handle.ts';
import { snapMove } from '../geometry/snapping.ts';
import type { Guide, SnapLines } from '../geometry/snapping.ts';
import { ELEMENT_HANDLES, findElement, moveBox, resizeElement } from './design-edit.ts';
import { thumbnailFamily } from './fonts.ts';
import type { Box } from './paint.ts';
import { windowModIcons } from '../render/media/mod-icon-store.ts';
import { renderThumbnail, shownText } from './render.ts';
import type { EditorScene } from './render.ts';

const { width: W, height: H } = THUMBNAIL_FRAME;

/** The margins elements snap to besides the edges, reference pixels. */
const MARGIN_X = 48;
const MARGIN_Y = 40;
/** How near an edge comes to a line to snap to it, reference pixels. */
const SNAP_DISTANCE = 6;
/** How long a wheel turn waits for the next before the zoom is kept, ms. */
const WHEEL_QUIET_MS = 250;
/** How far (CSS pixels) the pointer moves before a press becomes a drag. */
const DRAG_THRESHOLD = 3;

/**
 * Where YouTube draws over a thumbnail: the video's length, the watch progress and the buttons
 * shown on hover, reference pixels.
 */
const YOUTUBE_ZONES: readonly (Box & { readonly name: string })[] = [
  { name: 'Video length', x: 1160, y: 676, w: 108, h: 34 },
  { name: 'Watch progress', x: 0, y: 714, w: 1280, h: 6 },
  { name: 'Buttons on hover', x: 1180, y: 8, w: 92, h: 40 },
];

export interface CanvasConfig {
  /** What to draw: the design as it is now (with an edit in progress), its data and pictures. */
  scene(): EditorScene;
  /** The layer selected; null when it is the style's own row. */
  selected(): string | null;
  /** What the box over the whole canvas says when the style's row is selected (hidden: null). */
  styleTag(): string | null;
  select(id: string | null): void;
  /** A press began: whatever is shown and not yet kept is kept before it shows its own. */
  pressed(): void;
  /** Shows `change` of the element `id` as an edit in progress (from the design as committed). */
  preview(id: string, change: Partial<ThumbnailElement>): void;
  /** Ends the edit in progress as one step called `label`. */
  finish(label: string): void;
  /** Takes back the edit in progress. */
  cancel(): void;
  /** Keeps `change` of the element `id` as one step called `label`. */
  commit(id: string, change: Partial<ThumbnailElement>, label: string): void;
  /** The element as committed (where a drag starts from). */
  committed(id: string): ThumbnailElement | undefined;
  /** Whether elements snap (the toolbar's switch). */
  snapping(): boolean;
  /**
   * The framing of the picture the avatar layer `id` shows when it is one the design chose (the
   * layer's box is a mask over it); null for any other layer.
   */
  framing(id: string): { frame: PictureFrame; picture: { w: number; h: number } } | null;
  /** Shows `frame` as the framing of the avatar's picture, as an edit in progress. */
  previewFraming(frame: PictureFrame): void;
  /** The menu of an element, at a right-click. */
  menu(id: string, x: number, y: number): void;
}

interface Drag {
  readonly id: string;
  readonly kind: 'move' | 'frame' | Handle;
  /** For `frame`: the picture's framing when the press went down and its size in pixels. */
  readonly framing?: { frame: PictureFrame; picture: { w: number; h: number } };
  readonly pointerId: number;
  /** Where the pointer went down, reference pixels. */
  readonly from: { x: number; y: number };
  /** The element's box as drawn when it went down. */
  readonly box: Box;
  readonly label: string;
  /** Where the pointer went down, CSS pixels; null once it moved far enough to drag. */
  still: { readonly x: number; readonly y: number } | null;
  readonly release: () => void;
}

/** A point turned by `degrees` about `centre`. */
function turn(point: { x: number; y: number }, centre: { x: number; y: number }, degrees: number) {
  const angle = (degrees * Math.PI) / 180;
  const dx = point.x - centre.x;
  const dy = point.y - centre.y;
  return {
    x: centre.x + Math.cos(angle) * dx - Math.sin(angle) * dy,
    y: centre.y + Math.sin(angle) * dx + Math.cos(angle) * dy,
  };
}

const toLayout = (box: Box) => ({ x: box.x, y: box.y, width: box.w, height: box.h });

export class ThumbnailCanvas {
  /** The canvas with its layer, sized to fit the panel it is in. */
  readonly element: HTMLElement;
  private readonly config: CanvasConfig;
  private readonly canvas: HTMLCanvasElement;
  private readonly layer: HTMLElement;
  private readonly selection: HTMLElement;
  private readonly tag: HTMLElement;
  private readonly guides: HTMLElement;
  private readonly zones: HTMLElement;
  /** The frames of the badges that are not drawn (see {@link showUndrawn}). */
  private readonly undrawn: HTMLElement;
  private boxes = new Map<string, Box>();
  /** CSS pixels per reference pixel. */
  private scale = 0.5;
  private drag: Drag | null = null;
  /** A zoom by the wheel that is not yet kept as a step of the history. */
  private zooming: {
    frame: PictureFrame;
    timer: ReturnType<typeof setTimeout>;
    release: () => void;
  } | null = null;
  /** The element whose text is typed in place, with the field; null otherwise. */
  /** The text being typed in place, and what it was (as written, with its tokens). */
  private typing: {
    readonly id: string;
    readonly field: HTMLTextAreaElement;
    readonly initial: string;
  } | null = null;
  private frame = 0;
  /** Whether the picture is shown as it is exported (the editor's own marks hidden, no editing). */
  private exportPreview = false;
  /** How many times the canvas was drawn: only the newest draw is shown. */
  private drawn = 0;
  private readonly lifetime = new AbortController();
  /** The skin whose mod icons the canvas draws from, held while it does (see `holdSkin`). */
  private heldSkin: { readonly id: string; readonly release: () => void } | null = null;
  private stopIcons: (() => void) | null = null;

  constructor(config: CanvasConfig) {
    this.config = config;
    this.canvas = el('canvas', { class: 'thumb-canvas', attrs: { 'aria-label': 'Thumbnail' } });
    this.tag = el('span', { class: 'studio-sel__tag' });
    this.selection = el('div', { class: 'studio-sel', attrs: { 'data-thumb': 'selection' } }, [
      this.tag,
    ]);
    this.selection.hidden = true;
    this.guides = el('div', { class: 'studio-guides' });
    this.zones = el(
      'div',
      { class: 'thumb-zones' },
      YOUTUBE_ZONES.map((zone) => {
        const node = el('div', { class: 'thumb-zone', attrs: { title: zone.name } });
        node.style.left = `${(zone.x / W) * 100}%`;
        node.style.top = `${(zone.y / H) * 100}%`;
        node.style.width = `${(zone.w / W) * 100}%`;
        node.style.height = `${(zone.h / H) * 100}%`;
        return node;
      }),
    );
    this.zones.hidden = true;
    this.undrawn = el('div', { class: 'thumb-undrawns' });
    this.layer = el(
      'div',
      { class: 'thumb-layer', attrs: { tabindex: '0', 'data-thumb': 'canvas' } },
      [this.zones, this.undrawn, this.guides, this.selection],
    );
    this.element = el('div', { class: 'thumb-stage' }, [this.canvas, this.layer]);
    const listen = { signal: this.lifetime.signal };
    this.layer.addEventListener('pointerdown', (event) => this.down(event), listen);
    this.layer.addEventListener('pointermove', (event) => this.move(event), listen);
    this.layer.addEventListener('pointerup', (event) => this.up(event), listen);
    this.layer.addEventListener('pointercancel', () => this.cancel(), listen);
    // A button-up that never comes would leave the drag, and every later press is ignored during one.
    this.layer.addEventListener('lostpointercapture', () => this.cancelDrag(), listen);
    this.layer.addEventListener('wheel', (event) => this.wheel(event), {
      ...listen,
      passive: false,
    });
    this.layer.addEventListener('dblclick', (event) => this.doubleClick(event), listen);
    this.layer.addEventListener('contextmenu', (event) => this.contextMenu(event), listen);
    // The skin's icons arriving draw the canvas again.
    this.stopIcons = windowModIcons().subscribe(() => {
      if (this.heldSkin !== null) this.draw();
    });
  }

  /** Keeps the icons of the thumbnail's skin (none for text badges) for as long as the canvas draws from them. */
  private holdSkin(id: string | undefined): void {
    if (this.heldSkin?.id === id) return;
    this.heldSkin?.release();
    this.heldSkin = id === undefined ? null : { id, release: windowModIcons().hold(id) };
  }

  /** Fits the canvas in `width` × `height` CSS pixels (never larger than the reference size). */
  fit(width: number, height: number): void {
    const scale = Math.max(0.1, Math.min(width / W, height / H, 1));
    if (scale === this.scale && this.canvas.width !== 0) return;
    this.scale = scale;
    this.element.style.width = `${W * scale}px`;
    this.element.style.height = `${H * scale}px`;
    this.draw();
  }

  /** The canvas's size on screen, as a share of the reference size. */
  get zoom(): number {
    return this.scale;
  }

  setZones(shown: boolean): void {
    this.zones.hidden = !shown;
  }

  /** Shows the picture as it is exported: nothing that only the editor shows is over it. */
  setExportPreview(on: boolean): void {
    if (on && this.typing !== null) this.endTyping(true);
    this.exportPreview = on;
    // The style sheet hides what only the editor shows under this attribute.
    this.element.dataset.export = String(on);
  }

  /** Draws the canvas again on the next frame (however many times it is asked). */
  draw(): void {
    if (this.frame !== 0) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.paint();
    });
  }

  /** The box of the element `id` as last drawn, reference pixels. */
  box(id: string): Box | undefined {
    return this.boxes.get(id);
  }

  private paint(): void {
    const ratio = window.devicePixelRatio || 1;
    const scale = this.scale * ratio;
    const width = Math.round(W * scale);
    const height = Math.round(H * scale);
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    const context = this.canvas.getContext('2d');
    if (context === null) return;
    // The style's picture may have to be drawn first: what is drawn last is what is shown, and a
    // draw that is overtaken by a newer one is dropped.
    const mine = ++this.drawn;
    const scene = this.config.scene();
    this.holdSkin(scene.design.skinId);
    void renderThumbnail(context, scene, scale, this.typing?.id ?? null, () => mine === this.drawn)
      .then((boxes) => {
        if (boxes === null || mine !== this.drawn) return;
        this.boxes = boxes;
        this.showUndrawn();
        this.showSelection();
      })
      .catch((error: unknown) => console.warn('The thumbnail could not be drawn.', error));
  }

  /**
   * A dashed frame, with the text it would have faint inside, where each badge the data takes out
   * of the picture would be (its box is the one it would take). Not for a hidden one: that is the
   * user's choice.
   */
  private showUndrawn(): void {
    const { design, undrawn } = this.config.scene();
    const { scale } = this;
    const frames: HTMLElement[] = [];
    for (const element of design.layers) {
      const state = undrawn.get(element.id);
      const box = this.boxes.get(element.id);
      // Not under the field the badge's text is typed in.
      if (state === undefined || box === undefined || element.type !== 'badge') continue;
      if (element.id === this.typing?.id) continue;
      const frame = el('div', {
        class: 'thumb-undrawn',
        text: state.wouldSay,
        attrs: { 'data-thumb': 'undrawn', 'data-layer': element.id },
      });
      const { style } = frame;
      style.left = `${box.x * scale}px`;
      style.top = `${box.y * scale}px`;
      style.width = `${box.w * scale}px`;
      style.height = `${box.h * scale}px`;
      style.borderRadius = `${element.radius * scale}px`;
      style.fontFamily = thumbnailFamily(element.font);
      style.fontSize = `${element.h * 0.52 * scale}px`;
      style.letterSpacing = `${element.h * 0.02 * scale}px`;
      if (element.rotation !== 0) style.transform = `rotate(${element.rotation}deg)`;
      frames.push(frame);
    }
    this.undrawn.replaceChildren(...frames);
  }

  private showSelection(): void {
    const { design } = this.config.scene();
    const element = findElement(design, this.config.selected());
    const tag = this.config.selected() === null ? this.config.styleTag() : null;
    if (tag !== null && this.typing === null) {
      // The style's own row: its picture is the whole canvas, locked.
      this.selection.hidden = false;
      this.selection.style.left = '0px';
      this.selection.style.top = '0px';
      this.selection.style.width = `${W * this.scale}px`;
      this.selection.style.height = `${H * this.scale}px`;
      this.selection.style.transform = '';
      this.selection.dataset.locked = 'true';
      this.selection.dataset.kind = 'style';
      this.tag.textContent = tag;
      this.selection.replaceChildren(this.tag);
      return;
    }
    const box = element === undefined ? undefined : this.boxes.get(element.id);
    if (element === undefined || box === undefined || element.hidden || this.typing !== null) {
      this.selection.hidden = true;
      return;
    }
    const { scale } = this;
    this.selection.hidden = false;
    this.selection.style.left = `${box.x * scale}px`;
    this.selection.style.top = `${box.y * scale}px`;
    this.selection.style.width = `${box.w * scale}px`;
    this.selection.style.height = `${box.h * scale}px`;
    this.selection.style.transform = element.rotation === 0 ? '' : `rotate(${element.rotation}deg)`;
    this.selection.dataset.locked = String(element.locked);
    this.selection.dataset.kind = element.type;
    this.tag.textContent =
      element.name + (this.config.scene().undrawn.has(element.id) ? ' · not drawn' : '');
    const handles = element.locked ? [] : ELEMENT_HANDLES[element.type];
    this.selection.replaceChildren(
      this.tag,
      ...handles.map((handle) =>
        el('i', {
          class: `studio-sel__handle studio-sel__handle--${handle}`,
          attrs: { 'data-handle': handle },
        }),
      ),
    );
  }

  private point(event: MouseEvent): { x: number; y: number } {
    const rect = this.layer.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) / this.scale,
      y: (event.clientY - rect.top) / this.scale,
    };
  }

  /** The front-most shown layer under `point`; null for none (the style's picture is under them all). */
  private hit(point: { x: number; y: number }): ThumbnailElement | null {
    const { layers } = this.config.scene().design;
    for (let index = layers.length - 1; index >= 0; index--) {
      const element = layers[index]!;
      const box = this.boxes.get(element.id);
      if (element.hidden || box === undefined) continue;
      const centre = { x: box.x + box.w / 2, y: box.y + box.h / 2 };
      const local = turn(point, centre, -element.rotation);
      if (
        local.x >= box.x &&
        local.x <= box.x + box.w &&
        local.y >= box.y &&
        local.y <= box.y + box.h
      ) {
        return element;
      }
    }
    return null;
  }

  private down(event: PointerEvent): void {
    // One press at a time: another finger or pen does not start a second drag over the first.
    if (event.button !== 0 || this.drag !== null) return;
    if (event.target === this.typing?.field || this.exportPreview) return;
    this.keepZoom();
    this.config.pressed();
    if (this.typing !== null) this.endTyping(true);
    this.layer.focus({ preventScroll: true });
    const point = this.point(event);
    const handle = (event.target as HTMLElement).dataset.handle as Handle | undefined;
    const selected = findElement(this.config.scene().design, this.config.selected());
    let element: ThumbnailElement | null;
    if (handle !== undefined && selected !== undefined) {
      element = selected;
    } else {
      element = this.hit(point);
      this.config.select(element?.id ?? null);
    }
    if (element === null || element.locked) return;
    const box = this.boxes.get(element.id);
    if (box === undefined) return;
    event.preventDefault();
    this.layer.setPointerCapture(event.pointerId);
    // Shift+drag on the avatar layer moves the picture under the layer's frame, not the layer.
    const framing = handle === undefined && event.shiftKey ? this.config.framing(element.id) : null;
    const kind = handle ?? (framing === null ? 'move' : 'frame');
    this.drag = {
      ...(framing === null ? {} : { framing }),
      id: element.id,
      kind,
      pointerId: event.pointerId,
      from: point,
      box: { ...box },
      label:
        kind === 'frame'
          ? 'Framing of the avatar'
          : `${kind === 'move' ? 'Move' : 'Resize'} ${element.name}`,
      still: { x: event.clientX, y: event.clientY },
      release: holdHalfDone({ drop: () => this.endDrag(), leave: () => this.cancelDrag() }),
    };
  }

  /** The lines a box snaps to: the canvas's edges, centre and margins, the other layers'. */
  private snapLines(id: string): SnapLines {
    const x = [0, MARGIN_X, W / 2, W - MARGIN_X, W];
    const y = [0, MARGIN_Y, H / 2, H - MARGIN_Y, H];
    for (const element of this.config.scene().design.layers) {
      const box = this.boxes.get(element.id);
      if (element.id === id || element.hidden || box === undefined) continue;
      x.push(box.x, box.x + box.w / 2, box.x + box.w);
      y.push(box.y, box.y + box.h / 2, box.y + box.h);
    }
    return { x, y };
  }

  private move(event: PointerEvent): void {
    const drag = this.drag;
    if (drag === null || event.pointerId !== drag.pointerId) return;
    if (drag.still !== null) {
      if (Math.hypot(event.clientX - drag.still.x, event.clientY - drag.still.y) < DRAG_THRESHOLD) {
        return;
      }
      drag.still = null;
    }
    const element = this.config.committed(drag.id);
    if (element === undefined) return;
    const point = this.point(event);
    let guides: Guide[] = [];
    if (drag.kind === 'frame') {
      // The pointer's move in the layer's own (unturned) pixels, which are the frame's.
      const delta = turn(
        { x: point.x - drag.from.x, y: point.y - drag.from.y },
        { x: 0, y: 0 },
        -element.rotation,
      );
      const { framing } = drag;
      if (framing !== undefined) {
        this.config.previewFraming(
          movedPictureFrame(
            { w: drag.box.w, h: drag.box.h },
            framing.picture,
            framing.frame,
            delta.x,
            delta.y,
          ),
        );
      }
    } else if (drag.kind === 'move') {
      let box = moveBox(drag.box, point.x - drag.from.x, point.y - drag.from.y);
      if (this.config.snapping() && !event.altKey && element.rotation === 0) {
        const snapped = snapMove(toLayout(box), this.snapLines(drag.id), SNAP_DISTANCE);
        box = moveBox(box, snapped.rect.x - box.x, snapped.rect.y - box.y);
        guides = snapped.guides;
      }
      // The element's own corner moves as its drawn box does (mods sit inside their box).
      this.config.preview(drag.id, {
        x: element.x + box.x - drag.box.x,
        y: element.y + box.y - drag.box.y,
      });
    } else {
      const delta = turn(
        { x: point.x - drag.from.x, y: point.y - drag.from.y },
        { x: 0, y: 0 },
        -element.rotation,
      );
      const keepShape = event.shiftKey || (element.type === 'image' && element.source === 'avatar');
      this.config.preview(
        drag.id,
        resizeElement(element, drag.box, drag.kind, delta.x, delta.y, keepShape),
      );
    }
    this.showGuides(guides);
  }

  private up(event: PointerEvent): void {
    const drag = this.drag;
    if (drag === null || event.pointerId !== drag.pointerId) return;
    this.endDrag();
    if (drag.still === null) this.config.finish(drag.label);
  }

  /** The wheel over the avatar layer zooms its picture; the step is kept once the wheel is still. */
  private wheel(event: WheelEvent): void {
    if (this.exportPreview || this.drag !== null || this.typing !== null) return;
    const element = this.hit(this.point(event));
    const framing = element === null || element.locked ? null : this.config.framing(element.id);
    if (framing === null) return;
    event.preventDefault();
    const frame = zoomedPictureFrame(this.zooming?.frame ?? framing.frame, event.deltaY);
    if (this.zooming !== null) clearTimeout(this.zooming.timer);
    this.config.previewFraming(frame);
    const timer = setTimeout(() => this.keepZoom(), WHEEL_QUIET_MS);
    const release =
      this.zooming?.release ??
      holdHalfDone({ drop: () => this.forgetZoom(), leave: () => this.keepZoom() });
    this.zooming = { frame, timer, release };
  }

  private keepZoom(): void {
    if (this.forgetZoom()) this.config.finish('Zoom of the avatar');
  }

  private forgetZoom(): boolean {
    const zoom = this.zooming;
    if (zoom === null) return false;
    this.zooming = null;
    clearTimeout(zoom.timer);
    zoom.release();
    return true;
  }

  /** Takes back a drag or the text being typed (Esc); returns whether there was one. */
  cancel(): boolean {
    if (this.forgetZoom()) {
      this.config.cancel();
      return true;
    }
    if (this.typing !== null) {
      this.endTyping(false);
      return true;
    }
    return this.cancelDrag();
  }

  private cancelDrag(): boolean {
    const drag = this.endDrag();
    if (drag === null) return false;
    if (drag.still === null) this.config.cancel();
    return true;
  }

  /** Ends the press with nothing written and nothing taken back; returns it. */
  private endDrag(): Drag | null {
    const drag = this.drag;
    if (drag === null) return null;
    this.drag = null;
    drag.release();
    this.showGuides([]);
    if (this.layer.hasPointerCapture(drag.pointerId))
      this.layer.releasePointerCapture(drag.pointerId);
    return drag;
  }

  get dragging(): boolean {
    return this.drag !== null;
  }

  private showGuides(guides: readonly Guide[]): void {
    const { scale } = this;
    this.guides.replaceChildren(
      ...guides.map((guide) => {
        const line = el('i', { class: `studio-guide studio-guide--${guide.axis}` });
        if (guide.axis === 'x') line.style.left = `${guide.at * scale}px`;
        else line.style.top = `${guide.at * scale}px`;
        return line;
      }),
    );
  }

  private doubleClick(event: MouseEvent): void {
    if (this.exportPreview) return;
    const element = this.hit(this.point(event));
    if (element !== null && (element.type === 'text' || element.type === 'badge')) {
      this.editText(element.id);
    }
  }

  private contextMenu(event: MouseEvent): void {
    event.preventDefault();
    if (this.exportPreview) return;
    const element = this.hit(this.point(event));
    if (element === null) return;
    this.config.select(element.id);
    this.config.menu(element.id, event.clientX, event.clientY);
  }

  /** Types the text of the text or badge element `id` in place. */
  editText(id: string): void {
    const { design, data } = this.config.scene();
    const element = findElement(design, id);
    const box = this.boxes.get(id);
    if (element === undefined || box === undefined || element.locked) return;
    if (element.type !== 'text' && element.type !== 'badge') return;
    if (this.typing !== null) this.endTyping(true);
    this.config.select(id);
    const field = el('textarea', {
      class: 'thumb-inline',
      attrs: {
        'data-thumb': 'inline',
        'data-takes-esc': '',
        spellcheck: 'false',
        'aria-label': 'Text',
      },
    });
    field.maxLength = element.type === 'text' ? THUMBNAIL_LIMITS.text : THUMBNAIL_LIMITS.badgeText;
    // A text, or a badge saying what the user wrote, is typed with its tokens; a badge saying a
    // status is typed from what it shows.
    field.value =
      element.type === 'text' || element.source === 'custom'
        ? element.text
        : (shownText(element, data) ?? '');
    const { scale } = this;
    const style = field.style;
    style.left = `${box.x * scale}px`;
    style.top = `${box.y * scale}px`;
    style.width = `${Math.max(box.w, 120) * scale}px`;
    style.height = `${Math.max(box.h, 30) * scale + 4}px`;
    if (element.type === 'text') {
      const text = element.style;
      style.fontFamily = thumbnailFamily(text.font);
      style.fontSize = `${text.size * scale}px`;
      style.fontWeight = String(text.weight);
      style.fontStyle = text.italic ? 'italic' : 'normal';
      style.textAlign = text.align;
      style.letterSpacing = `${text.tracking * scale}px`;
      style.textTransform = text.uppercase ? 'uppercase' : 'none';
    } else {
      style.fontFamily = thumbnailFamily(element.font);
      style.fontSize = `${element.h * 0.52 * scale}px`;
      style.fontWeight = '900';
      style.textAlign = 'center';
    }
    const hint = el('div', {
      class: 'thumb-inline-hint',
      text: 'Enter keeps it · Shift+Enter new line · Esc cancels · tokens like {pp} stay live',
    });
    hint.style.left = `${box.x * scale}px`;
    hint.style.top = `${Math.max(0, box.y * scale - 26)}px`;
    field.addEventListener('keydown', (event) => {
      event.stopPropagation();
      if (event.key === 'Enter' && !event.shiftKey) {
        event.preventDefault();
        this.endTyping(true);
      } else if (event.key === 'Escape') {
        event.preventDefault();
        this.endTyping(false);
      }
    });
    field.addEventListener('blur', () => {
      if (this.typing?.field === field) this.endTyping(true);
    });
    this.typing = { id, field, initial: field.value };
    this.layer.append(field, hint);
    this.paint();
    field.focus();
    field.select();
  }

  /** Whether a text is being typed in place. */
  get editing(): boolean {
    return this.typing !== null;
  }

  private endTyping(keep: boolean): void {
    const typing = this.typing;
    if (typing === null) return;
    this.typing = null;
    typing.field.nextElementSibling?.remove();
    typing.field.remove();
    const element = this.config.committed(typing.id);
    if (keep && element !== undefined) {
      const value = typing.field.value;
      const changed = value !== typing.initial;
      if (changed && element.type === 'text') {
        this.config.commit(
          element.id,
          { text: value } as Partial<TextElement>,
          `Edit ${element.name}`,
        );
      } else if (changed && element.type === 'badge') {
        this.config.commit(
          element.id,
          { source: 'custom', text: value } as Partial<BadgeElement>,
          `Edit ${element.name}`,
        );
      }
    }
    this.layer.focus({ preventScroll: true });
    this.paint();
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.lifetime.abort();
    this.stopIcons?.();
    this.heldSkin?.release();
    this.heldSkin = null;
  }
}
