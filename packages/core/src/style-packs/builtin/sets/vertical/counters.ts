import type { StyleNode } from '../../../types.ts';
import { inkMuted, setLabel, setText } from '../tokens.ts';
import type { SetTokens } from '../token-types.ts';
import type { VerticalCounter } from './drawing.ts';
import { onBaseline } from './geometry.ts';

/**
 * How a number stands in its row: from the start of the room of its widest digits, at the end of
 * it, or in no more room than it takes, which moves what follows it.
 */
type Digits = 'start' | 'end' | 'close';

const digitsOf = (digits: Digits = 'start'): Partial<StyleNode> => ({
  ...(digits === 'end' ? { align: 'right' } : {}),
  ...(digits === 'close' ? {} : { tabular: true }),
});

/** The number of a counter and its unit, on the baseline `y`. */
export function counterNumber(
  tokens: SetTokens,
  counter: VerticalCounter,
  at: {
    readonly y: number | string;
    readonly size: number;
    readonly unitSize: number;
    readonly ink?: string;
    readonly unitInk?: string;
    readonly digits?: Digits;
  },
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
        ...(at.ink === undefined ? {} : { colour: at.ink, shadow: false }),
        ...digitsOf(at.digits),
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
        colour: at.unitInk ?? inkMuted(tokens),
        ...(at.ink === undefined ? {} : { shadow: false }),
      }),
    ),
  };
}

/** The label and the number of the second line of a counter, on the baseline `y`. */
export function counterSecond(
  tokens: SetTokens,
  counter: VerticalCounter,
  at: {
    readonly y: number;
    readonly size: number;
    readonly labelSize: number;
    readonly ink?: string;
    readonly labelInk?: string;
    readonly digits?: Digits;
  },
): { readonly label: StyleNode; readonly value: StyleNode } {
  return {
    label: onBaseline(
      setLabel(tokens, {
        id: 'second-label',
        text: counter.label,
        y: at.y,
        size: at.labelSize,
        ...(at.labelInk === undefined ? {} : { colour: at.labelInk }),
      }),
    ),
    value: onBaseline(
      setText(tokens, {
        id: 'second-value',
        text: counter.secondValue,
        y: at.y,
        size: at.size,
        weight: tokens.numberWeight,
        colour: at.ink ?? tokens.palette.neutral,
        ...digitsOf(at.digits),
      }),
    ),
  };
}
