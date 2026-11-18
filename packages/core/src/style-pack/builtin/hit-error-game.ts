import type { StylePackManifest } from '../types.ts';
import { WIDGET_TEXT_SHADOW } from './shared.ts';

/**
 * The game's own hit error meter, in the colours of the play's client: the 300, 100 and 50
 * windows as bands on a dark backing, a white zero line, a thin additive mark for every recent
 * hit that fades away, an arrow gliding to the average error and, as an option, the unstable
 * rate beside the bar. Sizes follow the legacy meter of osu!lazer, scaled from its 768 px high
 * interface to the 1080 px reference frame: a window of `w` ms is `2.25 * w` pixels wide.
 */
export const HIT_ERROR_GAME: StylePackManifest = {
  format: 'osu-replay-director/style',
  formatVersion: 1,
  id: 'builtin:hitError.game',
  type: 'hitError',
  name: 'Game',
  version: '1.0.0',
  author: 'osu-replay-director',
  license: 'MIT',
  notice: "Sizes follow osu!lazer's LegacyBarHitErrorMeter (MIT, (c) ppy Pty Ltd).",
  description: "The game's own hit error meter, in the colours of the play's client.",
  box: { width: 670, height: 27, resize: 'scale' },
  place: { x: 625, y: 1053 },
  params: [{ key: 'ur', kind: 'boolean', label: 'Unstable rate', default: true }],
  vars: {
    unit: '2.25',
    ui: '1080 / 768',
    bar: 'min(box.width - 220, var(--unit) * windows.hit50)',
    left: '(box.width - var(--bar)) / 2',
    half: 'var(--bar) / 2',
    band: '3 * var(--unit)',
    bandY: '(box.height - var(--band)) / 2',
    w100: 'var(--half) * min(1, windows.hit100 / windows.hit50)',
    w300: 'var(--half) * min(1, windows.hit300 / windows.hit50)',
    mark: '3 * var(--ui)',
    // The zero line is 1.5 legacy units wide in lazer's own scale, and 1.5 interface units in
    // stable's.
    zero: "client == 'stable' ? 1.5 * var(--ui) : 1.5 * var(--unit)",
    c300: "client == 'stable' ? #31bae6 : #66ccff",
    c100: "client == 'stable' ? #55e112 : #88b300",
    c50: "client == 'stable' ? #d8ac45 : #ffcc22",
  },
  root: [
    {
      type: 'rect',
      id: 'backing',
      x: 'var(--left)',
      y: 0,
      width: 'var(--bar)',
      height: 'box.height',
      fill: '#00000099',
    },
    {
      type: 'rect',
      id: 'band-50',
      x: 'var(--left)',
      y: 'var(--bandY)',
      width: 'var(--bar)',
      height: 'var(--band)',
      fill: 'var(--c50)',
    },
    {
      type: 'rect',
      id: 'band-100',
      x: 'var(--left) + var(--half) - var(--w100)',
      y: 'var(--bandY)',
      width: '2 * var(--w100)',
      height: 'var(--band)',
      fill: 'var(--c100)',
    },
    {
      type: 'rect',
      id: 'band-300',
      x: 'var(--left) + var(--half) - var(--w300)',
      y: 'var(--bandY)',
      width: '2 * var(--w300)',
      height: 'var(--band)',
      fill: 'var(--c300)',
    },
    {
      type: 'rect',
      id: 'zero',
      x: 'box.width / 2 - var(--zero) / 2',
      y: 0,
      width: 'var(--zero)',
      height: 'box.height',
      fill: '#ffffff',
    },
    {
      type: 'repeat',
      id: 'marks',
      each: 'hitError.marks',
      max: 50,
      item: {
        type: 'rect',
        blend: 'add',
        y: 0,
        width: 'var(--mark)',
        height: 'box.height',
        x: 'var(--left) + var(--half) * (1 + clamp(item.offset / windows.hit50, -1, 1)) - var(--mark) / 2',
        fill: 'item.result == 300 ? var(--c300) : item.result == 100 ? var(--c100) : var(--c50)',
        opacity: '(1 - item.fade) * 0.4',
      },
    },
    {
      type: 'polygon',
      id: 'arrow',
      y: 0,
      fill: '#ffffff',
      x: 'var(--left) + var(--half) * (1 + clamp(hitError.average / windows.hit50, -1, 1))',
      points: [
        ['-5.1 * var(--ui)', 0],
        ['5.1 * var(--ui)', 0],
        [0, '4.8 * var(--ui)'],
      ],
    },
    {
      type: 'text',
      id: 'ur',
      visible: 'var(--ur)',
      text: 'UR {fixed(hitError.ur ?? 0, 2)}',
      x: 'var(--left) + var(--bar) + 10',
      // The old drawing centred this line on 10 above the bottom counting its shadow's 2 px in its
      // height, 1 px higher than its box says; the offset keeps the pixels.
      y: 'box.height - 11',
      valign: 'middle',
      font: 'inter',
      size: 15,
      weight: 600,
      colour: '#ffffff',
      shadow: WIDGET_TEXT_SHADOW,
    },
  ],
};
