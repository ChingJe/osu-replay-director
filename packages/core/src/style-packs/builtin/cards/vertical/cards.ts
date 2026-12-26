import type { StylePackManifest } from '../../../types.ts';
import { ACCENT_PARAM, CREDIT_PARAM, showModsParam } from '../../shared.ts';
import { GEM_FACETS_PARAM } from '../../gem-draw.ts';
import { cardPack } from '../card-pack.ts';
import type { CardTokens } from '../token-types.ts';
import type { VerticalCardDrawing } from './drawing.ts';

export function verticalBeatmapCard(
  tokens: CardTokens,
  drawing: VerticalCardDrawing,
): StylePackManifest {
  return cardPack({
    tokens,
    type: 'beatmapCard',
    kind: 'beatmapCard',
    vertical: true,
    description: drawing.describes,
    params: [
      ACCENT_PARAM,
      showModsParam('The mods of the play beside the star rating. NM when it has none.'),
    ],
    natural: 4500,
    centred: false,
    nodes: drawing.nodes,
  });
}

export function verticalResultsCard(
  tokens: CardTokens,
  drawing: VerticalCardDrawing,
): StylePackManifest {
  return cardPack({
    tokens,
    type: 'results',
    kind: 'results',
    vertical: true,
    description: drawing.describes,
    params: [
      ACCENT_PARAM,
      showModsParam('The mods of the play under the grade. NM when it has none.'),
      ...(drawing.gems === true ? [GEM_FACETS_PARAM] : []),
      CREDIT_PARAM,
    ],
    natural: 7000,
    centred: false,
    nodes: drawing.nodes,
  });
}
