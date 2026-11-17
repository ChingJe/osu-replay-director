import type { StyleNode, StylePackManifest } from '../types.ts';

/** The theme's plate behind a box: its surface and a one-pixel rule, the rule alone, or none. */
export const PLATE_NODES: StyleNode[] = [
  {
    type: 'rect',
    id: 'plate-fill',
    visible: "theme.plate == 'solid'",
    x: 0.5,
    y: 0.5,
    width: 'box.width - 1',
    height: 'box.height - 1',
    radius: 3,
    fill: 'theme.surface',
  },
  {
    // Radius 3.5 so that the rule, drawn half a pixel inside the box, runs on a 3 px corner.
    type: 'rect',
    id: 'plate-rule',
    visible: "theme.plate != 'none'",
    width: 'box.width',
    height: 'box.height',
    radius: 3.5,
    stroke: { width: 1, colour: 'theme.border' },
  },
];

/** A small label in the theme's body font and label style, centred on `x`. */
function cell(
  id: string,
  label: string,
  x: string,
  valueSize: number,
  value: string,
  colour: string,
  visible?: string,
): StyleNode {
  return {
    type: 'group',
    id,
    ...(visible === undefined ? {} : { visible }),
    children: [
      {
        type: 'text',
        id: `${id}-label`,
        text: label,
        x,
        y: 18,
        align: 'center',
        valign: 'middle',
        font: 'theme.body',
        size: 11,
        weight: 600,
        letterSpacing: 'theme.letterSpacing * 11',
        colour: 'theme.muted',
        uppercase: 'theme.uppercase',
      },
      {
        type: 'text',
        id: `${id}-value`,
        text: value,
        x,
        y: 44,
        align: 'center',
        valign: 'middle',
        font: 'theme.numbers',
        size: valueSize,
        weight: 600,
        colour,
      },
    ],
  };
}

/**
 * A box with the unstable rate large in the middle, (as an option) the misses and the 100s
 * either side of it in their judgement colours, and a thin hit error bar along the bottom: the
 * windows as bands, a tick at the centre and a tick for every recent hit.
 */
export const HIT_ERROR_UR: StylePackManifest = {
  format: 'osu-replay-director/style',
  formatVersion: 1,
  id: 'builtin:hitError.ur',
  type: 'hitError',
  name: 'UR box',
  version: '1.0.0',
  author: 'osu-replay-director',
  license: 'MIT',
  description: 'The unstable rate in a plate, with a thin bar of the hits below it.',
  box: { width: 280, height: 92, resize: 'scale' },
  place: { x: 820, y: 972 },
  params: [{ key: 'counts', kind: 'boolean', label: 'Miss and 100 counts', default: true }],
  vars: {
    middle: 'box.width / 2',
    left: 'var(--middle) - 120',
    barY: 'box.height - 14 - 4',
    w100: '120 * min(1, windows.hit100 / windows.hit50)',
    w300: '120 * min(1, windows.hit300 / windows.hit50)',
  },
  root: [
    ...PLATE_NODES,
    cell(
      'misses',
      'Miss',
      'var(--middle) - 92',
      24,
      '{count.miss}',
      'theme.judgement.miss',
      'var(--counts)',
    ),
    cell(
      'ur',
      'UR',
      'var(--middle)',
      30,
      "{hitError.ur == null ? '—' : fixed(hitError.ur, 2)}",
      'theme.text',
    ),
    cell(
      'hundreds',
      '100',
      'var(--middle) + 92',
      24,
      '{count.ok}',
      'theme.judgement.ok',
      'var(--counts)',
    ),
    {
      type: 'rect',
      id: 'band-50',
      x: 'var(--left)',
      y: 'var(--barY)',
      width: 240,
      height: 4,
      fill: 'theme.judgement.meh',
    },
    {
      type: 'rect',
      id: 'band-100',
      x: 'var(--middle) - var(--w100)',
      y: 'var(--barY)',
      width: '2 * var(--w100)',
      height: 4,
      fill: 'theme.judgement.ok',
    },
    {
      type: 'rect',
      id: 'band-300',
      x: 'var(--middle) - var(--w300)',
      y: 'var(--barY)',
      width: '2 * var(--w300)',
      height: 4,
      fill: 'theme.judgement.great',
    },
    {
      type: 'rect',
      id: 'tick',
      x: 'var(--middle) - 1',
      y: 'var(--barY) - 6',
      width: 2,
      height: 16,
      fill: 'theme.muted',
    },
    {
      type: 'repeat',
      id: 'marks',
      each: 'hitError.marks',
      max: 50,
      item: {
        type: 'rect',
        x: 'var(--left) + 120 * (1 + clamp(item.offset / windows.hit50, -1, 1)) - 1',
        y: 'var(--barY) - 4',
        width: 2,
        height: 12,
        fill: '#ffffff',
        opacity: '1 - item.fade',
      },
    },
  ],
};
