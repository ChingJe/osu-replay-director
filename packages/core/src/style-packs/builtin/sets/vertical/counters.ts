import type { StyleNode } from '../../../types.ts';
import { inkMuted, setLabel, setText } from '../tokens.ts';
import type { SetTokens } from '../token-types.ts';
import type { VerticalCounter } from './drawing.ts';
import { onBaseline } from './geometry.ts';

/** The number of a counter and its unit, on the baseline `y`. */
export function counterNumber(
  tokens: SetTokens,
  counter: VerticalCounter,
  at: { readonly y: number | string; readonly size: number; readonly unitSize: number },
): { readonly value: StyleNode; readonly unit: StyleNode } {
  const { flash } = counter;
  return {
    value: onBaseline({
      ...setText(tokens, {
        id: 'value',
        text: counter.value,
        y: at.y,
        size: at.size,
        weight: tokens.primaryWeight,
        tabular: true,
      }),
      ...(flash === undefined || tokens.counters.breakFlash === 'plate'
        ? {}
        : { animations: [flash] }),
    }),
    unit: onBaseline(
      setText(tokens, {
        id: 'unit',
        text: counter.unit,
        y: at.y,
        size: at.unitSize,
        weight: tokens.numberWeight,
        colour: inkMuted(tokens),
      }),
    ),
  };
}

/** The label and the number of the second line of a counter, on the baseline `y`. */
export function counterSecond(
  tokens: SetTokens,
  counter: VerticalCounter,
  at: { readonly y: number; readonly size: number; readonly labelSize: number },
): { readonly label: StyleNode; readonly value: StyleNode } {
  return {
    label: onBaseline(
      setLabel(tokens, { id: 'second-label', text: counter.label, y: at.y, size: at.labelSize }),
    ),
    value: onBaseline(
      setText(tokens, {
        id: 'second-value',
        text: counter.secondValue,
        y: at.y,
        size: at.size,
        weight: tokens.numberWeight,
        colour: tokens.palette.neutral,
        tabular: true,
      }),
    ),
  };
}
