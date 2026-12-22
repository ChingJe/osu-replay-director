/**
 * The set's optional combo style: the combo number over a track as long as the beatmap's full
 * combo, with a fill for the combo so far, a notch at the highest combo and an `FC` tag. The
 * counter's backing and its break flash are the set's own (`counters.ts`); this file adds the
 * track and decides when `FC` and the notch show.
 */

import type { StyleNode, StylePackManifest } from '../../types.ts';
import { READY } from '../shared.ts';
import {
  BREAK_FLASH,
  breakKeyframes,
  burstFrame,
  burstKeyframes,
  counterBacking,
  shakeAnimation,
} from './counters.ts';
import { boxAndPlace } from './geometry.ts';
import { baselineDrop, inkMuted, inkText, setLabel, setManifest, setText } from './tokens.ts';
import type { SetTokens } from './token-types.ts';
import type { ComboTrackPlain } from './variant-token-types.ts';

/** No miss and no slider break yet: a full combo is still possible. */
const ALIVE = '(count.miss ?? 0) + (count.sliderBreak ?? 0) == 0';

/** Whether the beatmap's full combo is known: the track has a length. */
const LENGTH_KNOWN = '(beatmap.maxCombo ?? 0) > 0';

/** The share of the full combo that `value` is, 0 to 1. */
function share(value: string): string {
  return `clamp(${value} / beatmap.maxCombo, 0, 1)`;
}

/** The track: its ground, the fill of the combo so far, the cap at its end and the notch at the highest combo. */
function trackNodes(tokens: SetTokens, shape: ComboTrackPlain): StyleNode[] {
  const { track, cap, notch } = shape;
  const glide = (name: string): string => `transition(${name}, ${shape.glide}ms, linear)`;
  const notchX = `${track.x} + ${share(glide('combo.max'))} * ${track.width}`;
  const rise = notch.half * 0.7;
  return [
    {
      type: 'rect',
      id: 'track',
      x: track.x,
      y: track.y,
      width: track.width,
      height: track.height,
      fill: tokens.palette.rest,
    },
    {
      type: 'rect',
      id: 'fill',
      x: track.x,
      y: track.y,
      width: `${share(glide('combo'))} * ${track.width}`,
      height: track.height,
      fill: 'theme.accent',
      animations: [{ keyframes: 'break-fill', ...BREAK_FLASH }],
    },
    {
      type: 'rect',
      id: 'cap',
      ...cap,
      fill: `${ALIVE} ? theme.accent : alpha(theme.muted, 0.5)`,
    },
    {
      type: 'polygon',
      id: 'notch',
      visible: 'var(--notch) and (combo.max ?? 0) > 0',
      x: notchX,
      y: notch.y,
      // Bright while the combo is the highest so far: the notch rides on the fill's end.
      fill: `(combo ?? 0) >= combo.max ? ${inkText(tokens)} : ${inkMuted(tokens)}`,
      points: [
        [-notch.half, rise],
        [notch.half, rise],
        [0, -rise],
      ],
    },
  ];
}

/**
 * The combo over a track that is the whole beatmap's full combo: the fill is the combo so far,
 * the notch the highest combo, and `FC` stands while there has been no miss and no slider break.
 * A break flashes the fill, and the number or the plate as the set's combo does (with its burst).
 */
export function comboTrackSet(tokens: SetTokens, shape: ComboTrackPlain): StylePackManifest {
  const { width, height } = boxAndPlace('combo').box;
  const { number, fc, track } = shape;
  const { breakFlash } = tokens.counters;
  const burst = typeof breakFlash === 'object' ? breakFlash : null;
  const flash = { keyframes: 'break', ...BREAK_FLASH };
  const numbers: StyleNode = {
    type: 'group',
    id: 'numbers',
    x: number.x,
    layout: { direction: 'row' },
    children: [
      {
        ...setText(tokens, {
          id: 'value',
          text: '{thousands(combo)}',
          y: number.y,
          size: tokens.ramp.primary,
          weight: tokens.primaryWeight,
          tabular: true,
        }),
        ...(breakFlash !== 'plate' ? { animations: [flash] } : {}),
      },
      setText(tokens, {
        id: 'mark',
        text: tokens.counters.comboMark,
        y: number.y + baselineDrop(tokens.ramp.primary, number.markSize),
        size: number.markSize,
        weight: tokens.numberWeight,
        colour: inkMuted(tokens),
      }),
    ],
  };
  return setManifest(
    tokens,
    'combo',
    {
      description:
        'The combo over a track as long as the full combo, with a notch at the highest combo and FC while there is no miss.',
      ...boxAndPlace('combo'),
      params: [
        { key: 'notch', kind: 'boolean', label: 'Best notch', default: true },
        { key: 'fcTag', kind: 'boolean', label: 'FC tag', default: true },
      ],
      keyframes: {
        ...breakKeyframes(tokens),
        'break-fill': {
          '0%': { fill: tokens.counters.breakColour },
          '100%': { fill: 'theme.accent' },
        },
        ...(burst === null ? {} : burstKeyframes(burst)),
      },
      root: [
        {
          type: 'group',
          id: 'known',
          visible: READY,
          width: 'box.width',
          height: 'box.height',
          children: [
            ...counterBacking(tokens, {
              side: 'left',
              width,
              height,
              ...(breakFlash === 'plate' ? { plate: { animations: [flash] } } : {}),
            }),
            // The numbers' shake moves a group of its own: the keyframes set its x from 0.
            burst === null
              ? numbers
              : {
                  type: 'group',
                  id: 'shake',
                  animations: [shakeAnimation(burst)],
                  children: [numbers],
                },
            {
              type: 'group',
              id: 'length',
              visible: LENGTH_KNOWN,
              children: [
                ...trackNodes(tokens, shape),
                setLabel(tokens, {
                  id: 'fc',
                  visible: `var(--fcTag) and ${ALIVE}`,
                  text: 'FC',
                  x: track.x + track.width,
                  y: fc.y,
                  align: 'right',
                  size: fc.size,
                  colour: 'theme.accent',
                }),
              ],
            },
            ...(burst === null
              ? []
              : [burstFrame(burst, { width, height }, tokens.counters.breakColour)]),
          ],
        },
      ],
    },
    { id: 'track', name: 'Combo track' },
  );
}
