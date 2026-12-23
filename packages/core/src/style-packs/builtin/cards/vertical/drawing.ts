import type { StyleNode } from '../../../types.ts';
import type { PartContext } from '../parts/index.ts';

export interface VerticalCardDrawing {
  readonly describes: string;
  readonly nodes: (context: PartContext) => StyleNode[];
}
