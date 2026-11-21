import { cardPack } from './card-pack.ts';
import { ACCENT_PARAM, FLAT_BACKGROUND } from './card-params.ts';
import { element, motion, rect } from './card-spec.ts';
import type { CardElement } from './card-spec.ts';
import type { StylePackManifest } from '../../types.ts';

/** A value in the theme's numbers font. */
const FIGURE = { size: 32, weight: 600, colour: 'text', font: 'numbers' } as const;

/**
 * The compact player card: the avatar beside the name, with the API the country and four
 * statistics in a row (parameter `stats`) and the plays per month across the bottom (parameter
 * `playCount`); without it, when the replay was recorded.
 */
export function compactElements(): CardElement[] {
  const x = 650;
  const width = 860;
  const online = ['online'] as const;
  return [
    element('card', 'panel', rect(360, 290, 1200, 500), { enter: motion('scale', 0) }),
    element('avatar', 'avatar', rect(410, 340, 200, 200), { enter: motion('scale', 150) }),
    element('name', 'text', rect(x, 344, width, 80), {
      text: '{player.name}',
      style: { size: 64, weight: 600, colour: 'text', font: 'display' },
      enter: motion('slide', 220),
    }),
    element('played', 'text', rect(x, 432, width, 32), {
      text: 'Replay recorded {player.playedAt}',
      style: { size: 22 },
      enter: motion('slide', 300),
      requires: ['offline'],
    }),
    element('country', 'country', rect(x, 434, 120, 34), {
      style: { size: 16, weight: 800, colour: 'text' },
      enter: motion('slide', 300),
      requires: online,
    }),
    element('statistics', 'statGrid', rect(x, 490, width, 96), {
      fields: [
        { label: 'Global rank', field: 'player.globalRank' },
        { label: 'Performance', field: 'player.pp' },
        { label: 'Accuracy', field: 'player.accuracy' },
        { label: 'Play count', field: 'player.playCount' },
      ],
      style: FIGURE,
      enter: motion('rise', 420, { countUp: true, duration: 700 }),
      requires: online,
      option: 'stats',
    }),
    element('play-count', 'playCountGraph', rect(410, 620, 1100, 120), {
      style: { size: 16 },
      enter: motion('rise', 560),
      requires: online,
      option: 'playCount',
    }),
  ];
}

/** The compact player card: the avatar beside the name, with statistics and plays per month as options. */
export const PLAYER_CARD_COMPACT: StylePackManifest = cardPack({
  styleId: 'playerCard.compact',
  type: 'playerCard',
  name: 'Compact',
  description: 'The player in a flat card, with optional statistics and plays per month.',
  params: [
    {
      key: 'stats',
      kind: 'boolean',
      label: 'Stats',
      default: true,
      help: 'Global rank, pp, accuracy and play count (osu! API).',
    },
    {
      key: 'playCount',
      kind: 'boolean',
      label: 'Play count',
      default: false,
      help: 'Plays per month (osu! API).',
    },
    ACCENT_PARAM,
  ],
  natural: 3800,
  background: FLAT_BACKGROUND,
  layouts: [{ key: 'c', elements: compactElements() }],
});
