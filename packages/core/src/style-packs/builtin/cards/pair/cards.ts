import type { FrameShape } from '../../../../styles/reference-frame.ts';
import type { StylePackManifest } from '../../../types.ts';
import { countryAsParam } from '../../flag-draw.ts';
import { COMPARE_PARAM } from '../../sets/pair/compare-vars.ts';
import { ACCENT_PARAM, CREDIT_PARAM, showModsParam } from '../../shared.ts';
import { cardPack } from '../card-pack.ts';
import type { CardTokens } from '../token-types.ts';
import type { VerticalCardDrawing } from '../vertical/drawing.ts';
import { compareResults } from './compared.ts';

const shaped = (shape: FrameShape) => (shape === 'vertical' ? { vertical: true as const } : {});

const MODS_OF_BOTH = showModsParam('The mods of each play by its player. NM when it has none.');

/** The card of the beatmap and the two players in the look of `tokens`. */
export function pairBeatmapCard(
  tokens: CardTokens,
  drawing: VerticalCardDrawing,
  shape: FrameShape,
): StylePackManifest {
  return cardPack({
    tokens,
    type: 'beatmapCard',
    kind: 'beatmapCard',
    plays: 2,
    ...shaped(shape),
    description: drawing.describes,
    params: [ACCENT_PARAM, MODS_OF_BOTH, countryAsParam('flag')],
    natural: 4500,
    centred: false,
    nodes: drawing.nodes,
  });
}

/** The card of the results of two plays in the look of `tokens`. */
export function pairResultsCard(
  tokens: CardTokens,
  drawing: VerticalCardDrawing,
  shape: FrameShape,
): StylePackManifest {
  return cardPack({
    tokens,
    type: 'results',
    kind: 'results',
    plays: 2,
    ...shaped(shape),
    description: drawing.describes,
    params: [ACCENT_PARAM, COMPARE_PARAM, MODS_OF_BOTH, CREDIT_PARAM],
    natural: 7000,
    centred: false,
    nodes: (context) => {
      compareResults(context.tests);
      return drawing.nodes(context);
    },
  });
}
