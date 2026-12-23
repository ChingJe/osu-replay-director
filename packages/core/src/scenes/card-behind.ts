import { number, object } from '../field-checks.ts';
import { BACKGROUND_LIMITS } from '../styles/background-limits.ts';

/** `dim` is 0–1, `blur` is in reference pixels. */
export interface CardBehind {
  dim: number;
  blur: number;
}

export function checkCardBehind(value: unknown, path: string): void {
  const { dim, blur } = object(value, path, ['dim', 'blur']);
  number(dim, `${path}.dim`, BACKGROUND_LIMITS.dim.min, BACKGROUND_LIMITS.dim.max);
  number(blur, `${path}.blur`, BACKGROUND_LIMITS.blur.min, BACKGROUND_LIMITS.blur.max);
}

export function behindField(behind: Readonly<CardBehind> | undefined): { behind?: CardBehind } {
  if (behind === undefined || (behind.dim === 0 && behind.blur === 0)) return {};
  return { behind: { dim: behind.dim, blur: behind.blur } };
}

/** Gives `card` what a saved look says of the picture under it; a look that says nothing changes nothing. */
export function takeBehind(
  card: { behind?: CardBehind },
  { behind }: { readonly behind?: Readonly<CardBehind> },
): void {
  if (behind === undefined) return;
  delete card.behind;
  Object.assign(card, behindField(behind));
}
