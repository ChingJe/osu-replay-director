import type { StyleNode } from '../../../types.ts';
import type { PartContext } from '../parts/index.ts';

/** How a look draws a vertical card: its nodes, in the coordinates of the 1080 × 1920 frame. */
export interface VerticalCardDrawing {
  readonly describes: string;
  readonly nodes: (context: PartContext) => StyleNode[];
}
