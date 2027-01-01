/** The picture of a player on the cards of two plays. */

import type { StyleNode } from '../../../types.ts';
import type { Side } from '../../sets/pair/compare-vars.ts';
import { CUT_FRAME, cutOfFrame } from '../parts/avatar.ts';
import { avatar, placed } from '../parts/index.ts';
import type { PartContext } from '../parts/index.ts';
import { num } from '../expr.ts';
import type { PairLook } from './style.ts';

/** The picture of a player, with the look's frame of it inside a square of `size`. */
export function portrait(
  context: PartContext,
  look: PairLook,
  id: string,
  size: number,
  side: Side,
): StyleNode[] {
  const { frame } = look;
  const paper = look.paper?.(side) ?? ({ kind: 'none' } as const);
  if (look.bracketed === true) {
    const reach = Math.max(6, Math.round(size * 0.06));
    const brackets = { reach: reach - 1, arm: Math.round(size * 0.2), stroke: 3 };
    return [
      placed(
        `${id}-framed`,
        { x: reach, y: reach, width: size - 2 * reach, height: size - 2 * reach },
        avatar(context, id, size - 2 * reach, paper, brackets),
      ),
    ];
  }
  if (frame === undefined) return avatar(context, id, size, paper);
  const inner = size - 2 * frame.over;
  const drawn = avatar(context, id, inner, paper);
  return [
    placed(
      `${id}-framed`,
      { x: frame.over, y: frame.over, width: inner, height: inner },
      look.cutPicture === true ? cutCorner(id, inner, drawn) : drawn,
    ),
  ];
}

/**
 * The nodes of a picture in a cut frame with its lower right corner cut too, as far inside the
 * frame's cut as the picture is inside the frame. Only a rectangle clips, so the corner is taken
 * off by one that is turned an eighth of a circle, and what it holds is turned back.
 */
function cutCorner(id: string, size: number, nodes: readonly StyleNode[]): StyleNode[] {
  const inside = new Set([`${id}-picture`, `${id}-standin`, `${id}-initial`]);
  // The cut runs where x + y is this.
  const line = 2 * size - cutOfFrame(size) + Math.round(CUT_FRAME * (2 - Math.SQRT2));
  const middle = line / 2;
  const wide = 2 * size;
  const back = `${num((100 * middle) / size)}%`;
  const held: StyleNode = {
    type: 'group',
    id: `${id}-cut`,
    x: middle - wide,
    y: middle - wide / 2,
    width: wide,
    height: wide,
    rotate: 45,
    origin: ['100%', '50%'],
    clip: true,
    children: [
      {
        type: 'group',
        id: `${id}-uncut`,
        x: wide - middle,
        y: wide / 2 - middle,
        width: size,
        height: size,
        rotate: -45,
        origin: [back, back],
        clip: true,
        children: nodes.filter((node) => inside.has(String(node.id))),
      },
    ],
  };
  const first = nodes.findIndex((node) => inside.has(String(node.id)));
  const rest = nodes.filter((node) => !inside.has(String(node.id)));
  return [...rest.slice(0, first), held, ...rest.slice(first)];
}
