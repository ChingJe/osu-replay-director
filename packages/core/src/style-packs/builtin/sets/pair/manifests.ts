import type { StylePackManifest } from '../../../types.ts';
import type { SetTokens } from '../token-types.ts';
import type { PairTokens } from '../variant-token-types.ts';
import { pairFigures, pairPlayer, pairSong } from './around.ts';
import { blockPairDrawing } from './blocks.ts';
import { comparisonStyle } from './comparison.ts';
import type { PairDrawing } from './drawing.ts';
import { gemPairDrawing } from './gems.ts';
import { linePairDrawing } from './lines.ts';
import { plainDrawing } from './plain.ts';
import { bracketPairDrawing } from './brackets.ts';
import { sheetPairDrawing } from './sheets.ts';
import { slantPairDrawing } from './slants.ts';

function drawingOf({ shape }: PairTokens): PairDrawing {
  switch (shape.kind) {
    case 'plain':
      return plainDrawing(shape);
    case 'blocks':
      return blockPairDrawing(shape);
    case 'lines':
      return linePairDrawing(shape);
    case 'slants':
      return slantPairDrawing(shape);
    case 'brackets':
      return bracketPairDrawing(shape);
    case 'sheets':
      return sheetPairDrawing(shape);
    case 'gems':
      return gemPairDrawing(shape);
  }
}

/** The styles of a look for videos of two plays, those of either shape. */
export function pairManifests(tokens: SetTokens, pair: PairTokens): StylePackManifest[] {
  const drawing = drawingOf(pair);
  return (['horizontal', 'vertical'] as const).flatMap((shape) => [
    comparisonStyle(tokens, drawing, pair.edge, shape),
    ...[pairPlayer, pairFigures, pairSong].map((style) => style(tokens, drawing, pair.edge, shape)),
  ]);
}
