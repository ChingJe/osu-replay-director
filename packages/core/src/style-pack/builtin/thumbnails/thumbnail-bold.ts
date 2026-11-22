/**
 * The thumbnail style `Bold`: the beatmap's picture dimmed under a dark band, the title large
 * in condensed capitals on the band with the artist, the difficulty and the mods under it, the
 * player (avatar, name, status badge) at the top left and the pp in large type at the top right.
 * It reads only what a thumbnail may read (the tokens, the status and the two pictures), so its
 * look does not follow the video's theme: the fonts are the ones the application ships and the
 * only colour that follows the theme is the accent.
 */

import type { StyleNode, StyleParam } from '../../types.ts';
import { PLACEHOLDER_TONES, builtinManifest } from '../shared.ts';

const CONDENSED = 'saira-semi-condensed';
const ROUNDED = 'nunito';
/** The colours of the status badge by the kind of fact it says: its two ends, then its text. */
const STATUS: readonly (readonly [string, string, string, string])[] = [
  ['first', '#ffd76a', '#ffad33', '#3a2400'],
  ['topPlay', 'var(--accent)', 'var(--accent)', '#08131d'],
  ['fc', '#6be39a', '#3fbf74', '#062413'],
  ['miss', '#ff6b7a', '#e0485a', '#ffffff'],
];
/** The mod badges' colours by kind of mod. */
const MOD_COLOURS: readonly (readonly [readonly string[], string])[] = [
  [['HD'], '#ffd36e'],
  [['FL'], '#b9c0cc'],
  [['HR'], '#ff8a7a'],
  [['DT', 'NC'], '#c79bff'],
  [['EZ', 'NF', 'HT'], '#8fe3a5'],
  [['SO', 'RX', 'AP'], '#8ccfff'],
];
const OTHER_MOD = '#9aa1b1';
const NO_MOD = '#5b6374';
const SHADOW = { y: 4, blur: 14, colour: 'alpha(#000000, 0.6)' } as const;
/** The distance from one line of a text to the next, in sizes of the text. */
const LINE_PITCH = 1.12;
/**
 * How far below the top of its box, in sizes of the text, a line of text that hangs from its top
 * starts in the renderer, compared with the Canvas 2D `top` baseline the thumbnails were drawn
 * with: the boxes are moved up by it so that the letters stay where they were drawn.
 * `ROUNDED_LINE_TOP` is the same for the rounded face.
 */
const LINE_TOP = 0.155;
const ROUNDED_LINE_TOP = 0.217;

const params: StyleParam[] = [
  {
    key: 'accent',
    kind: 'colour',
    label: 'Accent',
    default: 'accent',
    help: 'The theme accent follows the project theme (the thumbnail shares it). A custom colour keeps its own.',
  },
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
function background(): StyleNode {
  const chosen = "var(--bg) == 'custom' and var(--image) != null";
  return {
    type: 'group',
    id: 'background',
    x: 0,
    y: 0,
    width: 1280,
    height: 720,
    clip: true,
    children: [
      {
        type: 'rect',
        id: 'fallback',
        width: 1280,
        height: 720,
        fill: 'linear-gradient(180deg, #1d2333, #0b0e16)',
      },
      {
        // Blurred, the picture's edge fades to nothing: it is made larger so that the edge is
        // outside the frame.
        type: 'image',
        id: 'picture',
        src: `${chosen} ? var(--image) : beatmap.background`,
        fit: 'cover',
        x: 'box.width / 2 - box.width * var(--scale) / 2',
        y: 'box.height / 2 - box.height * var(--scale) / 2',
        width: 'box.width * var(--scale)',
        height: 'box.height * var(--scale)',
        blur: 'var(--blur)',
      },
      {
        type: 'rect',
        id: 'dim',
        width: 1280,
        height: 720,
        fill: 'alpha(#000000, var(--dim) / 100)',
      },
      {
        type: 'rect',
        id: 'vignette',
        width: 1280,
        height: 720,
        fill: 'radial-gradient(circle, #00000000 34.3%, #0000008c 113.3%)',
      },
    ],
  };
}

function text(spec: Record<string, unknown>): StyleNode {
  return { type: 'text', ...spec };
}

/**
 * A text that is made smaller, down to 35 % of its size, to fit `width`, and that breaks into
 * lines at `width` when even that is too wide.
 */
function fitted(width: number): Record<string, unknown> {
  return {
    width,
    wrap: true,
    lineHeight: LINE_PITCH,
    maxWidth: width,
    shrink: 'both',
    minShrink: 0.35,
  };
}

/** The player's picture on a circle with a ring, or a disc with the name's initial. */
function avatar(): StyleNode {
  const standIn = 'player.avatar == null';
  const tone = `pick(mod(hash(token.player ?? ''), ${PLACEHOLDER_TONES.length}), ${PLACEHOLDER_TONES.join(', ')})`;
  return {
    type: 'group',
    id: 'avatar',
    visible: 'var(--avatar) and token.player != null',
    x: 44,
    y: 40,
    width: 128,
    height: 128,
    children: [
      {
        type: 'ellipse',
        id: 'avatar-disc',
        visible: standIn,
        width: 128,
        height: 128,
        fill: tone,
      },
      text({
        id: 'avatar-initial',
        visible: standIn,
        text: "{initials(token.player ?? '?', 2)}",
        x: 0,
        y: 0,
        width: 128,
        height: 128,
        align: 'center',
        valign: 'middle',
        font: ROUNDED,
        size: 43,
        weight: 800,
        colour: '#ffffff',
      }),
      {
        type: 'image',
        id: 'avatar-picture',
        src: 'player.avatar',
        fit: 'cover',
        width: 128,
        height: 128,
        radius: 64,
      },
      {
        type: 'ellipse',
        id: 'avatar-ring',
        width: 128,
        height: 128,
        stroke: { width: 6, colour: 'var(--accent)', align: 'center' },
      },
    ],
  };
}

/** The status badge: a rounded plate in the colours of the kind of fact, glowing in its colour. */
function badge(): StyleNode {
  const by = (index: 1 | 2 | 3): string =>
    `match(status.topKind, ${STATUS.map((row) => `'${row[0]}', ${row[index]}`).join(', ')}, ${STATUS[3]![index]})`;
  const pill: StyleNode = {
    type: 'group',
    id: 'badge-pill',
    hug: true,
    padding: [0, 20.7, 0, 20.7],
    centerX: true,
    children: [
      {
        type: 'rect',
        id: 'badge-plate',
        width: '100%',
        height: 46,
        radius: 10,
        fill: `linear-gradient(135deg, ${by(1)}, ${by(2)})`,
        shadow: { blur: 16, colour: by(1) },
      },
      // Holds the height of the pill, which the text alone would not.
      { type: 'rect', id: 'badge-rule', x: 0, y: 0, width: 0, height: 46 },
      text({
        id: 'badge-text',
        text: '{status.top}',
        x: 0,
        y: 21.4,
        align: 'center',
        valign: 'middle',
        font: CONDENSED,
        size: 23.9,
        weight: 900,
        letterSpacing: 0.92,
        colour: by(3),
      }),
    ],
  };
  return inRow({
    id: 'badge',
    visible: "var(--badge) == 'auto' and status.top != null and var(--player)",
    x: 194,
    y: 128,
    child: pill,
  });
}

/**
 * A pill as wide as its text, at a corner: a row puts it at its start, wherever the pill's text
 * puts its own origin (a group that hugs its children is placed by what they cover).
 */
function inRow(spec: {
  id: string;
  visible: string;
  x: number;
  y: number;
  child: StyleNode;
}): StyleNode {
  return {
    type: 'group',
    id: spec.id,
    visible: spec.visible,
    x: spec.x,
    y: spec.y,
    width: 600,
    height: 46,
    layout: { direction: 'row', gap: 0, align: 'start' },
    children: [spec.child],
  };
}

/** The mod badges: filled in the colour of their kind, or outlined in it. */
function mods(): StyleNode[] {
  const pairs = MOD_COLOURS.flatMap(([acronyms, colour]) =>
    acronyms.map((acronym) => `'${acronym}', ${colour}`),
  );
  const colour = `match(item.acronym, 'NM', ${NO_MOD}, ${pairs.join(', ')}, ${OTHER_MOD})`;
  const badgeOf = (id: string, acronym: string, own: string): StyleNode => ({
    type: 'group',
    id,
    hug: true,
    padding: [0, 16.1, 0, 16.1],
    minWidth: 32.2,
    centerX: true,
    children: [
      {
        type: 'rect',
        id: `${id}-plate`,
        width: '100%',
        height: 46,
        radius: 12.9,
        fill: "var(--mods) == 'filled' ? " + own + ' : #0a0c128c',
        stroke: { width: "var(--mods) == 'filled' ? 0 : 3.22", colour: own },
      },
      { type: 'rect', id: `${id}-rule`, x: 0, y: 0, width: 0, height: 46 },
      text({
        id: `${id}-text`,
        text: acronym,
        x: 0,
        y: 21.4,
        align: 'center',
        valign: 'middle',
        font: CONDENSED,
        size: 23,
        weight: 800,
        colour: `var(--mods) == 'filled' ? ${acronym === '{item.acronym}' ? '#10131a' : '#e8eaf0'} : ${own}`,
      }),
    ],
  });
  return [
    {
      type: 'repeat',
      id: 'mods',
      visible: "var(--mods) != 'off'",
      each: 'play.modList',
      max: 15,
      x: 48,
      y: 650,
      width: 600,
      height: 46,
      layout: { direction: 'row', gap: 8.28, align: 'start' },
      item: badgeOf('mod', '{item.acronym}', colour),
    },
    inRow({
      id: 'nomods',
      visible: "var(--mods) != 'off' and token.mods == 'NM'",
      x: 48,
      y: 650,
      child: badgeOf('nomod', 'NM', NO_MOD),
    }),
  ];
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
    background(),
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
      text: "{token.artist ?? ''}  ·  [{token.diff ?? ''}]  ·  {token.stars ?? ''}★",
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
    ...mods(),
    avatar(),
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
    badge(),
    ...numbers(),
  ],
});
