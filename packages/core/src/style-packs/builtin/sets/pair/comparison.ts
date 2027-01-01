/** The comparison of two plays: the manifest every look has alike. */

import type { StylePackManifest } from '../../../types.ts';
import { withEdges } from '../../line-edges.ts';
import type { LineEdge } from '../../line-edges.ts';
import { inkText, setManifest } from '../tokens.ts';
import type { SetTokens } from '../token-types.ts';
import { VERTICAL } from '../vertical/geometry.ts';
import { COMPARE_PARAM, COMPARE_VARS, SIDES } from './compare-vars.ts';
import type { PairDrawing } from './drawing.ts';
import { dimmed, isPpOf, sideFailed } from './failed.ts';
import { pairPlace } from './geometry.ts';
import type { PairShape } from './geometry.ts';

export function comparisonStyle(
  tokens: SetTokens,
  drawing: PairDrawing,
  edge: LineEdge | undefined,
  shape: PairShape,
): StylePackManifest {
  const root = SIDES.reduce(
    (nodes, side) =>
      nodes.map((node) => dimmed(node, isPpOf(side), sideFailed(side), drawing.failed.pp)),
    drawing.comparison(tokens, shape),
  );
  const use = { ink: inkText(tokens), own: true };
  const spec = {
    description: drawing.describes[shape].comparison,
    ...pairPlace(drawing.boxes[shape].comparison, shape),
    params: [COMPARE_PARAM],
    vars: { ...COMPARE_VARS, ...drawing.vars?.(shape) },
    root: drawing.bareComparison === true && edge !== undefined ? withEdges(root, edge, use) : root,
  };
  return setManifest(tokens, 'comparison', spec, shape === 'vertical' ? VERTICAL : undefined);
}
