/**
 * What the studio's monitor draws over the picture: the viewfinder corners, the safe areas, the
 * outline and the name of what a click would pick (amber), the boxes of the clips selected with
 * their corner handles, the shared box of several, the box of a selected group with its pivot,
 * the snapping guides, and the "Media offline" cards. It only draws; the pointer is the input's.
 *
 * The overlay is a layer over the renderer's canvas: `frame` has the canvas's size, and every
 * shape in it is placed in reference pixels scaled to it.
 */

import { REFERENCE_FRAME } from '@ord/core';
import type { LayoutRect } from '@ord/core';
import { el } from '../../dom.ts';
import { CORNERS } from './monitor-gesture.ts';
import { keepTagInView, turnOfBox } from './monitor-tags.ts';
import type { PickTarget, Point, Quad } from './monitor-pick.ts';
import { SAFE_AREAS, safeRect } from '../../geometry/snapping.ts';
import type { Guide } from '../../geometry/snapping.ts';

/** What is selected on the monitor, as drawn. */
export interface SelectionShape {
  /** The clips selected that are on the picture now. */
  readonly items: readonly PickTarget[];
  /** The box around them all (several only). */
  readonly shared: LayoutRect | null;
  /** The box of each of several selected groups: an outline only (no pivot, no handles). */
  readonly groupBoxes: readonly {
    readonly id: string;
    readonly name: string;
    readonly box: LayoutRect;
  }[];
  /** The selected group's box with its pivot, where the pivot is drawn. */
  readonly group: {
    readonly id: string;
    readonly name: string;
    readonly box: LayoutRect;
    readonly pivot: Point;
    /** Whether the pivot is fixed: the cross can then be dragged. */
    readonly fixed: boolean;
  } | null;
}

/** The text a target is named by in the hover and the lists: "Webcam · V9 · VID". */
export function targetLabel(target: Pick<PickTarget, 'name' | 'trackLabel' | 'tag'>): string {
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

function handles(): HTMLElement[] {
  return CORNERS.map((corner) =>
    el('i', {
      class: `studio-sel__handle studio-sel__handle--${corner}`,
      attrs: { 'data-handle': corner },
    }),
  );
}

export class MonitorView {
  readonly layer: HTMLElement;
  /** What the pointer acts on: the area of the picture. */
  readonly frame: HTMLElement;
  private readonly host: HTMLElement;
  private readonly corners: HTMLElement;
  private readonly safe: HTMLElement;
  private readonly guides: HTMLElement;
  private readonly selection: HTMLElement;
  private readonly hover: HTMLElement;
  private readonly hoverTag: HTMLElement;
  /** The "Media offline" cards over the pictures whose file is missing. */
  private readonly offline: HTMLElement;
  private safeShown = false;
  /** The guides shown, in reference pixels: drawn again when the picture changes size. */
  private guideLines: readonly Guide[] = [];
  /** The shapes of the selection drawn, by what they show. */
  private shapes = new Map<string, HTMLElement>();
  /** CSS pixels per reference pixel, and where the frame is in the host. */
  private fit = { scale: 1, x: 0, y: 0, width: 0, height: 0 };

  /** `host`: what the picture is in; the layer covers it. */
  constructor(host: HTMLElement) {
    this.host = host;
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
    this.selection = el('div', { class: 'studio-selection' });
    this.hoverTag = el('span', { class: 'studio-hover__tag' });
    this.hover = el('div', { class: 'studio-hover', attrs: { 'data-studio': 'hover' } }, [
      this.hoverTag,
    ]);
    this.hover.hidden = true;
    this.offline = el('div', { class: 'studio-offline-layer' });
    this.frame = el(
      'div',
      { class: 'studio-frame', attrs: { 'data-studio': 'monitor', tabindex: '0' } },
      [this.safe, this.offline, this.hover, this.selection, this.guides],
    );
    this.layer = el('div', { class: 'studio-overlay' }, [this.corners, this.frame]);
    host.append(this.layer);
  }

  get safeAreas(): boolean {
    return this.safeShown;
  }

  setSafeAreas(shown: boolean): void {
    this.safeShown = shown;
    this.safe.hidden = !shown;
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
      scale: rect.width / REFERENCE_FRAME.width,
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
   * Draws what is selected: a box with handles for one clip, outlines and a shared box for more,
   * the box and pivot of a group. A shape that stays is moved, not made again, so that what the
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
            many ? [] : [el('span', { class: 'studio-sel__tag' }), ...handles()],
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
    for (const outline of shape.groupBoxes) {
      take(
        `outline:${outline.id}`,
        () =>
          el(
            'div',
            {
              class: 'studio-sel studio-sel--thin studio-sel--group-outline',
              attrs: { 'data-studio': 'group-outline', 'data-group': outline.id },
            },
            [el('span', { class: 'studio-sel__tag' })],
          ),
        (node) => {
          const tag = node.querySelector('.studio-sel__tag');
          if (tag !== null) tag.textContent = `Group · ${outline.name}`;
          placeQuad(node, quadOfRect(outline.box), scale);
        },
      );
    }
    const { group } = shape;
    if (group !== null) {
      take(
        `group:${group.id}`,
        () =>
          el(
            'div',
            {
              class: 'studio-sel studio-sel--group',
              attrs: { 'data-studio': 'group-box', 'data-box': 'group', 'data-group': group.id },
            },
            [el('span', { class: 'studio-sel__tag' }), ...handles()],
          ),
        (node) => {
          const tag = node.querySelector('.studio-sel__tag');
          if (tag !== null) tag.textContent = `Group · ${group.name}`;
          placeQuad(node, quadOfRect(group.box), scale);
        },
      );
      take(
        'pivot',
        () => el('div', { class: 'studio-pivot', attrs: { 'data-studio': 'pivot' } }),
        (node) => {
          node.dataset.fixed = String(group.fixed);
          // A fixed cross is dragged itself. An automatic one is no handle: a press on it moves
          // the group like a press on the group's box beneath it, and a tooltip says why it stays.
          node.dataset.box = group.fixed ? 'pivot' : 'group';
          if (group.fixed) delete node.dataset.tip;
          else node.dataset.tip = 'Set the pivot to Fixed in the panel to move it';
          node.style.left = `${group.pivot.x * scale}px`;
          node.style.top = `${group.pivot.y * scale}px`;
        },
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
