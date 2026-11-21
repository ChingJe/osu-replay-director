import { cardPack } from './card-pack.ts';
import type { CardLayout } from './card-pack.ts';
import { ACCENT_PARAM, CARD_BACKGROUND } from './card-params.ts';
import { element, motion, rect } from './card-spec.ts';
import type { CardElement } from './card-spec.ts';
import type { StylePackManifest } from '../../types.ts';

/**
 * The classic beatmap card: title and artist, the star rating, difficulty name, mods and mapper,
 * the BPM, length and max combo as heard with the mods, with the API the website's favourites,
 * plays and ranked date, and the difficulty values as bars. `align` is how the card is laid
 * out: in the middle of the frame, or at its left.
 */
export function classicBeatmapElements(align: 'center' | 'left'): CardElement[] {
  const left = align === 'left';
  const card = left ? rect(110, 200, 1160, 680) : rect(210, 200, 1500, 680);
  const barsWidth = left ? 400 : 500;
  const x = card.x + 60;
  const barsX = card.x + card.width - 60 - barsWidth;
  const factsWidth = barsX - (left ? 40 : 56) - x;
  return [
    element('card', 'panel', card, { enter: motion('scale', 0) }),
    element('title', 'text', rect(x, 250, card.width - 120, 90), {
      text: '{beatmap.title}',
      style: { size: 76, weight: 800, colour: 'text', font: 'display' },
      reserves: true,
      enter: motion('rise', 200),
    }),
    element('artist', 'text', rect(x, 342, card.width - 120, 44), {
      text: '{beatmap.artist}',
      style: { size: 34 },
      reserves: true,
      enter: motion('rise', 280),
    }),
    element('stars', 'text', rect(x, 416, 170, 48), {
      text: '★ {beatmap.stars}',
      style: { size: 30, weight: 800, colour: 'stars' },
      enter: motion('rise', 360),
    }),
    element('version', 'text', rect(x + 190, 416, factsWidth - 190, 48), {
      text: '{beatmap.version}',
      style: { size: 34, weight: 600, colour: 'text' },
      reserves: true,
      enter: motion('rise', 360),
    }),
    element('mods', 'modBadges', rect(x, 480, factsWidth, 40), {
      style: { size: 24, weight: 800, colour: 'text' },
      enter: motion('rise', 380),
    }),
    element('mapper', 'text', rect(x, 540, factsWidth, 40), {
      text: 'mapped by {beatmap.creator}',
      style: { size: 26 },
      enter: motion('rise', 420),
    }),
    element('facts', 'statGrid', rect(x, 600, factsWidth, 96), {
      fields: [
        { label: 'BPM', field: 'beatmap.bpm' },
        { label: 'Length', field: 'beatmap.length' },
        { label: 'Max combo', field: 'beatmap.maxCombo' },
      ],
      style: { size: 34, weight: 700, colour: 'text' },
      enter: motion('rise', 500),
    }),
    element('website', 'statGrid', rect(x, 714, factsWidth, 96), {
      fields: [
        { label: 'Favourites', field: 'beatmap.favourites' },
        { label: 'Plays', field: 'beatmap.playCount' },
        { label: 'Ranked', field: 'beatmap.rankedDate' },
      ],
      style: { size: 34, weight: 700, colour: 'text' },
      enter: motion('rise', 650),
      requires: ['online'],
    }),
    element('difficulty', 'difficultyBars', rect(barsX, 416, barsWidth, 394), {
      style: { size: 30, weight: 700, colour: 'accent' },
      enter: motion('slide', 450),
    }),
  ];
}

const LAYOUTS: readonly CardLayout[] = [
  { key: 'c', when: "var(--align) == 'center'", elements: classicBeatmapElements('center') },
  { key: 'l', when: "var(--align) == 'left'", elements: classicBeatmapElements('left') },
];

/** The classic beatmap card: title, artist, stars, mods, mapper, tempo, length and the difficulty bars. */
export const BEATMAP_CARD_CLASSIC: StylePackManifest = cardPack({
  styleId: 'beatmapCard.classic',
  type: 'beatmapCard',
  name: 'Classic',
  description: 'The beatmap with its stars, mods, tempo, website statistics and difficulty bars.',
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
      help: 'Whether the card stands in the middle of the frame or at its left.',
    },
    ACCENT_PARAM,
  ],
  natural: 3800,
  background: CARD_BACKGROUND,
  layouts: LAYOUTS,
});
