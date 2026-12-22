/** What a card does to the picture under it (`SceneClip.behind`): how it is read, checked and stored. */

import { number, object } from '../field-checks.ts';
import { BACKGROUND_LIMITS } from '../styles/background-limits.ts';

/** How dark (0–1) and how blurred (reference pixels) the picture under a card is, within `BACKGROUND_LIMITS`. */
export interface CardBehind {
  dim: number;
  blur: number;
}

/** Throws `Invalid` unless `value` is a `CardBehind`. */
export function checkCardBehind(value: unknown, path: string): void {
  const { dim, blur } = object(value, path, ['dim', 'blur']);
  number(dim, `${path}.dim`, BACKGROUND_LIMITS.dim.min, BACKGROUND_LIMITS.dim.max);
  number(blur, `${path}.blur`, BACKGROUND_LIMITS.blur.min, BACKGROUND_LIMITS.blur.max);
}

/** The field a card or a look of a card stores for `behind`: none when it changes nothing. */
export function behindField(behind: Readonly<CardBehind> | undefined): { behind?: CardBehind } {
  if (behind === undefined || (behind.dim === 0 && behind.blur === 0)) return {};
  return { behind: { dim: behind.dim, blur: behind.blur } };
}
