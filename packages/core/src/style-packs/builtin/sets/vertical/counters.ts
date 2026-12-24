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

/** How much larger a number is drawn when no second number goes with it. */
const ALONE_GROWTH = 1.2;
/** Half the height of a figure, of its size: what a larger number is set lower by to stay centred. */
const HALF_FIGURE = 0.35;

export function counterNumber(
  tokens: SetTokens,
  counter: VerticalCounter,
  at: {
    /** The baseline over a second number, and that of a number of the same size alone. */
    readonly y: readonly [withSecond: number, alone: number];
    readonly size: number;
    /** The largest size at which the usual digits are not made smaller, in the look's fonts. */
    readonly fits: number;
    readonly unitSize: number;
    readonly ink?: string;
    readonly unitInk?: string;
    readonly digits?: Digits;
  },
): { readonly value: StyleNode; readonly unit: StyleNode } {
  const { flash } = counter;
  const alone = Math.min(Math.round(at.size * ALONE_GROWTH), at.fits);
  const [over, under] = at.y;
  const y = `${counter.second} ? ${over} : ${under + Math.round((alone - at.size) * HALF_FIGURE)}`;
  return {
    value: onBaseline({
      ...setText(tokens, {
        id: 'value',
        text: counter.value,
        y,
        size: `${counter.second} ? ${at.size} : ${alone}`,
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
        y,
        size: at.unitSize,
        weight: tokens.numberWeight,
        colour: at.unitInk ?? inkMuted(tokens),
        ...(at.ink === undefined ? {} : { shadow: false }),
      }),
    ),
  };
}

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
        visible: 'var(--labels)',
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
