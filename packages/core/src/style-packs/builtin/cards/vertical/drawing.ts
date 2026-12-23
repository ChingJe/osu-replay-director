import type { StyleNode, StyleParam } from '../../../types.ts';
import type { PartContext } from '../parts/index.ts';

export interface VerticalCardDrawing {
  readonly describes: string;
  /** Options of the results card in this look alone. */
  readonly resultsParams?: readonly StyleParam[];
  readonly nodes: (context: PartContext) => StyleNode[];
}
