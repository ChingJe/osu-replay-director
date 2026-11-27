/**
 * How the elements of a card enter. Every entrance is a function of the pack's own time alone
 * (`scene.time`): the progress `ease((scene.time - delay) / duration, easing)` held between 0 and
 * 1, the same whatever frame the card was reached by. They are written as expressions, not as
 * keyframes on `scene.enter`, because an animation that has not started is not running and its
 * property then has the node's own value: a delayed element would be there before its delay.
 *
 * The entrances the cards use are named by what they do:
 * - `from`: fades in while it slides from an offset to its place;
 * - `wipe`: a clipped group grows to its width, from the left;
 * - `unfold`: a clipped group grows to its height, from the top;
 * - `count`: the numbers in a text count up from 0 to what they are;
 * - `reveal`: like `wipe`, for a chart, on an ease-in-out;
 * - `pop`: fades in while it grows from 86 % with a small overshoot.
 *
 * Each progress is a variable of the pack, one for each delay, duration and easing the card
 * uses, collected by a `Motions` while the card is written. The time the last entrance is done
 * is the card's `settle`.
 */

import { num } from './expr.ts';

/** The easings an entrance may use, and the part of a variable's name that tells them apart. */
const EASINGS = {
  'out-cubic': '',
  'in-out-cubic': 'io',
  'out-back': 'ob',
} as const;

/** How the easings are written in an expression: `ease` wants them written out. */
const WRITTEN: Record<keyof typeof EASINGS, string> = {
  'out-cubic': 'out-cubic',
  'in-out-cubic': 'cubic-bezier(0.65, 0, 0.35, 1)',
  'out-back': 'out-back',
};
type EntranceEasing = keyof typeof EASINGS;

/**
 * When an entrance starts and how long it takes (ms of the pack's time). The items of a `repeat`
 * enter one after another: with a `step`, the item `index` starts `index * step` later, and
 * `items` says how many there are (for the card's settle).
 */
export interface Timing {
  readonly delay: number;
  readonly duration: number;
  readonly step?: number;
  readonly items?: number;
}

/** The scale an element that pops in starts from. */
const POP_FROM = 0.86;

/** The entrances of one pack: the variables they need and when the last one is done. */
export class Motions {
  /** The variables of the progresses, by name. */
  readonly vars: Record<string, string> = {};
  #settle = 0;

  /** When the last entrance used so far is done, ms. */
  get settle(): number {
    return this.#settle;
  }

  /**
   * The variable that holds the progress of an entrance, as `var(--name)`. `easing` may be
   * `out-back(1.2)`: an overshoot written out, 0 to 10, as the format has it.
   */
  progress(timing: Timing, easing: EntranceEasing | `out-back(${number})` = 'out-cubic'): string {
    const { delay, duration, step = 0, items = 1 } = timing;
    this.#settle = Math.max(this.#settle, delay + (items - 1) * step + duration);
    const written = easing.startsWith('out-back(') ? easing : WRITTEN[easing as EntranceEasing];
    if (step > 0) {
      // Depends on the item's place in its `repeat`, so it cannot be one variable.
      return `ease((scene.time - ${num(delay)} - index * ${num(step)}) / ${num(duration)}, ${written})`;
    }
    const key = easing.startsWith('out-back(')
      ? `ob${easing.slice(9, -1).replace('.', 'p')}`
      : EASINGS[easing as EntranceEasing];
    const name = `m${delay}d${duration}${key}`;
    this.vars[name] = `ease((scene.time - ${num(delay)}) / ${num(duration)}, ${written})`;
    return `var(--${name})`;
  }

  /** Fades in while sliding from (`dx`, `dy`) px to its place. */
  from(dx: number, dy: number, timing: Timing): Record<string, unknown> {
    const progress = this.progress(timing);
    const slide = (distance: number): number | string =>
      distance === 0 ? 0 : `(1 - ${progress}) * ${num(distance)}`;
    return { opacity: progress, translate: [slide(dx), slide(dy)] };
  }

  /** The width of a clipped group that is `width` px when it is done, from the left. */
  wipe(width: number, timing: Timing): { readonly width: string } {
    return { width: `${num(width)} * ${this.progress(timing)}` };
  }

  /** The height of a clipped group that is `height` px (an expression) when it is done. */
  unfold(height: string, timing: Timing): { readonly height: string } {
    return { height: `(${height}) * ${this.progress(timing)}` };
  }

  /** The width of a clipped chart that is `width` px when it is done, on an ease-in-out. */
  reveal(width: number, timing: Timing): { readonly width: string } {
    return { width: `${num(width)} * ${this.progress(timing, 'in-out-cubic')}` };
  }

  /** The text of a template `{expression}` whose numbers count up from 0 (no value: no text). */
  count(
    expression: string,
    timing: Timing,
    around: { before?: string; after?: string } = {},
  ): string {
    return `${around.before ?? ''}{countUp(${expression}, ${this.progress(timing)})}${around.after ?? ''}`;
  }

  /** Fades in while growing from 86 % to full size with an overshoot of `overshoot`. */
  pop(overshoot: number, timing: Timing): Record<string, unknown> {
    const fade = this.progress(timing);
    const grow = this.progress(timing, `out-back(${overshoot})`);
    return { opacity: fade, scale: `${POP_FROM} + ${num(1 - POP_FROM)} * ${grow}` };
  }
}
