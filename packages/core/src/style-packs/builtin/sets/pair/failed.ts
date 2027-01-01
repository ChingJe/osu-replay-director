/**
 * How a video of two plays tells of the one that failed: a line that says when, and what that
 * player scored drawn dim, for it changes no more.
 */

import type { StyleNode } from '../../../types.ts';
import { setText } from '../tokens.ts';
import type { SetTokens } from '../token-types.ts';
import { onBaseline } from '../vertical/geometry.ts';
import type { Side } from './compare-vars.ts';
import type { FailedAt } from './drawing.ts';
import { centredOn } from './geometry.ts';
import { EDGE } from './parts.ts';

export const FAILED = 'failed.time != null';

export const sideFailed = (side: Side): string => `${side}.failed.time != null`;

/**
 * How much of the row of a vertical video the name leaves to what stands beside it: `line` px for
 * the line of a failed play, which the mods give way to, and `mods` until then.
 */
export const beside = (line: number, mods: string): string => `${FAILED} ? ${line} : ${mods}`;

/** The words of the line of a failed play, with an outline of `edge` px when one is named. */
export const failedWordsIn =
  (weight: number, edge?: number) =>
  (tokens: SetTokens, at: FailedAt): StyleNode => {
    const words = onBaseline(
      setText(tokens, {
        id: 'failed',
        text: '',
        x: at.x,
        y: centredOn(at.y, at.size),
        size: at.size,
        weight,
        colour: 'theme.judgement.miss',
      }),
    );
    return edge === undefined ? words : { ...words, outline: { width: edge, colour: EDGE } };
  };

/** `node` saying when the play failed, drawn once it has; `time` names that moment. */
export const failedLine = (node: StyleNode, time = 'failed.time'): StyleNode => ({
  ...node,
  text: `Failed {floor(${time} / 60000)}:{pad(floor(mod(${time}, 60000) / 1000), 2)}`,
  visible: `${time} != null`,
});

/** `node` with every node under it that `match` picks, itself too, at `to` opacity once `when`. */
export function dimmed(
  node: StyleNode,
  match: (node: StyleNode) => boolean,
  when: string,
  to: number,
): StyleNode {
  const children = node.children as readonly StyleNode[] | undefined;
  const item = node.item as StyleNode | undefined;
  const own = node.opacity as number | string | undefined;
  const faded = `${when} ? ${to} : 1`;
  return {
    ...node,
    ...(match(node) ? { opacity: own === undefined ? faded : `(${own}) * (${faded})` } : {}),
    ...(children === undefined
      ? {}
      : { children: children.map((child) => dimmed(child, match, when, to)) }),
    ...(item === undefined ? {} : { item: dimmed(item, match, when, to) }),
  };
}

export const isText = (node: StyleNode): boolean => node.type === 'text';

/** What a profile picture shows, the picture or the initial that stands in for it. */
export const isPicture = (node: StyleNode): boolean =>
  /(?:^|-)(?:picture|initial|stand-in)$/u.test(String(node.id));

/** The pp a comparison writes of `side`, and its unit. */
export const isPpOf =
  (side: Side) =>
  (node: StyleNode): boolean =>
    node.type === 'text' && new RegExp(`^${side}-(?:pp|unit)(?:-|$)`, 'u').test(String(node.id));
