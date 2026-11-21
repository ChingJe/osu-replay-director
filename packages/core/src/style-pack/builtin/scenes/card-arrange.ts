/**
 * How a card closes up around what has no data. The description places every element for a play
 * with all its data; without some of it (no osu! API, a passed play) the card must not show
 * holes, so its pack is built in the shape the closing up has:
 *
 * 1. A panel (one not inside another) holds the elements inside its rectangle. It is left out
 *    when none of what it holds is drawn, and otherwise shrinks to what is drawn of it, keeping
 *    its margins (the smallest distance from each of its edges to its content in the
 *    description). Texts without a field (headings, labels) and avatars are not content on their
 *    own: they are always there, and a panel of only them would say nothing.
 * 2. The panels and the elements outside any panel form rows: those whose rectangles overlap
 *    vertically. A row that is centred in the frame in the description is centred again with
 *    what is left of it.
 * 3. When the description's content as a whole is centred vertically, what is left of it is
 *    centred vertically again.
 *
 * This module works the shape out; `card-pack.ts` writes it as nodes.
 */

import { placeholders } from './card-expression.ts';
import type { CardElement, CardRect } from './card-spec.ts';

const FRAME = { width: 1920, height: 1080 } as const;

/** How far off centre (frame pixels) still counts as centred. */
const CENTRE_TOLERANCE = 1;

function contains(outer: CardRect, inner: CardRect): boolean {
  return (
    inner.x >= outer.x &&
    inner.y >= outer.y &&
    inner.x + inner.width <= outer.x + outer.width &&
    inner.y + inner.height <= outer.y + outer.height
  );
}

interface Bounds {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

function bounds(rects: readonly CardRect[]): Bounds | null {
  if (rects.length === 0) return null;
  return {
    left: Math.min(...rects.map((r) => r.x)),
    top: Math.min(...rects.map((r) => r.y)),
    right: Math.max(...rects.map((r) => r.x + r.width)),
    bottom: Math.max(...rects.map((r) => r.y + r.height)),
  };
}

/** Whether an element only dresses its panel (see 1. above). */
function decoration(element: CardElement): boolean {
  if (element.type === 'avatar') return true;
  return element.type === 'text' && placeholders(element.text ?? '').length === 0;
}

/** A panel with the elements it holds and its margins, or an element outside any panel. */
export interface ArrangedItem {
  readonly element: CardElement;
  readonly content: readonly CardElement[];
  /** The panel's distances from its edges to its content, top, right, bottom, left. */
  readonly margins: readonly [number, number, number, number] | null;
  /** What decides whether the panel is drawn: the elements that count as its content. */
  readonly counted: readonly CardElement[];
}

export interface ArrangedRow {
  readonly items: readonly ArrangedItem[];
  readonly centred: boolean;
}

export interface Arrangement {
  readonly rows: readonly ArrangedRow[];
  readonly centredVertically: boolean;
}

/** The panels and loose elements of a description, each element in at most one panel. */
function items(elements: readonly CardElement[]): ArrangedItem[] {
  const panels = elements.filter(
    (element) =>
      element.type === 'panel' &&
      !elements.some(
        (other) =>
          other !== element && other.type === 'panel' && contains(other.rect, element.rect),
      ),
  );
  const content = new Map<CardElement, CardElement[]>();
  const order: CardElement[] = [];
  for (const panel of panels) {
    content.set(panel, []);
    order.push(panel);
  }
  for (const element of elements) {
    if (content.has(element)) continue;
    const holder = panels
      .filter((panel) => contains(panel.rect, element.rect))
      .sort((a, b) => a.rect.width * a.rect.height - b.rect.width * b.rect.height)[0];
    if (holder) content.get(holder)!.push(element);
    else {
      content.set(element, []);
      order.push(element);
    }
  }
  return order.map((element) => {
    const held = content.get(element)!;
    const full = bounds(held.map((child) => child.rect));
    const { x, y, width, height } = element.rect;
    const substance = held.filter((child) => !decoration(child));
    return {
      element,
      content: held,
      margins:
        element.type === 'panel' && full !== null
          ? [full.top - y, x + width - full.right, y + height - full.bottom, full.left - x]
          : null,
      counted: substance.length > 0 ? substance : held,
    };
  });
}

/** Groups of items whose rectangles overlap vertically, directly or through others. */
function rowsOf(all: readonly ArrangedItem[]): ArrangedItem[][] {
  const sorted = [...all].sort((a, b) => a.element.rect.y - b.element.rect.y);
  const groups: { bottom: number; items: ArrangedItem[] }[] = [];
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

/** The shape of the closing up of a card of `elements`. */
export function arrange(elements: readonly CardElement[]): Arrangement {
  const all = items(elements);
  const rows = rowsOf(all).map((row): ArrangedRow => {
    const template = bounds(row.map((item) => item.element.rect))!;
    return {
      items: row,
      centred: Math.abs((template.left + template.right) / 2 - FRAME.width / 2) <= CENTRE_TOLERANCE,
    };
  });
  const template = bounds(all.map((item) => item.element.rect))!;
  return {
    rows,
    centredVertically:
      Math.abs((template.top + template.bottom) / 2 - FRAME.height / 2) <= CENTRE_TOLERANCE,
  };
}
