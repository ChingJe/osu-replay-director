import type { StyleNode, StylePackManifest } from '../../types.ts';
import { READY } from '../shared.ts';
import { counterBacking } from './counters.ts';
import { boxAndPlace } from './geometry.ts';
import { baselineDrop, inkMuted, inkText, setLabel, setManifest, setText } from './tokens.ts';
import type { SetTokens } from './token-types.ts';
import type { ComboTrackPlain } from './variant-token-types.ts';

/** No miss and no slider break yet: a full combo is still possible. */
const ALIVE = '(count.miss ?? 0) + (count.sliderBreak ?? 0) == 0';

/** Whether the beatmap's full combo is known: the track has a length. */
const LENGTH_KNOWN = '(beatmap.maxCombo ?? 0) > 0';

/** How a combo break flashes the number and the fill: from the colour of a break back to their own. */
const FLASH = { on: 'combo.break', duration: '600ms', easing: 'ease-out' } as const;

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
      animations: [{ keyframes: 'break-fill', ...FLASH }],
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
 */
export function comboTrackSet(tokens: SetTokens, shape: ComboTrackPlain): StylePackManifest {
  const { width, height } = boxAndPlace('combo').box;
  const { number, fc, track } = shape;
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
        'break-number': {
          '0%': { colour: tokens.counters.breakColour },
          '100%': { colour: inkText(tokens) },
        },
        'break-fill': {
          '0%': { fill: tokens.counters.breakColour },
          '100%': { fill: 'theme.accent' },
        },
      },
      root: [
        {
          type: 'group',
          id: 'known',
          visible: READY,
          width: 'box.width',
          height: 'box.height',
          children: [
            ...counterBacking(tokens, { side: 'left', width, height }),
            {
              type: 'group',
              id: 'numbers',
              x: number.x,
              layout: { direction: 'row' },
              children: [
                {
                  ...setText(tokens, {
                    id: 'value',
                    text: '{combo}',
                    y: number.y,
                    size: tokens.ramp.primary,
                    weight: tokens.primaryWeight,
                    tabular: true,
                  }),
                  animations: [{ keyframes: 'break-number', ...FLASH }],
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
          ],
        },
      ],
    },
    { id: 'track', name: 'Combo track' },
  );
}
