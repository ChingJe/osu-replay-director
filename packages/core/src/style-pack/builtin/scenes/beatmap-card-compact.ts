import { cardPack } from './card-pack.ts';
import { ACCENT_PARAM, FLAT_BACKGROUND } from './card-params.ts';
import { element, motion, rect } from './card-spec.ts';
import type { CardElement } from './card-spec.ts';
import type { StylePackManifest } from '../../types.ts';

/** A value in the theme's numbers font. */
const FIGURE = { size: 32, weight: 600, colour: 'text', font: 'numbers' } as const;

/**
 * The compact beatmap card: title, artist, star rating, difficulty, mods and mapper, then rows of
 * figures: BPM, length and max combo as heard; CS, AR, OD and HP (parameter `difficulty`); with
 * the API the website's favourites, plays and ranked date (parameter `website`).
 */
export function compactBeatmapElements(): CardElement[] {
  const x = 410;
  const width = 1100;
  return [
    element('card', 'panel', rect(360, 240, 1200, 600), { enter: motion('scale', 0) }),
    element('title', 'text', rect(x, 280, width, 76), {
      text: '{beatmap.title}',
      style: { size: 60, weight: 600, colour: 'text', font: 'display' },
      reserves: true,
      enter: motion('slide', 160),
    }),
    element('artist', 'text', rect(x, 356, width, 40), {
      text: '{beatmap.artist}',
      style: { size: 28 },
      reserves: true,
      enter: motion('slide', 220),
    }),
    element('stars', 'text', rect(x, 412, 150, 40), {
      text: '★ {beatmap.stars}',
      style: { size: 24, weight: 700, colour: 'stars', font: 'numbers' },
      enter: motion('slide', 280),
    }),
    element('version', 'text', rect(x + 166, 412, 560, 40), {
      text: '{beatmap.version}',
      style: { size: 28, weight: 600, colour: 'text' },
      reserves: true,
      enter: motion('slide', 280),
    }),
    element('mods', 'modBadges', rect(x + 740, 412, 360, 40), {
      style: { size: 20, weight: 800, colour: 'text', align: 'right' },
      enter: motion('slide', 300),
    }),
    element('mapper', 'text', rect(x, 460, width, 32), {
      text: 'mapped by {beatmap.creator}',
      style: { size: 20 },
      enter: motion('slide', 320),
    }),
    element('facts', 'statGrid', rect(x, 512, width, 88), {
      fields: [
        { label: 'BPM', field: 'beatmap.bpm' },
        { label: 'Length', field: 'beatmap.length' },
        { label: 'Max combo', field: 'beatmap.maxCombo' },
      ],
      style: FIGURE,
      enter: motion('rise', 420),
    }),
    element('difficulty', 'statGrid', rect(x, 612, width, 88), {
      fields: [
        { label: 'CS', field: 'beatmap.cs' },
        { label: 'AR', field: 'beatmap.ar' },
        { label: 'OD', field: 'beatmap.od' },
        { label: 'HP', field: 'beatmap.hp' },
      ],
      style: FIGURE,
      enter: motion('rise', 520),
      option: 'difficulty',
    }),
    element('website', 'statGrid', rect(x, 712, width, 88), {
      fields: [
        { label: 'Favourites', field: 'beatmap.favourites' },
        { label: 'Plays', field: 'beatmap.playCount' },
        { label: 'Ranked', field: 'beatmap.rankedDate' },
      ],
      style: FIGURE,
      enter: motion('rise', 620),
      requires: ['online'],
      option: 'website',
    }),
  ];
}

/** The compact beatmap card: a flat card with rows of figures, the difficulty and website rows as options. */
export const BEATMAP_CARD_COMPACT: StylePackManifest = cardPack({
  styleId: 'beatmapCard.compact',
  type: 'beatmapCard',
  name: 'Compact',
  description: 'The beatmap in a flat card with rows of figures.',
  params: [
    {
      key: 'difficulty',
      kind: 'boolean',
      label: 'CS, AR, OD, HP',
      default: true,
      help: 'The difficulty values of the beatmap.',
    },
    {
      key: 'website',
      kind: 'boolean',
      label: 'Website statistics',
      default: true,
      help: 'Favourites, plays and ranked date (osu! API).',
    },
    ACCENT_PARAM,
  ],
  natural: 3600,
  background: FLAT_BACKGROUND,
  layouts: [{ key: 'c', elements: compactBeatmapElements() }],
});
