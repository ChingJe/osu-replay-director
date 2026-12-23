/**
 * The cards of vertical videos. The beatmap card stands under the playfield, over the elements of
 * the play, which is why its ground is opaque; the results card has no best scores and no chart of
 * the difficulty.
 */

import type { StylePackManifest, StyleParam } from '../../../types.ts';
import { ACCENT_PARAM } from '../../shared.ts';
import { cardPack } from '../card-pack.ts';
import type { CardTokens } from '../token-types.ts';
import type { VerticalCardDrawing } from './drawing.ts';

const showMods = (help: string): StyleParam => ({
  key: 'showMods',
  kind: 'boolean',
  label: 'Show mods',
  default: true,
  help,
});

const CREDIT_PARAM: StyleParam = {
  key: 'credit',
  kind: 'boolean',
  label: 'Credit',
  default: true,
  help: 'A small "made with osu-replay-director" line in the corner.',
};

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
      showMods('The mods of the play beside the star rating. NM when it has none.'),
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
      showMods('The mods of the play under the grade. NM when it has none.'),
      CREDIT_PARAM,
    ],
    natural: 7000,
    centred: false,
    nodes: drawing.nodes,
  });
}
