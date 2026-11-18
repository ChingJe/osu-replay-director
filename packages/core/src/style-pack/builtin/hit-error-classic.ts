import type { StylePackManifest } from '../types.ts';
import { WIDGET_TEXT_SHADOW } from './shared.ts';

/**
 * A bar across the whole width: the 50, 100 and 300 windows as soft bands, a white centre line
 * and a mark for every recent hit in the colour of its result, with (as an option) the unstable
 * rate above it.
 */
export const HIT_ERROR_CLASSIC: StylePackManifest = {
  format: 'osu-replay-director/style',
  formatVersion: 1,
  id: 'builtin:hitError.classic',
  type: 'hitError',
  name: 'Bar',
  version: '1.0.0',
  author: 'osu-replay-director',
  license: 'MIT',
  description: 'A full-width bar with the windows as bands and a mark for every hit.',
  box: { width: 400, height: 44, resize: 'scale' },
  place: { x: 760, y: 1018 },
  params: [{ key: 'ur', kind: 'boolean', label: 'Unstable rate', default: true }],
  vars: {
    half: 'box.width / 2',
    w100: 'var(--half) * min(1, windows.hit100 / windows.hit50)',
    w300: 'var(--half) * min(1, windows.hit300 / windows.hit50)',
  },
  root: [
    {
      type: 'text',
      id: 'ur',
      visible: 'var(--ur)',
      text: 'UR {fixed(hitError.ur ?? 0, 2)}',
      // The old drawing centred this line on (200, 12) counting its shadow's 2 px in its width and
      // height, 1 px up and left of its box; the offsets keep the pixels.
      x: 'var(--half) - 1',
      y: 11,
      align: 'center',
      valign: 'middle',
      font: 'inter',
      size: 17,
      weight: 600,
      colour: '#ffffff',
      shadow: WIDGET_TEXT_SHADOW,
    },
    {
      type: 'rect',
      id: 'band-50',
      x: 0,
      y: 29,
      width: 'box.width',
      height: 6,
      radius: 3,
      fill: 'alpha(theme.judgement.meh, 0.55)',
    },
    {
      type: 'rect',
      id: 'band-100',
      x: 'var(--half) - var(--w100)',
      y: 29,
      width: '2 * var(--w100)',
      height: 6,
      radius: 3,
      fill: 'alpha(theme.judgement.ok, 0.65)',
    },
    {
      type: 'rect',
      id: 'band-300',
      x: 'var(--half) - var(--w300)',
      y: 29,
      width: '2 * var(--w300)',
      height: 6,
      radius: 3,
      fill: 'alpha(theme.accent, 0.9)',
    },
    {
      type: 'rect',
      id: 'centre',
      x: '(box.width - 3) / 2',
      y: 22,
      width: 3,
      height: 20,
      fill: '#ffffff',
    },
    {
      type: 'repeat',
      id: 'marks',
      each: 'hitError.marks',
      max: 50,
      item: {
        type: 'rect',
        x: 'var(--half) * (1 + clamp(item.offset / windows.hit50, -1, 1)) - 1.5',
        y: 23,
        width: 3,
        height: 18,
        radius: 1,
        fill: 'item.result == 300 ? theme.judgement.great : item.result == 100 ? theme.judgement.ok : theme.judgement.meh',
        opacity: '(1 - item.fade) * 0.95',
      },
    },
  ],
};
