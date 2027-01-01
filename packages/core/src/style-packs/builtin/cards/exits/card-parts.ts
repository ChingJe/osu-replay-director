/**
 * Where the parts of each kind of card stand, by the ids its generator gives them: what a
 * movement reads to take a part back the way it came.
 */

import type { StyleNode } from '../../../types.ts';

export type CardKind = 'player' | 'beatmap' | 'results' | 'vertical-results';

/** The side of a horizontal results card a part stands on. */
export type Side = 'top' | 'top-right' | 'left' | 'middle' | 'right';

/** The groups and the item of a repeat under `node`, one level down. */
export function childrenOf(node: StyleNode): StyleNode[] {
  const item = node.item as StyleNode | undefined;
  return [...((node.children as StyleNode[] | undefined) ?? []), ...(item ? [item] : [])];
}

export function walk(node: StyleNode, visit: (node: StyleNode) => void): void {
  visit(node);
  for (const child of childrenOf(node)) walk(child, visit);
}

/** The first node under `node`, itself included, with the id `id`; null when the card has none. */
export function find(node: StyleNode, id: string): StyleNode | null {
  if (node.id === id) return node;
  for (const child of childrenOf(node)) {
    const found = find(child, id);
    if (found !== null) return found;
  }
  return null;
}

export const idOf = (node: StyleNode): string => (node.id as string | undefined) ?? '';

/** Rects that only hold room open draw nothing. */
const SPACER = /(strut|span|reach)$/;

/** Every node of the card that draws something itself. */
export function walkDrawn(card: StyleNode, visit: (node: StyleNode) => void): void {
  walk(card, (node) => {
    if (node.type !== 'group' && node.type !== 'repeat' && !SPACER.test(idOf(node))) visit(node);
  });
}

/** As {@link walkDrawn}, with the groups each node stands in, the outermost first. */
export function walkDrawnIn(
  card: StyleNode,
  visit: (node: StyleNode, groups: readonly StyleNode[]) => void,
): void {
  const enter = (node: StyleNode, groups: readonly StyleNode[]): void => {
    if (node.type !== 'group' && node.type !== 'repeat') {
      if (!SPACER.test(idOf(node))) visit(node, groups);
      return;
    }
    for (const child of childrenOf(node)) enter(child, [...groups, node]);
  };
  enter(card, []);
}

/**
 * The topmost nodes under `card` whose every drawn node `belongs`, so that one movement takes
 * what a group holds: a card's style has to fit the size a style file may have. A group `whole`
 * refuses is entered.
 */
export function topmost(
  card: StyleNode,
  belongs: (node: StyleNode) => boolean,
  whole: (group: StyleNode) => boolean = () => true,
): StyleNode[] {
  const found: StyleNode[] = [];
  const visit = (node: StyleNode): void => {
    const drawn: StyleNode[] = [];
    walkDrawn(node, (leaf) => drawn.push(leaf));
    if (drawn.length === 0) return;
    const takes = node.type !== 'repeat' && (node.type !== 'group' || whole(node));
    if (takes && drawn.every(belongs)) found.push(node);
    else childrenOf(node).forEach(visit);
  };
  childrenOf(card).forEach(visit);
  return found;
}

/** A clipping group that moves takes its edge along, unlike what it holds moving under the edge. */
export const unclipped = (group: StyleNode): boolean => group.clip !== true;

/**
 * The parts a card is made of: what stands on it, one level down, and for a card on a banner or
 * with columns what those hold.
 */
export function partsOf(kind: CardKind, card: StyleNode): StyleNode[] {
  const children = childrenOf(card);
  if (kind === 'beatmap') {
    return children.flatMap((node) => (idOf(node) === 'stack' ? childrenOf(node) : [node]));
  }
  if (kind === 'player') return children.flatMap(childrenOf);
  if (kind === 'results') {
    return children.flatMap((node) =>
      idOf(node) === 'right' || idOf(node) === 'left-scores' ? childrenOf(node) : [node],
    );
  }
  if (kind === 'vertical-results') {
    return children
      .flatMap((node) => (idOf(node) === 'stack' ? childrenOf(node) : [node]))
      .filter((node) => !SPACER.test(idOf(node)));
  }
  return children;
}

/** The plate under the banner of a player or beatmap card, and what is drawn with it. */
export const isPanel = (node: StyleNode): boolean => idOf(node).startsWith('panel');

/** The side a player stands on, on an opening card of two plays; null for what is not a player. */
export function sideOfPlayer(node: StyleNode): 'left' | 'right' | null {
  return ({ 'left-player': 'left', 'right-player': 'right' } as const)[idOf(node)] ?? null;
}

/** What stands between the two players of an opening card. */
export const isDivider = (node: StyleNode): boolean => idOf(node) === 'middle-divider';

/** The parts of a card of two plays say whose they are: `left-grade`. */
export const isGrade = (node: StyleNode): boolean => /^(?:left-|right-)?grade/u.test(idOf(node));

/** The grade's own frame and letter: not the mods under it. */
export const isGradeFigure = (node: StyleNode): boolean =>
  isGrade(node) && idOf(node) !== 'grade-mods';

const LEFT = [
  'player-row',
  'left-scores',
  'left-graph',
  'left-difficulty',
  'rank-block',
  'best-scores',
  'credit',
];

export function sideOf(node: StyleNode): Side {
  const id = idOf(node);
  const own = /^(left|right|middle)-/u.exec(id);
  if (own !== null) return own[1] as Side;
  if (isGrade(node) || id === 'stars-plate') return 'middle';
  if (id === 'head' || id === 'head-title') return 'top';
  if (id === 'difficulty') return 'top-right';
  return LEFT.includes(id) ? 'left' : 'right';
}

/** The first of the figures of a vertical results card: from there on is its lower half. */
const LOWER_FROM = /^(pp-|main|accuracy|combo|sheet-part|score|counts|rule-main)/;

/** Whether a part of a vertical results card is in the half with the grade. */
export function inUpperHalf(card: StyleNode, node: StyleNode): boolean {
  if (isGrade(node) || idOf(node) === 'final-tag-at') return true;
  const ids = childrenOf(card).map(idOf);
  const first = ids.findIndex((id) => LOWER_FROM.test(id));
  return ids.indexOf(idOf(node)) < (first < 0 ? ids.length / 2 : first);
}
