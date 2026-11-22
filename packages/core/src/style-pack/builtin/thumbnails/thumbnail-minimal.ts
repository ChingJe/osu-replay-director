/**
 * The thumbnail style `Minimal`: the beatmap's picture dimmed and blurred, with everything
 * centred over it: the player's avatar and name, the title large, the artist and difficulty,
 * a short divider, a line of accuracy, pp and status, and the mods outlined.
 */

import type { StyleNode, StyleParam } from '../../types.ts';
import { builtinManifest } from '../shared.ts';
import {
  ACCENT_PARAM,
  ROUNDED,
  SHADOW,
  avatar,
  background,
  fitted,
  joinedLine,
  modBadges,
  text,
  topOf,
} from './thumbnail-parts.ts';

const params: StyleParam[] = [
  ACCENT_PARAM,
  {
    key: 'dim',
    kind: 'number',
    label: 'Dim',
    default: 62,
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
    default: 8,
    min: 0,
    max: 30,
    step: 1,
    unit: 'px',
    group: 'Background',
  },
  {
    key: 'avatar',
    kind: 'boolean',
    label: 'Show avatar',
    default: true,
    group: 'Layout',
    help: 'Needs the osu! API; a player without a picture gets a disc with their initial.',
  },
  { key: 'divider', kind: 'boolean', label: 'Divider', default: true, group: 'Layout' },
  {
    key: 'mods',
    kind: 'enum',
    label: 'Mods',
    default: 'outline',
    group: 'Layout',
    choices: [
      { value: 'outline', label: 'Outline' },
      { value: 'off', label: 'Off' },
    ],
  },
];

/** A line of text across the middle of the canvas, `top` from the top. */
function line(id: string, top: number, spec: Record<string, unknown>): StyleNode {
  const size = spec.size as number;
  return text({
    id,
    x: 140,
    y: topOf(top, size, 'rounded'),
    align: 'center',
    valign: 'top',
    font: ROUNDED,
    weight: 800,
    colour: '#ffffff',
    ...fitted(1000),
    ...spec,
  });
}

/**
 * The line of accuracy, pp and status: each present figure, with a dot between neighbours. (The
 * dots stand in for spaces around a dot: a row of texts keeps no space at their ends.)
 */
function figures(): StyleNode {
  const size = 50;
  const piece = (id: string, expression: string, visible: string): StyleNode =>
    text({
      id,
      visible,
      text: expression,
      x: 0,
      y: topOf(0, size, 'rounded'),
      align: 'left',
      valign: 'top',
      font: ROUNDED,
      size,
      weight: 800,
      colour: '#ffffff',
      shadow: SHADOW,
    });
  const dot = (id: string, visible: string): StyleNode => piece(id, '·', visible);
  return {
    type: 'group',
    id: 'stats',
    x: 140,
    y: 446,
    width: 1000,
    height: 56,
    layout: { direction: 'row', gap: 37.5, align: 'center' },
    children: [
      piece('acc', '{token.acc}%', 'token.acc != null'),
      dot('dot-acc', 'token.acc != null and (token.pp != null or status.top != null)'),
      piece('pp', '{token.pp}pp', 'token.pp != null'),
      dot('dot-pp', 'token.pp != null and status.top != null'),
      piece('status', '{status.top}', 'status.top != null'),
    ],
  };
}

export const THUMBNAIL_MINIMAL = builtinManifest({
  styleId: 'thumbnail.minimal',
  type: 'thumbnail',
  name: 'Minimal',
  description:
    'The beatmap’s picture dimmed and blurred, with the player, the title, the artist and the figures centred over it.',
  box: { width: 1280, height: 720, resize: 'scale' },
  place: { x: 0, y: 0 },
  params,
  vars: { scale: '1.04 * (var(--blur) > 0 ? 1 + var(--blur) * 0.012 : 1)' },
  root: [
    background({
      src: 'beatmap.background',
      dim: 'var(--dim) / 100',
      blur: 'var(--blur)',
      scale: 'var(--scale)',
    }),
    avatar({
      visible: 'var(--avatar) and token.player != null',
      x: 604,
      y: 70,
      size: 72,
      radius: 36,
      ring: 3,
    }),
    line('player', 160, {
      visible: 'token.player != null',
      text: '{token.player}',
      size: 34,
      weight: 600,
      uppercase: true,
      letterSpacing: 10,
      colour: 'var(--accent)',
    }),
    line('title', 212, {
      text: '{token.title}',
      ...fitted(1160),
      x: 60,
      size: 100,
      shadow: { y: 2, blur: 24, colour: 'alpha(#000000, 0.6)' },
    }),
    line('artist', 342, {
      text: joinedLine([{ token: 'artist' }, { token: 'diff', before: '[', after: ']' }], '  ·  '),
      size: 36,
      weight: 600,
      colour: '#d8dde8',
    }),
    {
      type: 'rect',
      id: 'divider',
      visible: 'var(--divider)',
      x: 590,
      y: 418,
      width: 100,
      height: 4,
      radius: 2,
      fill: 'var(--accent)',
    },
    figures(),
    ...modBadges({
      visible: "var(--mods) == 'outline'",
      filled: 'false',
      x: 140,
      y: 532,
      width: 1000,
      h: 40,
      align: 'center',
    }),
  ],
});
