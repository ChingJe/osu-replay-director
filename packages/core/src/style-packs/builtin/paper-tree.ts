/**
 * What the paper looks print their trees with: finding a node by its id in a tree, putting one
 * before another and taking one out. A print is written against the ids of the parts that drew
 * the tree, so a part that is drawn another way keeps its nodes' names.
 */

import type { StyleNode } from '../types.ts';

/** The children of a node: its own, and what a repeat draws. */
export function inside(node: StyleNode): StyleNode[] {
  return [
    ...((node.children as StyleNode[] | undefined) ?? []),
    ...(node.item === undefined ? [] : [node.item as StyleNode]),
  ];
}

/** Calls `visit` with each node of the trees and the node it stands in (null at the top). */
export function walk(
  roots: readonly StyleNode[],
  visit: (node: StyleNode, parent: StyleNode | null) => void,
  parent: StyleNode | null = null,
): void {
  for (const node of roots) {
    visit(node, parent);
    walk(inside(node), visit, node);
  }
}

/**
 * Runs `print` and, when a node it needs is missing, says which tree was being printed: `subject`
 * names it (for example "the results card").
 */
export function printing(subject: string, print: () => void): void {
  try {
    print();
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`Printing ${subject} on paper: ${reason}`, { cause: error });
  }
}

/** The node `id`; throws when the tree has none (a part was drawn without it). */
export function find(roots: StyleNode[], id: string): StyleNode {
  let found: StyleNode | undefined;
  walk(roots, (node) => {
    if (node.id === id) found = node;
  });
  if (found === undefined) throw new Error(`No node "${id}" in the tree`);
  return found;
}

/** The node `id` when the tree has one. */
export function findOptional(roots: StyleNode[], id: string): StyleNode | undefined {
  let found: StyleNode | undefined;
  walk(roots, (node) => {
    if (node.id === id) found = node;
  });
  return found;
}

/** The list that holds the node `id`: its parent's children, or the roots. */
export function listOf(roots: StyleNode[], id: string): StyleNode[] {
  let list: StyleNode[] | undefined;
  walk(roots, (node, parent) => {
    if (node.id === id) list = parent === null ? roots : (parent.children as StyleNode[]);
  });
  if (list === undefined) throw new Error(`No node "${id}" in the tree`);
  return list;
}

/** Puts `node` right before the node `id`, under the same parent. */
export function before(roots: StyleNode[], id: string, node: StyleNode): void {
  const list = listOf(roots, id);
  list.splice(
    list.findIndex((child) => child.id === id),
    0,
    node,
  );
}

/** Takes the node `id` out of the tree. */
export function remove(roots: StyleNode[], id: string): void {
  const list = listOf(roots, id);
  list.splice(
    list.findIndex((child) => child.id === id),
    1,
  );
}

export function rect(id: string, props: Omit<StyleNode, 'type' | 'id'>): StyleNode {
  return { type: 'rect', id, ...props };
}

/** A copy of a node: a tree of plain values. */
export function copy<T>(node: T): T {
  return JSON.parse(JSON.stringify(node)) as T;
}
