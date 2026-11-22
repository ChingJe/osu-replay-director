/**
 * The thumbnail style `Stats panel`: the beatmap's picture with a dark panel down one side that
 * holds the figures (accuracy, pp, combo and the rank on the map) one under another, and the
 * player, the title, the artist, the difficulty and the mods on the other side.
 */

import type { StyleNode, StyleParam } from '../../types.ts';
import { builtinManifest } from '../shared.ts';
import {
  ACCENT_PARAM,
  CONDENSED,
  ROUNDED,
  SHADOW,
  avatar,
  background,
  fitted,
  joinedLine,
  modBadges,
  statusBadge,
  text,
  topOf,
} from './thumbnail-parts.ts';

/** The width of the panel, and how far the content moves when the panel is on the left. */
const PANEL = 460;

const params: StyleParam[] = [
  ACCENT_PARAM,
  {
    key: 'side',
    kind: 'enum',
    label: 'Panel side',
    default: 'right',
    group: 'Panel',
    choices: [
      { value: 'left', label: 'Left' },
      { value: 'right', label: 'Right' },
    ],
  },
  {
    key: 'opacity',
    kind: 'number',
    label: 'Opacity',
    default: 90,
    min: 50,
    max: 100,
    step: 1,
    unit: '%',
    group: 'Panel',
  },
  { key: 'rank', kind: 'boolean', label: 'Rank on map', default: true, group: 'Panel' },
  {
    key: 'avatar',
    kind: 'boolean',
    label: 'Show avatar',
    default: true,
    group: 'Player',
    help: 'Needs the osu! API; a player without a picture gets a disc with their initial.',
  },
];

/** `x` of the content when the panel is on the right, moved when it is on the left. */
const content = (x: number): string => `${x} + var(--shift)`;

/** A text of the content side, `top` from the top of the canvas. */
function body(id: string, top: number, x: number, width: number, spec: Record<string, unknown>) {
  const size = spec.size as number;
  const face = spec.font === ROUNDED ? 'rounded' : 'condensed';
  return text({
    id,
    x: content(x),
    y: topOf(top, size, face),
    align: 'left',
    valign: 'top',
    font: CONDENSED,
    weight: 800,
    colour: '#ffffff',
    ...fitted(width),
    ...spec,
  });
}

/** A figure of the panel: its small label over its value. */
function figure(spec: {
  id: string;
  visible: string;
  label: string;
  value: string;
  size: number;
  height: number;
  weight?: number;
  colour?: string;
  glow?: boolean;
}): StyleNode {
  return {
    type: 'group',
    id: spec.id,
    visible: spec.visible,
    width: 380,
    height: spec.height,
    children: [
      text({
        id: `${spec.id}-label`,
        text: spec.label,
        x: 2,
        y: topOf(0, 22),
        align: 'left',
        valign: 'top',
        font: CONDENSED,
        size: 22,
        weight: 600,
        letterSpacing: 5,
        colour: '#9aa1b1',
      }),
      text({
        id: `${spec.id}-value`,
        text: spec.value,
        x: 0,
        y: topOf(28, spec.size),
        align: 'left',
        valign: 'top',
        font: CONDENSED,
        size: spec.size,
        weight: spec.weight ?? 800,
        colour: spec.colour ?? '#ffffff',
        ...(spec.glow === true ? { glow: { blur: 20, colour: 'var(--accent)', strength: 2 } } : {}),
      }),
    ],
  };
}

/** The figures, one under another; a figure the data lacks leaves no gap. */
function figures(): StyleNode {
  return {
    type: 'group',
    id: 'figures',
    x: "(var(--side) == 'left' ? 42 : 862)",
    y: 56,
    width: 380,
    height: 608,
    layout: { direction: 'column', gap: 0, align: 'start' },
    children: [
      figure({
        id: 'accuracy',
        visible: 'token.acc != null',
        label: 'ACCURACY',
        value: '{token.acc}%',
        size: 72,
        height: 156,
      }),
      figure({
        id: 'performance',
        visible: 'token.pp != null',
        label: 'PERFORMANCE',
        value: '{token.pp}pp',
        size: 88,
        height: 156,
        weight: 900,
        colour: 'var(--accent)',
        glow: true,
      }),
      figure({
        id: 'combo',
        visible: 'token.combo != null',
        label: 'COMBO',
        value: '{token.combo}x',
        size: 72,
        height: 156,
      }),
      figure({
        id: 'rank',
        visible: 'var(--rank) and token.rank != null',
        label: 'RANK ON MAP',
        value: '#{token.rank}',
        size: 72,
        height: 156,
      }),
    ],
  };
}

export const THUMBNAIL_PANEL = builtinManifest({
  styleId: 'thumbnail.panel',
  type: 'thumbnail',
  name: 'Stats panel',
  description:
    'The beatmap’s picture with a dark panel down one side that holds the accuracy, pp, combo and rank, and the player and the title on the other.',
  box: { width: 1280, height: 720, resize: 'scale' },
  place: { x: 0, y: 0 },
  params,
  vars: { shift: `var(--side) == 'left' ? ${PANEL} : 0` },
  root: [
    background({ src: 'beatmap.background', dim: '0.25', blur: '0', scale: '1.08' }),
    {
      type: 'rect',
      id: 'panel',
      x: `var(--side) == 'left' ? 0 : ${1280 - PANEL}`,
      y: 0,
      width: PANEL,
      height: 720,
      fill: 'alpha(#0b0e16, var(--opacity) / 100)',
    },
    {
      type: 'rect',
      id: 'stripe',
      x: `var(--side) == 'left' ? ${PANEL - 8} : ${1280 - PANEL}`,
      y: 0,
      width: 8,
      height: 720,
      fill: 'var(--accent)',
    },
    avatar({
      visible: 'var(--avatar) and token.player != null',
      x: content(56),
      y: 52,
      size: 140,
      radius: 28,
      ring: 5,
    }),
    body('player', 66, 220, 580, {
      visible: 'token.player != null',
      text: '{token.player}',
      x: `var(--avatar) ? ${content(220)} : ${content(56)}`,
      font: ROUNDED,
      size: 66,
      // As far as the panel's other side, less a margin: with the avatar the name starts further in.
      width: 'var(--avatar) ? 550 : 714',
      maxWidth: 'var(--avatar) ? 550 : 714',
      shadow: SHADOW,
    }),
    statusBadge({
      visible: 'status.top != null',
      x: `var(--avatar) ? ${content(224)} : ${content(60)}`,
      y: 152,
      h: 46,
    }),
    body('title', 446, 52, 740, {
      text: '{token.title}',
      size: 84,
      weight: 900,
      shadow: { y: 6, blur: 20, colour: 'alpha(#000000, 0.6)' },
    }),
    body('artist', 548, 56, 720, {
      text: "{token.artist ?? ''}",
      size: 34,
      weight: 600,
      colour: '#e0e5ee',
    }),
    body('diff', 592, 56, 720, {
      text: joinedLine(
        [
          { token: 'diff', before: '[', after: ']' },
          { token: 'stars', after: '★' },
        ],
        '  ·  ',
      ),
      size: 34,
      weight: 700,
      colour: 'var(--accent)',
    }),
    ...modBadges({
      visible: 'true',
      filled: 'true',
      x: content(56),
      y: 648,
      width: 600,
      h: 44,
      align: 'start',
    }),
    figures(),
  ],
});
