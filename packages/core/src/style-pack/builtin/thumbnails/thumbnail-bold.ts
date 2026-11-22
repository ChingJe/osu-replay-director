/**
 * The thumbnail style `Bold`: the beatmap's picture dimmed under a dark band, the title large
 * in condensed capitals on the band with the artist, the difficulty and the mods under it, the
 * player (avatar, name, status badge) at the top left and the pp in large type at the top right.
 * It reads only what a thumbnail may read (the tokens, the status and the two pictures), so its
 * look does not follow the video's theme: the fonts are the ones the application ships and the
 * only colour that follows the theme is the accent.
 */

import type { StyleNode, StyleParam } from '../../types.ts';
import { builtinManifest } from '../shared.ts';
import {
  ACCENT_PARAM,
  CONDENSED,
  LINE_TOP,
  ROUNDED,
  ROUNDED_LINE_TOP,
  SHADOW,
  avatar,
  background,
  fitted,
  joinedLine,
  modBadges,
  statusBadge,
  text,
} from './thumbnail-parts.ts';

const params: StyleParam[] = [
  ACCENT_PARAM,
  {
    key: 'bg',
    kind: 'enum',
    label: 'Background',
    default: 'beatmap',
    group: 'Background',
    choices: [
      { value: 'beatmap', label: 'Beatmap picture' },
      { value: 'custom', label: 'Custom image' },
    ],
  },
  {
    key: 'image',
    kind: 'asset',
    label: 'Image',
    default: '',
    group: 'Background',
    types: ['png', 'jpeg', 'webp'],
    enabledIf: "var(--bg) == 'custom'",
    help: 'A picture of the library; the beatmap’s own is used until one is chosen.',
  },
  {
    key: 'dim',
    kind: 'number',
    label: 'Dim',
    default: 30,
    min: 0,
    max: 90,
    step: 1,
    unit: '%',
    group: 'Background',
  },
  {
    key: 'blur',
    kind: 'number',
    label: 'Blur',
    default: 0,
    min: 0,
    max: 30,
    step: 1,
    unit: 'px',
    group: 'Background',
  },
  {
    key: 'zoom',
    kind: 'number',
    label: 'Zoom',
    default: 100,
    min: 100,
    max: 160,
    step: 1,
    unit: '%',
    group: 'Background',
  },
  {
    key: 'titleSize',
    kind: 'number',
    label: 'Title size',
    default: 104,
    min: 60,
    max: 140,
    step: 1,
    unit: 'px',
    group: 'Title',
    help: 'A long title is made smaller to fit the width.',
  },
  { key: 'upper', kind: 'boolean', label: 'Uppercase', default: true, group: 'Title' },
  {
    key: 'big',
    kind: 'enum',
    label: 'Big number',
    default: 'pp',
    group: 'Numbers',
    choices: [
      { value: 'pp', label: 'pp' },
      { value: 'acc', label: 'Accuracy' },
      { value: 'none', label: 'None' },
    ],
    help: 'The other one is written smaller under it.',
  },
  {
    key: 'avatar',
    kind: 'boolean',
    label: 'Show avatar',
    default: true,
    group: 'Player',
    help: 'Needs the osu! API; a player without a picture gets a disc with their initial.',
  },
  { key: 'player', kind: 'boolean', label: 'Show player', default: true, group: 'Player' },
  {
    key: 'badge',
    kind: 'enum',
    label: 'Status badge',
    default: 'auto',
    group: 'Player',
    choices: [
      { value: 'auto', label: 'Auto' },
      { value: 'off', label: 'Off' },
    ],
    help: 'Auto says the most notable fact: #1 on the map, then a new top play, then FC or the misses.',
  },
  {
    key: 'mods',
    kind: 'enum',
    label: 'Mods',
    default: 'filled',
    group: 'Mods',
    choices: [
      { value: 'filled', label: 'Filled' },
      { value: 'outline', label: 'Outline' },
      { value: 'off', label: 'Off' },
    ],
  },
];

/** The picture under everything: the beatmap's (or a chosen one), dimmed, with a vignette. */
function picture(): StyleNode {
  const chosen = "var(--bg) == 'custom' and var(--image) != null";
  return background({
    src: `${chosen} ? var(--image) : beatmap.background`,
    dim: 'var(--dim) / 100',
    blur: 'var(--blur)',
    scale: 'var(--scale)',
  });
}

/** One of the two big numbers: the pp (large, in a glowing gradient) or the accuracy (smaller). */
function numbers(): StyleNode[] {
  const which = (one: string): string => `var(--big) == '${one}'`;
  const big: Record<string, unknown> = {
    x: 640,
    y: 18 - LINE_TOP * 180,
    width: 600,
    align: 'right',
    font: CONDENSED,
    size: 180,
    weight: 900,
    colour: 'linear-gradient(180deg, #ffffff 15%, var(--accent) 100%)',
    glow: { blur: 34, colour: 'var(--accent)', strength: 2 },
    ...fitted(600),
  };
  const small: Record<string, unknown> = {
    x: 740,
    y: 222 - LINE_TOP * 84,
    width: 500,
    align: 'right',
    size: 84,
    weight: 800,
    font: CONDENSED,
    shadow: SHADOW,
    colour: '#ffffff',
  };
  return [
    text({
      id: 'pp-big',
      visible: `${which('pp')} and token.pp != null`,
      text: '{token.pp}pp',
      ...big,
    }),
    text({
      id: 'acc-big',
      visible: `${which('acc')} and token.acc != null`,
      text: '{token.acc}%',
      ...big,
    }),
    text({
      id: 'acc-small',
      visible: `${which('pp')} and token.acc != null`,
      text: '{token.acc}%',
      ...small,
    }),
    text({
      id: 'pp-small',
      visible: `${which('acc')} and token.pp != null`,
      text: '{token.pp}pp',
      ...small,
    }),
  ];
}

export const THUMBNAIL_BOLD = builtinManifest({
  styleId: 'thumbnail.bold',
  type: 'thumbnail',
  name: 'Bold',
  description:
    'The beatmap’s picture under a dark band with the title in large condensed capitals, the player at the top left and the pp at the top right.',
  box: { width: 1280, height: 720, resize: 'scale' },
  place: { x: 0, y: 0 },
  params,
  vars: { scale: '(var(--zoom) / 100) * (var(--blur) > 0 ? 1 + var(--blur) * 0.012 : 1)' },
  root: [
    picture(),
    { type: 'rect', id: 'band', x: 0, y: 470, width: 1280, height: 250, fill: '#0b0e16db' },
    { type: 'rect', id: 'stripe', x: 0, y: 462, width: 1280, height: 8, fill: 'var(--accent)' },
    text({
      id: 'title',
      text: '{token.title}',
      x: 44,
      y: `480 - ${LINE_TOP} * var(--titleSize)`,
      align: 'left',
      valign: 'top',
      font: CONDENSED,
      size: 'var(--titleSize)',
      weight: 900,
      uppercase: 'var(--upper)',
      colour: '#ffffff',
      shadow: { y: 6, blur: 14, colour: 'alpha(#000000, 0.6)' },
      ...fitted(1190),
    }),
    text({
      id: 'artist',
      text: joinedLine(
        [
          { token: 'artist' },
          { token: 'diff', before: '[', after: ']' },
          { token: 'stars', after: '★' },
        ],
        '  ·  ',
      ),
      x: 48,
      y: 596 - LINE_TOP * 38,
      align: 'left',
      valign: 'top',
      font: CONDENSED,
      size: 38,
      weight: 600,
      colour: '#d3d9e6',
      ...fitted(1100),
    }),
    ...modBadges({
      visible: "var(--mods) != 'off'",
      filled: "var(--mods) == 'filled'",
      x: 48,
      y: 650,
      width: 600,
      h: 46,
      align: 'start',
    }),
    avatar({
      visible: 'var(--avatar) and token.player != null',
      x: 44,
      y: 40,
      size: 128,
      radius: 64,
      ring: 6,
    }),
    text({
      id: 'player',
      visible: 'var(--player) and token.player != null',
      text: '{token.player}',
      x: 'var(--avatar) ? 190 : 44',
      y: 50 - ROUNDED_LINE_TOP * 60,
      align: 'left',
      valign: 'top',
      font: ROUNDED,
      size: 60,
      weight: 800,
      colour: '#ffffff',
      shadow: SHADOW,
      ...fitted(560),
    }),
    statusBadge({
      visible: "var(--badge) == 'auto' and status.top != null and var(--player)",
      x: 194,
      y: 128,
      h: 46,
    }),
    ...numbers(),
  ],
});
