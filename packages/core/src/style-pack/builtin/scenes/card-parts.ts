/** What the code that writes one element of a card hands back. */

import type { StyleNode } from '../../types.ts';

/** What an element adds to the pack: its nodes, and the variables they read. */
export interface ElementParts {
  readonly nodes: StyleNode[];
  readonly vars: Record<string, string>;
}
