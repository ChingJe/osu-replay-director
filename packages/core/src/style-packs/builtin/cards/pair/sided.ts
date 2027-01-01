/** Parts of a card of one play, written for one side of a card of two. */

import type { StyleNode } from '../../../types.ts';
import type { Side } from '../../sets/pair/compare-vars.ts';
import type { PartContext } from '../parts/index.ts';

const OWN_NAME = /(?<![\w.-])(?=(?:play|player)\.)/gu;

/** `text` reading the play and the player on `side`. */
const sidedText = (text: string, side: Side): string => text.replace(OWN_NAME, `${side}.`);

function sidedNode<T>(value: T, side: Side): T {
  if (typeof value === 'string') return sidedText(value, side) as T;
  if (Array.isArray(value)) return value.map((entry: unknown) => sidedNode(entry, side)) as T;
  if (typeof value !== 'object' || value === null) return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, entry]: [string, unknown]) => [
      key,
      key === 'id' ? `${side}-${String(entry)}` : sidedNode(entry, side),
    ]),
  ) as T;
}

/** The nodes `write` gives, of the play on `side`: `play.` is `left.play.` there, and `grade` is `left-grade`. */
export function sided(
  context: PartContext,
  side: Side,
  write: (context: PartContext) => readonly StyleNode[],
): StyleNode[] {
  const { tests } = context;
  const own: PartContext = {
    ...context,
    tests: {
      named: (name, expression) =>
        tests.named(
          `${side}${name.charAt(0).toUpperCase()}${name.slice(1)}`,
          sidedText(expression, side),
        ),
      use: (expression) => tests.use(sidedText(expression, side)),
    },
  };
  return write(own).map((node) => sidedNode(node, side));
}
