/** The combo and the pp side by side under the playfield of a vertical video. */

import type { StyleNode, StylePackManifest } from '../../types.ts';
import { READY } from '../shared.ts';
import { BREAK_FLASH, breakKeyframes } from './counters.ts';
import { PP_GLIDE, inkMuted, setLabel, setManifest, setText, slantedPlate } from './tokens.ts';
import type { SetTokens } from './token-types.ts';
import type { VerticalPlain } from './variant-token-types.ts';
import { VERTICAL, VERTICAL_BOXES, onBaseline, verticalPlace } from './vertical-geometry.ts';

const { width: WIDTH, height: HEIGHT } = VERTICAL_BOXES.combo;
/** The baselines of the number: above a second line, and alone in the middle of the plate. */
const BASELINE = { above: 88, alone: 103 } as const;

/** A number with its unit, and under it a small label with a number of its own while `second` holds. */
function counter(
  tokens: SetTokens,
  shape: VerticalPlain,
  spec: {
    readonly side: 'left' | 'right';
    readonly value: string;
    readonly valueAnimations?: readonly Record<string, unknown>[];
    readonly pop?: Record<string, unknown>;
    readonly unit: string;
    /** An expression: whether the second line is there. */
    readonly second: string;
    readonly label: string;
    readonly secondValue: string;
  },
): StyleNode[] {
  const y = `${spec.second} ? ${BASELINE.above} : ${BASELINE.alone}`;
  const centred = (id: string, room: number, gap: number, children: StyleNode[]): StyleNode => ({
    type: 'group',
    id: `${id}-line`,
    width: WIDTH,
    height: HEIGHT,
    layout: { direction: 'row', gap: 0, align: 'center' },
    children: [
      {
        type: 'group',
        id: `${id}-fit`,
        hug: true,
        height: HEIGHT,
        fitWidth: room,
        origin: ['50%', id === 'main' ? '45%' : '85%'],
        layout: { direction: 'row', gap },
        children,
      },
    ],
  });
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
          width: WIDTH,
          height: HEIGHT,
          fill: 'theme.surface',
          lean: shape.lean,
        }),
        {
          type: 'rect',
          id: 'rule',
          x: spec.side === 'left' ? shape.lean : 0,
          width: WIDTH - shape.lean,
          height: shape.rule,
          fill: 'theme.accent',
        },
        {
          type: 'group',
          id: 'numbers',
          width: WIDTH,
          height: HEIGHT,
          origin: ['50%', '45%'],
          ...(spec.pop === undefined ? {} : { animations: [spec.pop] }),
          children: [
            centred('main', 318, 4, [
              onBaseline({
                ...setText(tokens, {
                  id: 'value',
                  text: spec.value,
                  y,
                  size: 88,
                  weight: tokens.primaryWeight,
                  tabular: true,
                }),
                ...(spec.valueAnimations === undefined
                  ? {}
                  : { animations: [...spec.valueAnimations] }),
              }),
              onBaseline(
                setText(tokens, {
                  id: 'unit',
                  text: spec.unit,
                  y,
                  size: 44,
                  weight: tokens.numberWeight,
                  colour: inkMuted(tokens),
                }),
              ),
            ]),
          ],
        },
        {
          ...centred('second', 340, 10, [
            onBaseline(
              setLabel(tokens, {
                id: 'second-label',
                text: spec.label,
                y: 121,
                size: 28,
              }),
            ),
            onBaseline(
              setText(tokens, {
                id: 'second-value',
                text: spec.secondValue,
                y: 121,
                size: 32,
                weight: tokens.numberWeight,
                colour: tokens.palette.neutral,
                tabular: true,
              }),
            ),
          ]),
          visible: spec.second,
        },
      ],
    },
  ];
}

export function verticalCombo(tokens: SetTokens, shape: VerticalPlain): StylePackManifest {
  const { pop, comboMark } = tokens.counters;
  return setManifest(
    tokens,
    'combo',
    {
      description: 'The combo on a leaning plate, the highest combo so far under it.',
      ...verticalPlace('combo'),
      params: [{ key: 'max', kind: 'boolean', label: 'Highest combo', default: true }],
      keyframes: {
        pop: { '0%': { scale: pop.scale }, '100%': { scale: 1 } },
        ...breakKeyframes(tokens),
      },
      root: counter(tokens, shape, {
        side: 'left',
        value: '{thousands(combo)}',
        valueAnimations: [{ keyframes: 'break', ...BREAK_FLASH }],
        pop: {
          keyframes: 'pop',
          on: 'combo.increase',
          duration: `${pop.duration}ms`,
          easing: pop.easing,
        },
        unit: comboMark,
        second: 'var(--max)',
        label: 'best',
        secondValue: `{thousands(combo.max ?? 0)}${comboMark}`,
      }),
    },
    VERTICAL,
  );
}

export function verticalPp(tokens: SetTokens, shape: VerticalPlain): StylePackManifest {
  return setManifest(
    tokens,
    'pp',
    {
      description:
        'The pp so far on a leaning plate, the pp as a full combo from here on under it.',
      ...verticalPlace('pp'),
      params: [{ key: 'fc', kind: 'boolean', label: 'Full combo pp', default: true }],
      vars: { now: PP_GLIDE, fcNow: 'transition(pp.fcNow, 400ms, out-quint)' },
      root: counter(tokens, shape, {
        side: 'right',
        value: "{var(--now) == null ? '—' : thousands(var(--now))}",
        unit: tokens.units.pp,
        second: 'var(--fc) and var(--fcNow) != null',
        label: 'if FC',
        secondValue: `{thousands(var(--fcNow) ?? 0)}${tokens.units.pp}`,
      }),
    },
    VERTICAL,
  );
}
