/**
 * The ways a card leaves besides fading out, written into its pack: the `exit` parameter, the
 * `scene.out` and `scene.fade` that follow it, and the keyframes of the movements.
 */

import type { SceneTiming, StyleKeyframes, StyleNode, StyleParam } from '../../../types.ts';
import { num } from '../expr.ts';
import type { CardKind } from './card-parts.ts';
import { EXIT_KEY, ExitWriter, FADE } from './writer.ts';
import type { CardExits } from './writer.ts';

export interface WrittenExits {
  readonly param: StyleParam;
  readonly scene: Required<Pick<SceneTiming, 'out' | 'fade'>>;
  readonly keyframes: Record<string, StyleKeyframes>;
}

/** The test of an expression that the card leaves by `value`. */
export const leavesBy = (value: string): string => `var(--${EXIT_KEY}) == '${value}'`;

/**
 * Writes the ways out of `exits` on the nodes of `card`, which is changed. The card fades out over
 * the last `fadeMs` of its clip by `fade`; the other ways are over `early` ms before the end.
 */
export function writeExits(
  exits: CardExits,
  kind: CardKind,
  card: StyleNode,
  { fadeMs, early }: Readonly<{ fadeMs: number; early: number }>,
): WrittenExits {
  const writer = new ExitWriter();
  for (const exit of exits) {
    const total = exit.ms + early;
    const move = writer.mover(exit.value, total);
    exit.write({ kind, card, move, vanish: writer.vanisher(exit.value, exit.ms, total) });
  }
  const [first, second] = exits;
  return {
    param: {
      key: EXIT_KEY,
      kind: 'enum',
      label: 'Exit',
      default: first.value,
      choices: [
        { value: FADE, label: 'Fade' },
        ...exits.map(({ value, label }) => ({ value, label })),
      ],
      help: 'How the card leaves at the end of its clip.',
    },
    scene: {
      out: `${leavesBy(FADE)} ? ${num(fadeMs)} : ${leavesBy(second.value)} ? ${num(second.ms + early)} : ${num(first.ms + early)}`,
      fade: leavesBy(FADE),
    },
    keyframes: writer.keyframes,
  };
}
