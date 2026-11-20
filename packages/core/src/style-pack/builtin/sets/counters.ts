import type { StyleNode, StylePackManifest } from '../../types.ts';
import { READY } from '../shared.ts';
import { boxAndPlace } from './geometry.ts';
import { setManifest, setText, slantedPlate } from './tokens.ts';
import type { SetTokens } from './tokens.ts';

/** The lower line of text sits a little lower so that two sizes share a baseline. */
function secondaryOffset(tokens: SetTokens): number {
  return (tokens.ramp.primary - tokens.ramp.secondary) * 0.22;
}

/**
 * A counter on a leaning plate: the primary number, then a secondary line after it, centred in
 * the plate under its top rule. The plate on the `left` side of the centre leans one way and
 * the one on the `right` the other, so the two face each other.
 */
function counterRoot(
  tokens: SetTokens,
  spec: {
    readonly side: 'left' | 'right';
    readonly width: number;
    readonly height: number;
    readonly primary: StyleNode;
    readonly secondary: StyleNode;
  },
): StyleNode[] {
  const { slant, rule } = tokens;
  const middle = rule + (spec.height - rule) / 2;
  return [
    {
      type: 'group',
      id: 'known',
      visible: READY,
      width: 'box.width',
      height: 'box.height',
      children: [
        slantedPlate(tokens, {
          id: 'plate',
          side: spec.side,
          width: spec.width,
          height: spec.height,
          fill: 'theme.surface',
        }),
        {
          type: 'rect',
          id: 'rule',
          x: spec.side === 'left' ? slant : 0,
          width: spec.width - slant,
          height: rule,
          fill: 'theme.accent',
        },
        {
          type: 'group',
          id: 'numbers',
          width: spec.width,
          layout: { direction: 'row', align: 'center' },
          children: [
            { ...spec.primary, y: middle },
            { ...spec.secondary, y: middle + secondaryOffset(tokens) },
          ],
        },
      ],
    },
  ];
}

/** The combo and the highest combo of the play so far, with a pop on every increase. */
export function comboSet(tokens: SetTokens): StylePackManifest {
  const { width, height } = boxAndPlace('combo').box;
  return setManifest(tokens, 'combo', {
    description: 'The combo and the highest combo so far on a leaning plate.',
    ...boxAndPlace('combo'),
    params: [{ key: 'max', kind: 'boolean', label: 'Highest combo', default: true }],
    keyframes: {
      pop: { '0%': { scale: 1.12 }, '100%': { scale: 1 } },
      break: {
        '0%': { colour: 'theme.judgement.miss' },
        '100%': { colour: 'theme.text' },
      },
    },
    root: counterRoot(tokens, {
      side: 'left',
      width,
      height,
      primary: {
        ...setText(tokens, {
          id: 'value',
          text: '{combo}',
          y: 0,
          size: tokens.ramp.primary,
          weight: tokens.numberWeight,
          tabular: true,
        }),
        origin: ['50%', '50%'],
        animations: [
          { keyframes: 'pop', on: 'combo.increase', duration: '150ms', easing: 'ease-out' },
          { keyframes: 'break', on: 'combo.break', duration: '600ms', easing: 'ease-out' },
        ],
      },
      secondary: setText(tokens, {
        id: 'rest',
        text: "{var(--max) ? ' / ' + thousands(combo.max ?? 0) + 'x' : 'x'}",
        y: 0,
        size: tokens.ramp.secondary,
        weight: tokens.numberWeight,
        colour: 'theme.muted',
        tabular: true,
      }),
    }),
  });
}

/** The pp so far and the pp the play would have as a full combo from here, both gliding. */
export function ppSet(tokens: SetTokens): StylePackManifest {
  const { width, height } = boxAndPlace('pp').box;
  return setManifest(tokens, 'pp', {
    description: 'The pp so far and the pp as a full combo from here on a leaning plate.',
    ...boxAndPlace('pp'),
    params: [{ key: 'fc', kind: 'boolean', label: 'Full combo pp', default: true }],
    vars: {
      now: 'transition(pp, 400ms, out-quint)',
      fcNow: 'transition(pp.fcNow, 400ms, out-quint)',
    },
    root: counterRoot(tokens, {
      side: 'right',
      width,
      height,
      primary: setText(tokens, {
        id: 'value',
        text: "{var(--now) == null ? '—' : thousands(var(--now))}",
        y: 0,
        size: tokens.ramp.primary,
        weight: tokens.numberWeight,
        tabular: true,
      }),
      secondary: setText(tokens, {
        id: 'rest',
        text: "{var(--fc) and var(--fcNow) != null ? ' / ' + thousands(var(--fcNow)) + 'pp' : 'pp'}",
        y: 0,
        size: tokens.ramp.secondary,
        weight: tokens.numberWeight,
        colour: 'theme.muted',
        tabular: true,
      }),
    }),
  });
}
