import { cardPack } from './card-pack.ts';
import type { CardLayout } from './card-pack.ts';
import { ACCENT_PARAM, CARD_BACKGROUND } from './card-params.ts';
import { element, motion, rect } from './card-spec.ts';
import type { CardElement } from './card-spec.ts';
import type { StylePackManifest } from '../../types.ts';

/**
 * The classic player card's elements: avatar and name on the left; with the API also the country,
 * level and badges, and on the right the global rank, total pp, four statistics and the plays per
 * month; without it, when the replay was recorded instead. `align` is where the left column's
 * text stands: in the middle of its column, or at its left edge.
 */
export function classicElements(align: 'center' | 'left'): CardElement[] {
  const left = align === 'left';
  const card = left ? rect(110, 200, 1240, 680) : rect(210, 200, 1500, 680);
  const column = { x: card.x + 60, width: left ? 360 : 420 };
  const right = { x: column.x + column.width + (left ? 48 : 60) };
  const rightWidth = card.x + card.width - 60 - right.x;
  const half = (rightWidth - 30) / 2;
  const avatarX = left ? column.x : column.x + (column.width - 220) / 2;
  const online = ['online'] as const;
  const column1 = { align } as const;
  return [
    element('card', 'panel', card, { enter: motion('scale', 0) }),
    element('avatar', 'avatar', rect(avatarX, 250, 220, 220), { enter: motion('scale', 150) }),
    element('name', 'text', rect(column.x, 488, column.width, 80), {
      text: '{player.name}',
      style: { size: 66, weight: 700, colour: 'text', font: 'display', ...column1 },
      enter: motion('rise', 250),
    }),
    element('played', 'text', rect(column.x, 574, column.width, 32), {
      text: 'Replay recorded {player.playedAt}',
      style: { size: 24, ...column1 },
      enter: motion('rise', 330),
      requires: ['offline'],
    }),
    element('country', 'country', rect(column.x, 620, column.width, 40), {
      style: { size: 18, weight: 800, colour: 'text', ...column1 },
      enter: motion('rise', 360),
      requires: online,
    }),
    element('level', 'text', rect(column.x, 676, column.width, 30), {
      text: 'Level {player.level}',
      style: column1,
      enter: motion('rise', 400),
      requires: online,
    }),
    element('badges', 'text', rect(column.x, 714, column.width, 30), {
      text: '{player.badges} badges',
      style: column1,
      enter: motion('rise', 460),
      requires: online,
    }),
    element('global-rank', 'text', rect(right.x, 250, half, 100), {
      text: '{player.globalRank}',
      style: { size: 92, weight: 700, colour: 'text', font: 'display' },
      enter: motion('rise', 350, { countUp: true, duration: 800 }),
      requires: online,
    }),
    element('global-rank-label', 'text', rect(right.x, 352, half, 30), {
      text: 'Global rank',
      enter: motion('rise', 350),
      requires: online,
    }),
    element('total-pp', 'text', rect(right.x + half + 30, 250, half, 100), {
      text: '{player.pp}',
      style: { size: 92, weight: 700, colour: 'text', font: 'display' },
      enter: motion('rise', 430, { countUp: true, duration: 800 }),
      requires: online,
    }),
    element('total-pp-label', 'text', rect(right.x + half + 30, 352, half, 30), {
      text: 'Total performance',
      enter: motion('rise', 430),
      requires: online,
    }),
    element('statistics', 'statGrid', rect(right.x, 410, rightWidth, 96), {
      fields: [
        { label: 'Accuracy', field: 'player.accuracy' },
        { label: 'Play count', field: 'player.playCount' },
        { label: 'Play time', field: 'player.playTime' },
        { label: 'Country rank', field: 'player.countryRank' },
      ],
      style: { size: 36, weight: 700, colour: 'text' },
      enter: motion('rise', 500),
      requires: online,
    }),
    element('play-count', 'playCountGraph', rect(right.x, 530, rightWidth, 300), {
      style: { size: 20 },
      enter: motion('rise', 650),
      requires: online,
    }),
  ];
}

const LAYOUTS: readonly CardLayout[] = [
  { key: 'c', when: "var(--align) == 'center'", elements: classicElements('center') },
  { key: 'l', when: "var(--align) == 'left'", elements: classicElements('left') },
];

/** The classic player card: avatar, name and, with the osu! API, rank, pp, statistics and plays per month. */
export const PLAYER_CARD_CLASSIC: StylePackManifest = cardPack({
  styleId: 'playerCard.classic',
  type: 'playerCard',
  name: 'Classic',
  description: 'The player with their rank, performance, statistics and plays per month.',
  params: [
    {
      key: 'align',
      kind: 'enum',
      label: 'Align',
      default: 'center',
      choices: [
        { value: 'center', label: 'Centred' },
        { value: 'left', label: 'Left' },
      ],
      help: 'Where the name and details stand in the left column.',
    },
    ACCENT_PARAM,
  ],
  natural: 4200,
  background: CARD_BACKGROUND,
  layouts: LAYOUTS,
});
