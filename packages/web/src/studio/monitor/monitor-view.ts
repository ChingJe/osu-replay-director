/**
 * What the studio's monitor draws over the picture: the viewfinder corners, the safe areas, the
 * outline and the name of what a click would pick (amber), the boxes of the clips selected with
 * their corner handles, the shared box of several, the snapping guides, and the "Media offline"
 * cards. It only draws; the pointer is the input's.
 *
 * The overlay is a layer over the renderer's canvas: `frame` has the canvas's size, and every
 * shape in it is placed in reference pixels scaled to it.
 */

import { REFERENCE_FRAMES } from '@ord/core';
import type { FrameShape, LayoutRect } from '@ord/core';
import type { CoveredArea } from '@ord/core/edit';
import { el } from '../../dom.ts';
import { CORNERS, clampedTo } from './monitor-gesture.ts';
import type { FramingHandle } from './monitor-framing.ts';
import { keepTagInView, turnOfBox } from './monitor-tags.ts';
import type { PickTarget, Point, Quad } from './monitor-pick.ts';
import { coveredRects } from '../../geometry/platform-areas.ts';
import { SAFE_AREAS, safeRect } from '../../geometry/snapping.ts';
import type { Guide } from '../../geometry/snapping.ts';

/** What is selected on the monitor, as drawn. */
export interface SelectionShape {
  /** The clips selected that are on the picture now. */
  readonly items: readonly PickTarget[];
  /** The box around them all (several only). */
  readonly shared: LayoutRect | null;
}

/** The text a target is named by in the hover and the lists: "Webcam · V9 · VID". */
function targetLabel(target: Pick<PickTarget, 'name' | 'trackLabel' | 'tag'>): string {
  return `${target.name} · ${target.trackLabel} · ${target.tag}`;
}

/** Puts `node` over the turned box `quad` (reference pixels) scaled by `scale`. */
function placeQuad(node: HTMLElement, quad: Quad, scale: number): void {
  const [a, b, c, d] = quad;
  const width = Math.hypot(b.x - a.x, b.y - a.y);
  const height = Math.hypot(d.x - a.x, d.y - a.y);
  const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
  node.style.left = `${((a.x + c.x) / 2 - width / 2) * scale}px`;
  node.style.top = `${((a.y + c.y) / 2 - height / 2) * scale}px`;
  node.style.width = `${width * scale}px`;
  node.style.height = `${height * scale}px`;
  node.style.transform = Math.abs(angle) < 1e-9 ? '' : `rotate(${angle}deg)`;
}

/** The corners of an unturned box. */
function quadOfRect(rect: Readonly<LayoutRect>): Quad {
  const { x, y, width, height } = rect;
  return [
    { x, y },
    { x: x + width, y },
    { x: x + width, y: y + height },
    { x, y: y + height },
  ];
}

/** The corner handles that scale; an element's one handle sizes its box (`data-handle="size"`). */
function handles(sizing = false): HTMLElement[] {
  if (sizing) {
    return [
      el('i', {
        class: 'studio-sel__handle studio-sel__handle--se',
        attrs: { 'data-handle': 'size' },
      }),
    ];
  }
  return CORNERS.map((corner) =>
    el('i', {
      class: `studio-sel__handle studio-sel__handle--${corner}`,
      attrs: { 'data-handle': corner },
    }),
  );
}

/** Puts `node` over `rect` of the reference frame `frame`, whatever size it is shown at. */
function placeShare(
  node: HTMLElement,
  rect: Readonly<LayoutRect>,
  frame: Readonly<LayoutRect>,
): void {
  node.style.left = `${(rect.x / frame.width) * 100}%`;
  node.style.top = `${(rect.y / frame.height) * 100}%`;
  node.style.width = `${(rect.width / frame.width) * 100}%`;
  node.style.height = `${(rect.height / frame.height) * 100}%`;
}

/** What is drawn of the safe areas of a video of `shape`. */
function safeBoxes(shape: FrameShape, covered: CoveredArea | null): HTMLElement[] {
  const box = (rect: LayoutRect, attributes: { class: string; attrs?: { title: string } }) => {
    const node = el('div', attributes);
    placeShare(node, rect, REFERENCE_FRAMES[shape]);
    return node;
  };
  if (shape === 'horizontal') {
    return SAFE_AREAS.map(({ name, fraction }) =>
      box(safeRect(fraction, REFERENCE_FRAMES.horizontal), {
        class: 'studio-safe__area',
        attrs: { title: name },
      }),
    );
  }
  if (covered === null) return [];
  return coveredRects(covered).map((rect) => box(rect, { class: 'studio-safe__covered' }));
}

/** What the view asks of the video, whose project may be replaced by one of the other shape. */
export interface MonitorVideo {
  shape(): FrameShape;
  coveredArea(): CoveredArea | null;
}

export class MonitorView {
  readonly layer: HTMLElement;
  /** What the pointer acts on: the area of the picture. */
  readonly frame: HTMLElement;
  private readonly host: HTMLElement;
  private readonly video: MonitorVideo;
  private readonly corners: HTMLElement;
  private readonly safe: HTMLElement;
  private readonly guides: HTMLElement;
  private readonly selection: HTMLElement;
  /** The frames of the selected clip's own pictures (a press in one moves the picture under it). */
  private readonly framing: HTMLElement;
  private framingShown = '';
  private readonly hover: HTMLElement;
  private readonly hoverTag: HTMLElement;
  /** The "Media offline" cards over the pictures whose file is missing. */
  private readonly offline: HTMLElement;
  /** The dashed box that shows where dragged files would be put on the picture. */
  private readonly dropBox: HTMLElement;
  /** The boxes held for pictures and videos that are still being prepared. */
  private readonly pending: HTMLElement;
  /** What the held boxes were drawn from (so that the same boxes are not drawn over again). */
  private pendingShown = '';
  private safeShown = false;
  /** What the safe areas in the page are of. */
  private safeDrawn: FrameShape | CoveredArea | null = null;
  /** The guides shown, in reference pixels: drawn again when the picture changes size. */
  private guideLines: readonly Guide[] = [];
  /** The shapes of the selection drawn, by what they show. */
  private shapes = new Map<string, HTMLElement>();
  /** CSS pixels per reference pixel, and where the frame is in the host. */
  private fit = { scale: 1, x: 0, y: 0, width: 0, height: 0 };

  /** `host`: what the picture is in; the layer covers it. */
  constructor(host: HTMLElement, video: MonitorVideo) {
    this.host = host;
    this.video = video;
    this.corners = el('div', { class: 'studio-viewfinder', attrs: { 'aria-hidden': 'true' } }, [
      el('i'),
      el('i'),
      el('i'),
      el('i'),
    ]);
    this.safe = el('div', { class: 'studio-safe', attrs: { 'data-studio': 'safe-areas' } });
    this.drawSafeAreas();
    this.guides = el('div', { class: 'studio-guides' });
    this.selection = el('div', { class: 'studio-selection' });
    this.framing = el('div', { class: 'studio-selection' });
    this.hoverTag = el('span', { class: 'studio-hover__tag' });
    this.hover = el('div', { class: 'studio-hover', attrs: { 'data-studio': 'hover' } }, [
      this.hoverTag,
    ]);
    this.hover.hidden = true;
    this.offline = el('div', { class: 'studio-offline-layer' });
    this.dropBox = el('div', { class: 'studio-dropbox', attrs: { 'data-studio': 'drop-box' } });
    this.dropBox.hidden = true;
    this.pending = el('div', {
      class: 'studio-offline-layer',
      attrs: { 'data-studio': 'pending' },
    });
    this.frame = el(
      'div',
      { class: 'studio-frame', attrs: { 'data-studio': 'monitor', tabindex: '0' } },
      [
        this.safe,
        this.offline,
        this.pending,
        this.hover,
        this.selection,
        this.framing,
        this.guides,
        this.dropBox,
      ],
    );
    this.layer = el('div', { class: 'studio-overlay' }, [this.corners, this.frame]);
    host.append(this.layer);
  }

  get safeAreas(): boolean {
    return this.safeShown;
  }

  setSafeAreas(shown: boolean): void {
    this.safeShown = shown;
    this.drawSafeAreas();
  }

  /**
   * Shows the safe areas of the video's shape: a horizontal one's by the switch, what the chosen
   * platform covers of a vertical one.
   */
  drawSafeAreas(): void {
    const shape = this.video.shape();
    const covered = this.video.coveredArea();
    const vertical = shape === 'vertical';
    this.safe.hidden = vertical ? covered === null : !this.safeShown;
    const drawn = vertical ? covered : shape;
    if (drawn === this.safeDrawn) return;
    this.safeDrawn = drawn;
    this.safe.replaceChildren(...safeBoxes(shape, covered));
  }

  private get referenceFrame(): Readonly<LayoutRect> {
    return REFERENCE_FRAMES[this.video.shape()];
  }

  /** Names the scene shown in the frame (for the tests and the styles); null for the gameplay. */
  setScene(name: string | null): void {
    if (name === null) delete this.frame.dataset.scene;
    else this.frame.dataset.scene = name;
  }

  /** Fits the layer to the picture (`canvas`, the renderer's); returns whether it moved. */
  place(canvas: HTMLCanvasElement | null): boolean {
    const host = this.host.getBoundingClientRect();
    const rect = canvas?.getBoundingClientRect();
    if (!rect || rect.width === 0) return false;
    const x = rect.left - host.left;
    const y = rect.top - host.top;
    const { fit } = this;
    if (fit.x === x && fit.y === y && fit.width === rect.width && fit.height === rect.height) {
      return false;
    }
    this.fit = {
      scale: rect.width / this.referenceFrame.width,
      x,
      y,
      width: rect.width,
      height: rect.height,
    };
    for (const node of [this.frame, this.corners]) {
      const pad = node === this.corners ? 10 : 0;
      node.style.left = `${x - pad}px`;
      node.style.top = `${y - pad}px`;
      node.style.width = `${rect.width + 2 * pad}px`;
      node.style.height = `${rect.height + 2 * pad}px`;
    }
    this.showGuides(this.guideLines);
    return true;
  }

  /** Shows the dashed box of dragged files at `box` (reference pixels); null hides it. */
  showDropBox(box: Readonly<LayoutRect> | null): void {
    this.dropBox.hidden = box === null;
    if (box !== null) placeQuad(this.dropBox, quadOfRect(box), this.fit.scale);
  }

  /** Draws the boxes held for pictures and videos being prepared (`text`: how far each is). */
  showPending(
    held: readonly { jobId: string; name: string; text: string; box: Readonly<LayoutRect> }[],
  ): void {
    const key = JSON.stringify([held, this.fit.scale]);
    if (key === this.pendingShown) return;
    this.pendingShown = key;
    this.pending.replaceChildren(
      ...held.map((entry) => {
        const node = el(
          'div',
          { class: 'studio-pending', attrs: { 'data-pending': entry.jobId } },
          [el('b', { text: entry.name }), el('span', { text: entry.text })],
        );
        placeQuad(node, quadOfRect(entry.box), this.fit.scale);
        return node;
      }),
    );
  }

  /** The pointer's place in reference pixels, kept inside the picture. */
  clampedPoint(event: { clientX: number; clientY: number }): Point {
    return clampedTo(this.point(event), this.referenceFrame);
  }

  /** What the picture is in: its area beyond the frame is the black around the picture. */
  get backdrop(): HTMLElement {
    return this.host;
  }

  /** The pointer's place in reference pixels. */
  point(event: { clientX: number; clientY: number }): Point {
    const rect = this.frame.getBoundingClientRect();
    return {
      x: (event.clientX - rect.left) / this.fit.scale,
      y: (event.clientY - rect.top) / this.fit.scale,
    };
  }

  /**
   * Draws what is selected: a box with handles for one clip, outlines and a shared box for more.
   * A shape that stays is moved, not made again, so that what the
   * pointer or a test holds stays in the page.
   */
  showSelection(shape: SelectionShape): void {
    const { scale } = this.fit;
    const wanted = new Map<string, HTMLElement>();
    const take = (key: string, make: () => HTMLElement, place: (node: HTMLElement) => void) => {
      const node = this.shapes.get(key) ?? make();
      place(node);
      wanted.set(key, node);
    };
    const { items } = shape;
    const many = items.length >= 2;
    for (const item of items) {
      take(
        `${many ? 'item' : 'single'}:${item.clipId}`,
        () =>
          el(
            'div',
            {
              class: many ? 'studio-sel studio-sel--thin' : 'studio-sel',
              attrs: {
                'data-studio': many ? 'selection-item' : 'selection',
                'data-monitor-clip': item.clipId,
                ...(many ? {} : { 'data-box': 'single' }),
              },
            },
            many
              ? []
              : [el('span', { class: 'studio-sel__tag' }), ...handles(item.kind === 'element')],
          ),
        (node) => {
          node.dataset.locked = String(item.locked);
          const tag = node.querySelector('.studio-sel__tag');
          if (tag !== null) tag.textContent = targetLabel(item);
          placeQuad(node, item.quad, scale);
        },
      );
    }
    if (many && shape.shared !== null) {
      const shared = shape.shared;
      take(
        'multi',
        () =>
          el(
            'div',
            {
              class: 'studio-sel studio-sel--shared',
              attrs: { 'data-studio': 'multi-box', 'data-box': 'multi' },
            },
            handles(),
          ),
        (node) => placeQuad(node, quadOfRect(shared), scale),
      );
    }
    const same =
      wanted.size === this.shapes.size &&
      [...wanted.keys()].every((key, i) => key === [...this.shapes.keys()][i]);
    this.shapes = wanted;
    if (!same) this.selection.replaceChildren(...wanted.values());
    const area = this.host.getBoundingClientRect();
    for (const node of wanted.values()) {
      const tag = node.querySelector<HTMLElement>('.studio-sel__tag');
      if (tag !== null) keepTagInView(tag, area, turnOfBox(node));
    }
  }

  /** Draws the frames of the pictures `handles` can be framed in (none: nothing). */
  showFrames(handles: readonly FramingHandle[]): void {
    const key = JSON.stringify([
      handles.map((handle) => [handle.clipId, handle.play, handle.field, handle.quad]),
      this.fit.scale,
    ]);
    if (key === this.framingShown) return;
    this.framingShown = key;
    this.framing.replaceChildren(
      ...handles.map((handle) => {
        const node = el('div', {
          class: 'studio-framing',
          attrs: {
            'data-studio': `monitor-frame-${handle.field}`,
            'data-framing': handle.field,
            'data-framing-clip': handle.clipId,
            ...(handle.play === undefined ? {} : { 'data-framing-play': String(handle.play) }),
            'data-tip': 'Drag to move the picture inside the frame; the wheel zooms.',
          },
        });
        placeQuad(node, handle.quad, this.fit.scale);
        return node;
      }),
    );
  }

  /** Outlines `target` in amber with its name (null: nothing); the cursor says it can be picked. */
  showHover(target: PickTarget | null): void {
    if (target === null) {
      this.hover.hidden = true;
      this.frame.style.cursor = '';
      return;
    }
    this.hover.hidden = false;
    this.hover.dataset.monitorClip = target.clipId;
    this.hoverTag.textContent = targetLabel(target);
    placeQuad(this.hover, target.quad, this.fit.scale);
    keepTagInView(this.hoverTag, this.host.getBoundingClientRect(), turnOfBox(this.hover));
    this.frame.style.cursor = 'move';
  }

  showGuides(guides: readonly Guide[]): void {
    this.guideLines = guides;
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

  /**
   * Shows the "Media offline" card over each of `cards`: where the video would draw a picture or
   * video whose file the library has lost.
   */
  showOffline(cards: readonly { box: LayoutRect; rotation: number; name: string }[]): void {
    const { scale } = this.fit;
    this.offline.replaceChildren(
      ...cards.map(({ box, rotation, name }) => {
        const card = el('div', { class: 'studio-offline', attrs: { 'data-offline-card': name } }, [
          el('b', { text: 'Media offline' }),
          el('span', { text: 'File not found' }),
          el('i', { text: name }),
        ]);
        card.style.left = `${box.x * scale}px`;
        card.style.top = `${box.y * scale}px`;
        card.style.width = `${box.width * scale}px`;
        card.style.height = `${box.height * scale}px`;
        card.style.transform = rotation === 0 ? '' : `rotate(${rotation}deg)`;
        return card;
      }),
    );
  }

  dispose(): void {
    this.layer.remove();
  }
}
