/**
 * Where a scene's elements go once the ones without data are left out. A template places every
 * element for a play with all its data; without some of it (no API, a passed play) the scene
 * closes up instead of showing holes:
 *
 * 1. A panel (one not inside another panel) holds the elements inside its rectangle. It is left
 *    out, with all it holds, when none of its content is drawn, and otherwise shrinks to what is
 *    drawn of it, keeping its margins (the smallest distance from each of its edges to its
 *    content in the template). Texts without a field (headings, labels) and avatars are not
 *    content on their own: they are always there, and a panel of only them would say nothing.
 *    (A panel that holds nothing else counts them.)
 * 2. The panels and the elements outside any panel form rows: those whose rectangles overlap
 *    vertically in the template. A row that is centred in the frame in the template is centred
 *    again with what is left of it (moving each panel with its content).
 * 3. When the template's content as a whole is centred vertically, what is left of it is centred
 *    vertically again.
 *
 * Everything else keeps its place, so a left-aligned card stays at the left, and a scene with
 * all its data is drawn exactly as its template says.
 */

import type { SceneElement, SceneRect } from '@ord/core';
import { textHasFields } from './scene-rules.ts';

const FRAME = { width: 1920, height: 1080 } as const;

/** How far off centre (frame pixels) still counts as centred. */
const CENTRE_TOLERANCE = 1;

function contains(outer: SceneRect, inner: SceneRect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

interface Bounds {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

function bounds(rects: readonly SceneRect[]): Bounds | null {
  if (rects.length === 0) return null;
  return {
    left: Math.min(...rects.map((r) => r.x)),
    top: Math.min(...rects.map((r) => r.y)),
    right: Math.max(...rects.map((r) => r.x + r.width)),
    bottom: Math.max(...rects.map((r) => r.y + r.height)),
  };
}

function moved(rect: SceneRect, dx: number, dy: number): SceneRect {
  return { x: rect.x + dx, y: rect.y + dy, width: rect.width, height: rect.height };
}

/** Whether an element only dresses its panel (see 1. above). */
function decoration(element: SceneElement): boolean {
  if (element.type === 'avatar') return true;
  return element.type === 'text' && !textHasFields(element.text ?? '');
}

/** A panel with the elements it holds, or an element outside any panel. */
interface Item {
  element: SceneElement;
  content: SceneElement[];
}

/** The panels and loose elements of a template, each element in at most one panel. */
function items(elements: readonly SceneElement[]): Item[] {
  const panels = elements.filter(
    (element) =>
      element.type === 'panel' &&
      !elements.some(
        (other) =>
          other !== element && other.type === 'panel' && contains(other.rect, element.rect),
      ),
  );
  const result = new Map<SceneElement, Item>();
  for (const panel of panels) result.set(panel, { element: panel, content: [] });
  for (const element of elements) {
    if (result.has(element)) continue;
    const holder = panels
      .filter((panel) => contains(panel.rect, element.rect))
      .sort((a, b) => a.rect.width * a.rect.height - b.rect.width * b.rect.height)[0];
    if (holder) result.get(holder)?.content.push(element);
    else result.set(element, { element, content: [] });
  }
  return [...result.values()];
}

/** Groups of items whose rectangles overlap vertically, directly or through others. */
function rows(all: readonly Item[]): Item[][] {
  const sorted = [...all].sort((a, b) => a.element.rect.y - b.element.rect.y);
  const groups: { bottom: number; items: Item[] }[] = [];
  for (const item of sorted) {
    const { y, height } = item.element.rect;
    const last = groups[groups.length - 1];
    if (last && y < last.bottom) {
      last.items.push(item);
      last.bottom = Math.max(last.bottom, y + height);
    } else groups.push({ bottom: y + height, items: [item] });
  }
  return groups.map((group) => group.items);
}

/**
 * The rectangle of every element that is drawn, after the scene has closed up around the ones
 * left out; `shown` are the elements whose data is there (see `elementShown`). Panels may come
 * out smaller; other elements keep their size.
 */
export function arrangeScene(
  elements: readonly SceneElement[],
  shown: ReadonlySet<string>,
): Map<string, SceneRect> {
  const placed = new Map<string, SceneRect>();
  const all = items(elements);
  const visible = new Set<Item>();

  for (const item of all) {
    const { element, content } = item;
    if (!shown.has(element.id)) continue;
    const drawn = content.filter((child) => shown.has(child.id));
    const substance = content.filter((child) => !decoration(child));
    const counted = substance.length > 0 ? substance : content;
    if (counted.length > 0 && !counted.some((child) => shown.has(child.id))) continue;
    visible.add(item);
    for (const child of drawn) placed.set(child.id, child.rect);
    const full = bounds(content.map((child) => child.rect));
    const left = bounds(drawn.map((child) => child.rect));
    if (!full || !left) {
      placed.set(element.id, element.rect);
      continue;
    }
    const { x, y, width, height } = element.rect;
    const margin = {
      left: full.left - x,
      top: full.top - y,
      right: x + width - full.right,
      bottom: y + height - full.bottom,
    };
    placed.set(element.id, {
      x: left.left - margin.left,
      y: left.top - margin.top,
      width: left.right - left.left + margin.left + margin.right,
      height: left.bottom - left.top + margin.top + margin.bottom,
    });
  }

  const shift = (item: Item, dx: number, dy: number): void => {
    for (const element of [item.element, ...item.content]) {
      const rect = placed.get(element.id);
      if (rect) placed.set(element.id, moved(rect, dx, dy));
    }
  };

  for (const row of rows(all)) {
    const template = bounds(row.map((item) => item.element.rect));
    const left = bounds(
      row.filter((item) => visible.has(item)).map((item) => placed.get(item.element.id)!),
    );
    if (!template || !left) continue;
    if (Math.abs((template.left + template.right) / 2 - FRAME.width / 2) > CENTRE_TOLERANCE)
      continue;
    const dx = FRAME.width / 2 - (left.left + left.right) / 2;
    for (const item of row) if (visible.has(item)) shift(item, dx, 0);
  }

  const template = bounds(all.map((item) => item.element.rect));
  const left = bounds([...visible].map((item) => placed.get(item.element.id)!));
  if (
    template &&
    left &&
    Math.abs((template.top + template.bottom) / 2 - FRAME.height / 2) <= CENTRE_TOLERANCE
  ) {
    const dy = FRAME.height / 2 - (left.top + left.bottom) / 2;
    for (const item of visible) shift(item, 0, dy);
  }
  return placed;
}
