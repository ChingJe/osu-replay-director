/**
 * The four kinds of waiting and how common each is (see `plan.ts` for what
 * each kind does).
 */

import type { Context } from '../types.ts';

export const WAIT_KINDS = ['stay', 'shift', 'glide', 'restless'] as const;
export type WaitKind = (typeof WAIT_KINDS)[number];

/**
 * Players' share of each kind (stay, shift, glide, restless) by the wait's
 * length (real ms, from), for the next object within 2 radii, 2 to 5 and
 * further.
 */
const KIND_SHARE: readonly (readonly [number, readonly (readonly number[])[]])[] = [
  [
    400,
    [
      [0.3, 0.2, 0.38, 0.12],
      [0.31, 0.16, 0.42, 0.11],
      [0.07, 0.12, 0.74, 0.08],
    ],
  ],
  [
    700,
    [
      [0.04, 0.25, 0.53, 0.19],
      [0.04, 0.31, 0.35, 0.31],
      [0.03, 0.22, 0.58, 0.17],
    ],
  ],
  [
    1200,
    [
      [0.15, 0.25, 0.2, 0.4],
      [0.02, 0.38, 0.15, 0.46],
      [0.02, 0.41, 0.27, 0.31],
    ],
  ],
  [
    2500,
    [
      [0.05, 0.3, 0.03, 0.62],
      [0.02, 0.2, 0.05, 0.75],
      [0.02, 0.2, 0.03, 0.76],
    ],
  ],
  [
    6000,
    [
      [0.05, 0.33, 0.02, 0.6],
      [0.02, 0.33, 0.02, 0.67],
      [0.02, 0.32, 0.02, 0.68],
    ],
  ],
];

/** The kind of a wait of `lengthReal` ms before an object `distanceR` radii away, for the style's biases. */
export function waitKind(
  context: Context,
  spec: { readonly lengthReal: number; readonly distanceR: number },
  u: number,
): WaitKind {
  let row = KIND_SHARE[0]![1];
  for (const [from, shares] of KIND_SHARE) if (spec.lengthReal >= from) row = shares;
  const shares = row[spec.distanceR < 2 ? 0 : spec.distanceR < 5 ? 1 : 2]!;
  const weights = shares.map((s, k) => s * Math.exp(context.style.waitBias[k]!));
  const total = weights.reduce((a, b) => a + b, 0);
  let x = u * total;
  for (let k = 0; k < weights.length; k++) {
    x -= weights[k]!;
    if (x < 0) return WAIT_KINDS[k]!;
  }
  return 'restless';
}
