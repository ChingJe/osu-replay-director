/** What the code that writes one element of a card hands back, and a node every element shares. */

import type { StyleNode } from '../../types.ts';
import type { CardElement } from './card-spec.ts';

/** What an element adds to the pack: its nodes, and the variables they read. */
export interface ElementParts {
  readonly nodes: StyleNode[];
  readonly vars: Record<string, string>;
}

/**
 * A node as large as the element's rectangle that draws nothing: what a card closes up around,
 * for an element whose own nodes do not cover its rectangle (or draw nothing at all). The id is
 * the element's `key` and `suffix`.
 */
export function boxNode(key: string, element: CardElement, suffix = 'box'): StyleNode {
  const { width, height } = element.rect;
  return { type: 'rect', id: `${key}${suffix}`, x: 0, y: 0, width, height };
}
