/** The tokens of the combo and pp elements. Part of `SetTokens`. */

/** The combo and pp elements: what the combo's unit is, how it pops and what a break does. */
export interface CounterTokens {
  /** The mark after the combo (`x`); where and in what colour it is written is `markPlace`. */
  readonly comboMark: string;
  /**
   * Where the mark stands: in the text after the highest combo (`text`), as a text of its own
   * after the highest combo (`apart-end`), or as one right after the number, with the plain mark
   * again after the highest combo (`apart-number`).
   */
  readonly markPlace: 'text' | 'apart-end' | 'apart-number';
  /** `apart`: the pp's unit is a text of its own; left out: it ends the secondary text. */
  readonly ppUnit?: 'apart';
  /** The colour of a unit that is a text of its own (`x`, `pp`); left out: the accent. */
  readonly unitInk?: string;
  /** The size the number starts at when the combo rises (it settles back to 1), and how long that takes. */
  readonly pop: { readonly scale: number; readonly duration: number; readonly easing: string };
  /** The colour a combo break flashes: a colour expression, `theme.judgement.miss` for red. */
  readonly breakColour: string;
  /**
   * What a combo break flashes red: the combo's number (`text`), the plate under it (a set with a
   * plate, `plate`), or the number, with the whole line of numbers shaking and a red frame that
   * grows from inside the plate to its edge as it fades (a `BreakBurst`).
   */
  readonly breakFlash: 'text' | 'plate' | BreakBurst;
}

/**
 * The shake and the frame of a combo break: the line of numbers moves to the three `shake`
 * offsets (px) over `shakeMs`, and the frame, `line` px wide inside its rectangle, starts as the
 * plate's size divided by `growth` and grows to the plate's size over `burstMs` as it fades out.
 */
export interface BreakBurst {
  readonly kind: 'burst';
  readonly growth: number;
  readonly line: number;
  readonly shake: readonly [number, number, number];
  readonly shakeMs: number;
  readonly burstMs: number;
}
